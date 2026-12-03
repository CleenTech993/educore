CREATE OR REPLACE FUNCTION app_security.validate_purchase_requisition_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_requisition public.purchase_requisitions%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'purchase_requisition' THEN
    RETURN NEW;
  END IF;

  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'A purchase requisition workflow must reference a requisition.';
  END IF;

  SELECT workflow.code, workflow.request_permission_code
  INTO v_workflow_code, v_request_permission_code
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = NEW.tenant_id AND workflow.id = NEW.workflow_id;

  IF v_workflow_code IS DISTINCT FROM 'purchase_requisition'
     OR v_request_permission_code IS DISTINCT FROM 'inventory.manage' THEN
    RAISE EXCEPTION 'Purchase requisitions must use the active purchase_requisition workflow with inventory.manage submission permission.';
  END IF;

  SELECT requisition.*
  INTO v_requisition
  FROM public.purchase_requisitions requisition
  WHERE requisition.tenant_id = NEW.tenant_id
    AND requisition.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_requisition.status <> 'pending'
     OR v_requisition.requested_by <> NEW.submitted_by THEN
    RAISE EXCEPTION 'Only the requester can submit their pending purchase requisition for approval.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'purchase_requisition'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This purchase requisition already has an approval request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_purchase_requisition_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_purchase_requisition_workflow_link();

CREATE OR REPLACE FUNCTION app_security.apply_purchase_requisition_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decider UUID;
BEGIN
  IF NEW.entity_type <> 'purchase_requisition'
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
    RAISE EXCEPTION 'A completed purchase requisition workflow must have a matching final decision.';
  END IF;

  UPDATE public.purchase_requisitions
  SET status = NEW.status,
      approved_by = CASE WHEN NEW.status = 'approved' THEN v_decider ELSE NULL END
  WHERE tenant_id = NEW.tenant_id
    AND id = NEW.entity_id
    AND status = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The linked purchase requisition is no longer pending.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_purchase_requisition_workflow_decision
  AFTER UPDATE OF status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_purchase_requisition_workflow_decision();

CREATE POLICY inventory_items_read_inventory_managers
  ON public.inventory_items
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'inventory')
    AND app_security.has_permission(tenant_id, 'inventory.manage')
  );

CREATE OR REPLACE FUNCTION public.list_purchase_requisitions(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  requisition_number VARCHAR,
  estimated_total_kes NUMERIC,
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
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT
    requisition.id,
    requisition.tenant_id,
    requisition.requisition_number,
    requisition.estimated_total_kes,
    requisition.status,
    requisition.created_at,
    approval.status,
    approval.current_step_name
  FROM public.purchase_requisitions requisition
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
      AND workflow.code = 'purchase_requisition'
    WHERE request.tenant_id = requisition.tenant_id
      AND request.entity_type = 'purchase_requisition'
      AND request.entity_id = requisition.id
    ORDER BY request.submitted_at DESC
    LIMIT 1
  ) approval ON true
  WHERE requisition.tenant_id = p_tenant_id
  ORDER BY requisition.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_purchase_requisition_for_approval(
  p_tenant_id UUID,
  p_requisition_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_requisition public.purchase_requisitions%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;

  SELECT requisition.*
  INTO v_requisition
  FROM public.purchase_requisitions requisition
  WHERE requisition.tenant_id = p_tenant_id
    AND requisition.id = p_requisition_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_requisition.status <> 'pending'
     OR v_requisition.requested_by <> v_actor THEN
    RAISE EXCEPTION 'Only the requester can submit their pending purchase requisition for approval.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'purchase_requisition'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code purchase_requisition before submitting requisitions.';
  END IF;
  IF v_workflow.request_permission_code <> 'inventory.manage' THEN
    RAISE EXCEPTION 'The purchase_requisition workflow must use inventory.manage as its submission permission.';
  END IF;

  RETURN public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('Purchase requisition %s', v_requisition.requisition_number),
    format(
      'Estimated total: KES %s. Items: %s%s',
      v_requisition.estimated_total_kes,
      left(v_requisition.items_json::TEXT, 4200),
      CASE
        WHEN char_length(v_requisition.items_json::TEXT) > 4200
          THEN ' [Truncated; request full requisition details before deciding.]'
        ELSE ''
      END
    ),
    'purchase_requisition',
    v_requisition.id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_purchase_requisitions(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_purchase_requisition_for_approval(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_purchase_requisitions(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_purchase_requisition_for_approval(UUID, UUID) TO authenticated;
