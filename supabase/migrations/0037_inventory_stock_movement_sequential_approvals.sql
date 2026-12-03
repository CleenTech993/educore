CREATE TABLE public.inventory_stock_movements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  inventory_item_id UUID NOT NULL,
  movement_type VARCHAR(16) NOT NULL
    CHECK (movement_type IN ('receipt', 'issue', 'adjustment')),
  quantity_delta NUMERIC(12, 2) NOT NULL CHECK (quantity_delta <> 0),
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) BETWEEN 3 AND 2000),
  reference_number VARCHAR(100),
  quantity_before NUMERIC(12, 2),
  quantity_after NUMERIC(12, 2),
  submitted_by UUID NOT NULL REFERENCES public.user_profiles(id),
  decided_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, inventory_item_id)
    REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (movement_type = 'receipt' AND quantity_delta > 0)
    OR (movement_type = 'issue' AND quantity_delta < 0)
    OR movement_type = 'adjustment'
  ),
  CHECK (
    (status = 'approved'
      AND quantity_before IS NOT NULL
      AND quantity_after IS NOT NULL
      AND decided_by IS NOT NULL
      AND decided_at IS NOT NULL)
    OR (status <> 'approved'
      AND quantity_before IS NULL
      AND quantity_after IS NULL)
  )
);

CREATE INDEX idx_inventory_stock_movements_recent
  ON public.inventory_stock_movements(tenant_id, created_at DESC);
CREATE INDEX idx_inventory_stock_movements_pending_item
  ON public.inventory_stock_movements(tenant_id, inventory_item_id)
  WHERE status = 'pending';

ALTER TABLE public.inventory_stock_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.inventory_stock_movements FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.inventory_items FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.validate_inventory_stock_movement_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_final_step_permission TEXT;
  v_movement public.inventory_stock_movements%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'inventory_stock_movement' THEN
    RETURN NEW;
  END IF;
  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'A stock movement workflow must reference a movement.';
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
  WHERE workflow.tenant_id = NEW.tenant_id
    AND workflow.id = NEW.workflow_id
    AND workflow.is_active;

  IF v_workflow_code IS DISTINCT FROM 'inventory_stock_movement_approval'
     OR v_request_permission_code IS DISTINCT FROM 'inventory.manage'
     OR v_final_step_permission IS DISTINCT FROM 'inventory.manage' THEN
    RAISE EXCEPTION 'Stock movements require an active inventory_stock_movement_approval workflow with inventory.manage submission and final-step permissions.';
  END IF;

  SELECT movement.*
  INTO v_movement
  FROM public.inventory_stock_movements movement
  WHERE movement.tenant_id = NEW.tenant_id
    AND movement.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_movement.status <> 'pending'
     OR v_movement.submitted_by <> NEW.submitted_by THEN
    RAISE EXCEPTION 'Only the submitting user can attach a pending stock movement to its approval workflow.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'inventory_stock_movement'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This stock movement already has an approval request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_inventory_stock_movement_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_inventory_stock_movement_workflow_link();

CREATE OR REPLACE FUNCTION app_security.apply_inventory_stock_movement_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID;
  v_comment TEXT;
  v_movement public.inventory_stock_movements%ROWTYPE;
  v_item public.inventory_items%ROWTYPE;
  v_quantity_after NUMERIC;
BEGIN
  IF NEW.entity_type <> 'inventory_stock_movement'
     OR OLD.status <> 'pending'
     OR NEW.status NOT IN ('approved', 'rejected', 'cancelled') THEN
    RETURN NEW;
  END IF;

  IF NEW.status IN ('approved', 'rejected') THEN
    SELECT workflow_action.actor_user_id, workflow_action.comment
    INTO v_actor, v_comment
    FROM public.institution_workflow_actions workflow_action
    WHERE workflow_action.tenant_id = NEW.tenant_id
      AND workflow_action.request_id = NEW.id
      AND workflow_action.decision = NEW.status
    ORDER BY workflow_action.step_order DESC, workflow_action.acted_at DESC
    LIMIT 1;

    IF v_actor IS NULL THEN
      RAISE EXCEPTION 'A completed stock movement workflow must have a matching final decision.';
    END IF;
  ELSE
    v_actor := auth.uid();
    v_comment := 'Approval request cancelled.';
  END IF;

  SELECT movement.*
  INTO v_movement
  FROM public.inventory_stock_movements movement
  WHERE movement.tenant_id = NEW.tenant_id
    AND movement.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND OR v_movement.status <> 'pending' THEN
    RAISE EXCEPTION 'The linked stock movement is no longer pending.';
  END IF;

  IF NEW.status = 'approved' THEN
    SELECT item.*
    INTO v_item
    FROM public.inventory_items item
    WHERE item.tenant_id = NEW.tenant_id
      AND item.id = v_movement.inventory_item_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The inventory item for this stock movement no longer exists.';
    END IF;

    v_quantity_after := v_item.quantity_on_hand + v_movement.quantity_delta;
    IF v_quantity_after < 0 OR v_quantity_after > 9999999999.99 THEN
      RAISE EXCEPTION 'This movement would make on-hand stock negative or exceed the supported quantity; cancel it and submit a valid movement.';
    END IF;

    UPDATE public.inventory_items
    SET quantity_on_hand = v_quantity_after
    WHERE tenant_id = NEW.tenant_id
      AND id = v_item.id;

    UPDATE public.inventory_stock_movements
    SET status = 'approved',
        quantity_before = v_item.quantity_on_hand,
        quantity_after = v_quantity_after,
        decided_by = v_actor,
        decided_at = now()
    WHERE tenant_id = NEW.tenant_id
      AND id = v_movement.id;
  ELSE
    UPDATE public.inventory_stock_movements
    SET status = NEW.status,
        decided_by = v_actor,
        decided_at = now()
    WHERE tenant_id = NEW.tenant_id
      AND id = v_movement.id;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    NEW.tenant_id,
    v_actor,
    CASE NEW.status
      WHEN 'approved' THEN 'inventory.stock_movement_approved'
      WHEN 'rejected' THEN 'inventory.stock_movement_rejected'
      ELSE 'inventory.stock_movement_cancelled'
    END,
    'inventory',
    'inventory_stock_movement',
    NEW.entity_id,
    jsonb_build_object('status', v_movement.status),
    jsonb_build_object(
      'status', NEW.status,
      'quantity_delta', v_movement.quantity_delta,
      'quantity_before', CASE WHEN NEW.status = 'approved' THEN v_item.quantity_on_hand ELSE NULL END,
      'quantity_after', CASE WHEN NEW.status = 'approved' THEN v_quantity_after ELSE NULL END,
      'workflow_request_id', NEW.id
    ),
    v_comment,
    false
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_inventory_stock_movement_workflow_decision
  AFTER UPDATE OF status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_inventory_stock_movement_workflow_decision();

CREATE OR REPLACE FUNCTION public.submit_inventory_stock_movement(
  p_tenant_id UUID,
  p_inventory_item_id UUID,
  p_movement_type TEXT,
  p_quantity NUMERIC,
  p_reason TEXT,
  p_reference_number TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_item public.inventory_items%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_final_step_permission TEXT;
  v_quantity_delta NUMERIC(12, 2);
  v_pending_negative_delta NUMERIC;
  v_movement_id UUID;
  v_reason TEXT := trim(coalesce(p_reason, ''));
  v_reference_number TEXT := nullif(trim(coalesce(p_reference_number, '')), '');
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF p_movement_type IS NULL
     OR p_movement_type NOT IN ('receipt', 'issue', 'adjustment')
     OR p_quantity IS NULL
     OR abs(p_quantity) > 9999999999.99
     OR length(v_reason) < 3
     OR length(v_reason) > 2000
     OR length(coalesce(v_reference_number, '')) > 100 THEN
    RAISE EXCEPTION 'Enter a valid movement type, quantity, reason, and reference.';
  END IF;
  IF (p_movement_type IN ('receipt', 'issue') AND p_quantity <= 0)
     OR (p_movement_type = 'adjustment' AND p_quantity = 0) THEN
    RAISE EXCEPTION 'Receipts and issues require a positive quantity; adjustments require a non-zero signed quantity.';
  END IF;

  v_quantity_delta := CASE
    WHEN p_movement_type = 'issue' THEN -p_quantity
    ELSE p_quantity
  END;

  SELECT item.*
  INTO v_item
  FROM public.inventory_items item
  WHERE item.tenant_id = p_tenant_id
    AND item.id = p_inventory_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Inventory item not found in this institution.';
  END IF;

  SELECT coalesce(sum(movement.quantity_delta), 0)
  INTO v_pending_negative_delta
  FROM public.inventory_stock_movements movement
  WHERE movement.tenant_id = p_tenant_id
    AND movement.inventory_item_id = p_inventory_item_id
    AND movement.status = 'pending'
    AND movement.quantity_delta < 0;

  IF v_item.quantity_on_hand + v_pending_negative_delta + least(v_quantity_delta, 0) < 0 THEN
    RAISE EXCEPTION 'This movement exceeds available stock after pending issues and adjustments.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'inventory_stock_movement_approval'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code inventory_stock_movement_approval before submitting stock movements.';
  END IF;
  IF v_workflow.request_permission_code <> 'inventory.manage' THEN
    RAISE EXCEPTION 'The inventory_stock_movement_approval workflow must use inventory.manage as its submission permission.';
  END IF;

  SELECT step.value->>'permission_code'
  INTO v_final_step_permission
  FROM jsonb_array_elements(v_workflow.steps) AS step(value)
  ORDER BY (step.value->>'step_order')::INTEGER DESC
  LIMIT 1;

  IF v_final_step_permission IS DISTINCT FROM 'inventory.manage' THEN
    RAISE EXCEPTION 'The final stock movement approval step must require inventory.manage.';
  END IF;

  INSERT INTO public.inventory_stock_movements (
    tenant_id, inventory_item_id, movement_type, quantity_delta, reason,
    reference_number, submitted_by
  ) VALUES (
    p_tenant_id, p_inventory_item_id, p_movement_type, v_quantity_delta, v_reason,
    v_reference_number, v_actor
  )
  RETURNING id INTO v_movement_id;

  PERFORM public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('%s - %s', initcap(p_movement_type), v_item.item_code),
    format(
      'Review the %s request for item %s: %s %s. Reason: %s. Stock changes only after final approval.',
      p_movement_type,
      v_item.item_code,
      CASE WHEN p_movement_type = 'adjustment' THEN v_quantity_delta ELSE abs(v_quantity_delta) END,
      v_item.unit_of_measure,
      v_reason
    ),
    'inventory_stock_movement',
    v_movement_id
  );

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    'inventory.stock_movement_submitted',
    'inventory',
    'inventory_stock_movement',
    v_movement_id,
    jsonb_build_object(
      'inventory_item_id', p_inventory_item_id,
      'movement_type', p_movement_type,
      'quantity_delta', v_quantity_delta,
      'reference_number', v_reference_number
    ),
    false
  );

  RETURN v_movement_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_inventory_stock_movements(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  inventory_item_id UUID,
  item_code VARCHAR,
  item_name VARCHAR,
  unit_of_measure VARCHAR,
  movement_type VARCHAR,
  quantity_delta NUMERIC,
  quantity_before NUMERIC,
  quantity_after NUMERIC,
  status VARCHAR,
  reason TEXT,
  reference_number VARCHAR,
  submitted_by UUID,
  decided_by UUID,
  created_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ,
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
    movement.id,
    movement.tenant_id,
    movement.inventory_item_id,
    item.item_code,
    item.name,
    item.unit_of_measure,
    movement.movement_type,
    movement.quantity_delta,
    movement.quantity_before,
    movement.quantity_after,
    movement.status,
    movement.reason,
    movement.reference_number,
    movement.submitted_by,
    movement.decided_by,
    movement.created_at,
    movement.decided_at,
    workflow_request.status,
    workflow_request.current_step_name
  FROM public.inventory_stock_movements movement
  JOIN public.inventory_items item
    ON item.tenant_id = movement.tenant_id
    AND item.id = movement.inventory_item_id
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
      AND workflow.code = 'inventory_stock_movement_approval'
    WHERE request.tenant_id = movement.tenant_id
      AND request.entity_type = 'inventory_stock_movement'
      AND request.entity_id = movement.id
    ORDER BY request.submitted_at DESC, request.id DESC
    LIMIT 1
  ) workflow_request ON true
  WHERE movement.tenant_id = p_tenant_id
  ORDER BY movement.created_at DESC
  LIMIT 200;
END;
$$;

REVOKE ALL ON FUNCTION app_security.validate_inventory_stock_movement_workflow_link()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.apply_inventory_stock_movement_workflow_decision()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_inventory_stock_movement(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_inventory_stock_movements(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_inventory_stock_movement(UUID, UUID, TEXT, NUMERIC, TEXT, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_inventory_stock_movements(UUID) TO authenticated;
