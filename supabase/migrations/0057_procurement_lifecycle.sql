CREATE TABLE public.procurement_settings (
  tenant_id UUID PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
  prefixes JSONB NOT NULL DEFAULT '{"plan":"PP","requisition":"PR","rfq":"RFQ","order":"PO","lpo":"LPO","receipt":"GRN"}'::JSONB,
  counters JSONB NOT NULL DEFAULT '{}'::JSONB,
  methods_and_thresholds JSONB NOT NULL DEFAULT '[
    {"method":"request_for_quotations","minimum_kes":0,"maximum_kes":5000000},
    {"method":"open_tender","minimum_kes":5000000,"maximum_kes":null},
    {"method":"direct_procurement","minimum_kes":0,"maximum_kes":100000}
  ]'::JSONB,
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.procurement_categories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE public.procurement_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  plan_number VARCHAR(50) NOT NULL,
  plan_name VARCHAR(180) NOT NULL,
  financial_year_id UUID,
  academic_year_id UUID,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','submitted','approved','rejected','active','completed','closed')),
  created_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, plan_number),
  FOREIGN KEY (tenant_id, financial_year_id)
    REFERENCES public.financial_years(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_year_id)
    REFERENCES public.academic_years(tenant_id, id) ON DELETE RESTRICT,
  CHECK (ends_on >= starts_on)
);

CREATE TABLE public.procurement_plan_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  department_id UUID NOT NULL,
  category_id UUID NOT NULL,
  budget_line_id UUID,
  description TEXT NOT NULL,
  quantity NUMERIC(14,2) NOT NULL CHECK (quantity > 0),
  estimated_unit_cost_kes NUMERIC(14,2) NOT NULL CHECK (estimated_unit_cost_kes >= 0),
  procurement_method VARCHAR(50) NOT NULL,
  planned_start_date DATE NOT NULL,
  planned_delivery_date DATE NOT NULL,
  progress_status VARCHAR(24) NOT NULL DEFAULT 'planned'
    CHECK (progress_status IN ('planned','requisitioned','tendering','ordered','partially_received','completed','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, plan_id) REFERENCES public.procurement_plans(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, category_id) REFERENCES public.procurement_categories(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, budget_line_id) REFERENCES public.finance_budget_lines(tenant_id, id) ON DELETE RESTRICT,
  CHECK (planned_delivery_date >= planned_start_date)
);

ALTER TABLE public.purchase_requisitions
  ADD CONSTRAINT purchase_requisitions_tenant_id_id_key UNIQUE (tenant_id, id),
  ADD COLUMN budget_line_id UUID,
  ADD COLUMN required_delivery_date DATE,
  ADD COLUMN justification TEXT NOT NULL DEFAULT '',
  ADD COLUMN plan_line_id UUID,
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD CONSTRAINT purchase_requisitions_budget_line_fk
    FOREIGN KEY (tenant_id, budget_line_id)
    REFERENCES public.finance_budget_lines(tenant_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT purchase_requisitions_plan_line_fk
    FOREIGN KEY (tenant_id, plan_line_id)
    REFERENCES public.procurement_plan_lines(tenant_id, id) ON DELETE RESTRICT;

CREATE TABLE public.purchase_requisition_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  requisition_id UUID NOT NULL,
  description TEXT NOT NULL,
  specification TEXT,
  quantity NUMERIC(14,2) NOT NULL CHECK (quantity > 0),
  estimated_unit_cost_kes NUMERIC(14,2) NOT NULL CHECK (estimated_unit_cost_kes >= 0),
  justification TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, requisition_id) REFERENCES public.purchase_requisitions(tenant_id, id) ON DELETE CASCADE
);

ALTER TABLE public.suppliers
  ADD COLUMN registration_number VARCHAR(100),
  ADD COLUMN tax_compliance_expires_on DATE,
  ADD COLUMN supplier_status VARCHAR(16) NOT NULL DEFAULT 'active'
    CHECK (supplier_status IN ('active','suspended','blacklisted'));

CREATE TABLE public.procurement_supplier_contacts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  contact_name VARCHAR(150) NOT NULL,
  title VARCHAR(100),
  email VARCHAR(180),
  phone VARCHAR(40),
  is_primary BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES public.suppliers(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.procurement_rfqs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  rfq_number VARCHAR(50) NOT NULL,
  requisition_id UUID NOT NULL,
  procurement_method VARCHAR(50) NOT NULL,
  title VARCHAR(180) NOT NULL,
  instructions TEXT NOT NULL,
  delivery_terms TEXT NOT NULL,
  closing_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'issued'
    CHECK (status IN ('draft','issued','closed','evaluated','awarded','cancelled')),
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, rfq_number),
  FOREIGN KEY (tenant_id, requisition_id) REFERENCES public.purchase_requisitions(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_rfq_suppliers (
  tenant_id UUID NOT NULL,
  rfq_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  invited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  invitation_reference VARCHAR(120),
  PRIMARY KEY (tenant_id, rfq_id, supplier_id),
  FOREIGN KEY (tenant_id, rfq_id) REFERENCES public.procurement_rfqs(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES public.suppliers(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_quotations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  rfq_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  quotation_reference VARCHAR(100) NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  validity_days INTEGER NOT NULL CHECK (validity_days > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'KES',
  subtotal_kes NUMERIC(14,2) NOT NULL CHECK (subtotal_kes >= 0),
  tax_kes NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (tax_kes >= 0),
  total_kes NUMERIC(14,2) NOT NULL CHECK (total_kes >= 0),
  delivery_days INTEGER NOT NULL CHECK (delivery_days >= 0),
  payment_terms TEXT NOT NULL,
  attachments JSONB NOT NULL DEFAULT '[]'::JSONB,
  status VARCHAR(16) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','withdrawn','evaluated','recommended','awarded','unsuccessful')),
  recorded_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, rfq_id, supplier_id),
  FOREIGN KEY (tenant_id, rfq_id, supplier_id)
    REFERENCES public.procurement_rfq_suppliers(tenant_id, rfq_id, supplier_id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_quotation_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  quotation_id UUID NOT NULL,
  requisition_line_id UUID NOT NULL,
  description TEXT NOT NULL,
  quantity NUMERIC(14,2) NOT NULL CHECK (quantity > 0),
  unit_price_kes NUMERIC(14,2) NOT NULL CHECK (unit_price_kes >= 0),
  tax_rate NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  line_total_kes NUMERIC(14,2) NOT NULL CHECK (line_total_kes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, quotation_id, requisition_line_id),
  FOREIGN KEY (tenant_id, quotation_id) REFERENCES public.procurement_quotations(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, requisition_line_id) REFERENCES public.purchase_requisition_lines(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_evaluation_committees (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  rfq_id UUID NOT NULL,
  committee_name VARCHAR(180) NOT NULL,
  meeting_date DATE NOT NULL,
  minutes TEXT NOT NULL,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, rfq_id) REFERENCES public.procurement_rfqs(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_evaluation_members (
  tenant_id UUID NOT NULL,
  committee_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  role_name VARCHAR(100) NOT NULL,
  PRIMARY KEY (tenant_id, committee_id, user_id),
  FOREIGN KEY (tenant_id, committee_id) REFERENCES public.procurement_evaluation_committees(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.procurement_conflict_declarations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  committee_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  has_conflict BOOLEAN NOT NULL,
  declaration TEXT NOT NULL,
  declared_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, committee_id, user_id),
  FOREIGN KEY (tenant_id, committee_id, user_id)
    REFERENCES public.procurement_evaluation_members(tenant_id, committee_id, user_id) ON DELETE CASCADE
);

CREATE TABLE public.procurement_quotation_evaluations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  quotation_id UUID NOT NULL,
  committee_id UUID NOT NULL,
  evaluator_id UUID NOT NULL REFERENCES public.user_profiles(id),
  technical_score NUMERIC(6,2) NOT NULL CHECK (technical_score BETWEEN 0 AND 100),
  financial_score NUMERIC(6,2) NOT NULL CHECK (financial_score BETWEEN 0 AND 100),
  total_score NUMERIC(6,2) NOT NULL CHECK (total_score BETWEEN 0 AND 100),
  recommendation TEXT NOT NULL,
  evaluated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, quotation_id, evaluator_id),
  FOREIGN KEY (tenant_id, quotation_id) REFERENCES public.procurement_quotations(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, committee_id, evaluator_id)
    REFERENCES public.procurement_evaluation_members(tenant_id, committee_id, user_id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_award_recommendations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  rfq_id UUID NOT NULL,
  quotation_id UUID NOT NULL,
  committee_id UUID NOT NULL,
  recommendation TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  recommended_by UUID NOT NULL REFERENCES public.user_profiles(id),
  decided_by UUID REFERENCES public.user_profiles(id),
  decision_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, rfq_id),
  FOREIGN KEY (tenant_id, rfq_id) REFERENCES public.procurement_rfqs(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, quotation_id) REFERENCES public.procurement_quotations(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, committee_id) REFERENCES public.procurement_evaluation_committees(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_orders (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  order_number VARCHAR(50) NOT NULL,
  order_type VARCHAR(8) NOT NULL CHECK (order_type IN ('PO','LPO')),
  award_recommendation_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  order_date DATE NOT NULL,
  delivery_date DATE NOT NULL,
  delivery_terms TEXT NOT NULL,
  payment_terms TEXT NOT NULL,
  delivery_address TEXT NOT NULL,
  institution_signatory TEXT,
  supplier_signatory TEXT,
  subtotal_kes NUMERIC(14,2) NOT NULL CHECK (subtotal_kes >= 0),
  tax_kes NUMERIC(14,2) NOT NULL CHECK (tax_kes >= 0),
  total_kes NUMERIC(14,2) NOT NULL CHECK (total_kes >= 0),
  status VARCHAR(20) NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval','approved','rejected','dispatched','partially_received','received','completed','cancelled')),
  created_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  approved_at TIMESTAMPTZ,
  dispatch_reference TEXT,
  dispatched_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, order_number),
  FOREIGN KEY (tenant_id, award_recommendation_id) REFERENCES public.procurement_award_recommendations(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES public.suppliers(tenant_id, id) ON DELETE RESTRICT,
  CHECK (delivery_date >= order_date)
);

CREATE TABLE public.procurement_order_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  order_id UUID NOT NULL,
  requisition_line_id UUID NOT NULL,
  description TEXT NOT NULL,
  quantity NUMERIC(14,2) NOT NULL CHECK (quantity > 0),
  unit_price_kes NUMERIC(14,2) NOT NULL CHECK (unit_price_kes >= 0),
  tax_rate NUMERIC(6,3) NOT NULL DEFAULT 0 CHECK (tax_rate BETWEEN 0 AND 100),
  quantity_received NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (quantity_received >= 0 AND quantity_received <= quantity),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, order_id) REFERENCES public.procurement_orders(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, requisition_line_id) REFERENCES public.purchase_requisition_lines(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_goods_receipts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  order_id UUID NOT NULL,
  receipt_number VARCHAR(50) NOT NULL,
  delivery_note_number VARCHAR(100),
  received_on DATE NOT NULL,
  receiving_officer_id UUID NOT NULL REFERENCES public.user_profiles(id),
  inspection_committee TEXT NOT NULL,
  inspection_report TEXT NOT NULL,
  status VARCHAR(24) NOT NULL CHECK (status IN ('accepted','partially_accepted','rejected')),
  discrepancy_notes TEXT,
  attachments JSONB NOT NULL DEFAULT '[]'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, receipt_number),
  FOREIGN KEY (tenant_id, order_id) REFERENCES public.procurement_orders(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_goods_receipt_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  receipt_id UUID NOT NULL,
  order_line_id UUID NOT NULL,
  quantity_delivered NUMERIC(14,2) NOT NULL CHECK (quantity_delivered > 0),
  quantity_accepted NUMERIC(14,2) NOT NULL CHECK (quantity_accepted >= 0 AND quantity_accepted <= quantity_delivered),
  quantity_rejected NUMERIC(14,2) NOT NULL CHECK (quantity_rejected >= 0 AND quantity_rejected <= quantity_delivered),
  condition_notes TEXT NOT NULL,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES public.procurement_goods_receipts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, order_line_id) REFERENCES public.procurement_order_lines(tenant_id, id) ON DELETE RESTRICT,
  CHECK (quantity_accepted + quantity_rejected = quantity_delivered)
);

CREATE TABLE public.procurement_supplier_performance (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  order_id UUID NOT NULL,
  receipt_id UUID NOT NULL,
  on_time BOOLEAN NOT NULL,
  accepted_quantity NUMERIC(14,2) NOT NULL CHECK (accepted_quantity >= 0),
  rejected_quantity NUMERIC(14,2) NOT NULL CHECK (rejected_quantity >= 0),
  delivery_score NUMERIC(5,2) NOT NULL CHECK (delivery_score BETWEEN 0 AND 100),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, receipt_id),
  FOREIGN KEY (tenant_id, supplier_id) REFERENCES public.suppliers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, order_id) REFERENCES public.procurement_orders(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, receipt_id) REFERENCES public.procurement_goods_receipts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.procurement_attachments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  entity_type VARCHAR(32) NOT NULL CHECK (entity_type IN ('plan','requisition','rfq','quotation','purchase_order','goods_receipt','supplier')),
  entity_id UUID NOT NULL,
  storage_path TEXT NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  content_type VARCHAR(120) NOT NULL,
  size_bytes BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  uploaded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, storage_path)
);

CREATE TABLE public.procurement_generated_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  document_type VARCHAR(32) NOT NULL CHECK (document_type IN (
    'procurement_plan','purchase_requisition','rfq','quotation_comparison','evaluation_report',
    'lpo','purchase_order','goods_received_note','inspection_report','committee_minutes',
    'supplier_correspondence','procurement_completion'
  )),
  reference_number VARCHAR(80) NOT NULL,
  entity_type VARCHAR(32) NOT NULL,
  entity_id UUID NOT NULL,
  snapshot JSONB NOT NULL,
  generated_by UUID NOT NULL REFERENCES public.user_profiles(id),
  generated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE INDEX procurement_plan_department_year_idx ON public.procurement_plans (tenant_id, financial_year_id, status);
CREATE INDEX procurement_rfqs_status_idx ON public.procurement_rfqs (tenant_id, status, closing_at);
CREATE INDEX procurement_orders_status_idx ON public.procurement_orders (tenant_id, status, order_date);
CREATE INDEX procurement_receipts_order_idx ON public.procurement_goods_receipts (tenant_id, order_id, received_on);

ALTER TABLE public.procurement_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_plan_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_requisition_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_supplier_contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_rfqs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_rfq_suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_quotation_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_evaluation_committees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_evaluation_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_conflict_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_quotation_evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_award_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_order_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_goods_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_goods_receipt_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_supplier_performance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.procurement_generated_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.procurement_settings, public.procurement_categories,
  public.procurement_plans, public.procurement_plan_lines, public.purchase_requisition_lines,
  public.procurement_supplier_contacts, public.procurement_rfqs, public.procurement_rfq_suppliers,
  public.procurement_quotations, public.procurement_quotation_lines,
  public.procurement_evaluation_committees, public.procurement_evaluation_members,
  public.procurement_conflict_declarations, public.procurement_quotation_evaluations,
  public.procurement_award_recommendations, public.procurement_orders, public.procurement_order_lines,
  public.procurement_goods_receipts, public.procurement_goods_receipt_lines, public.procurement_supplier_performance,
  public.procurement_attachments, public.procurement_generated_documents
FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.next_procurement_number(p_tenant_id UUID, p_kind TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prefix TEXT;
  v_sequence INTEGER;
BEGIN
  IF p_kind NOT IN ('plan','requisition','rfq','order','lpo','receipt') THEN
    RAISE EXCEPTION 'Unsupported procurement number type.';
  END IF;
  INSERT INTO public.procurement_settings (tenant_id)
  VALUES (p_tenant_id)
  ON CONFLICT (tenant_id) DO NOTHING;
  UPDATE public.procurement_settings settings
  SET counters = jsonb_set(
        settings.counters,
        ARRAY[p_kind],
        to_jsonb(COALESCE((settings.counters->>p_kind)::INTEGER, 0) + 1),
        true
      ),
      updated_at = now()
  WHERE settings.tenant_id = p_tenant_id
  RETURNING settings.prefixes->>p_kind, (settings.counters->>p_kind)::INTEGER
  INTO v_prefix, v_sequence;
  RETURN COALESCE(v_prefix, upper(p_kind)) || '-' ||
    to_char(current_date, 'YYYY') || '-' || lpad(v_sequence::TEXT, 5, '0');
END;
$$;

CREATE OR REPLACE FUNCTION public.get_procurement_workspace(p_tenant_id UUID)
RETURNS JSONB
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
  RETURN jsonb_build_object(
    'settings', COALESCE((SELECT to_jsonb(settings) FROM public.procurement_settings settings WHERE settings.tenant_id = p_tenant_id), '{}'::JSONB),
    'categories', COALESCE((SELECT jsonb_agg(to_jsonb(category) ORDER BY category.name) FROM public.procurement_categories category WHERE category.tenant_id = p_tenant_id), '[]'::JSONB),
    'departments', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', department.id, 'code', department.code, 'name', department.name) ORDER BY department.name) FROM public.departments department WHERE department.tenant_id = p_tenant_id AND department.is_active), '[]'::JSONB),
    'staff', COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id', staff.user_id, 'staff_number', staff.staff_number, 'full_name', staff.first_name || ' ' || staff.last_name, 'job_title', staff.job_title) ORDER BY staff.first_name, staff.last_name) FROM public.staff_profiles staff WHERE staff.tenant_id=p_tenant_id AND staff.user_id IS NOT NULL AND staff.status IN ('active','on_leave') AND EXISTS (SELECT 1 FROM public.tenant_memberships membership WHERE membership.tenant_id=staff.tenant_id AND membership.user_id=staff.user_id AND membership.status='active')), '[]'::JSONB),
    'financial_years', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', year.id, 'year_name', year.year_name, 'starts_on', year.starts_on, 'ends_on', year.ends_on, 'status', year.status) ORDER BY year.starts_on DESC) FROM public.financial_years year WHERE year.tenant_id = p_tenant_id), '[]'::JSONB),
    'budget_lines', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', budget.id, 'account_code', account.account_code, 'account_name', account.account_name, 'financial_year_name', year.year_name, 'allocated_kes', budget.allocated_amount_kes) ORDER BY account.account_code) FROM public.finance_budget_lines budget JOIN public.chart_of_accounts account ON account.tenant_id = budget.tenant_id AND account.id = budget.account_id JOIN public.financial_years year ON year.tenant_id = budget.tenant_id AND year.id = budget.financial_year_id WHERE budget.tenant_id = p_tenant_id), '[]'::JSONB),
    'plans', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', plan.id, 'plan_number', plan.plan_number, 'plan_name', plan.plan_name, 'financial_year_id', plan.financial_year_id, 'starts_on', plan.starts_on, 'ends_on', plan.ends_on, 'status', plan.status, 'created_at', plan.created_at, 'lines', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', line.id, 'department_id', line.department_id, 'department_name', department.name, 'category_id', line.category_id, 'category_name', category.name, 'description', line.description, 'quantity', line.quantity, 'estimated_unit_cost_kes', line.estimated_unit_cost_kes, 'procurement_method', line.procurement_method, 'planned_start_date', line.planned_start_date, 'planned_delivery_date', line.planned_delivery_date, 'progress_status', line.progress_status)) FROM public.procurement_plan_lines line JOIN public.departments department ON department.tenant_id = line.tenant_id AND department.id = line.department_id JOIN public.procurement_categories category ON category.tenant_id = line.tenant_id AND category.id = line.category_id WHERE line.tenant_id = plan.tenant_id AND line.plan_id = plan.id), '[]'::JSONB)) ORDER BY plan.created_at DESC) FROM public.procurement_plans plan WHERE plan.tenant_id = p_tenant_id), '[]'::JSONB),
    'requisitions', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', req.id, 'requisition_number', req.requisition_number, 'department_id', req.department_id, 'department_name', department.name, 'budget_line_id', req.budget_line_id, 'required_delivery_date', req.required_delivery_date, 'justification', req.justification, 'estimated_total_kes', req.estimated_total_kes, 'status', req.status, 'created_at', req.created_at, 'lines', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', line.id, 'description', line.description, 'specification', line.specification, 'quantity', line.quantity, 'estimated_unit_cost_kes', line.estimated_unit_cost_kes, 'justification', line.justification)) FROM public.purchase_requisition_lines line WHERE line.tenant_id = req.tenant_id AND line.requisition_id = req.id), '[]'::JSONB)) ORDER BY req.created_at DESC) FROM public.purchase_requisitions req JOIN public.departments department ON department.tenant_id = req.tenant_id AND department.id = req.department_id WHERE req.tenant_id = p_tenant_id), '[]'::JSONB),
    'suppliers', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', supplier.id, 'name', supplier.name, 'kra_pin', supplier.kra_pin, 'registration_number', supplier.registration_number, 'contact_person', supplier.contact_person, 'email', supplier.email, 'phone', supplier.phone, 'category', supplier.category, 'tax_compliance_expires_on', supplier.tax_compliance_expires_on, 'supplier_status', supplier.supplier_status, 'contacts', COALESCE((SELECT jsonb_agg(to_jsonb(contact)) FROM public.procurement_supplier_contacts contact WHERE contact.tenant_id = supplier.tenant_id AND contact.supplier_id = supplier.id), '[]'::JSONB), 'performance', COALESCE((SELECT jsonb_agg(to_jsonb(performance) ORDER BY performance.recorded_at DESC) FROM public.procurement_supplier_performance performance WHERE performance.tenant_id=supplier.tenant_id AND performance.supplier_id=supplier.id), '[]'::JSONB))) FROM public.suppliers supplier WHERE supplier.tenant_id = p_tenant_id), '[]'::JSONB),
    'rfqs', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', rfq.id, 'rfq_number', rfq.rfq_number, 'requisition_id', rfq.requisition_id, 'title', rfq.title, 'procurement_method', rfq.procurement_method, 'instructions', rfq.instructions, 'delivery_terms', rfq.delivery_terms, 'closing_at', rfq.closing_at, 'status', rfq.status, 'suppliers', COALESCE((SELECT jsonb_agg(jsonb_build_object('supplier_id', invited.supplier_id, 'supplier_name', supplier.name)) FROM public.procurement_rfq_suppliers invited JOIN public.suppliers supplier ON supplier.tenant_id = invited.tenant_id AND supplier.id = invited.supplier_id WHERE invited.tenant_id = rfq.tenant_id AND invited.rfq_id = rfq.id), '[]'::JSONB), 'quotations', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', quote.id, 'supplier_id', quote.supplier_id, 'supplier_name', supplier.name, 'quotation_reference', quote.quotation_reference, 'submitted_at', quote.submitted_at, 'subtotal_kes', quote.subtotal_kes, 'tax_kes', quote.tax_kes, 'total_kes', quote.total_kes, 'delivery_days', quote.delivery_days, 'payment_terms', quote.payment_terms, 'status', quote.status, 'lines', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', qline.id, 'requisition_line_id', qline.requisition_line_id, 'description', qline.description, 'quantity', qline.quantity, 'unit_price_kes', qline.unit_price_kes, 'tax_rate', qline.tax_rate, 'line_total_kes', qline.line_total_kes)) FROM public.procurement_quotation_lines qline WHERE qline.tenant_id = quote.tenant_id AND qline.quotation_id = quote.id), '[]'::JSONB))) FROM public.procurement_quotations quote JOIN public.suppliers supplier ON supplier.tenant_id = quote.tenant_id AND supplier.id = quote.supplier_id WHERE quote.tenant_id = rfq.tenant_id AND quote.rfq_id = rfq.id), '[]'::JSONB)) ORDER BY rfq.created_at DESC) FROM public.procurement_rfqs rfq WHERE rfq.tenant_id = p_tenant_id), '[]'::JSONB),
    'committees', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', committee.id, 'rfq_id', committee.rfq_id, 'committee_name', committee.committee_name, 'meeting_date', committee.meeting_date, 'minutes', committee.minutes, 'members', COALESCE((SELECT jsonb_agg(jsonb_build_object('user_id', member.user_id, 'role_name', member.role_name, 'has_declared', declaration.id IS NOT NULL, 'has_conflict', declaration.has_conflict)) FROM public.procurement_evaluation_members member LEFT JOIN public.procurement_conflict_declarations declaration ON declaration.tenant_id = member.tenant_id AND declaration.committee_id = member.committee_id AND declaration.user_id = member.user_id WHERE member.tenant_id = committee.tenant_id AND member.committee_id = committee.id), '[]'::JSONB), 'evaluations', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', evaluation.id, 'quotation_id', evaluation.quotation_id, 'evaluator_id', evaluation.evaluator_id, 'technical_score', evaluation.technical_score, 'financial_score', evaluation.financial_score, 'total_score', evaluation.total_score, 'recommendation', evaluation.recommendation)) FROM public.procurement_quotation_evaluations evaluation WHERE evaluation.tenant_id=committee.tenant_id AND evaluation.committee_id=committee.id), '[]'::JSONB))) FROM public.procurement_evaluation_committees committee WHERE committee.tenant_id = p_tenant_id), '[]'::JSONB),
    'awards', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', award.id, 'rfq_id', award.rfq_id, 'quotation_id', award.quotation_id, 'committee_id', award.committee_id, 'recommendation', award.recommendation, 'status', award.status, 'recommended_by', award.recommended_by, 'decided_by', award.decided_by, 'decision_notes', award.decision_notes, 'supplier_name', supplier.name, 'total_kes', quote.total_kes)) FROM public.procurement_award_recommendations award JOIN public.procurement_quotations quote ON quote.tenant_id = award.tenant_id AND quote.id = award.quotation_id JOIN public.suppliers supplier ON supplier.tenant_id = quote.tenant_id AND supplier.id = quote.supplier_id WHERE award.tenant_id = p_tenant_id), '[]'::JSONB),
    'orders', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', order_record.id, 'order_number', order_record.order_number, 'order_type', order_record.order_type, 'supplier_id', order_record.supplier_id, 'supplier_name', supplier.name, 'award_recommendation_id', order_record.award_recommendation_id, 'order_date', order_record.order_date, 'delivery_date', order_record.delivery_date, 'delivery_terms', order_record.delivery_terms, 'payment_terms', order_record.payment_terms, 'delivery_address', order_record.delivery_address, 'institution_signatory', order_record.institution_signatory, 'supplier_signatory', order_record.supplier_signatory, 'dispatch_reference', order_record.dispatch_reference, 'subtotal_kes', order_record.subtotal_kes, 'tax_kes', order_record.tax_kes, 'total_kes', order_record.total_kes, 'status', order_record.status, 'approved_by', order_record.approved_by, 'lines', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', line.id, 'description', line.description, 'quantity', line.quantity, 'quantity_received', line.quantity_received, 'unit_price_kes', line.unit_price_kes, 'tax_rate', line.tax_rate)) FROM public.procurement_order_lines line WHERE line.tenant_id = order_record.tenant_id AND line.order_id = order_record.id), '[]'::JSONB), 'receipts', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', receipt.id, 'receipt_number', receipt.receipt_number, 'delivery_note_number', receipt.delivery_note_number, 'received_on', receipt.received_on, 'inspection_committee', receipt.inspection_committee, 'inspection_report', receipt.inspection_report, 'status', receipt.status, 'discrepancy_notes', receipt.discrepancy_notes, 'lines', COALESCE((SELECT jsonb_agg(jsonb_build_object('order_line_id', receipt_line.order_line_id, 'quantity_delivered', receipt_line.quantity_delivered, 'quantity_accepted', receipt_line.quantity_accepted, 'quantity_rejected', receipt_line.quantity_rejected, 'condition_notes', receipt_line.condition_notes)) FROM public.procurement_goods_receipt_lines receipt_line WHERE receipt_line.tenant_id=receipt.tenant_id AND receipt_line.receipt_id=receipt.id), '[]'::JSONB))) FROM public.procurement_goods_receipts receipt WHERE receipt.tenant_id = order_record.tenant_id AND receipt.order_id = order_record.id), '[]'::JSONB)) ORDER BY order_record.created_at DESC) FROM public.procurement_orders order_record JOIN public.suppliers supplier ON supplier.tenant_id = order_record.tenant_id AND supplier.id = order_record.supplier_id WHERE order_record.tenant_id = p_tenant_id), '[]'::JSONB),
    'attachments', COALESCE((SELECT jsonb_agg(to_jsonb(attachment) ORDER BY attachment.uploaded_at DESC) FROM public.procurement_attachments attachment WHERE attachment.tenant_id=p_tenant_id), '[]'::JSONB),
    'generated_documents', COALESCE((SELECT jsonb_agg(to_jsonb(document) ORDER BY document.generated_at DESC) FROM public.procurement_generated_documents document WHERE document.tenant_id=p_tenant_id), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.save_procurement_settings(
  p_tenant_id UUID,
  p_prefixes JSONB,
  p_methods_and_thresholds JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_key TEXT;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF jsonb_typeof(p_prefixes) <> 'object'
    OR jsonb_typeof(p_methods_and_thresholds) <> 'array'
    OR jsonb_array_length(p_methods_and_thresholds) = 0 THEN
    RAISE EXCEPTION 'Provide document prefixes and at least one procurement method threshold.';
  END IF;
  FOREACH v_key IN ARRAY ARRAY['plan','requisition','rfq','order','lpo','receipt']
  LOOP
    IF p_prefixes->>v_key IS NULL
      OR length(trim(COALESCE(p_prefixes->>v_key, ''))) NOT BETWEEN 1 AND 12
      OR (p_prefixes->>v_key) !~ '^[A-Za-z0-9_-]+$' THEN
      RAISE EXCEPTION 'Each procurement numbering prefix must be 1-12 letters, numbers, underscores, or hyphens.';
    END IF;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_methods_and_thresholds) AS methods(method)
    WHERE length(trim(COALESCE(method->>'method', ''))) NOT BETWEEN 3 AND 50
      OR COALESCE((method->>'minimum_kes')::NUMERIC, -1) < 0
      OR (method->>'maximum_kes' IS NOT NULL AND (method->>'maximum_kes')::NUMERIC < (method->>'minimum_kes')::NUMERIC)
  ) THEN RAISE EXCEPTION 'Procurement method thresholds are invalid.'; END IF;
  INSERT INTO public.procurement_settings (tenant_id, prefixes, methods_and_thresholds, updated_by, updated_at)
  VALUES (p_tenant_id, p_prefixes, p_methods_and_thresholds, auth.uid(), now())
  ON CONFLICT (tenant_id) DO UPDATE SET prefixes = EXCLUDED.prefixes,
    methods_and_thresholds = EXCLUDED.methods_and_thresholds,
    updated_by = EXCLUDED.updated_by, updated_at = EXCLUDED.updated_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_procurement_category(
  p_tenant_id UUID, p_code TEXT, p_name TEXT, p_description TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF length(trim(p_code)) NOT BETWEEN 2 AND 32 OR length(trim(p_name)) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Enter a category code and name.';
  END IF;
  INSERT INTO public.procurement_categories (tenant_id, code, name, description, created_by)
  VALUES (p_tenant_id, upper(trim(p_code)), trim(p_name), NULLIF(trim(p_description), ''), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_procurement_plan(
  p_tenant_id UUID, p_plan_name TEXT, p_financial_year_id UUID,
  p_academic_year_id UUID, p_starts_on DATE, p_ends_on DATE, p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan_id UUID;
  v_number TEXT;
  v_line JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF length(trim(p_plan_name)) NOT BETWEEN 3 AND 180 OR p_starts_on IS NULL OR p_ends_on IS NULL OR p_ends_on < p_starts_on
    OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Enter a plan name, valid dates, and at least one planned requirement.';
  END IF;
  IF p_financial_year_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.financial_years year
    WHERE year.tenant_id=p_tenant_id AND year.id=p_financial_year_id AND year.status='open'
      AND p_starts_on>=year.starts_on AND p_ends_on<=year.ends_on
  ) THEN RAISE EXCEPTION 'The procurement plan dates must fall within the selected open financial year.'; END IF;
  v_number := app_security.next_procurement_number(p_tenant_id, 'plan');
  INSERT INTO public.procurement_plans (tenant_id, plan_number, plan_name, financial_year_id, academic_year_id, starts_on, ends_on, created_by)
  VALUES (p_tenant_id, v_number, trim(p_plan_name), p_financial_year_id, p_academic_year_id, p_starts_on, p_ends_on, auth.uid())
  RETURNING id INTO v_plan_id;
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    IF length(trim(COALESCE(v_line->>'description',''))) NOT BETWEEN 3 AND 500
      OR COALESCE((v_line->>'quantity')::NUMERIC,0) <= 0
      OR COALESCE((v_line->>'estimated_unit_cost_kes')::NUMERIC,-1) < 0
      OR (v_line->>'planned_start_date')::DATE < p_starts_on
      OR (v_line->>'planned_delivery_date')::DATE > p_ends_on THEN
      RAISE EXCEPTION 'Each procurement plan line requires a description, positive quantity, and non-negative estimate.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.departments department
      JOIN public.procurement_categories category ON category.tenant_id=department.tenant_id
      WHERE department.tenant_id=p_tenant_id AND department.id=(v_line->>'department_id')::UUID
        AND department.is_active AND category.id=(v_line->>'category_id')::UUID AND category.is_active
    ) THEN RAISE EXCEPTION 'Each plan line must use an active department and procurement category.'; END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.procurement_settings settings,
        jsonb_array_elements(settings.methods_and_thresholds) AS thresholds(threshold)
      WHERE settings.tenant_id=p_tenant_id
        AND threshold->>'method'=v_line->>'procurement_method'
        AND ((v_line->>'quantity')::NUMERIC*(v_line->>'estimated_unit_cost_kes')::NUMERIC)>=(threshold->>'minimum_kes')::NUMERIC
        AND (threshold->>'maximum_kes' IS NULL OR (v_line->>'quantity')::NUMERIC*(v_line->>'estimated_unit_cost_kes')::NUMERIC<=(threshold->>'maximum_kes')::NUMERIC)
    ) THEN RAISE EXCEPTION 'A plan line method must match its configured threshold.'; END IF;
    IF NULLIF(v_line->>'budget_line_id','') IS NOT NULL AND p_financial_year_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.finance_budget_lines budget WHERE budget.tenant_id=p_tenant_id
        AND budget.id=(v_line->>'budget_line_id')::UUID AND budget.financial_year_id=p_financial_year_id) THEN
      RAISE EXCEPTION 'A procurement plan budget allocation must belong to its selected financial year.';
    END IF;
    INSERT INTO public.procurement_plan_lines (
      tenant_id, plan_id, department_id, category_id, budget_line_id, description,
      quantity, estimated_unit_cost_kes, procurement_method, planned_start_date, planned_delivery_date
    ) VALUES (
      p_tenant_id, v_plan_id, (v_line->>'department_id')::UUID, (v_line->>'category_id')::UUID,
      NULLIF(v_line->>'budget_line_id','')::UUID, trim(v_line->>'description'),
      (v_line->>'quantity')::NUMERIC, (v_line->>'estimated_unit_cost_kes')::NUMERIC,
      trim(v_line->>'procurement_method'), (v_line->>'planned_start_date')::DATE,
      (v_line->>'planned_delivery_date')::DATE
    );
  END LOOP;
  RETURN v_plan_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_procurement_plan(p_tenant_id UUID, p_plan_id UUID)
RETURNS VOID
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
  UPDATE public.procurement_plans SET status='submitted'
  WHERE tenant_id=p_tenant_id AND id=p_plan_id AND status='draft' AND created_by=auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'Only the plan creator can submit a draft plan.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_procurement_plan(
  p_tenant_id UUID, p_plan_id UUID, p_approve BOOLEAN, p_decision_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_plan public.procurement_plans%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  SELECT * INTO v_plan FROM public.procurement_plans
  WHERE tenant_id=p_tenant_id AND id=p_plan_id FOR UPDATE;
  IF NOT FOUND OR v_plan.status <> 'submitted'
    OR v_plan.created_by=auth.uid() THEN
    RAISE EXCEPTION 'The plan must be submitted and decided by a different authorized officer.';
  END IF;
  IF NOT p_approve AND length(trim(COALESCE(p_decision_notes,'')))<3 THEN
    RAISE EXCEPTION 'Enter a reason for rejecting the plan.';
  END IF;
  UPDATE public.procurement_plans
  SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      approved_by=CASE WHEN p_approve THEN auth.uid() ELSE NULL END,
      approved_at=CASE WHEN p_approve THEN now() ELSE NULL END
  WHERE tenant_id=p_tenant_id AND id=p_plan_id;
  INSERT INTO public.audit_logs (tenant_id,actor_user_id,action,module_code,entity_type,entity_id,new_values)
  VALUES (p_tenant_id,auth.uid(),CASE WHEN p_approve THEN 'procurement.plan.approve' ELSE 'procurement.plan.reject' END,
    'inventory','procurement_plan',p_plan_id,jsonb_build_object('decision_notes',NULLIF(trim(p_decision_notes),'')));
END;
$$;

CREATE OR REPLACE FUNCTION public.update_procurement_plan_progress(
  p_tenant_id UUID, p_plan_line_id UUID, p_progress_status TEXT
)
RETURNS VOID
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
  IF p_progress_status NOT IN ('planned','requisitioned','tendering','ordered','partially_received','completed','cancelled') THEN
    RAISE EXCEPTION 'Choose a supported procurement progress status.';
  END IF;
  UPDATE public.procurement_plan_lines line
  SET progress_status=p_progress_status
  FROM public.procurement_plans plan
  WHERE line.tenant_id=p_tenant_id AND line.id=p_plan_line_id
    AND plan.tenant_id=line.tenant_id AND plan.id=line.plan_id
    AND plan.status IN ('approved','active');
  IF NOT FOUND THEN RAISE EXCEPTION 'Only approved procurement plan lines can be updated.'; END IF;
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
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF length(trim(p_justification)) NOT BETWEEN 3 AND 2000 OR p_required_delivery_date IS NULL
    OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines) = 0 THEN
    RAISE EXCEPTION 'Enter a justification, delivery date, and at least one requisition line.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.departments WHERE tenant_id = p_tenant_id AND id = p_department_id AND is_active) THEN
    RAISE EXCEPTION 'Choose an active institution department.';
  END IF;
  IF p_plan_line_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.procurement_plan_lines line
    JOIN public.procurement_plans plan ON plan.tenant_id=line.tenant_id AND plan.id=line.plan_id
    WHERE line.tenant_id=p_tenant_id AND line.id=p_plan_line_id
      AND line.department_id=p_department_id AND plan.status IN ('approved','active')
  ) THEN RAISE EXCEPTION 'A requisition can only link to an approved plan line for its selected department.'; END IF;
  v_requisition_number := app_security.next_procurement_number(p_tenant_id, 'requisition');
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    IF length(trim(COALESCE(v_line->>'description',''))) NOT BETWEEN 3 AND 500
      OR COALESCE((v_line->>'quantity')::NUMERIC,0) <= 0
      OR COALESCE((v_line->>'estimated_unit_cost_kes')::NUMERIC,-1) < 0 THEN
      RAISE EXCEPTION 'Each requisition line requires a description, positive quantity, and non-negative unit estimate.';
    END IF;
    v_total := v_total + ((v_line->>'quantity')::NUMERIC * (v_line->>'estimated_unit_cost_kes')::NUMERIC);
    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'description', trim(v_line->>'description'), 'specification', NULLIF(trim(v_line->>'specification'),''),
      'quantity', (v_line->>'quantity')::NUMERIC,
      'estimated_unit_cost_kes', (v_line->>'estimated_unit_cost_kes')::NUMERIC,
      'justification', trim(COALESCE(v_line->>'justification', p_justification))
    ));
  END LOOP;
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
      tenant_id, requisition_id, description, specification, quantity, estimated_unit_cost_kes, justification
    ) VALUES (
      p_tenant_id, v_requisition_id, v_line->>'description', v_line->>'specification',
      (v_line->>'quantity')::NUMERIC, (v_line->>'estimated_unit_cost_kes')::NUMERIC, v_line->>'justification'
    );
  END LOOP;
  IF p_plan_line_id IS NOT NULL THEN
    UPDATE public.procurement_plan_lines SET progress_status='requisitioned'
    WHERE tenant_id=p_tenant_id AND id=p_plan_line_id;
  END IF;
  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'procurement.requisition.create', 'inventory', 'purchase_requisition',
    v_requisition_id, jsonb_build_object('requisition_number', v_requisition_number, 'department_id', p_department_id, 'estimated_total_kes', v_total));
  RETURN v_requisition_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_procurement_supplier(
  p_tenant_id UUID, p_name TEXT, p_kra_pin TEXT, p_registration_number TEXT,
  p_contact_person TEXT, p_email TEXT, p_phone TEXT, p_category TEXT,
  p_tax_compliance_expires_on DATE, p_contacts JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_supplier_id UUID; v_contact JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF length(trim(p_name)) NOT BETWEEN 2 AND 180 OR jsonb_typeof(p_contacts) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Enter a supplier name and valid contact list.';
  END IF;
  INSERT INTO public.suppliers (tenant_id, name, kra_pin, registration_number, contact_person, email, phone, category, tax_compliance_expires_on)
  VALUES (p_tenant_id, trim(p_name), NULLIF(trim(p_kra_pin),''), NULLIF(trim(p_registration_number),''),
    NULLIF(trim(p_contact_person),''), NULLIF(trim(p_email),''), NULLIF(trim(p_phone),''),
    NULLIF(trim(p_category),''), p_tax_compliance_expires_on)
  RETURNING id INTO v_supplier_id;
  FOR v_contact IN SELECT value FROM jsonb_array_elements(p_contacts)
  LOOP
    IF length(trim(COALESCE(v_contact->>'contact_name',''))) < 2 THEN RAISE EXCEPTION 'Supplier contact names are required.'; END IF;
    INSERT INTO public.procurement_supplier_contacts (tenant_id, supplier_id, contact_name, title, email, phone, is_primary)
    VALUES (p_tenant_id, v_supplier_id, trim(v_contact->>'contact_name'), NULLIF(trim(v_contact->>'title'),''),
      NULLIF(trim(v_contact->>'email'),''), NULLIF(trim(v_contact->>'phone'),''), COALESCE((v_contact->>'is_primary')::BOOLEAN,false));
  END LOOP;
  RETURN v_supplier_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_procurement_supplier_status(
  p_tenant_id UUID, p_supplier_id UUID, p_status TEXT
)
RETURNS VOID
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
  IF p_status NOT IN ('active','suspended','blacklisted') THEN
    RAISE EXCEPTION 'Choose an allowed supplier status.';
  END IF;
  UPDATE public.suppliers SET supplier_status=p_status, is_active=(p_status='active')
  WHERE tenant_id=p_tenant_id AND id=p_supplier_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Supplier was not found in this institution.'; END IF;
  INSERT INTO public.audit_logs (tenant_id,actor_user_id,action,module_code,entity_type,entity_id,new_values)
  VALUES (p_tenant_id,auth.uid(),'procurement.supplier.status','inventory','supplier',p_supplier_id,
    jsonb_build_object('supplier_status',p_status));
END;
$$;

CREATE OR REPLACE FUNCTION public.create_procurement_rfq(
  p_tenant_id UUID, p_requisition_id UUID, p_title TEXT, p_procurement_method TEXT,
  p_instructions TEXT, p_delivery_terms TEXT, p_closing_at TIMESTAMPTZ,
  p_supplier_ids UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID; v_number TEXT; v_supplier UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF p_supplier_ids IS NULL OR cardinality(p_supplier_ids) < 1 OR p_closing_at <= now()
    OR length(trim(p_title)) NOT BETWEEN 3 AND 180 THEN
    RAISE EXCEPTION 'An RFQ requires a title, future closing date, and invited suppliers.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.purchase_requisitions req WHERE req.tenant_id = p_tenant_id AND req.id = p_requisition_id AND req.status = 'approved') THEN
    RAISE EXCEPTION 'Only an approved requisition can be tendered.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(p_supplier_ids) AS invited(supplier_id)
    LEFT JOIN public.suppliers supplier ON supplier.tenant_id = p_tenant_id AND supplier.id = invited.supplier_id
    WHERE supplier.id IS NULL OR NOT supplier.is_active OR supplier.supplier_status <> 'active'
  ) THEN RAISE EXCEPTION 'Every invited supplier must be active and eligible.'; END IF;
  IF cardinality(p_supplier_ids) <> (SELECT count(DISTINCT supplier_id) FROM unnest(p_supplier_ids) AS invited(supplier_id)) THEN
    RAISE EXCEPTION 'A supplier can only be invited once per RFQ.';
  END IF;
  IF p_procurement_method <> 'direct_procurement' AND cardinality(p_supplier_ids) < 3 THEN
    RAISE EXCEPTION 'At least three eligible suppliers must be invited for this procurement method.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.purchase_requisitions req
    JOIN public.procurement_settings settings ON settings.tenant_id = req.tenant_id
    WHERE req.tenant_id = p_tenant_id AND req.id = p_requisition_id
      AND EXISTS (
        SELECT 1 FROM jsonb_array_elements(settings.methods_and_thresholds) AS thresholds(threshold)
        WHERE threshold->>'method' = p_procurement_method
          AND req.estimated_total_kes >= (threshold->>'minimum_kes')::NUMERIC
          AND (threshold->>'maximum_kes' IS NULL OR req.estimated_total_kes <= (threshold->>'maximum_kes')::NUMERIC)
      )
  ) THEN RAISE EXCEPTION 'The procurement method does not match the institution configured thresholds.'; END IF;
  v_number := app_security.next_procurement_number(p_tenant_id, 'rfq');
  INSERT INTO public.procurement_rfqs (tenant_id, rfq_number, requisition_id, procurement_method, title, instructions, delivery_terms, closing_at, created_by)
  VALUES (p_tenant_id, v_number, p_requisition_id, trim(p_procurement_method), trim(p_title), trim(p_instructions), trim(p_delivery_terms), p_closing_at, auth.uid())
  RETURNING id INTO v_id;
  FOREACH v_supplier IN ARRAY p_supplier_ids LOOP
    INSERT INTO public.procurement_rfq_suppliers (tenant_id, rfq_id, supplier_id)
    VALUES (p_tenant_id, v_id, v_supplier);
  END LOOP;
  UPDATE public.purchase_requisitions SET status = 'ordered', updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_requisition_id;
  UPDATE public.procurement_plan_lines line SET progress_status='tendering'
  FROM public.purchase_requisitions req
  WHERE req.tenant_id=p_tenant_id AND req.id=p_requisition_id
    AND req.tenant_id=line.tenant_id AND req.plan_line_id=line.id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_procurement_rfq(p_tenant_id UUID, p_rfq_id UUID)
RETURNS VOID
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
  UPDATE public.procurement_rfqs SET status='closed'
  WHERE tenant_id=p_tenant_id AND id=p_rfq_id AND status='issued';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an issued RFQ can be closed.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_procurement_quotation(
  p_tenant_id UUID, p_rfq_id UUID, p_supplier_id UUID, p_quotation_reference TEXT,
  p_validity_days INTEGER, p_subtotal_kes NUMERIC, p_tax_kes NUMERIC, p_delivery_days INTEGER,
  p_payment_terms TEXT, p_attachments JSONB, p_lines JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID; v_line JSONB; v_total NUMERIC;
        v_computed_subtotal NUMERIC := 0; v_computed_tax NUMERIC := 0;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.procurement_rfqs rfq JOIN public.procurement_rfq_suppliers invited ON invited.tenant_id=rfq.tenant_id AND invited.rfq_id=rfq.id AND invited.supplier_id=p_supplier_id WHERE rfq.tenant_id=p_tenant_id AND rfq.id=p_rfq_id AND rfq.status='issued' AND rfq.closing_at>now()) THEN
    RAISE EXCEPTION 'Quotation is not accepted for this supplier or RFQ.';
  END IF;
  IF jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines)=0
    OR jsonb_typeof(p_attachments) IS DISTINCT FROM 'array'
    OR p_validity_days <= 0 OR p_subtotal_kes < 0 OR p_tax_kes < 0 OR p_delivery_days < 0 THEN
    RAISE EXCEPTION 'Enter valid quotation amounts, delivery terms, and line items.';
  END IF;
  IF jsonb_array_length(p_lines) <> (
    SELECT count(*) FROM public.purchase_requisition_lines line
    JOIN public.procurement_rfqs rfq ON rfq.tenant_id=line.tenant_id AND rfq.requisition_id=line.requisition_id
    WHERE line.tenant_id=p_tenant_id AND rfq.id=p_rfq_id
  ) THEN RAISE EXCEPTION 'A quotation must include each requested line exactly once.'; END IF;
  v_total := p_subtotal_kes + p_tax_kes;
  INSERT INTO public.procurement_quotations (
    tenant_id, rfq_id, supplier_id, quotation_reference, validity_days, subtotal_kes, tax_kes, total_kes,
    delivery_days, payment_terms, attachments, recorded_by
  ) VALUES (
    p_tenant_id, p_rfq_id, p_supplier_id, trim(p_quotation_reference), p_validity_days,
    p_subtotal_kes, p_tax_kes, v_total, p_delivery_days, trim(p_payment_terms), COALESCE(p_attachments,'[]'::JSONB), auth.uid()
  ) RETURNING id INTO v_id;
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    IF (v_line->>'quantity')::NUMERIC <= 0 OR (v_line->>'unit_price_kes')::NUMERIC < 0
      OR NOT EXISTS (SELECT 1 FROM public.purchase_requisition_lines line JOIN public.procurement_rfqs rfq ON rfq.tenant_id=line.tenant_id AND rfq.requisition_id=line.requisition_id WHERE line.tenant_id=p_tenant_id AND line.id=(v_line->>'requisition_line_id')::UUID AND rfq.id=p_rfq_id AND line.quantity=(v_line->>'quantity')::NUMERIC) THEN
      RAISE EXCEPTION 'Quotation lines must match requisition lines and contain valid quantities/prices.';
    END IF;
    v_computed_subtotal := v_computed_subtotal + (v_line->>'quantity')::NUMERIC * (v_line->>'unit_price_kes')::NUMERIC;
    v_computed_tax := v_computed_tax + round((v_line->>'quantity')::NUMERIC * (v_line->>'unit_price_kes')::NUMERIC * COALESCE((v_line->>'tax_rate')::NUMERIC,0)/100,2);
    INSERT INTO public.procurement_quotation_lines (
      tenant_id, quotation_id, requisition_line_id, description, quantity, unit_price_kes, tax_rate, line_total_kes
    ) VALUES (
      p_tenant_id, v_id, (v_line->>'requisition_line_id')::UUID, trim(v_line->>'description'),
      (v_line->>'quantity')::NUMERIC, (v_line->>'unit_price_kes')::NUMERIC,
      COALESCE((v_line->>'tax_rate')::NUMERIC,0),
      round((v_line->>'quantity')::NUMERIC * (v_line->>'unit_price_kes')::NUMERIC * (1 + COALESCE((v_line->>'tax_rate')::NUMERIC,0)/100),2)
    );
  END LOOP;
  IF abs(v_computed_subtotal-p_subtotal_kes)>0.01 OR abs(v_computed_tax-p_tax_kes)>0.01 THEN
    RAISE EXCEPTION 'Quotation line totals must match the submitted subtotal and tax.';
  END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_procurement_evaluation_committee(
  p_tenant_id UUID, p_rfq_id UUID, p_committee_name TEXT, p_meeting_date DATE,
  p_minutes TEXT, p_members JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID; v_member JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF jsonb_typeof(p_members) IS DISTINCT FROM 'array' OR jsonb_array_length(p_members)<3
    OR length(trim(p_minutes))<3 THEN RAISE EXCEPTION 'Record committee minutes and at least three committee members.'; END IF;
  INSERT INTO public.procurement_evaluation_committees (tenant_id, rfq_id, committee_name, meeting_date, minutes, created_by)
  VALUES (p_tenant_id, p_rfq_id, trim(p_committee_name), p_meeting_date, trim(p_minutes), auth.uid())
  RETURNING id INTO v_id;
  FOR v_member IN SELECT value FROM jsonb_array_elements(p_members)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.tenant_memberships membership
      WHERE membership.tenant_id=p_tenant_id AND membership.user_id=(v_member->>'user_id')::UUID
        AND membership.status='active'
        AND EXISTS (SELECT 1 FROM public.staff_profiles staff WHERE staff.tenant_id=membership.tenant_id AND staff.user_id=membership.user_id AND staff.status IN ('active','on_leave'))
    ) THEN RAISE EXCEPTION 'Every evaluation committee member must be an active tenant member.'; END IF;
    INSERT INTO public.procurement_evaluation_members (tenant_id, committee_id, user_id, role_name)
    VALUES (p_tenant_id, v_id, (v_member->>'user_id')::UUID, trim(v_member->>'role_name'));
  END LOOP;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.declare_procurement_conflict(
  p_tenant_id UUID, p_committee_id UUID, p_has_conflict BOOLEAN, p_declaration TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF length(trim(p_declaration))<3 THEN RAISE EXCEPTION 'Enter a conflict-of-interest declaration.'; END IF;
  INSERT INTO public.procurement_conflict_declarations (tenant_id, committee_id, user_id, has_conflict, declaration)
  VALUES (p_tenant_id, p_committee_id, auth.uid(), p_has_conflict, trim(p_declaration))
  ON CONFLICT (tenant_id, committee_id, user_id) DO UPDATE SET
    has_conflict=EXCLUDED.has_conflict, declaration=EXCLUDED.declaration, declared_at=now()
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.evaluate_procurement_quotation(
  p_tenant_id UUID, p_quotation_id UUID, p_committee_id UUID,
  p_technical_score NUMERIC, p_financial_score NUMERIC, p_recommendation TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_total NUMERIC; v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.procurement_evaluation_members member
    JOIN public.procurement_conflict_declarations declaration
      ON declaration.tenant_id=member.tenant_id AND declaration.committee_id=member.committee_id AND declaration.user_id=member.user_id
    JOIN public.procurement_quotations quote
      ON quote.tenant_id=member.tenant_id AND quote.id=p_quotation_id
    JOIN public.procurement_evaluation_committees committee
      ON committee.tenant_id=member.tenant_id AND committee.id=member.committee_id
    WHERE member.tenant_id=p_tenant_id AND member.committee_id=p_committee_id
      AND member.user_id=auth.uid() AND declaration.has_conflict=false
      AND committee.rfq_id=quote.rfq_id AND quote.status IN ('submitted','evaluated')
  ) THEN RAISE EXCEPTION 'Only a committee member with a no-conflict declaration may evaluate a quotation.'; END IF;
  IF p_technical_score NOT BETWEEN 0 AND 100 OR p_financial_score NOT BETWEEN 0 AND 100
    OR length(trim(p_recommendation))<3 THEN RAISE EXCEPTION 'Provide valid evaluation scores and recommendation.'; END IF;
  v_total := round((p_technical_score + p_financial_score)/2,2);
  INSERT INTO public.procurement_quotation_evaluations (tenant_id, quotation_id, committee_id, evaluator_id, technical_score, financial_score, total_score, recommendation)
  VALUES (p_tenant_id, p_quotation_id, p_committee_id, auth.uid(), p_technical_score, p_financial_score, v_total, trim(p_recommendation))
  ON CONFLICT (tenant_id, quotation_id, evaluator_id) DO UPDATE SET
    technical_score=EXCLUDED.technical_score, financial_score=EXCLUDED.financial_score,
    total_score=EXCLUDED.total_score, recommendation=EXCLUDED.recommendation, evaluated_at=now()
  RETURNING id INTO v_id;
  UPDATE public.procurement_quotations SET status='evaluated' WHERE tenant_id=p_tenant_id AND id=p_quotation_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.recommend_procurement_award(
  p_tenant_id UUID, p_rfq_id UUID, p_quotation_id UUID, p_committee_id UUID, p_recommendation TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF length(trim(p_recommendation))<3 OR NOT EXISTS (
    SELECT 1 FROM public.procurement_quotation_evaluations evaluation
    JOIN public.procurement_quotations quote ON quote.tenant_id=evaluation.tenant_id AND quote.id=evaluation.quotation_id
    JOIN public.procurement_evaluation_committees committee ON committee.tenant_id=evaluation.tenant_id AND committee.id=evaluation.committee_id
    WHERE evaluation.tenant_id=p_tenant_id AND evaluation.quotation_id=p_quotation_id
      AND evaluation.committee_id=p_committee_id AND committee.rfq_id=quote.rfq_id AND quote.rfq_id=p_rfq_id
  ) OR NOT EXISTS (
    SELECT 1 FROM public.procurement_evaluation_members member
    JOIN public.procurement_conflict_declarations declaration
      ON declaration.tenant_id=member.tenant_id AND declaration.committee_id=member.committee_id AND declaration.user_id=member.user_id
    WHERE member.tenant_id=p_tenant_id AND member.committee_id=p_committee_id
      AND declaration.has_conflict=false
  ) OR EXISTS (
    SELECT 1 FROM public.procurement_evaluation_members member
    JOIN public.procurement_conflict_declarations declaration
      ON declaration.tenant_id=member.tenant_id AND declaration.committee_id=member.committee_id AND declaration.user_id=member.user_id
    WHERE member.tenant_id=p_tenant_id AND member.committee_id=p_committee_id
      AND declaration.has_conflict=false
      AND NOT EXISTS (SELECT 1 FROM public.procurement_quotation_evaluations evaluation
        WHERE evaluation.tenant_id=member.tenant_id AND evaluation.committee_id=member.committee_id
          AND evaluation.quotation_id=p_quotation_id AND evaluation.evaluator_id=member.user_id)
  ) OR EXISTS (
    SELECT 1 FROM public.procurement_evaluation_members member
    WHERE member.tenant_id=p_tenant_id AND member.committee_id=p_committee_id
      AND NOT EXISTS (SELECT 1 FROM public.procurement_conflict_declarations declaration WHERE declaration.tenant_id=member.tenant_id AND declaration.committee_id=member.committee_id AND declaration.user_id=member.user_id)
  ) THEN RAISE EXCEPTION 'Complete committee evaluations and conflict declarations before recommending an award.'; END IF;
  INSERT INTO public.procurement_award_recommendations (tenant_id, rfq_id, quotation_id, committee_id, recommendation, recommended_by)
  VALUES (p_tenant_id, p_rfq_id, p_quotation_id, p_committee_id, trim(p_recommendation), auth.uid())
  RETURNING id INTO v_id;
  UPDATE public.procurement_quotations SET status='recommended' WHERE tenant_id=p_tenant_id AND id=p_quotation_id;
  UPDATE public.procurement_rfqs SET status='evaluated' WHERE tenant_id=p_tenant_id AND id=p_rfq_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_procurement_award(
  p_tenant_id UUID, p_award_id UUID, p_approve BOOLEAN, p_decision_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_award public.procurement_award_recommendations%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  SELECT * INTO v_award FROM public.procurement_award_recommendations WHERE tenant_id=p_tenant_id AND id=p_award_id FOR UPDATE;
  IF NOT FOUND OR v_award.status<>'pending' OR v_award.recommended_by=auth.uid() THEN
    RAISE EXCEPTION 'Award must be pending and approved by a different authorized officer.';
  END IF;
  IF NOT p_approve AND length(trim(COALESCE(p_decision_notes,'')))<3 THEN
    RAISE EXCEPTION 'Enter a reason for rejecting the award recommendation.';
  END IF;
  UPDATE public.procurement_award_recommendations SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    decided_by=auth.uid(), decision_notes=NULLIF(trim(p_decision_notes),''), decided_at=now()
  WHERE tenant_id=p_tenant_id AND id=p_award_id;
  UPDATE public.procurement_rfqs SET status=CASE WHEN p_approve THEN 'awarded' ELSE 'evaluated' END
  WHERE tenant_id=p_tenant_id AND id=v_award.rfq_id;
  IF p_approve THEN
    UPDATE public.procurement_quotations SET status=CASE WHEN id=v_award.quotation_id THEN 'awarded' ELSE 'unsuccessful' END
    WHERE tenant_id=p_tenant_id AND rfq_id=v_award.rfq_id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_procurement_order(
  p_tenant_id UUID, p_award_id UUID, p_order_type TEXT, p_order_date DATE,
  p_delivery_date DATE, p_delivery_terms TEXT, p_payment_terms TEXT,
  p_delivery_address TEXT, p_institution_signatory TEXT, p_supplier_signatory TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_award public.procurement_award_recommendations%ROWTYPE;
  v_quote public.procurement_quotations%ROWTYPE;
  v_supplier UUID;
  v_order UUID;
  v_number TEXT;
  v_line RECORD;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  SELECT * INTO v_award FROM public.procurement_award_recommendations WHERE tenant_id=p_tenant_id AND id=p_award_id AND status='approved';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only an approved award can produce an order.'; END IF;
  SELECT * INTO v_quote FROM public.procurement_quotations WHERE tenant_id=p_tenant_id AND id=v_award.quotation_id;
  v_supplier := v_quote.supplier_id;
  IF p_order_type NOT IN ('PO','LPO') OR p_order_date IS NULL OR p_delivery_date<p_order_date
    OR length(trim(p_delivery_terms))<2 OR length(trim(p_payment_terms))<2 OR length(trim(p_delivery_address))<3 THEN
    RAISE EXCEPTION 'Complete order type, dates, terms, and delivery address.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.procurement_orders WHERE tenant_id=p_tenant_id AND award_recommendation_id=p_award_id) THEN
    RAISE EXCEPTION 'An order already exists for this award.';
  END IF;
  v_number := app_security.next_procurement_number(p_tenant_id, CASE WHEN p_order_type='LPO' THEN 'lpo' ELSE 'order' END);
  INSERT INTO public.procurement_orders (
    tenant_id, order_number, order_type, award_recommendation_id, supplier_id, order_date, delivery_date,
    delivery_terms, payment_terms, delivery_address, institution_signatory, supplier_signatory,
    subtotal_kes, tax_kes, total_kes, created_by
  ) VALUES (
    p_tenant_id, v_number, p_order_type, p_award_id, v_supplier, p_order_date, p_delivery_date,
    trim(p_delivery_terms), trim(p_payment_terms), trim(p_delivery_address), NULLIF(trim(p_institution_signatory),''),
    NULLIF(trim(p_supplier_signatory),''),
    v_quote.subtotal_kes, v_quote.tax_kes, v_quote.total_kes, auth.uid()
  ) RETURNING id INTO v_order;
  FOR v_line IN SELECT * FROM public.procurement_quotation_lines WHERE tenant_id=p_tenant_id AND quotation_id=v_quote.id
  LOOP
    INSERT INTO public.procurement_order_lines (tenant_id, order_id, requisition_line_id, description, quantity, unit_price_kes, tax_rate)
    VALUES (p_tenant_id, v_order, v_line.requisition_line_id, v_line.description, v_line.quantity, v_line.unit_price_kes, v_line.tax_rate);
  END LOOP;
  RETURN v_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_procurement_order(
  p_tenant_id UUID, p_order_id UUID, p_approve BOOLEAN, p_decision_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_order public.procurement_orders%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  SELECT * INTO v_order FROM public.procurement_orders WHERE tenant_id=p_tenant_id AND id=p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status<>'pending_approval' OR v_order.created_by=auth.uid() THEN
    RAISE EXCEPTION 'The order must be pending and decided by a different authorized officer.';
  END IF;
  IF NOT p_approve AND length(trim(COALESCE(p_decision_notes,'')))<3 THEN RAISE EXCEPTION 'Enter a reason for rejecting the order.'; END IF;
  UPDATE public.procurement_orders SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    approved_by=CASE WHEN p_approve THEN auth.uid() ELSE NULL END,
    approved_at=CASE WHEN p_approve THEN now() ELSE NULL END
  WHERE tenant_id=p_tenant_id AND id=p_order_id;
  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), CASE WHEN p_approve THEN 'procurement.order.approve' ELSE 'procurement.order.reject' END,
    'inventory', 'procurement_order', p_order_id, jsonb_build_object('reason',NULLIF(trim(p_decision_notes),'')));
  IF p_approve THEN
    UPDATE public.procurement_plan_lines line SET progress_status='ordered'
    FROM public.purchase_requisitions req
    JOIN public.procurement_rfqs rfq ON rfq.tenant_id=req.tenant_id AND rfq.requisition_id=req.id
    JOIN public.procurement_award_recommendations award ON award.tenant_id=rfq.tenant_id AND award.rfq_id=rfq.id
    WHERE award.tenant_id=p_tenant_id AND award.id=v_order.award_recommendation_id
      AND req.tenant_id=line.tenant_id AND req.plan_line_id=line.id;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.dispatch_procurement_order(
  p_tenant_id UUID, p_order_id UUID, p_dispatch_reference TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_order public.procurement_orders%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  SELECT * INTO v_order FROM public.procurement_orders WHERE tenant_id=p_tenant_id AND id=p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status<>'approved' OR length(trim(p_dispatch_reference))<2 THEN
    RAISE EXCEPTION 'Only approved orders with a dispatch reference can be dispatched.';
  END IF;
  UPDATE public.procurement_orders SET status='dispatched', dispatch_reference=trim(p_dispatch_reference), dispatched_at=now()
  WHERE tenant_id=p_tenant_id AND id=p_order_id;
  INSERT INTO public.audit_logs (tenant_id,actor_user_id,action,module_code,entity_type,entity_id,new_values)
  VALUES (p_tenant_id,auth.uid(),'procurement.order.dispatch','inventory','procurement_order',p_order_id,
    jsonb_build_object('dispatch_reference',trim(p_dispatch_reference)));
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_procurement_order(
  p_tenant_id UUID, p_order_id UUID
)
RETURNS VOID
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
  UPDATE public.procurement_orders order_record SET status='completed'
  WHERE order_record.tenant_id=p_tenant_id AND order_record.id=p_order_id
    AND order_record.status='received'
    AND NOT EXISTS (
      SELECT 1 FROM public.procurement_order_lines line
      WHERE line.tenant_id=p_tenant_id AND line.order_id=p_order_id AND line.quantity_received<line.quantity
    );
  IF NOT FOUND THEN RAISE EXCEPTION 'Only fully received orders can be completed.'; END IF;
  INSERT INTO public.audit_logs (tenant_id,actor_user_id,action,module_code,entity_type,entity_id)
  VALUES (p_tenant_id,auth.uid(),'procurement.order.complete','inventory','procurement_order',p_order_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.record_procurement_goods_receipt(
  p_tenant_id UUID, p_order_id UUID, p_delivery_note_number TEXT, p_received_on DATE,
  p_inspection_committee TEXT, p_inspection_report TEXT, p_status TEXT,
  p_discrepancy_notes TEXT, p_lines JSONB, p_attachments JSONB DEFAULT '[]'::JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.procurement_orders%ROWTYPE;
  v_receipt UUID;
  v_number TEXT;
  v_line JSONB;
  v_order_line public.procurement_order_lines%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
    OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  SELECT * INTO v_order FROM public.procurement_orders WHERE tenant_id=p_tenant_id AND id=p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.status NOT IN ('approved','dispatched','partially_received') THEN
    RAISE EXCEPTION 'Only approved and dispatched orders can be received.';
  END IF;
  IF p_status NOT IN ('accepted','partially_accepted','rejected') OR p_received_on IS NULL
    OR length(trim(p_inspection_committee))<3 OR length(trim(p_inspection_report))<3
    OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lines)=0 THEN
    RAISE EXCEPTION 'Enter receipt date, inspection details, a valid acceptance decision, and received lines.';
  END IF;
  v_number := app_security.next_procurement_number(p_tenant_id,'receipt');
  INSERT INTO public.procurement_goods_receipts (
    tenant_id, order_id, receipt_number, delivery_note_number, received_on, receiving_officer_id,
    inspection_committee, inspection_report, status, discrepancy_notes, attachments
  ) VALUES (
    p_tenant_id, p_order_id, v_number, NULLIF(trim(p_delivery_note_number),''), p_received_on,
    auth.uid(), trim(p_inspection_committee), trim(p_inspection_report), p_status,
    NULLIF(trim(p_discrepancy_notes),''), COALESCE(p_attachments,'[]'::JSONB)
  ) RETURNING id INTO v_receipt;
  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    SELECT * INTO v_order_line FROM public.procurement_order_lines
    WHERE tenant_id=p_tenant_id AND id=(v_line->>'order_line_id')::UUID AND order_id=p_order_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Receipt references an order line that does not belong to this order.'; END IF;
    IF COALESCE((v_line->>'quantity_delivered')::NUMERIC,0)<=0
      OR (v_line->>'quantity_delivered')::NUMERIC > v_order_line.quantity-v_order_line.quantity_received
      OR COALESCE((v_line->>'quantity_accepted')::NUMERIC,0)<0
      OR COALESCE((v_line->>'quantity_rejected')::NUMERIC,0)<0
      OR (v_line->>'quantity_accepted')::NUMERIC+(v_line->>'quantity_rejected')::NUMERIC<>(v_line->>'quantity_delivered')::NUMERIC THEN
      RAISE EXCEPTION 'Receipt quantities must be positive, within the order balance, and fully accepted or rejected.';
    END IF;
    INSERT INTO public.procurement_goods_receipt_lines (
      tenant_id, receipt_id, order_line_id, quantity_delivered, quantity_accepted, quantity_rejected, condition_notes
    ) VALUES (
      p_tenant_id, v_receipt, v_order_line.id, (v_line->>'quantity_delivered')::NUMERIC,
      (v_line->>'quantity_accepted')::NUMERIC, (v_line->>'quantity_rejected')::NUMERIC,
      trim(COALESCE(v_line->>'condition_notes',''))
    );
    UPDATE public.procurement_order_lines SET quantity_received=quantity_received+(v_line->>'quantity_accepted')::NUMERIC
    WHERE tenant_id=p_tenant_id AND id=v_order_line.id;
  END LOOP;
  IF p_status='accepted' AND EXISTS (
    SELECT 1 FROM public.procurement_goods_receipt_lines line
    WHERE line.tenant_id=p_tenant_id AND line.receipt_id=v_receipt AND line.quantity_rejected>0
  ) THEN RAISE EXCEPTION 'An accepted receipt cannot include rejected quantities.'; END IF;
  IF p_status='rejected' AND EXISTS (
    SELECT 1 FROM public.procurement_goods_receipt_lines line
    WHERE line.tenant_id=p_tenant_id AND line.receipt_id=v_receipt AND line.quantity_accepted>0
  ) THEN RAISE EXCEPTION 'A rejected receipt cannot include accepted quantities.'; END IF;
  IF p_status='partially_accepted' AND NOT EXISTS (
    SELECT 1 FROM public.procurement_goods_receipt_lines line
    WHERE line.tenant_id=p_tenant_id AND line.receipt_id=v_receipt AND line.quantity_rejected>0
  ) THEN RAISE EXCEPTION 'A partially accepted receipt must include rejected quantities.'; END IF;
  UPDATE public.procurement_orders SET status=CASE
    WHEN NOT EXISTS (SELECT 1 FROM public.procurement_order_lines line WHERE line.tenant_id=p_tenant_id AND line.order_id=p_order_id AND line.quantity_received<line.quantity) THEN 'received'
    ELSE 'partially_received' END
  WHERE tenant_id=p_tenant_id AND id=p_order_id;
  UPDATE public.procurement_plan_lines line SET progress_status=CASE
    WHEN order_record.status='received' THEN 'completed' ELSE 'partially_received' END
  FROM public.purchase_requisitions req
  JOIN public.procurement_rfqs rfq ON rfq.tenant_id=req.tenant_id AND rfq.requisition_id=req.id
  JOIN public.procurement_award_recommendations award ON award.tenant_id=rfq.tenant_id AND award.rfq_id=rfq.id
  JOIN public.procurement_orders order_record ON order_record.tenant_id=award.tenant_id
    AND order_record.award_recommendation_id=award.id
  WHERE order_record.tenant_id=p_tenant_id AND order_record.id=p_order_id
    AND req.tenant_id=line.tenant_id AND req.plan_line_id=line.id;
  UPDATE public.purchase_requisitions req SET status='received', updated_at=now()
  FROM public.procurement_orders order_record
  JOIN public.procurement_award_recommendations award ON award.tenant_id=order_record.tenant_id
    AND award.id=order_record.award_recommendation_id
  JOIN public.procurement_rfqs rfq ON rfq.tenant_id=award.tenant_id AND rfq.id=award.rfq_id
  WHERE order_record.tenant_id=p_tenant_id AND order_record.id=p_order_id
    AND order_record.status='received' AND req.tenant_id=rfq.tenant_id AND req.id=rfq.requisition_id;
  INSERT INTO public.procurement_supplier_performance (
    tenant_id, supplier_id, order_id, receipt_id, on_time, accepted_quantity, rejected_quantity, delivery_score
  )
  SELECT p_tenant_id, v_order.supplier_id, p_order_id, v_receipt,
    p_received_on <= v_order.delivery_date,
    COALESCE(sum(line.quantity_accepted),0),
    COALESCE(sum(line.quantity_rejected),0),
    round(
      100 * COALESCE(sum(line.quantity_accepted),0)
      / NULLIF(COALESCE(sum(line.quantity_delivered),0),0)
      * CASE WHEN p_received_on <= v_order.delivery_date THEN 1 ELSE 0.8 END,
      2
    )
  FROM public.procurement_goods_receipt_lines line
  WHERE line.tenant_id=p_tenant_id AND line.receipt_id=v_receipt;
  RETURN v_receipt;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_procurement_generated_document(
  p_tenant_id UUID, p_document_type TEXT, p_reference_number TEXT,
  p_entity_type TEXT, p_entity_id UUID, p_snapshot JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id,'inventory')
    OR NOT app_security.has_permission(p_tenant_id,'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF p_document_type NOT IN ('procurement_plan','purchase_requisition','rfq','quotation_comparison','evaluation_report','lpo','purchase_order','goods_received_note','inspection_report','committee_minutes','supplier_correspondence','procurement_completion')
    OR jsonb_typeof(p_snapshot) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Choose a supported procurement document and valid snapshot.';
  END IF;
  IF NOT (
    (p_entity_type='plan' AND EXISTS (SELECT 1 FROM public.procurement_plans WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='requisition' AND EXISTS (SELECT 1 FROM public.purchase_requisitions WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='rfq' AND EXISTS (SELECT 1 FROM public.procurement_rfqs WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='quotation' AND EXISTS (SELECT 1 FROM public.procurement_quotations WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='purchase_order' AND EXISTS (SELECT 1 FROM public.procurement_orders WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='goods_receipt' AND EXISTS (SELECT 1 FROM public.procurement_goods_receipts WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='supplier' AND EXISTS (SELECT 1 FROM public.suppliers WHERE tenant_id=p_tenant_id AND id=p_entity_id))
  ) THEN RAISE EXCEPTION 'The document entity does not belong to this institution.'; END IF;
  INSERT INTO public.procurement_generated_documents (tenant_id, document_type, reference_number, entity_type, entity_id, snapshot, generated_by)
  VALUES (p_tenant_id, p_document_type, trim(p_reference_number), trim(p_entity_type), p_entity_id, p_snapshot, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_procurement_attachment(
  p_tenant_id UUID, p_entity_type TEXT, p_entity_id UUID, p_storage_path TEXT,
  p_file_name TEXT, p_content_type TEXT, p_size_bytes BIGINT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id,'inventory')
    OR NOT app_security.has_permission(p_tenant_id,'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF p_entity_type NOT IN ('plan','requisition','rfq','quotation','purchase_order','goods_receipt','supplier')
    OR split_part(p_storage_path,'/',1)<>p_tenant_id::TEXT
    OR split_part(p_storage_path,'/',2)<>p_entity_type
    OR split_part(p_storage_path,'/',3)<>p_entity_id::TEXT
    OR p_size_bytes<=0 OR p_size_bytes>10485760
    OR length(trim(p_file_name)) NOT BETWEEN 1 AND 255 THEN
    RAISE EXCEPTION 'Procurement attachment metadata is invalid.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM storage.objects object
    WHERE object.bucket_id='procurement-documents' AND object.name=p_storage_path
  ) THEN RAISE EXCEPTION 'The uploaded procurement attachment was not found in private storage.'; END IF;
  IF NOT (
    (p_entity_type='plan' AND EXISTS (SELECT 1 FROM public.procurement_plans WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='requisition' AND EXISTS (SELECT 1 FROM public.purchase_requisitions WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='rfq' AND EXISTS (SELECT 1 FROM public.procurement_rfqs WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='quotation' AND EXISTS (SELECT 1 FROM public.procurement_quotations WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='purchase_order' AND EXISTS (SELECT 1 FROM public.procurement_orders WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='goods_receipt' AND EXISTS (SELECT 1 FROM public.procurement_goods_receipts WHERE tenant_id=p_tenant_id AND id=p_entity_id))
    OR (p_entity_type='supplier' AND EXISTS (SELECT 1 FROM public.suppliers WHERE tenant_id=p_tenant_id AND id=p_entity_id))
  ) THEN RAISE EXCEPTION 'The attachment entity does not belong to this institution.'; END IF;
  INSERT INTO public.procurement_attachments (tenant_id, entity_type, entity_id, storage_path, file_name, content_type, size_bytes, uploaded_by)
  VALUES (p_tenant_id, p_entity_type, p_entity_id, p_storage_path, trim(p_file_name), p_content_type, p_size_bytes, auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.next_procurement_number(UUID,TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_procurement_workspace(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_procurement_settings(UUID,JSONB,JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_procurement_category(UUID,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_procurement_plan(UUID,TEXT,UUID,UUID,DATE,DATE,JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_purchase_requisition(UUID,UUID,UUID,UUID,DATE,TEXT,JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.register_procurement_supplier(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,DATE,JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_procurement_rfq(UUID,UUID,TEXT,TEXT,TEXT,TEXT,TIMESTAMPTZ,UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_procurement_quotation(UUID,UUID,UUID,TEXT,INTEGER,NUMERIC,NUMERIC,INTEGER,TEXT,JSONB,JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_procurement_evaluation_committee(UUID,UUID,TEXT,DATE,TEXT,JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.declare_procurement_conflict(UUID,UUID,BOOLEAN,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.evaluate_procurement_quotation(UUID,UUID,UUID,NUMERIC,NUMERIC,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.recommend_procurement_award(UUID,UUID,UUID,UUID,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_procurement_award(UUID,UUID,BOOLEAN,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_procurement_order(UUID,UUID,TEXT,DATE,DATE,TEXT,TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_procurement_order(UUID,UUID,BOOLEAN,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_procurement_goods_receipt(UUID,UUID,TEXT,DATE,TEXT,TEXT,TEXT,TEXT,JSONB,JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_procurement_generated_document(UUID,TEXT,TEXT,TEXT,UUID,JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.register_procurement_attachment(UUID,TEXT,UUID,TEXT,TEXT,TEXT,BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_procurement_plan(UUID,UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_procurement_plan(UUID,UUID,BOOLEAN,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_procurement_plan_progress(UUID,UUID,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dispatch_procurement_order(UUID,UUID,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_procurement_order(UUID,UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_procurement_supplier_status(UUID,UUID,TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_procurement_rfq(UUID,UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_procurement_workspace(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_procurement_settings(UUID,JSONB,JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_procurement_category(UUID,TEXT,TEXT,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_procurement_plan(UUID,TEXT,UUID,UUID,DATE,DATE,JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_purchase_requisition(UUID,UUID,UUID,UUID,DATE,TEXT,JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_procurement_supplier(UUID,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,TEXT,DATE,JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_procurement_rfq(UUID,UUID,TEXT,TEXT,TEXT,TEXT,TIMESTAMPTZ,UUID[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_procurement_quotation(UUID,UUID,UUID,TEXT,INTEGER,NUMERIC,NUMERIC,INTEGER,TEXT,JSONB,JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_procurement_evaluation_committee(UUID,UUID,TEXT,DATE,TEXT,JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.declare_procurement_conflict(UUID,UUID,BOOLEAN,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.evaluate_procurement_quotation(UUID,UUID,UUID,NUMERIC,NUMERIC,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.recommend_procurement_award(UUID,UUID,UUID,UUID,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_procurement_award(UUID,UUID,BOOLEAN,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_procurement_order(UUID,UUID,TEXT,DATE,DATE,TEXT,TEXT,TEXT,TEXT,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_procurement_order(UUID,UUID,BOOLEAN,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_procurement_goods_receipt(UUID,UUID,TEXT,DATE,TEXT,TEXT,TEXT,TEXT,JSONB,JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_procurement_generated_document(UUID,TEXT,TEXT,TEXT,UUID,JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_procurement_attachment(UUID,TEXT,UUID,TEXT,TEXT,TEXT,BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_procurement_plan(UUID,UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_procurement_plan(UUID,UUID,BOOLEAN,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_procurement_plan_progress(UUID,UUID,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_procurement_order(UUID,UUID,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_procurement_order(UUID,UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_procurement_supplier_status(UUID,UUID,TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_procurement_rfq(UUID,UUID) TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'procurement-documents','procurement-documents',false,10485760,
  ARRAY['application/pdf','image/jpeg','image/png','image/webp','text/plain','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
)
ON CONFLICT (id) DO UPDATE SET public=false, file_size_limit=10485760, allowed_mime_types=EXCLUDED.allowed_mime_types;

CREATE POLICY procurement_documents_upload
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id='procurement-documents'
    AND CASE WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN app_security.is_module_enabled(((storage.foldername(name))[1])::UUID,'inventory')
        AND app_security.has_permission(((storage.foldername(name))[1])::UUID,'inventory.manage')
      ELSE false END
  );
CREATE POLICY procurement_documents_read
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id='procurement-documents'
    AND CASE WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN app_security.is_module_enabled(((storage.foldername(name))[1])::UUID,'inventory')
        AND app_security.has_permission(((storage.foldername(name))[1])::UUID,'inventory.manage')
      ELSE false END
  );
CREATE POLICY procurement_documents_remove
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id='procurement-documents'
    AND CASE WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN app_security.is_module_enabled(((storage.foldername(name))[1])::UUID,'inventory')
        AND app_security.has_permission(((storage.foldername(name))[1])::UUID,'inventory.manage')
      ELSE false END
  );
