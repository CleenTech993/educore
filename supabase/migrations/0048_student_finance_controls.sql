ALTER TABLE public.fee_structures
  ADD COLUMN IF NOT EXISTS intake_id UUID,
  ADD COLUMN IF NOT EXISTS student_category_id UUID;

CREATE TABLE IF NOT EXISTS public.student_finance_categories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

ALTER TABLE public.fee_structures
  ADD CONSTRAINT fee_structures_intake_fk
    FOREIGN KEY (tenant_id, intake_id) REFERENCES public.intakes(tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE public.fee_structures
  ADD CONSTRAINT fee_structures_category_fk
    FOREIGN KEY (tenant_id, student_category_id)
    REFERENCES public.student_finance_categories(tenant_id, id) ON DELETE RESTRICT;

CREATE TABLE public.fee_payment_schedules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  fee_structure_id UUID NOT NULL,
  instalment_number INTEGER NOT NULL CHECK (instalment_number > 0),
  due_date DATE NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes >= 0),
  description VARCHAR(180),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, fee_structure_id, instalment_number),
  FOREIGN KEY (tenant_id, fee_structure_id)
    REFERENCES public.fee_structures(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.student_invoice_adjustments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL,
  adjustment_type VARCHAR(16) NOT NULL CHECK (adjustment_type IN ('debit_note', 'credit_note', 'waiver')),
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  reason TEXT NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, invoice_id)
    REFERENCES public.student_invoices(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.student_payment_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  invoice_id UUID,
  total_amount_kes NUMERIC(12, 2) NOT NULL CHECK (total_amount_kes > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'completed')),
  reason TEXT,
  requested_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id)
    REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, invoice_id)
    REFERENCES public.student_invoices(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.student_payment_plan_installments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  plan_id UUID NOT NULL,
  installment_number INTEGER NOT NULL CHECK (installment_number > 0),
  due_date DATE NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  paid_amount_kes NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount_kes >= 0),
  status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'partial', 'paid', 'overdue')),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, plan_id, installment_number),
  FOREIGN KEY (tenant_id, plan_id)
    REFERENCES public.student_payment_plans(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.student_refund_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  payment_id UUID,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  reason TEXT NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'paid')),
  requested_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  paid_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ,
  bank_reference VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id)
    REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, payment_id)
    REFERENCES public.student_payments(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.student_financial_holds (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  hold_type VARCHAR(32) NOT NULL CHECK (hold_type IN (
    'registration', 'exam', 'graduation', 'certificate', 'accommodation', 'general'
  )),
  reason TEXT NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released')),
  placed_by UUID REFERENCES public.user_profiles(id),
  released_by UUID REFERENCES public.user_profiles(id),
  released_at TIMESTAMPTZ,
  release_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id)
    REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.student_finance_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_payment_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_invoice_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_payment_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_payment_plan_installments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_refund_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_financial_holds ENABLE ROW LEVEL SECURITY;

CREATE POLICY student_finance_categories_read
  ON public.student_finance_categories FOR SELECT
  USING (app_security.is_tenant_member(tenant_id) AND app_security.is_module_enabled(tenant_id, 'finance'));

CREATE POLICY student_finance_adjustments_read
  ON public.student_invoice_adjustments FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND (
      app_security.has_permission(tenant_id, 'finance.read')
      OR EXISTS (
        SELECT 1 FROM public.student_invoices invoice
        WHERE invoice.tenant_id = student_invoice_adjustments.tenant_id
          AND invoice.id = student_invoice_adjustments.invoice_id
          AND app_security.is_student_self(invoice.tenant_id, invoice.student_id)
      )
    )
  );

CREATE POLICY student_finance_plan_read
  ON public.student_payment_plans FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND (
      app_security.has_permission(tenant_id, 'finance.read')
      OR app_security.is_student_self(tenant_id, student_id)
    )
  );

CREATE POLICY student_finance_refunds_read
  ON public.student_refund_requests FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND (
      app_security.has_permission(tenant_id, 'finance.read')
      OR app_security.is_student_self(tenant_id, student_id)
    )
  );

CREATE POLICY student_finance_holds_read
  ON public.student_financial_holds FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND (
      app_security.has_permission(tenant_id, 'finance.read')
      OR app_security.is_student_self(tenant_id, student_id)
    )
  );

CREATE OR REPLACE FUNCTION public.create_student_finance_category(
  p_tenant_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_description TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_category_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_code IS NULL OR trim(p_code) !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$'
    OR p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Enter a valid category code and name.';
  END IF;

  INSERT INTO public.student_finance_categories (tenant_id, code, name, description)
  VALUES (p_tenant_id, upper(trim(p_code)), trim(p_name), NULLIF(trim(COALESCE(p_description, '')), ''))
  RETURNING id INTO v_category_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.student_category.create', 'finance',
    'student_finance_category', v_category_id,
    jsonb_build_object('code', upper(trim(p_code)), 'name', trim(p_name))
  );
  RETURN v_category_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_fee_structure(
  p_tenant_id UUID,
  p_programme_id UUID,
  p_academic_year_id UUID,
  p_academic_term_id UUID,
  p_intake_id UUID,
  p_student_category_id UUID,
  p_stage_number INTEGER,
  p_name TEXT,
  p_items JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_structure_id UUID;
  v_item JSONB;
  v_total NUMERIC(12, 2) := 0;
  v_category_id UUID;
  v_amount NUMERIC(12, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 2 AND 150
    OR p_stage_number IS NULL OR p_stage_number < 1
    OR p_items IS NULL OR jsonb_typeof(p_items) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_items) < 1 THEN
    RAISE EXCEPTION 'Enter a fee structure name, stage, and at least one fee item.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.programmes programme
    WHERE programme.tenant_id = p_tenant_id AND programme.id = p_programme_id
  ) THEN RAISE EXCEPTION 'Programme not found.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.academic_years academic_year
    WHERE academic_year.tenant_id = p_tenant_id AND academic_year.id = p_academic_year_id
  ) THEN RAISE EXCEPTION 'Academic year not found.'; END IF;
  IF p_academic_term_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.academic_terms academic_term
    WHERE academic_term.tenant_id = p_tenant_id AND academic_term.id = p_academic_term_id
  ) THEN RAISE EXCEPTION 'Academic term not found.'; END IF;
  IF p_intake_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.intakes intake
    WHERE intake.tenant_id = p_tenant_id AND intake.id = p_intake_id
  ) THEN RAISE EXCEPTION 'Intake not found.'; END IF;
  IF p_student_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.student_finance_categories category
    WHERE category.tenant_id = p_tenant_id AND category.id = p_student_category_id
  ) THEN RAISE EXCEPTION 'Student finance category not found.'; END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_category_id := (v_item->>'fee_category_id')::UUID;
    v_amount := COALESCE((v_item->>'amount_kes')::NUMERIC, -1);
    IF v_amount < 0 OR NOT EXISTS (
      SELECT 1 FROM public.fee_categories category
      WHERE category.tenant_id = p_tenant_id
        AND category.id = v_category_id
    ) THEN
      RAISE EXCEPTION 'Each fee item must reference a valid fee category and non-negative amount.';
    END IF;
    v_total := v_total + v_amount;
  END LOOP;

  INSERT INTO public.fee_structures (
    tenant_id, programme_id, academic_year_id, academic_term_id,
    intake_id, student_category_id, stage_number, name, total_amount_kes
  ) VALUES (
    p_tenant_id, p_programme_id, p_academic_year_id, p_academic_term_id,
    p_intake_id, p_student_category_id, p_stage_number, trim(p_name), v_total
  ) RETURNING id INTO v_structure_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    INSERT INTO public.fee_structure_items (
      tenant_id, fee_structure_id, fee_category_id, amount_kes, is_optional
    ) VALUES (
      p_tenant_id, v_structure_id, (v_item->>'fee_category_id')::UUID,
      (v_item->>'amount_kes')::NUMERIC,
      COALESCE((v_item->>'is_optional')::BOOLEAN, false)
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.fee_structure.create', 'finance',
    'fee_structure', v_structure_id,
    jsonb_build_object('name', trim(p_name), 'total_amount_kes', v_total)
  );
  RETURN v_structure_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.issue_student_invoice(
  p_tenant_id UUID,
  p_student_id UUID,
  p_academic_term_id UUID,
  p_fee_structure_id UUID,
  p_due_date DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoice_id UUID;
  v_structure public.fee_structures%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_invoice_number VARCHAR(50);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;

  SELECT student.* INTO v_student
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id AND student.id = p_student_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Student not found.'; END IF;

  SELECT structure.* INTO v_structure
  FROM public.fee_structures structure
  WHERE structure.tenant_id = p_tenant_id
    AND structure.id = p_fee_structure_id
    AND structure.is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active fee structure not found.'; END IF;
  IF v_structure.intake_id IS NOT NULL AND v_structure.intake_id <> v_student.intake_id THEN
    RAISE EXCEPTION 'The fee structure does not match the student intake.';
  END IF;
  IF v_structure.programme_id <> v_student.programme_id THEN
    RAISE EXCEPTION 'The fee structure does not match the student programme.';
  END IF;
  IF p_due_date IS NULL OR p_due_date < CURRENT_DATE THEN
    RAISE EXCEPTION 'The invoice due date must be today or later.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.student_invoices invoice
    WHERE invoice.tenant_id = p_tenant_id
      AND invoice.student_id = p_student_id
      AND invoice.fee_structure_id = p_fee_structure_id
      AND invoice.academic_term_id IS NOT DISTINCT FROM p_academic_term_id
      AND invoice.status <> 'void'
  ) THEN RAISE EXCEPTION 'This fee structure is already invoiced for the student and term.'; END IF;

  v_invoice_number := 'INV-' || upper(substr(replace(uuid_generate_v4()::TEXT, '-', ''), 1, 12));
  INSERT INTO public.student_invoices (
    tenant_id, student_id, academic_term_id, fee_structure_id,
    invoice_number, total_amount_kes, paid_amount_kes, status, due_date, issued_by
  ) VALUES (
    p_tenant_id, p_student_id, p_academic_term_id, p_fee_structure_id,
    v_invoice_number, v_structure.total_amount_kes, 0, 'unpaid', p_due_date, auth.uid()
  ) RETURNING id INTO v_invoice_id;

  INSERT INTO public.student_invoice_items (
    tenant_id, invoice_id, fee_category_id, description, amount_kes
  )
  SELECT
    p_tenant_id, v_invoice_id, item.fee_category_id,
    category.name, item.amount_kes
  FROM public.fee_structure_items item
  JOIN public.fee_categories category
    ON category.tenant_id = item.tenant_id
    AND category.id = item.fee_category_id
  WHERE item.tenant_id = p_tenant_id
    AND item.fee_structure_id = p_fee_structure_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.invoice.issue', 'finance',
    'student_invoice', v_invoice_id,
    jsonb_build_object(
      'student_id', p_student_id,
      'invoice_number', v_invoice_number,
      'total_amount_kes', v_structure.total_amount_kes
    )
  );
  RETURN v_invoice_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_invoice_adjustment(
  p_tenant_id UUID,
  p_invoice_id UUID,
  p_adjustment_type TEXT,
  p_amount_kes NUMERIC,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adjustment_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_adjustment_type NOT IN ('debit_note', 'credit_note', 'waiver')
    OR p_amount_kes IS NULL OR p_amount_kes <= 0
    OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a valid adjustment type, positive amount, and reason.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.student_invoices invoice
    WHERE invoice.tenant_id = p_tenant_id
      AND invoice.id = p_invoice_id
      AND invoice.status <> 'void'
  ) THEN
    RAISE EXCEPTION 'Active student invoice not found.';
  END IF;

  INSERT INTO public.student_invoice_adjustments (
    tenant_id, invoice_id, adjustment_type, amount_kes, reason, requested_by
  ) VALUES (
    p_tenant_id, p_invoice_id, p_adjustment_type, p_amount_kes,
    trim(p_reason), auth.uid()
  ) RETURNING id INTO v_adjustment_id;
  RETURN v_adjustment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_invoice_adjustment(
  p_tenant_id UUID,
  p_adjustment_id UUID,
  p_decision TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_adjustment public.student_invoice_adjustments%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Adjustment decision must be approved or rejected.';
  END IF;

  SELECT adjustment.* INTO v_adjustment
  FROM public.student_invoice_adjustments adjustment
  WHERE adjustment.tenant_id = p_tenant_id
    AND adjustment.id = p_adjustment_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invoice adjustment not found.'; END IF;
  IF v_adjustment.status <> 'pending' THEN RAISE EXCEPTION 'Invoice adjustment already decided.'; END IF;

  UPDATE public.student_invoice_adjustments
  SET status = p_decision,
      approved_by = auth.uid(),
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_adjustment_id;

  IF p_decision = 'approved' THEN
    IF v_adjustment.adjustment_type = 'debit_note' THEN
      UPDATE public.student_invoices
      SET total_amount_kes = total_amount_kes + v_adjustment.amount_kes,
          status = CASE
            WHEN paid_amount_kes >= total_amount_kes + v_adjustment.amount_kes THEN 'paid'
            WHEN paid_amount_kes > 0 THEN 'partial'
            ELSE 'unpaid'
          END
      WHERE tenant_id = p_tenant_id AND id = v_adjustment.invoice_id;
    ELSE
      UPDATE public.student_invoices
      SET total_amount_kes = GREATEST(paid_amount_kes, total_amount_kes - v_adjustment.amount_kes),
          status = CASE
            WHEN paid_amount_kes >= GREATEST(paid_amount_kes, total_amount_kes - v_adjustment.amount_kes) THEN 'paid'
            WHEN paid_amount_kes > 0 THEN 'partial'
            ELSE 'unpaid'
          END
      WHERE tenant_id = p_tenant_id AND id = v_adjustment.invoice_id;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.invoice_adjustment.decide', 'finance',
    'student_invoice_adjustment', p_adjustment_id,
    jsonb_build_object('decision', p_decision, 'adjustment_type', v_adjustment.adjustment_type)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_student_payment_plan(
  p_tenant_id UUID,
  p_student_id UUID,
  p_invoice_id UUID,
  p_total_amount_kes NUMERIC,
  p_reason TEXT,
  p_installments JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan_id UUID;
  v_installment JSONB;
  v_total NUMERIC(12, 2) := 0;
  v_number INTEGER := 0;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_total_amount_kes IS NULL OR p_total_amount_kes <= 0
    OR p_installments IS NULL OR jsonb_typeof(p_installments) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_installments) < 1 THEN
    RAISE EXCEPTION 'Enter a positive plan total and at least one installment.';
  END IF;

  FOR v_installment IN SELECT value FROM jsonb_array_elements(p_installments)
  LOOP
    v_number := v_number + 1;
    IF (v_installment->>'amount_kes')::NUMERIC <= 0
      OR (v_installment->>'due_date')::DATE < CURRENT_DATE THEN
      RAISE EXCEPTION 'Every installment must have a positive amount and a future due date.';
    END IF;
    v_total := v_total + (v_installment->>'amount_kes')::NUMERIC;
  END LOOP;
  IF v_total <> p_total_amount_kes THEN
    RAISE EXCEPTION 'Plan installments must equal the approved plan total.';
  END IF;

  INSERT INTO public.student_payment_plans (
    tenant_id, student_id, invoice_id, total_amount_kes, reason, requested_by
  ) VALUES (
    p_tenant_id, p_student_id, p_invoice_id, p_total_amount_kes,
    NULLIF(trim(COALESCE(p_reason, '')), ''), auth.uid()
  ) RETURNING id INTO v_plan_id;

  v_number := 0;
  FOR v_installment IN SELECT value FROM jsonb_array_elements(p_installments)
  LOOP
    v_number := v_number + 1;
    INSERT INTO public.student_payment_plan_installments (
      tenant_id, plan_id, installment_number, due_date, amount_kes
    ) VALUES (
      p_tenant_id, v_plan_id, v_number,
      (v_installment->>'due_date')::DATE,
      (v_installment->>'amount_kes')::NUMERIC
    );
  END LOOP;
  RETURN v_plan_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.place_student_financial_hold(
  p_tenant_id UUID,
  p_student_id UUID,
  p_hold_type TEXT,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hold_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_hold_type NOT IN ('registration', 'exam', 'graduation', 'certificate', 'accommodation', 'general')
    OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a valid hold type and reason.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.students student
    WHERE student.tenant_id = p_tenant_id AND student.id = p_student_id
  ) THEN RAISE EXCEPTION 'Student not found.'; END IF;

  INSERT INTO public.student_financial_holds (
    tenant_id, student_id, hold_type, reason, placed_by
  ) VALUES (
    p_tenant_id, p_student_id, p_hold_type, trim(p_reason), auth.uid()
  ) RETURNING id INTO v_hold_id;
  RETURN v_hold_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_student_financial_hold(
  p_tenant_id UUID,
  p_hold_id UUID,
  p_release_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_release_reason IS NULL OR length(trim(p_release_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a release reason.';
  END IF;

  UPDATE public.student_financial_holds
  SET status = 'released',
      released_by = auth.uid(),
      released_at = now(),
      release_reason = trim(p_release_reason)
  WHERE tenant_id = p_tenant_id
    AND id = p_hold_id
    AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Active financial hold not found.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_student_finance_workspace(p_tenant_id UUID)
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
    'categories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', category.id, 'code', category.code, 'name', category.name,
        'description', category.description, 'is_active', category.is_active
      ) ORDER BY category.code)
      FROM public.student_finance_categories category
      WHERE category.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'fee_structures', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', structure.id, 'name', structure.name,
        'programme_id', structure.programme_id,
        'academic_year_id', structure.academic_year_id,
        'academic_term_id', structure.academic_term_id,
        'intake_id', structure.intake_id,
        'student_category_id', structure.student_category_id,
        'stage_number', structure.stage_number,
        'total_amount_kes', structure.total_amount_kes,
        'is_active', structure.is_active
      ) ORDER BY structure.name)
      FROM public.fee_structures structure
      WHERE structure.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'holds', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', hold.id, 'student_id', hold.student_id, 'hold_type', hold.hold_type,
        'reason', hold.reason, 'status', hold.status, 'created_at', hold.created_at
      ) ORDER BY hold.created_at DESC)
      FROM public.student_financial_holds hold
      WHERE hold.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'plans', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', plan.id, 'student_id', plan.student_id, 'invoice_id', plan.invoice_id,
        'total_amount_kes', plan.total_amount_kes, 'status', plan.status,
        'reason', plan.reason, 'created_at', plan.created_at
      ) ORDER BY plan.created_at DESC)
      FROM public.student_payment_plans plan
      WHERE plan.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_student_payment_plan(
  p_tenant_id UUID,
  p_plan_id UUID,
  p_decision TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan public.student_payment_plans%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid payment-plan decision.';
  END IF;
  SELECT plan.* INTO v_plan
  FROM public.student_payment_plans plan
  WHERE plan.tenant_id = p_tenant_id AND plan.id = p_plan_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Payment plan not found.'; END IF;
  IF v_plan.status <> 'pending' THEN RAISE EXCEPTION 'Payment plan has already been decided.'; END IF;

  UPDATE public.student_payment_plans
  SET status = p_decision,
      approved_by = CASE WHEN p_decision = 'approved' THEN auth.uid() ELSE approved_by END,
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_plan_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_student_refund(
  p_tenant_id UUID,
  p_student_id UUID,
  p_payment_id UUID,
  p_amount_kes NUMERIC,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_refund_id UUID;
  v_payment public.student_payments%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_amount_kes IS NULL OR p_amount_kes <= 0
    OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a positive refund amount and reason.';
  END IF;
  SELECT payment.* INTO v_payment
  FROM public.student_payments payment
  WHERE payment.tenant_id = p_tenant_id
    AND payment.id = p_payment_id
    AND payment.student_id = p_student_id
    AND NOT payment.is_reversed;
  IF NOT FOUND THEN RAISE EXCEPTION 'Eligible student payment not found.'; END IF;
  IF p_amount_kes > v_payment.amount_kes THEN
    RAISE EXCEPTION 'Refund amount cannot exceed the original payment.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.student_refund_requests refund
    WHERE refund.tenant_id = p_tenant_id
      AND refund.payment_id = p_payment_id
      AND refund.status IN ('pending', 'approved')
  ) THEN
    RAISE EXCEPTION 'A pending or approved refund already exists for this payment.';
  END IF;

  INSERT INTO public.student_refund_requests (
    tenant_id, student_id, payment_id, amount_kes, reason, requested_by
  ) VALUES (
    p_tenant_id, p_student_id, p_payment_id, p_amount_kes, trim(p_reason), auth.uid()
  ) RETURNING id INTO v_refund_id;
  RETURN v_refund_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_student_refund(
  p_tenant_id UUID,
  p_refund_id UUID,
  p_decision TEXT,
  p_bank_reference TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_refund public.student_refund_requests%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected', 'paid') THEN
    RAISE EXCEPTION 'Invalid refund decision.';
  END IF;
  SELECT refund.* INTO v_refund
  FROM public.student_refund_requests refund
  WHERE refund.tenant_id = p_tenant_id AND refund.id = p_refund_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Refund request not found.'; END IF;
  IF v_refund.status <> 'pending' AND p_decision <> 'paid' THEN
    RAISE EXCEPTION 'Refund request has already been decided.';
  END IF;
  IF p_decision = 'paid' AND v_refund.status <> 'approved' THEN
    RAISE EXCEPTION 'Only an approved refund can be marked as paid.';
  END IF;

  UPDATE public.student_refund_requests
  SET status = p_decision,
      approved_by = CASE WHEN p_decision IN ('approved', 'paid') THEN COALESCE(approved_by, auth.uid()) ELSE approved_by END,
      decided_at = CASE WHEN p_decision IN ('approved', 'rejected') THEN now() ELSE decided_at END,
      paid_at = CASE WHEN p_decision = 'paid' THEN now() ELSE paid_at END,
      bank_reference = NULLIF(trim(COALESCE(p_bank_reference, '')), '')
  WHERE tenant_id = p_tenant_id AND id = p_refund_id;

  IF p_decision = 'paid' THEN
    UPDATE public.student_payments
    SET is_reversed = true,
        reversal_reason = 'Approved refund paid - ' || v_refund.id::TEXT
    WHERE tenant_id = p_tenant_id
      AND id = v_refund.payment_id
      AND amount_kes >= v_refund.amount_kes;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_student_fee_statement(p_tenant_id UUID, p_student_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invoiced NUMERIC(14, 2);
  v_paid NUMERIC(14, 2);
  v_overdue NUMERIC(14, 2);
  v_holds INTEGER;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance') THEN
    RAISE EXCEPTION 'Finance module access is required.';
  END IF;
  IF NOT app_security.has_permission(p_tenant_id, 'finance.read')
    AND NOT app_security.is_student_self(p_tenant_id, p_student_id) THEN
    RAISE EXCEPTION 'Student or finance.read access is required.';
  END IF;

  SELECT COALESCE(sum(total_amount_kes), 0)
  INTO v_invoiced
  FROM public.student_invoices
  WHERE tenant_id = p_tenant_id
    AND student_id = p_student_id
    AND status <> 'void';
  SELECT COALESCE(sum(amount_kes), 0)
  INTO v_paid
  FROM public.student_payments
  WHERE tenant_id = p_tenant_id
    AND student_id = p_student_id
    AND NOT is_reversed;
  SELECT COALESCE(sum(GREATEST(balance_kes, 0)), 0)
  INTO v_overdue
  FROM public.student_invoices
  WHERE tenant_id = p_tenant_id
    AND student_id = p_student_id
    AND status IN ('unpaid', 'partial')
    AND due_date < CURRENT_DATE;
  SELECT count(*)
  INTO v_holds
  FROM public.student_financial_holds
  WHERE tenant_id = p_tenant_id
    AND student_id = p_student_id
    AND status = 'active';

  RETURN jsonb_build_object(
    'total_invoiced_kes', v_invoiced,
    'total_paid_kes', v_paid,
    'outstanding_kes', GREATEST(v_invoiced - v_paid, 0),
    'overdue_kes', v_overdue,
    'active_hold_count', v_holds
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_student_arrears_report(p_tenant_id UUID)
RETURNS TABLE (
  student_id UUID,
  admission_number VARCHAR,
  student_name TEXT,
  programme_id UUID,
  intake_id UUID,
  overdue_kes NUMERIC,
  outstanding_kes NUMERIC,
  overdue_days INTEGER,
  active_hold_count INTEGER
)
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

  RETURN QUERY
  SELECT
    student.id,
    student.admission_number,
    concat_ws(' ', student.first_name, student.middle_name, student.last_name),
    student.programme_id,
    student.intake_id,
    COALESCE(sum(invoice.balance_kes) FILTER (
      WHERE invoice.status IN ('unpaid', 'partial') AND invoice.due_date < CURRENT_DATE
    ), 0)::NUMERIC,
    COALESCE(sum(invoice.balance_kes) FILTER (
      WHERE invoice.status IN ('unpaid', 'partial')
    ), 0)::NUMERIC,
    COALESCE(max(CURRENT_DATE - invoice.due_date) FILTER (
      WHERE invoice.status IN ('unpaid', 'partial') AND invoice.due_date < CURRENT_DATE
    ), 0)::INTEGER,
    (
      SELECT count(*)::INTEGER
      FROM public.student_financial_holds hold
      WHERE hold.tenant_id = p_tenant_id
        AND hold.student_id = student.id
        AND hold.status = 'active'
    )
  FROM public.students student
  LEFT JOIN public.student_invoices invoice
    ON invoice.tenant_id = student.tenant_id
    AND invoice.student_id = student.id
    AND invoice.status <> 'void'
  WHERE student.tenant_id = p_tenant_id
  GROUP BY student.id, student.admission_number, student.first_name,
    student.middle_name, student.last_name, student.programme_id, student.intake_id
  HAVING COALESCE(sum(invoice.balance_kes) FILTER (
    WHERE invoice.status IN ('unpaid', 'partial')
  ), 0) > 0
  ORDER BY overdue_kes DESC, outstanding_kes DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.create_student_finance_category(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_fee_structure(UUID, UUID, UUID, UUID, UUID, UUID, INTEGER, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_student_invoice(UUID, UUID, UUID, UUID, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_invoice_adjustment(UUID, UUID, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_invoice_adjustment(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_student_payment_plan(UUID, UUID, UUID, NUMERIC, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.place_student_financial_hold(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_student_financial_hold(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_student_finance_workspace(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_student_payment_plan(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_student_refund(UUID, UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_student_refund(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_student_fee_statement(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_student_arrears_report(UUID) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_student_finance_category(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_fee_structure(UUID, UUID, UUID, UUID, UUID, UUID, INTEGER, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_student_invoice(UUID, UUID, UUID, UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_invoice_adjustment(UUID, UUID, TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_invoice_adjustment(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_student_payment_plan(UUID, UUID, UUID, NUMERIC, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.place_student_financial_hold(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_student_financial_hold(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_finance_workspace(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_student_payment_plan(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_student_refund(UUID, UUID, UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_student_refund(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_fee_statement(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_student_arrears_report(UUID) TO authenticated;
