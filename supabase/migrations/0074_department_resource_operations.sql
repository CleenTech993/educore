ALTER TABLE public.finance_budget_lines
  ADD COLUMN department_id UUID,
  ADD CONSTRAINT finance_budget_lines_department_fk
    FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE public.finance_budget_lines
  DROP CONSTRAINT finance_budget_lines_tenant_id_financial_year_id_account_id_key;

CREATE UNIQUE INDEX finance_budget_lines_global_account_year
  ON public.finance_budget_lines (tenant_id, financial_year_id, account_id)
  WHERE department_id IS NULL;
CREATE UNIQUE INDEX finance_budget_lines_department_account_year
  ON public.finance_budget_lines (tenant_id, department_id, financial_year_id, account_id)
  WHERE department_id IS NOT NULL;

ALTER TABLE public.purchase_requisitions
  ADD COLUMN budget_commitment_id UUID,
  ADD CONSTRAINT purchase_requisitions_budget_commitment_fk
    FOREIGN KEY (tenant_id, budget_commitment_id)
    REFERENCES public.finance_budget_commitments(tenant_id, id) ON DELETE RESTRICT;

CREATE TABLE public.department_budget_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  financial_year_id UUID NOT NULL,
  account_id UUID NOT NULL,
  proposed_amount_kes NUMERIC(14, 2) NOT NULL CHECK (proposed_amount_kes > 0),
  reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 5 AND 2000),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  decided_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  decision_notes TEXT,
  approved_budget_line_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, financial_year_id)
    REFERENCES public.financial_years(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, approved_budget_line_id)
    REFERENCES public.finance_budget_lines(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX department_budget_request_unresolved_unique
  ON public.department_budget_requests (tenant_id, department_id, financial_year_id, account_id)
  WHERE status IN ('pending', 'approved');

CREATE TABLE public.department_asset_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  request_type VARCHAR(16) NOT NULL
    CHECK (request_type IN ('transfer', 'maintenance', 'replenishment')),
  inventory_item_id UUID,
  item_reference VARCHAR(180) NOT NULL,
  details TEXT NOT NULL CHECK (length(btrim(details)) BETWEEN 5 AND 2000),
  quantity NUMERIC(12, 2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  priority VARCHAR(12) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'in_progress', 'completed', 'cancelled')),
  requested_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  decided_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  decision_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inventory_item_id)
    REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX department_asset_requests_queue
  ON public.department_asset_requests (tenant_id, department_id, status, created_at DESC);
CREATE INDEX department_budget_requests_review
  ON public.department_budget_requests (tenant_id, department_id, status, created_at DESC);

ALTER TABLE public.department_budget_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_asset_requests ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT ON public.department_budget_requests TO authenticated;
REVOKE UPDATE, DELETE ON public.department_budget_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.department_asset_requests TO authenticated;
REVOKE UPDATE, DELETE ON public.department_asset_requests FROM PUBLIC, anon, authenticated;

CREATE POLICY department_budget_requests_read
  ON public.department_budget_requests FOR SELECT
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.view_budget')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.submit_budget')
    OR app_security.has_department_access(tenant_id, department_id, 'finance.accounting.manage')
  );
CREATE POLICY department_budget_requests_submit
  ON public.department_budget_requests FOR INSERT
  WITH CHECK (
    requested_by = auth.uid()
    AND status = 'pending'
    AND decided_by IS NULL
    AND approved_budget_line_id IS NULL
    AND app_security.is_module_enabled(tenant_id, 'finance')
    AND app_security.has_department_access(tenant_id, department_id, 'departments.submit_budget')
  );

CREATE POLICY department_asset_requests_read
  ON public.department_asset_requests FOR SELECT
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.view_assets')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.request_asset_transfer')
    OR app_security.has_department_access(tenant_id, department_id, 'inventory.manage')
  );
CREATE POLICY department_asset_requests_submit
  ON public.department_asset_requests FOR INSERT
  WITH CHECK (
    requested_by = auth.uid()
    AND status = 'pending'
    AND decided_by IS NULL
    AND app_security.is_module_enabled(tenant_id, 'inventory')
    AND app_security.has_department_access(tenant_id, department_id, 'departments.request_asset_transfer')
  );

CREATE OR REPLACE FUNCTION app_security.set_department_resource_request_actor()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.requested_by := auth.uid();
  RETURN NEW;
END;
$$;

CREATE TRIGGER department_budget_request_set_actor
  BEFORE INSERT ON public.department_budget_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.set_department_resource_request_actor();
CREATE TRIGGER department_asset_request_set_actor
  BEFORE INSERT ON public.department_asset_requests
  FOR EACH ROW EXECUTE FUNCTION app_security.set_department_resource_request_actor();

CREATE OR REPLACE FUNCTION public.decide_department_budget_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_approve BOOLEAN,
  p_decision_notes TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.department_budget_requests%ROWTYPE;
  v_budget_line_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
     OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'Choose approve or reject for the department budget request.';
  END IF;

  SELECT request.*
  INTO v_request
  FROM public.department_budget_requests request
  WHERE request.tenant_id = p_tenant_id
    AND request.id = p_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Only a pending departmental budget request can be decided.';
  END IF;
  IF NOT p_approve AND length(btrim(COALESCE(p_decision_notes, ''))) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'Provide a reason of 3-2000 characters when rejecting a department budget request.';
  END IF;
  IF v_request.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'A budget request cannot be approved or rejected by its requester.';
  END IF;

  IF p_approve THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.financial_years year
      JOIN public.chart_of_accounts account
        ON account.tenant_id = year.tenant_id
      WHERE year.tenant_id = p_tenant_id
        AND year.id = v_request.financial_year_id
        AND year.status = 'open'
        AND account.id = v_request.account_id
        AND account.account_type IN ('asset', 'expense')
        AND account.is_active
    ) THEN
      RAISE EXCEPTION 'The requested budget must use an active asset/expense account and an open financial year.';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.finance_budget_lines budget
      WHERE budget.tenant_id = p_tenant_id
        AND budget.department_id = v_request.department_id
        AND budget.financial_year_id = v_request.financial_year_id
        AND budget.account_id = v_request.account_id
    ) THEN
      RAISE EXCEPTION 'A departmental allocation already exists for this account and financial year; use the budget revision workflow.';
    END IF;
    INSERT INTO public.finance_budget_lines (
      tenant_id, department_id, financial_year_id, account_id, allocated_amount_kes, created_by
    ) VALUES (
      p_tenant_id, v_request.department_id, v_request.financial_year_id,
      v_request.account_id, v_request.proposed_amount_kes, auth.uid()
    )
    RETURNING id INTO v_budget_line_id;
  END IF;

  UPDATE public.department_budget_requests
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      decided_by = auth.uid(),
      decision_notes = NULLIF(btrim(COALESCE(p_decision_notes, '')), ''),
      approved_budget_line_id = v_budget_line_id,
      decided_at = now()
  WHERE tenant_id = p_tenant_id
    AND id = p_request_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'department.budget.request.decide', 'finance',
    'department_budget_request', p_request_id,
    jsonb_build_object(
      'status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      'budget_line_id', v_budget_line_id,
      'decision_notes', NULLIF(btrim(COALESCE(p_decision_notes, '')), '')
    ), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_department_asset_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_status VARCHAR,
  p_decision_notes TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.department_asset_requests%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('approved', 'rejected', 'in_progress', 'completed', 'cancelled') THEN
    RAISE EXCEPTION 'Choose a supported asset request decision.';
  END IF;
  IF length(btrim(COALESCE(p_decision_notes, ''))) > 2000
     OR (p_status = 'rejected' AND length(btrim(COALESCE(p_decision_notes, ''))) NOT BETWEEN 3 AND 2000) THEN
    RAISE EXCEPTION 'Provide a rejection reason between 3 and 2,000 characters.';
  END IF;
  SELECT request.*
  INTO v_request
  FROM public.department_asset_requests request
  WHERE request.tenant_id = p_tenant_id
    AND request.id = p_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status IN ('completed', 'cancelled', 'rejected') THEN
    RAISE EXCEPTION 'The asset request is unavailable or already closed.';
  END IF;
  IF (p_status IN ('approved', 'rejected') AND v_request.status <> 'pending')
    OR (p_status = 'in_progress' AND v_request.status NOT IN ('approved', 'in_progress'))
    OR (p_status = 'completed' AND v_request.status NOT IN ('approved', 'in_progress'))
    OR (p_status = 'cancelled' AND v_request.status NOT IN ('pending', 'approved', 'in_progress')) THEN
    RAISE EXCEPTION 'The asset request cannot move from % to %.', v_request.status, p_status;
  END IF;
  IF v_request.requested_by = auth.uid() AND p_status IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'An asset request cannot be approved or rejected by its requester.';
  END IF;

  UPDATE public.department_asset_requests
  SET status = p_status,
      decided_by = CASE WHEN p_status IN ('approved', 'rejected') THEN auth.uid() ELSE decided_by END,
      decision_notes = COALESCE(NULLIF(btrim(COALESCE(p_decision_notes, '')), ''), decision_notes),
      decided_at = CASE WHEN p_status IN ('approved', 'rejected') THEN now() ELSE decided_at END,
      updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND id = p_request_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'department.asset.request.update', 'inventory',
    'department_asset_request', p_request_id,
    jsonb_build_object('status', p_status, 'decision_notes', NULLIF(btrim(COALESCE(p_decision_notes, '')), '')), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_department_resource_workspace(
  p_tenant_id UUID,
  p_department_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_budget BOOLEAN;
  v_can_procurement BOOLEAN;
  v_can_assets BOOLEAN;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.has_department_scope(p_tenant_id, p_department_id) THEN
    RAISE EXCEPTION 'Authorized department workspace access is required.';
  END IF;
  v_can_budget :=
    app_security.has_department_access(p_tenant_id, p_department_id, 'departments.view_budget')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'departments.submit_budget')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'departments.submit_requisitions')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'finance.accounting.manage');
  v_can_procurement :=
    app_security.has_department_access(p_tenant_id, p_department_id, 'departments.submit_requisitions')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'departments.approve_requisitions')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'inventory.manage');
  v_can_assets :=
    app_security.has_department_access(p_tenant_id, p_department_id, 'departments.view_assets')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'departments.request_asset_transfer')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'inventory.manage');
  IF NOT v_can_budget AND NOT v_can_procurement AND NOT v_can_assets THEN
    RAISE EXCEPTION 'Department resource management permissions are required.';
  END IF;

  RETURN jsonb_build_object(
    'budget_allocations',
    CASE WHEN v_can_budget AND app_security.is_module_enabled(p_tenant_id, 'finance') THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', budget.id, 'financial_year_id', budget.financial_year_id,
        'financial_year_name', year.year_name, 'account_id', account.id,
        'account_code', account.account_code, 'account_name', account.account_name,
        'allocated_amount_kes', budget.allocated_amount_kes
      ) ORDER BY year.starts_on DESC, account.account_code)
      FROM public.finance_budget_lines budget
      JOIN public.financial_years year
        ON year.tenant_id = budget.tenant_id AND year.id = budget.financial_year_id
      JOIN public.chart_of_accounts account
        ON account.tenant_id = budget.tenant_id AND account.id = budget.account_id
      WHERE budget.tenant_id = p_tenant_id AND budget.department_id = p_department_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'budget_requests',
    CASE WHEN v_can_budget AND app_security.is_module_enabled(p_tenant_id, 'finance') THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', request.id, 'financial_year_id', request.financial_year_id,
        'financial_year_name', year.year_name, 'account_name', account.account_name,
        'proposed_amount_kes', request.proposed_amount_kes, 'reason', request.reason,
        'status', request.status, 'decision_notes', request.decision_notes,
        'created_at', request.created_at
      ) ORDER BY request.created_at DESC)
      FROM public.department_budget_requests request
      JOIN public.financial_years year
        ON year.tenant_id = request.tenant_id AND year.id = request.financial_year_id
      JOIN public.chart_of_accounts account
        ON account.tenant_id = request.tenant_id AND account.id = request.account_id
      WHERE request.tenant_id = p_tenant_id AND request.department_id = p_department_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'open_financial_years',
    CASE WHEN v_can_budget AND app_security.is_module_enabled(p_tenant_id, 'finance') THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', year.id, 'year_name', year.year_name) ORDER BY year.starts_on DESC)
      FROM public.financial_years year
      WHERE year.tenant_id = p_tenant_id AND year.status = 'open'
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'budget_accounts',
    CASE WHEN v_can_budget AND app_security.is_module_enabled(p_tenant_id, 'finance') THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', account.id, 'account_code', account.account_code, 'account_name', account.account_name) ORDER BY account.account_code)
      FROM public.chart_of_accounts account
      WHERE account.tenant_id = p_tenant_id
        AND account.account_type IN ('asset', 'expense')
        AND account.is_active
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'procurement_plan_lines',
    CASE WHEN v_can_procurement AND app_security.is_module_enabled(p_tenant_id, 'inventory') THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', line.id, 'plan_name', plan.plan_name, 'category_name', category.name,
        'description', line.description, 'quantity', line.quantity,
        'estimated_unit_cost_kes', line.estimated_unit_cost_kes,
        'planned_delivery_date', line.planned_delivery_date, 'progress_status', line.progress_status,
        'budget_line_id', line.budget_line_id
      ) ORDER BY line.planned_delivery_date)
      FROM public.procurement_plan_lines line
      JOIN public.procurement_plans plan ON plan.tenant_id = line.tenant_id AND plan.id = line.plan_id
      JOIN public.procurement_categories category ON category.tenant_id = line.tenant_id AND category.id = line.category_id
      WHERE line.tenant_id = p_tenant_id AND line.department_id = p_department_id
        AND plan.status IN ('approved', 'active')
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'requisitions',
    CASE WHEN v_can_procurement AND app_security.is_module_enabled(p_tenant_id, 'inventory') THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', req.id, 'requisition_number', req.requisition_number, 'budget_line_id', req.budget_line_id,
        'required_delivery_date', req.required_delivery_date, 'justification', req.justification,
        'estimated_total_kes', req.estimated_total_kes, 'status', req.status, 'created_at', req.created_at,
        'approval_status', approval.status, 'current_step_name', approval.current_step_name,
        'lines', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'description', item.description, 'specification', item.specification,
            'quantity', item.quantity, 'estimated_unit_cost_kes', item.estimated_unit_cost_kes,
            'justification', item.justification
          ) ORDER BY item.created_at)
          FROM public.purchase_requisition_lines item
          WHERE item.tenant_id = req.tenant_id AND item.requisition_id = req.id
        ), '[]'::JSONB)
      ) ORDER BY req.created_at DESC)
      FROM public.purchase_requisitions req
      LEFT JOIN LATERAL (
        SELECT request.status::TEXT AS status,
          (SELECT step.value->>'step_name'
           FROM jsonb_array_elements(request.step_snapshot) AS step(value)
           WHERE (step.value->>'step_order')::INTEGER = request.current_step_order) AS current_step_name
        FROM public.institution_workflow_requests request
        JOIN public.institution_workflow_definitions workflow
          ON workflow.tenant_id = request.tenant_id
         AND workflow.id = request.workflow_id
         AND workflow.code = 'purchase_requisition'
        WHERE request.tenant_id = req.tenant_id
          AND request.entity_type = 'purchase_requisition'
          AND request.entity_id = req.id
        ORDER BY request.submitted_at DESC
        LIMIT 1
      ) approval ON true
      WHERE req.tenant_id = p_tenant_id AND req.department_id = p_department_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'department_assets',
    CASE WHEN v_can_assets AND app_security.is_module_enabled(p_tenant_id, 'inventory') THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', item.id, 'item_code', item.item_code, 'name', item.name,
        'category', item.category, 'quantity_on_hand', item.quantity_on_hand,
        'is_fixed_asset', item.is_fixed_asset
      ) ORDER BY item.name)
      FROM public.inventory_items item
      JOIN public.facilities facility
        ON facility.tenant_id = item.tenant_id AND facility.id = item.facility_id
      WHERE item.tenant_id = p_tenant_id AND facility.department_id = p_department_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'asset_requests',
    CASE WHEN v_can_assets THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', request.id, 'request_type', request.request_type,
        'inventory_item_id', request.inventory_item_id, 'item_reference', request.item_reference,
        'details', request.details, 'quantity', request.quantity, 'priority', request.priority,
        'status', request.status, 'decision_notes', request.decision_notes, 'created_at', request.created_at
      ) ORDER BY request.created_at DESC)
      FROM public.department_asset_requests request
      WHERE request.tenant_id = p_tenant_id AND request.department_id = p_department_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_purchase_requisition(
  p_tenant_id UUID, p_department_id UUID, p_budget_line_id UUID,
  p_plan_line_id UUID, p_required_delivery_date DATE, p_justification TEXT, p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_requisition_id UUID;
  v_requisition_number TEXT;
  v_total NUMERIC(14,2) := 0;
  v_line JSONB;
  v_items JSONB := '[]'::JSONB;
  v_central_permission BOOLEAN;
  v_budget public.finance_budget_lines%ROWTYPE;
  v_year public.financial_years%ROWTYPE;
  v_actual_kes NUMERIC(14,2) := 0;
  v_committed_kes NUMERIC(14,2) := 0;
  v_commitment_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory') THEN
    RAISE EXCEPTION 'Active institution inventory access is required.';
  END IF;
  v_central_permission := app_security.has_permission(p_tenant_id, 'inventory.manage');
  IF NOT v_central_permission
     AND NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.submit_requisitions') THEN
    RAISE EXCEPTION 'Department requisition submission permission is required.';
  END IF;
  IF length(trim(p_justification)) NOT BETWEEN 3 AND 2000 OR p_required_delivery_date IS NULL
    OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Enter a justification, delivery date, and at least one requisition line.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.departments
    WHERE tenant_id = p_tenant_id AND id = p_department_id AND is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active institution department.';
  END IF;

  IF p_budget_line_id IS NOT NULL THEN
    SELECT budget.* INTO v_budget
    FROM public.finance_budget_lines budget
    WHERE budget.tenant_id = p_tenant_id
      AND budget.id = p_budget_line_id
      AND (budget.department_id IS NULL OR budget.department_id = p_department_id)
      AND (v_central_permission OR budget.department_id = p_department_id)
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Choose an authorized budget allocation for this department.';
    END IF;
  ELSIF NOT v_central_permission THEN
    RAISE EXCEPTION 'A departmental budget allocation is required before submitting this requisition.';
  END IF;

  IF p_plan_line_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.procurement_plan_lines line
    JOIN public.procurement_plans plan
      ON plan.tenant_id = line.tenant_id AND plan.id = line.plan_id
    WHERE line.tenant_id = p_tenant_id
      AND line.id = p_plan_line_id
      AND line.department_id = p_department_id
      AND plan.status IN ('approved', 'active')
      AND (p_budget_line_id IS NULL OR line.budget_line_id IS NULL OR line.budget_line_id = p_budget_line_id)
  ) THEN
    RAISE EXCEPTION 'A requisition can only link to an approved plan line and matching budget for its selected department.';
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    IF length(trim(COALESCE(v_line->>'description', ''))) NOT BETWEEN 3 AND 500
      OR COALESCE((v_line->>'quantity')::NUMERIC, 0) <= 0
      OR COALESCE((v_line->>'estimated_unit_cost_kes')::NUMERIC, -1) < 0 THEN
      RAISE EXCEPTION 'Each requisition line requires a description, positive quantity, and non-negative unit estimate.';
    END IF;
    v_total := v_total + ((v_line->>'quantity')::NUMERIC * (v_line->>'estimated_unit_cost_kes')::NUMERIC);
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'description', trim(v_line->>'description'),
      'specification', NULLIF(trim(v_line->>'specification'), ''),
      'quantity', (v_line->>'quantity')::NUMERIC,
      'estimated_unit_cost_kes', (v_line->>'estimated_unit_cost_kes')::NUMERIC,
      'justification', trim(COALESCE(v_line->>'justification', p_justification))
    ));
  END LOOP;

  IF p_budget_line_id IS NOT NULL THEN
    SELECT year.* INTO v_year
    FROM public.financial_years year
    WHERE year.tenant_id = p_tenant_id AND year.id = v_budget.financial_year_id;
    IF NOT FOUND OR v_year.status <> 'open' THEN
      RAISE EXCEPTION 'The selected departmental budget financial year is not open.';
    END IF;
    SELECT COALESCE(sum(journal_line.debit_kes - journal_line.credit_kes), 0)
    INTO v_actual_kes
    FROM public.journal_lines journal_line
    JOIN public.journal_entries entry
      ON entry.tenant_id = journal_line.tenant_id AND entry.id = journal_line.journal_entry_id
    WHERE journal_line.tenant_id = p_tenant_id
      AND journal_line.account_id = v_budget.account_id
      AND entry.is_posted
      AND entry.entry_date BETWEEN v_year.starts_on AND v_year.ends_on
      AND (v_budget.department_id IS NULL OR journal_line.department_id = v_budget.department_id);
    SELECT COALESCE(sum(commitment.amount_kes), 0)
    INTO v_committed_kes
    FROM public.finance_budget_commitments commitment
    WHERE commitment.tenant_id = p_tenant_id
      AND commitment.budget_line_id = p_budget_line_id
      AND commitment.status IN ('pending', 'approved');
    IF v_total + v_actual_kes + v_committed_kes > v_budget.allocated_amount_kes THEN
      RAISE EXCEPTION 'The requisition exceeds the remaining budget allocation (KES %).',
        v_budget.allocated_amount_kes - v_actual_kes - v_committed_kes;
    END IF;
  END IF;

  v_requisition_number := app_security.next_procurement_number(p_tenant_id, 'requisition');
  INSERT INTO public.purchase_requisitions (
    tenant_id, requisition_number, department_id, requested_by, items_json,
    estimated_total_kes, budget_line_id, plan_line_id, required_delivery_date, justification
  ) VALUES (
    p_tenant_id, v_requisition_number, p_department_id, auth.uid(), v_items,
    v_total, p_budget_line_id, p_plan_line_id, p_required_delivery_date, trim(p_justification)
  ) RETURNING id INTO v_requisition_id;
  FOR v_line IN SELECT value FROM jsonb_array_elements(v_items)
  LOOP
    INSERT INTO public.purchase_requisition_lines (
      tenant_id, requisition_id, description, specification, quantity,
      estimated_unit_cost_kes, justification
    ) VALUES (
      p_tenant_id, v_requisition_id, v_line->>'description', v_line->>'specification',
      (v_line->>'quantity')::NUMERIC, (v_line->>'estimated_unit_cost_kes')::NUMERIC,
      v_line->>'justification'
    );
  END LOOP;

  IF p_budget_line_id IS NOT NULL THEN
    INSERT INTO public.finance_budget_commitments (
      tenant_id, budget_line_id, description, amount_kes, status, requested_by
    ) VALUES (
      p_tenant_id, p_budget_line_id, 'Purchase requisition ' || v_requisition_number,
      v_total, 'pending', auth.uid()
    ) RETURNING id INTO v_commitment_id;
    UPDATE public.purchase_requisitions
    SET budget_commitment_id = v_commitment_id
    WHERE tenant_id = p_tenant_id AND id = v_requisition_id;
  END IF;
  IF p_plan_line_id IS NOT NULL THEN
    UPDATE public.procurement_plan_lines
    SET progress_status = 'requisitioned'
    WHERE tenant_id = p_tenant_id AND id = p_plan_line_id;
  END IF;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'procurement.requisition.create', 'inventory',
    'purchase_requisition', v_requisition_id,
    jsonb_build_object(
      'requisition_number', v_requisition_number, 'department_id', p_department_id,
      'estimated_total_kes', v_total, 'budget_line_id', p_budget_line_id
    )
  );
  RETURN v_requisition_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_department_purchase_requisition(
  p_tenant_id UUID,
  p_department_id UUID,
  p_requisition_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_requisition public.purchase_requisitions%ROWTYPE;
  v_request_id UUID;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory') THEN
    RAISE EXCEPTION 'Active authenticated institution access to procurement is required.';
  END IF;
  IF NOT app_security.has_permission(p_tenant_id, 'inventory.manage')
     AND NOT app_security.has_department_access(
       p_tenant_id, p_department_id, 'departments.submit_requisitions'
     ) THEN
    RAISE EXCEPTION 'Department requisition submission permission is required.';
  END IF;

  SELECT requisition.*
  INTO v_requisition
  FROM public.purchase_requisitions requisition
  WHERE requisition.tenant_id = p_tenant_id
    AND requisition.department_id = p_department_id
    AND requisition.id = p_requisition_id
    AND requisition.requested_by = v_actor
    AND requisition.status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only the requester can submit their pending departmental requisition.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'purchase_requisition'
    AND workflow.is_active
    AND workflow.request_permission_code = 'inventory.manage';
  IF NOT FOUND OR jsonb_array_length(v_workflow.steps) = 0 THEN
    RAISE EXCEPTION 'Configure an active institutional purchase requisition approval workflow before submission.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = p_tenant_id
      AND request.entity_type = 'purchase_requisition'
      AND request.entity_id = p_requisition_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This purchase requisition already has an approval request in progress.';
  END IF;

  INSERT INTO public.institution_workflow_requests (
    tenant_id, workflow_id, workflow_version, title, description,
    entity_type, entity_id, step_snapshot, current_step_order, submitted_by
  ) VALUES (
    p_tenant_id, v_workflow.id, v_workflow.version,
    'Purchase requisition ' || v_requisition.requisition_number,
    'Department ' || p_department_id::TEXT || ' requested KES '
      || v_requisition.estimated_total_kes::TEXT || '. ' || v_requisition.justification,
    'purchase_requisition', p_requisition_id, v_workflow.steps, 1, v_actor
  )
  RETURNING id INTO v_request_id;

  SELECT role.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role
    ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.user_id = v_actor
    AND membership.status = 'active'
  LIMIT 1;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, COALESCE(v_actor_role, 'department_requester'),
    'workflow.request_submitted', 'institutions', 'institution_workflow_request',
    v_request_id,
    jsonb_build_object(
      'workflow_id', v_workflow.id,
      'entity_type', 'purchase_requisition',
      'entity_id', p_requisition_id,
      'department_id', p_department_id
    ), false
  );
  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_department_budget_requests_for_approval(p_tenant_id UUID)
RETURNS TABLE (
  request_id UUID,
  department_id UUID,
  department_name VARCHAR,
  financial_year_name VARCHAR,
  account_code VARCHAR,
  account_name VARCHAR,
  proposed_amount_kes NUMERIC,
  reason TEXT,
  status VARCHAR,
  requested_by UUID,
  requester_name VARCHAR,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
     OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  RETURN QUERY
  SELECT request.id, request.department_id, department.name,
    year.year_name, account.account_code, account.account_name,
    request.proposed_amount_kes, request.reason, request.status,
    request.requested_by, profile.full_name, request.created_at
  FROM public.department_budget_requests request
  JOIN public.departments department
    ON department.tenant_id = request.tenant_id AND department.id = request.department_id
  JOIN public.financial_years year
    ON year.tenant_id = request.tenant_id AND year.id = request.financial_year_id
  JOIN public.chart_of_accounts account
    ON account.tenant_id = request.tenant_id AND account.id = request.account_id
  LEFT JOIN public.user_profiles profile ON profile.id = request.requested_by
  WHERE request.tenant_id = p_tenant_id
    AND request.status = 'pending'
  ORDER BY request.created_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_department_asset_requests_for_approval(p_tenant_id UUID)
RETURNS TABLE (
  request_id UUID,
  department_name VARCHAR,
  request_type VARCHAR,
  item_reference VARCHAR,
  details TEXT,
  quantity NUMERIC,
  priority VARCHAR,
  status VARCHAR,
  requested_by UUID,
  requester_name VARCHAR,
  decision_notes TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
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
  SELECT request.id, department.name, request.request_type, request.item_reference,
    request.details, request.quantity, request.priority, request.status,
    request.requested_by, profile.full_name, request.decision_notes, request.created_at
  FROM public.department_asset_requests request
  JOIN public.departments department
    ON department.tenant_id = request.tenant_id AND department.id = request.department_id
  LEFT JOIN public.user_profiles profile ON profile.id = request.requested_by
  WHERE request.tenant_id = p_tenant_id
    AND request.status NOT IN ('completed', 'rejected', 'cancelled')
  ORDER BY CASE request.priority
    WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END,
    request.created_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_finance_budget_revision(
  p_tenant_id UUID,
  p_revision_id UUID,
  p_approve BOOLEAN,
  p_decision_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_revision public.finance_budget_revisions%ROWTYPE;
  v_budget public.finance_budget_lines%ROWTYPE;
  v_year public.financial_years%ROWTYPE;
  v_actual_kes NUMERIC(14, 2);
  v_committed_kes NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_approve IS NULL OR length(trim(coalesce(p_decision_notes, ''))) > 500
    OR (NOT p_approve AND length(trim(coalesce(p_decision_notes, ''))) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'Provide a valid budget revision decision and a reason when rejecting.';
  END IF;

  SELECT budget.* INTO v_budget
  FROM public.finance_budget_lines budget
  JOIN public.finance_budget_revisions revision
    ON revision.tenant_id = budget.tenant_id AND revision.budget_line_id = budget.id
  WHERE budget.tenant_id = p_tenant_id AND revision.id = p_revision_id
  FOR UPDATE OF budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget revision not found.'; END IF;
  SELECT revision.* INTO v_revision
  FROM public.finance_budget_revisions revision
  WHERE revision.tenant_id = p_tenant_id AND revision.id = p_revision_id
  FOR UPDATE;
  IF v_revision.status <> 'pending' THEN RAISE EXCEPTION 'Budget revision has already been decided.'; END IF;
  IF v_revision.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'A budget revision requester cannot approve or reject their own request.';
  END IF;
  SELECT year.* INTO v_year
  FROM public.financial_years year
  WHERE year.tenant_id = p_tenant_id AND year.id = v_budget.financial_year_id;
  IF NOT FOUND OR v_year.status <> 'open' THEN
    RAISE EXCEPTION 'The budget financial year is not open.';
  END IF;

  IF p_approve THEN
    SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
    INTO v_actual_kes
    FROM public.journal_lines line
    JOIN public.journal_entries entry
      ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
    WHERE line.tenant_id = p_tenant_id
      AND line.account_id = v_budget.account_id
      AND entry.is_posted
      AND entry.entry_date BETWEEN v_year.starts_on AND v_year.ends_on
      AND (v_budget.department_id IS NULL OR line.department_id = v_budget.department_id);

    SELECT COALESCE(sum(commitment.amount_kes), 0)
    INTO v_committed_kes
    FROM public.finance_budget_commitments commitment
    WHERE commitment.tenant_id = p_tenant_id
      AND commitment.budget_line_id = v_budget.id
      AND commitment.status = 'approved';

    IF v_revision.proposed_amount_kes < v_actual_kes + v_committed_kes THEN
      RAISE EXCEPTION 'The revised budget cannot be below actual expenditure plus approved commitments (KES %).',
        v_actual_kes + v_committed_kes;
    END IF;
    UPDATE public.finance_budget_lines
    SET allocated_amount_kes = v_revision.proposed_amount_kes
    WHERE tenant_id = p_tenant_id AND id = v_budget.id;
  END IF;

  UPDATE public.finance_budget_revisions
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      decided_by = auth.uid(),
      decision_notes = NULLIF(trim(coalesce(p_decision_notes, '')), ''),
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_revision_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(),
    CASE WHEN p_approve THEN 'finance.budget.revision.approve' ELSE 'finance.budget.revision.reject' END,
    'finance', 'finance_budget_revision', p_revision_id,
    jsonb_build_object(
      'previous_amount_kes', v_revision.previous_amount_kes,
      'proposed_amount_kes', v_revision.proposed_amount_kes,
      'decision_notes', NULLIF(trim(coalesce(p_decision_notes, '')), '')
    ), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION app_security.sync_requisition_budget_commitment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.budget_commitment_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'approved' THEN
      UPDATE public.finance_budget_commitments
      SET status = 'approved', decided_by = COALESCE(NEW.approved_by, auth.uid()), decided_at = now()
      WHERE tenant_id = NEW.tenant_id AND id = NEW.budget_commitment_id AND status = 'pending';
    ELSIF NEW.status = 'rejected' THEN
      UPDATE public.finance_budget_commitments
      SET status = 'rejected', decided_by = COALESCE(NEW.approved_by, auth.uid()), decided_at = now(),
          decision_notes = 'Purchase requisition rejected.'
      WHERE tenant_id = NEW.tenant_id AND id = NEW.budget_commitment_id AND status = 'pending';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER purchase_requisition_sync_budget_commitment
  AFTER UPDATE OF status ON public.purchase_requisitions
  FOR EACH ROW EXECUTE FUNCTION app_security.sync_requisition_budget_commitment();

CREATE OR REPLACE FUNCTION public.decide_finance_budget_commitment(
  p_tenant_id UUID,
  p_commitment_id UUID,
  p_approve BOOLEAN,
  p_decision_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_commitment public.finance_budget_commitments%ROWTYPE;
  v_budget public.finance_budget_lines%ROWTYPE;
  v_year public.financial_years%ROWTYPE;
  v_actual_kes NUMERIC(14, 2);
  v_other_commitments_kes NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_approve IS NULL OR length(trim(coalesce(p_decision_notes, ''))) > 500
    OR (NOT p_approve AND length(trim(coalesce(p_decision_notes, ''))) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'Provide a valid commitment decision and a reason when rejecting.';
  END IF;

  SELECT budget.* INTO v_budget
  FROM public.finance_budget_lines budget
  JOIN public.finance_budget_commitments commitment
    ON commitment.tenant_id = budget.tenant_id AND commitment.budget_line_id = budget.id
  WHERE budget.tenant_id = p_tenant_id AND commitment.id = p_commitment_id
  FOR UPDATE OF budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget commitment not found.'; END IF;
  SELECT commitment.* INTO v_commitment
  FROM public.finance_budget_commitments commitment
  WHERE commitment.tenant_id = p_tenant_id AND commitment.id = p_commitment_id
  FOR UPDATE;
  IF v_commitment.status <> 'pending' THEN RAISE EXCEPTION 'Budget commitment has already been decided.'; END IF;
  IF v_commitment.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'A commitment requester cannot approve or reject their own request.';
  END IF;

  SELECT year.* INTO v_year
  FROM public.financial_years year
  WHERE year.tenant_id = p_tenant_id AND year.id = v_budget.financial_year_id;
  IF NOT FOUND OR v_year.status <> 'open' THEN
    RAISE EXCEPTION 'The budget financial year is not open.';
  END IF;

  IF p_approve THEN
    SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
    INTO v_actual_kes
    FROM public.journal_lines line
    JOIN public.journal_entries entry
      ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
    WHERE line.tenant_id = p_tenant_id
      AND line.account_id = v_budget.account_id
      AND entry.is_posted
      AND entry.entry_date BETWEEN v_year.starts_on AND v_year.ends_on
      AND (v_budget.department_id IS NULL OR line.department_id = v_budget.department_id);

    SELECT COALESCE(sum(commitment.amount_kes), 0)
    INTO v_other_commitments_kes
    FROM public.finance_budget_commitments commitment
    WHERE commitment.tenant_id = p_tenant_id
      AND commitment.budget_line_id = v_budget.id
      AND commitment.id <> v_commitment.id
      AND commitment.status IN ('pending', 'approved');

    IF v_actual_kes + v_other_commitments_kes + v_commitment.amount_kes
      > v_budget.allocated_amount_kes THEN
      RAISE EXCEPTION 'Commitment exceeds the remaining budget of KES %.',
        v_budget.allocated_amount_kes - v_actual_kes - v_other_commitments_kes;
    END IF;
  END IF;

  UPDATE public.finance_budget_commitments
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      decided_by = auth.uid(),
      decision_notes = NULLIF(trim(coalesce(p_decision_notes, '')), ''),
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_commitment_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(),
    CASE WHEN p_approve THEN 'finance.budget.commitment.approve' ELSE 'finance.budget.commitment.reject' END,
    'finance', 'finance_budget_commitment', p_commitment_id,
    jsonb_build_object(
      'amount_kes', v_commitment.amount_kes,
      'decision_notes', NULLIF(trim(coalesce(p_decision_notes, '')), '')
    ), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fulfill_finance_budget_commitment(
  p_tenant_id UUID,
  p_commitment_id UUID,
  p_period_id UUID,
  p_entry_date DATE,
  p_credit_account_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_commitment public.finance_budget_commitments%ROWTYPE;
  v_budget public.finance_budget_lines%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_year public.financial_years%ROWTYPE;
  v_credit_type TEXT;
  v_actual_kes NUMERIC(14, 2);
  v_other_commitments_kes NUMERIC(14, 2);
  v_journal JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  SELECT budget.* INTO v_budget
  FROM public.finance_budget_lines budget
  JOIN public.finance_budget_commitments commitment
    ON commitment.tenant_id = budget.tenant_id AND commitment.budget_line_id = budget.id
  WHERE budget.tenant_id = p_tenant_id AND commitment.id = p_commitment_id
  FOR UPDATE OF budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget commitment not found.'; END IF;
  SELECT commitment.* INTO v_commitment
  FROM public.finance_budget_commitments commitment
  WHERE commitment.tenant_id = p_tenant_id AND commitment.id = p_commitment_id
  FOR UPDATE;
  IF v_commitment.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved commitments can be fulfilled.';
  END IF;
  IF p_entry_date IS NULL THEN RAISE EXCEPTION 'Enter the journal date.'; END IF;
  SELECT year.* INTO v_year
  FROM public.financial_years year
  WHERE year.tenant_id = p_tenant_id AND year.id = v_budget.financial_year_id;
  IF NOT FOUND OR v_year.status <> 'open' THEN
    RAISE EXCEPTION 'The budget financial year is not open.';
  END IF;
  SELECT period.* INTO v_period
  FROM public.accounting_periods period
  WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
  IF NOT FOUND OR v_period.financial_year_id <> v_budget.financial_year_id THEN
    RAISE EXCEPTION 'Choose an accounting period in the budget financial year.';
  END IF;
  SELECT account.account_type INTO v_credit_type
  FROM public.chart_of_accounts account
  WHERE account.tenant_id = p_tenant_id
    AND account.id = p_credit_account_id
    AND account.is_active
    AND account.account_type IN ('asset', 'liability');
  IF v_credit_type IS NULL OR p_credit_account_id = v_budget.account_id THEN
    RAISE EXCEPTION 'Choose an active asset or liability credit account different from the budget account.';
  END IF;

  SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
  INTO v_actual_kes
  FROM public.journal_lines line
  JOIN public.journal_entries entry
    ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
  WHERE line.tenant_id = p_tenant_id
    AND line.account_id = v_budget.account_id
    AND entry.is_posted
    AND entry.entry_date BETWEEN v_year.starts_on AND v_year.ends_on
    AND (v_budget.department_id IS NULL OR line.department_id = v_budget.department_id);

  SELECT COALESCE(sum(commitment.amount_kes), 0)
  INTO v_other_commitments_kes
  FROM public.finance_budget_commitments commitment
  WHERE commitment.tenant_id = p_tenant_id
    AND commitment.budget_line_id = v_budget.id
    AND commitment.id <> v_commitment.id
    AND commitment.status IN ('pending', 'approved');

  IF v_actual_kes + v_other_commitments_kes + v_commitment.amount_kes
    > v_budget.allocated_amount_kes THEN
    RAISE EXCEPTION 'Commitment fulfillment exceeds the remaining budget of KES %.',
      v_budget.allocated_amount_kes - v_actual_kes - v_other_commitments_kes;
  END IF;

  v_journal := public.post_journal_voucher(
    p_tenant_id,
    p_period_id,
    p_entry_date,
    'Budget commitment fulfillment: ' || v_commitment.description,
    jsonb_build_array(
      jsonb_build_object(
        'account_id', v_budget.account_id,
        'department_id', v_budget.department_id,
        'debit_kes', v_commitment.amount_kes,
        'credit_kes', 0,
        'memo', v_commitment.description
      ),
      jsonb_build_object(
        'account_id', p_credit_account_id,
        'department_id', NULL,
        'debit_kes', 0,
        'credit_kes', v_commitment.amount_kes,
        'memo', 'Fulfillment of budget commitment'
      )
    )
  );

  UPDATE public.finance_budget_commitments
  SET status = 'spent',
      fulfillment_journal_entry_id = (v_journal->>'id')::UUID,
      fulfilled_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_commitment_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.budget.commitment.fulfill', 'finance',
    'finance_budget_commitment', p_commitment_id,
    jsonb_build_object(
      'journal_entry_id', v_journal->>'id',
      'department_id', v_budget.department_id,
      'amount_kes', v_commitment.amount_kes
    ), true
  );
  RETURN v_journal;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_finance_budget_workspace(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;

  RETURN jsonb_build_object(
    'financial_years', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', year.id, 'name', year.year_name,
        'starts_on', year.starts_on, 'ends_on', year.ends_on, 'status', year.status
      ) ORDER BY year.starts_on DESC)
      FROM public.financial_years year
      WHERE year.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'budget_lines', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', budget.id, 'department_id', budget.department_id,
        'department_name', department.name, 'financial_year_id', budget.financial_year_id,
        'financial_year_name', year.year_name,
        'account_id', budget.account_id, 'account_code', account.account_code,
        'account_name', account.account_name, 'account_type', account.account_type,
        'allocated_amount_kes', budget.allocated_amount_kes,
        'actual_kes', COALESCE((
          SELECT sum(line.debit_kes - line.credit_kes)
          FROM public.journal_lines line
          JOIN public.journal_entries entry
            ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
          WHERE line.tenant_id = p_tenant_id
            AND line.account_id = budget.account_id
            AND entry.is_posted
            AND entry.entry_date BETWEEN year.starts_on AND year.ends_on
            AND (budget.department_id IS NULL OR line.department_id = budget.department_id)
        ), 0),
        'committed_kes', COALESCE((
          SELECT sum(commitment.amount_kes)
          FROM public.finance_budget_commitments commitment
          WHERE commitment.tenant_id = p_tenant_id
            AND commitment.budget_line_id = budget.id
            AND commitment.status IN ('pending', 'approved')
        ), 0),
        'available_kes', budget.allocated_amount_kes
          - COALESCE((
            SELECT sum(line.debit_kes - line.credit_kes)
            FROM public.journal_lines line
            JOIN public.journal_entries entry
              ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
            WHERE line.tenant_id = p_tenant_id
              AND line.account_id = budget.account_id
              AND entry.is_posted
              AND entry.entry_date BETWEEN year.starts_on AND year.ends_on
              AND (budget.department_id IS NULL OR line.department_id = budget.department_id)
          ), 0)
          - COALESCE((
            SELECT sum(commitment.amount_kes)
            FROM public.finance_budget_commitments commitment
            WHERE commitment.tenant_id = p_tenant_id
              AND commitment.budget_line_id = budget.id
              AND commitment.status IN ('pending', 'approved')
          ), 0)
      ) ORDER BY year.starts_on DESC, department.name NULLS FIRST, account.account_code)
      FROM public.finance_budget_lines budget
      JOIN public.financial_years year
        ON year.tenant_id = budget.tenant_id AND year.id = budget.financial_year_id
      JOIN public.chart_of_accounts account
        ON account.tenant_id = budget.tenant_id AND account.id = budget.account_id
      LEFT JOIN public.departments department
        ON department.tenant_id = budget.tenant_id AND department.id = budget.department_id
      WHERE budget.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'revisions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', revision.id, 'budget_line_id', revision.budget_line_id,
        'financial_year_id', budget.financial_year_id, 'account_name', account.account_name,
        'department_name', department.name,
        'previous_amount_kes', revision.previous_amount_kes,
        'proposed_amount_kes', revision.proposed_amount_kes,
        'reason', revision.reason, 'status', revision.status,
        'requested_by', revision.requested_by, 'decided_by', revision.decided_by,
        'decision_notes', revision.decision_notes, 'created_at', revision.created_at
      ) ORDER BY revision.created_at DESC)
      FROM public.finance_budget_revisions revision
      JOIN public.finance_budget_lines budget
        ON budget.tenant_id = revision.tenant_id AND budget.id = revision.budget_line_id
      JOIN public.chart_of_accounts account
        ON account.tenant_id = budget.tenant_id AND account.id = budget.account_id
      LEFT JOIN public.departments department
        ON department.tenant_id = budget.tenant_id AND department.id = budget.department_id
      WHERE revision.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'commitments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', commitment.id, 'budget_line_id', commitment.budget_line_id,
        'financial_year_id', budget.financial_year_id, 'account_id', budget.account_id,
        'department_name', department.name,
        'account_name', account.account_name, 'description', commitment.description,
        'amount_kes', commitment.amount_kes, 'status', commitment.status,
        'requested_by', commitment.requested_by, 'decided_by', commitment.decided_by,
        'decision_notes', commitment.decision_notes,
        'fulfillment_journal_entry_id', commitment.fulfillment_journal_entry_id,
        'created_at', commitment.created_at
      ) ORDER BY commitment.created_at DESC)
      FROM public.finance_budget_commitments commitment
      JOIN public.finance_budget_lines budget
        ON budget.tenant_id = commitment.tenant_id AND budget.id = commitment.budget_line_id
      JOIN public.chart_of_accounts account
        ON account.tenant_id = budget.tenant_id AND account.id = budget.account_id
      LEFT JOIN public.departments department
        ON department.tenant_id = budget.tenant_id AND department.id = budget.department_id
      WHERE commitment.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

REVOKE ALL ON FUNCTION app_security.set_department_resource_request_actor() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.sync_requisition_budget_commitment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.decide_department_budget_request(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_department_asset_request(UUID, UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_department_resource_workspace(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_purchase_requisition(UUID, UUID, UUID, UUID, DATE, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_department_purchase_requisition(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_department_budget_requests_for_approval(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_department_asset_requests_for_approval(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_department_budget_request(UUID, UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_department_asset_request(UUID, UUID, VARCHAR, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_department_resource_workspace(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_purchase_requisition(UUID, UUID, UUID, UUID, DATE, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_department_purchase_requisition(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_department_budget_requests_for_approval(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_department_asset_requests_for_approval(UUID) TO authenticated;
