ALTER TABLE public.attachment_placements
  DROP CONSTRAINT attachment_placements_status_check;

ALTER TABLE public.attachment_placements
  ADD CONSTRAINT attachment_placements_status_check
  CHECK (status IN ('applied', 'approved', 'rejected', 'active', 'visited', 'evaluated', 'completed', 'cancelled'));

CREATE POLICY industry_partners_attachment_read
  ON public.industry_partners
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'attachment')
    AND app_security.has_permission(tenant_id, 'attachment.manage')
  );

CREATE POLICY attachment_placements_attachment_read
  ON public.attachment_placements
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'attachment')
    AND app_security.has_permission(tenant_id, 'attachment.manage')
  );

CREATE OR REPLACE FUNCTION app_security.validate_attachment_placement_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_final_step_permission TEXT;
  v_placement public.attachment_placements%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'attachment_placement' THEN
    RETURN NEW;
  END IF;

  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'An attachment approval workflow must reference a placement.';
  END IF;

  SELECT
    workflow.code,
    workflow.request_permission_code,
    (
      SELECT step.value->>'permission_code'
      FROM jsonb_array_elements(workflow.steps) AS step(value)
      ORDER BY (step.value->>'step_order')::INTEGER DESC
      LIMIT 1
    )
  INTO v_workflow_code, v_request_permission_code, v_final_step_permission
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = NEW.tenant_id AND workflow.id = NEW.workflow_id;

  IF v_workflow_code IS DISTINCT FROM 'attachment_placement_approval'
     OR v_request_permission_code IS DISTINCT FROM 'attachment.manage'
     OR v_final_step_permission IS DISTINCT FROM 'attachment.manage' THEN
    RAISE EXCEPTION 'Placements must use the attachment_placement_approval workflow with attachment.manage submission and final-step permissions.';
  END IF;

  SELECT placement.*
  INTO v_placement
  FROM public.attachment_placements placement
  WHERE placement.tenant_id = NEW.tenant_id
    AND placement.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND OR v_placement.status <> 'applied' THEN
    RAISE EXCEPTION 'Only applied attachment placements can be submitted for approval.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'attachment_placement'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This attachment placement already has an approval request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_attachment_placement_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_attachment_placement_workflow_link();

CREATE OR REPLACE FUNCTION app_security.require_attachment_workflow_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'approved'
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT EXISTS (
       SELECT 1
       FROM public.institution_workflow_requests request
       WHERE request.tenant_id = NEW.tenant_id
         AND request.entity_type = 'attachment_placement'
         AND request.entity_id = NEW.id
         AND request.status = 'approved'
     ) THEN
    RAISE EXCEPTION 'Attachment placement approval requires a completed sequential workflow.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER require_attachment_workflow_approval
  BEFORE UPDATE OF status ON public.attachment_placements
  FOR EACH ROW
  EXECUTE FUNCTION app_security.require_attachment_workflow_approval();

CREATE OR REPLACE FUNCTION app_security.apply_attachment_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decider UUID;
BEGIN
  IF NEW.entity_type <> 'attachment_placement'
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
    RAISE EXCEPTION 'A completed attachment workflow must have a matching final decision.';
  END IF;

  UPDATE public.attachment_placements
  SET status = NEW.status,
      coordinator_approved_by = CASE WHEN NEW.status = 'approved' THEN v_decider ELSE NULL END
  WHERE tenant_id = NEW.tenant_id
    AND id = NEW.entity_id
    AND status = 'applied';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The linked attachment placement is no longer awaiting approval.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_attachment_workflow_decision
  AFTER UPDATE OF status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_attachment_workflow_decision();

REVOKE UPDATE ON public.attachment_placements FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_attachment_placements(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  student_id UUID,
  partner_id UUID,
  industry_supervisor_name VARCHAR,
  start_date DATE,
  end_date DATE,
  status VARCHAR,
  final_score NUMERIC,
  workflow_request_status VARCHAR,
  current_step_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attachment')
     OR NOT app_security.has_permission(p_tenant_id, 'attachment.manage') THEN
    RAISE EXCEPTION 'Active attachment.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT
    placement.id,
    placement.tenant_id,
    placement.student_id,
    placement.partner_id,
    placement.industry_supervisor_name,
    placement.start_date,
    placement.end_date,
    placement.status,
    placement.final_score,
    workflow_request.status,
    workflow_request.current_step_name
  FROM public.attachment_placements placement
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
      AND workflow.code = 'attachment_placement_approval'
    WHERE request.tenant_id = placement.tenant_id
      AND request.entity_type = 'attachment_placement'
      AND request.entity_id = placement.id
    ORDER BY request.submitted_at DESC, request.id DESC
    LIMIT 1
  ) workflow_request ON true
  WHERE placement.tenant_id = p_tenant_id
  ORDER BY placement.start_date DESC, placement.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_attachment_placement_for_approval(
  p_tenant_id UUID,
  p_placement_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_placement public.attachment_placements%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_final_step_permission TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attachment')
     OR NOT app_security.has_permission(p_tenant_id, 'attachment.manage') THEN
    RAISE EXCEPTION 'Active attachment.manage access is required.';
  END IF;

  SELECT placement.*
  INTO v_placement
  FROM public.attachment_placements placement
  WHERE placement.tenant_id = p_tenant_id
    AND placement.id = p_placement_id
  FOR UPDATE;

  IF NOT FOUND OR v_placement.status <> 'applied' THEN
    RAISE EXCEPTION 'Only applied attachment placements can be submitted for approval.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'attachment_placement_approval'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code attachment_placement_approval before submitting placements.';
  END IF;
  IF v_workflow.request_permission_code <> 'attachment.manage' THEN
    RAISE EXCEPTION 'The attachment_placement_approval workflow must use attachment.manage as its submission permission.';
  END IF;

  SELECT step.value->>'permission_code'
  INTO v_final_step_permission
  FROM jsonb_array_elements(v_workflow.steps) AS step(value)
  ORDER BY (step.value->>'step_order')::INTEGER DESC
  LIMIT 1;

  IF v_final_step_permission <> 'attachment.manage' THEN
    RAISE EXCEPTION 'The final placement approval step must require attachment.manage.';
  END IF;

  RETURN public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('Industrial attachment placement %s', p_placement_id),
    'Review the industrial attachment placement in the Attachment module.',
    'attachment_placement',
    v_placement.id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_attachment_placement(
  p_tenant_id UUID,
  p_placement_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attachment')
     OR NOT app_security.has_permission(p_tenant_id, 'attachment.manage') THEN
    RAISE EXCEPTION 'Active attachment.manage access is required.';
  END IF;

  UPDATE public.attachment_placements
  SET status = 'completed'
  WHERE tenant_id = p_tenant_id
    AND id = p_placement_id
    AND status = 'evaluated';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only evaluated attachment placements can be marked completed.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.list_attachment_placements(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_attachment_placement_for_approval(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_attachment_placement(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_attachment_placements(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_attachment_placement_for_approval(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_attachment_placement(UUID, UUID) TO authenticated;
