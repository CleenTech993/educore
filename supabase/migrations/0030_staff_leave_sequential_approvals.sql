CREATE OR REPLACE FUNCTION app_security.validate_staff_leave_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_leave_request public.leave_requests%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'staff_leave' THEN
    RETURN NEW;
  END IF;

  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'A leave workflow must reference a leave request.';
  END IF;

  SELECT workflow.code, workflow.request_permission_code
  INTO v_workflow_code, v_request_permission_code
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = NEW.tenant_id AND workflow.id = NEW.workflow_id;

  IF v_workflow_code IS DISTINCT FROM 'staff_leave'
     OR v_request_permission_code IS DISTINCT FROM 'hr.staff.read' THEN
    RAISE EXCEPTION 'Leave requests must use the active staff_leave workflow with hr.staff.read submission permission.';
  END IF;

  SELECT leave_request.*
  INTO v_leave_request
  FROM public.leave_requests leave_request
  WHERE leave_request.tenant_id = NEW.tenant_id
    AND leave_request.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND OR v_leave_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending leave requests can be submitted for approval.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'staff_leave'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This leave request already has an approval request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_staff_leave_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_staff_leave_workflow_link();

CREATE OR REPLACE FUNCTION app_security.apply_staff_leave_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decider UUID;
BEGIN
  IF NEW.entity_type <> 'staff_leave'
     OR OLD.status <> 'pending'
     OR NEW.status NOT IN ('approved', 'rejected') THEN
    RETURN NEW;
  END IF;

  SELECT workflow_action.actor_user_id
  INTO v_decider
  FROM public.institution_workflow_actions workflow_action
  WHERE workflow_action.tenant_id = NEW.tenant_id
    AND workflow_action.request_id = NEW.id
    AND workflow_action.decision = NEW.status
  ORDER BY workflow_action.step_order DESC, workflow_action.acted_at DESC
  LIMIT 1;

  IF v_decider IS NULL THEN
    RAISE EXCEPTION 'A completed leave workflow must have a matching final decision.';
  END IF;

  UPDATE public.leave_requests
  SET status = NEW.status,
      approved_by = CASE WHEN NEW.status = 'approved' THEN v_decider ELSE NULL END
  WHERE tenant_id = NEW.tenant_id
    AND id = NEW.entity_id
    AND status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The linked leave request is no longer pending.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_staff_leave_workflow_decision
  AFTER UPDATE OF status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_staff_leave_workflow_decision();

CREATE OR REPLACE FUNCTION public.list_leave_requests(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  staff_id UUID,
  leave_type VARCHAR,
  start_date DATE,
  end_date DATE,
  days_count INTEGER,
  reason TEXT,
  status VARCHAR,
  created_at TIMESTAMPTZ,
  workflow_request_status VARCHAR,
  current_step_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.staff.read') THEN
    RAISE EXCEPTION 'Active hr.staff.read access is required.';
  END IF;

  RETURN QUERY
  SELECT
    leave_request.id,
    leave_request.tenant_id,
    leave_request.staff_id,
    leave_request.leave_type,
    leave_request.start_date,
    leave_request.end_date,
    leave_request.days_count,
    leave_request.reason,
    leave_request.status,
    leave_request.created_at,
    approval.status,
    approval.current_step_name
  FROM public.leave_requests leave_request
  LEFT JOIN LATERAL (
    SELECT
      request.status::VARCHAR AS status,
      (
        SELECT step.value->>'step_name'
        FROM jsonb_array_elements(request.step_snapshot) AS step(value)
        WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
      ) AS current_step_name
    FROM public.institution_workflow_requests request
    JOIN public.institution_workflow_definitions workflow
      ON workflow.tenant_id = request.tenant_id
      AND workflow.id = request.workflow_id
      AND workflow.code = 'staff_leave'
    WHERE request.tenant_id = leave_request.tenant_id
      AND request.entity_type = 'staff_leave'
      AND request.entity_id = leave_request.id
    ORDER BY request.submitted_at DESC
    LIMIT 1
  ) approval ON true
  WHERE leave_request.tenant_id = p_tenant_id
  ORDER BY leave_request.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_leave_request_for_approval(
  p_tenant_id UUID,
  p_leave_request_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_leave_request public.leave_requests%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_reference TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.staff.read') THEN
    RAISE EXCEPTION 'Active hr.staff.read access is required.';
  END IF;

  SELECT leave_request.*
  INTO v_leave_request
  FROM public.leave_requests leave_request
  WHERE leave_request.tenant_id = p_tenant_id
    AND leave_request.id = p_leave_request_id
  FOR UPDATE;

  IF NOT FOUND OR v_leave_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending leave requests can be submitted for approval.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'staff_leave'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code staff_leave before submitting leave requests.';
  END IF;
  IF v_workflow.request_permission_code <> 'hr.staff.read' THEN
    RAISE EXCEPTION 'The staff_leave workflow must use hr.staff.read as its submission permission.';
  END IF;

  v_reference := upper(left(v_leave_request.id::TEXT, 8));

  RETURN public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('Leave request REF-%s', v_reference),
    format(
      'Leave type: %s. Dates: %s to %s (%s days). Reference: REF-%s. View authorized details in HR.',
      v_leave_request.leave_type,
      v_leave_request.start_date,
      v_leave_request.end_date,
      v_leave_request.days_count,
      v_reference
    ),
    'staff_leave',
    v_leave_request.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_leave_requests(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_leave_request_for_approval(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_leave_requests(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_leave_request_for_approval(UUID, UUID) TO authenticated;
