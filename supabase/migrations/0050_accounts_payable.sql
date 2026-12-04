CREATE TABLE public.accounts_payable_settings (
  tenant_id UUID PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
  payable_account_id UUID NOT NULL,
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, payable_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.accounts_payable_bills (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL,
  bill_number VARCHAR(80) NOT NULL,
  invoice_date DATE NOT NULL,
  due_date DATE NOT NULL,
  description TEXT NOT NULL,
  amount_kes NUMERIC(14, 2) NOT NULL CHECK (amount_kes > 0),
  expense_account_id UUID NOT NULL,
  payable_account_id UUID,
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'partial', 'paid', 'cancelled')),
  paid_amount_kes NUMERIC(14, 2) NOT NULL DEFAULT 0
    CHECK (paid_amount_kes >= 0 AND paid_amount_kes <= amount_kes),
  submitted_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  approved_at TIMESTAMPTZ,
  approval_journal_entry_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, supplier_id, bill_number),
  FOREIGN KEY (tenant_id, supplier_id)
    REFERENCES public.suppliers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, expense_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, payable_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, approval_journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT,
  CHECK (due_date >= invoice_date)
);

CREATE TABLE public.accounts_payable_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  bill_id UUID NOT NULL,
  bank_account_id UUID NOT NULL,
  amount_kes NUMERIC(14, 2) NOT NULL CHECK (amount_kes > 0),
  payment_reference VARCHAR(100) NOT NULL,
  idempotency_key UUID NOT NULL,
  payment_date DATE NOT NULL,
  journal_entry_id UUID NOT NULL,
  paid_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, payment_reference),
  FOREIGN KEY (tenant_id, bill_id)
    REFERENCES public.accounts_payable_bills(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, bank_account_id)
    REFERENCES public.bank_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX accounts_payable_bills_due_idx
  ON public.accounts_payable_bills (tenant_id, due_date)
  WHERE status IN ('approved', 'partial');
CREATE INDEX accounts_payable_payments_bill_idx
  ON public.accounts_payable_payments (tenant_id, bill_id, payment_date);

ALTER TABLE public.accounts_payable_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_payable_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts_payable_payments ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION app_security.guard_approved_accounts_payable_bill()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.status <> 'pending' AND (
    NEW.supplier_id IS DISTINCT FROM OLD.supplier_id
    OR NEW.bill_number IS DISTINCT FROM OLD.bill_number
    OR NEW.invoice_date IS DISTINCT FROM OLD.invoice_date
    OR NEW.due_date IS DISTINCT FROM OLD.due_date
    OR NEW.description IS DISTINCT FROM OLD.description
    OR NEW.amount_kes IS DISTINCT FROM OLD.amount_kes
    OR NEW.expense_account_id IS DISTINCT FROM OLD.expense_account_id
    OR NEW.payable_account_id IS DISTINCT FROM OLD.payable_account_id
    OR NEW.approval_journal_entry_id IS DISTINCT FROM OLD.approval_journal_entry_id
  ) THEN
    RAISE EXCEPTION 'Approved accounts-payable bills are immutable.';
  END IF;
  IF OLD.status IN ('approved', 'partial', 'paid', 'cancelled')
    AND NEW.status = 'pending' THEN
    RAISE EXCEPTION 'An accounts-payable bill cannot return to pending.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_approved_accounts_payable_bill
  BEFORE UPDATE ON public.accounts_payable_bills
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_approved_accounts_payable_bill();

CREATE OR REPLACE FUNCTION public.create_accounts_payable_supplier(
  p_tenant_id UUID,
  p_name TEXT,
  p_kra_pin TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_category TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_supplier_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_name IS NULL OR length(trim(p_name)) NOT BETWEEN 2 AND 180
    OR length(trim(coalesce(p_kra_pin, ''))) > 30
    OR length(trim(coalesce(p_email, ''))) > 180
    OR length(trim(coalesce(p_phone, ''))) > 40
    OR length(trim(coalesce(p_category, ''))) > 80 THEN
    RAISE EXCEPTION 'Enter a valid supplier name and contact details.';
  END IF;

  INSERT INTO public.suppliers (tenant_id, name, kra_pin, email, phone, category)
  VALUES (
    p_tenant_id, trim(p_name), NULLIF(trim(coalesce(p_kra_pin, '')), ''),
    NULLIF(trim(coalesce(p_email, '')), ''), NULLIF(trim(coalesce(p_phone, '')), ''),
    NULLIF(trim(coalesce(p_category, '')), '')
  )
  RETURNING id INTO v_supplier_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.ap.supplier.create', 'finance',
    'supplier', v_supplier_id, jsonb_build_object('name', trim(p_name))
  );
  RETURN v_supplier_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.configure_accounts_payable(
  p_tenant_id UUID,
  p_payable_account_id UUID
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
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_payable_account_id
      AND account.account_type = 'liability'
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active liability account for accounts payable.';
  END IF;

  INSERT INTO public.accounts_payable_settings (tenant_id, payable_account_id, updated_by, updated_at)
  VALUES (p_tenant_id, p_payable_account_id, auth.uid(), now())
  ON CONFLICT (tenant_id) DO UPDATE
  SET payable_account_id = EXCLUDED.payable_account_id,
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.ap.configure', 'finance',
    'accounts_payable_settings', p_tenant_id,
    jsonb_build_object('payable_account_id', p_payable_account_id), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_accounts_payable_bill(
  p_tenant_id UUID,
  p_supplier_id UUID,
  p_bill_number TEXT,
  p_invoice_date DATE,
  p_due_date DATE,
  p_description TEXT,
  p_amount_kes NUMERIC,
  p_expense_account_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_bill_number IS NULL OR length(trim(p_bill_number)) NOT BETWEEN 1 AND 80
    OR p_description IS NULL OR length(trim(p_description)) NOT BETWEEN 3 AND 500
    OR p_invoice_date IS NULL OR p_due_date IS NULL OR p_due_date < p_invoice_date
    OR p_amount_kes IS NULL OR p_amount_kes <= 0 THEN
    RAISE EXCEPTION 'Enter valid supplier bill details, dates, and a positive amount.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.suppliers supplier
    WHERE supplier.tenant_id = p_tenant_id
      AND supplier.id = p_supplier_id
      AND supplier.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active supplier in this institution.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_expense_account_id
      AND account.account_type IN ('asset', 'expense')
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active expense or asset account.';
  END IF;

  INSERT INTO public.accounts_payable_bills (
    tenant_id, supplier_id, bill_number, invoice_date, due_date,
    description, amount_kes, expense_account_id, submitted_by
  ) VALUES (
    p_tenant_id, p_supplier_id, trim(p_bill_number), p_invoice_date,
    p_due_date, trim(p_description), p_amount_kes, p_expense_account_id, auth.uid()
  )
  RETURNING id INTO v_bill_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.ap.bill.create', 'finance',
    'accounts_payable_bill', v_bill_id,
    jsonb_build_object('bill_number', trim(p_bill_number), 'amount_kes', p_amount_kes)
  );
  RETURN v_bill_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_accounts_payable_bill(
  p_tenant_id UUID,
  p_bill_id UUID,
  p_period_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill public.accounts_payable_bills%ROWTYPE;
  v_payable_account_id UUID;
  v_journal JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;

  SELECT bill.* INTO v_bill
  FROM public.accounts_payable_bills bill
  WHERE bill.tenant_id = p_tenant_id AND bill.id = p_bill_id
  FOR UPDATE;
  IF NOT FOUND OR v_bill.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending supplier bills can be approved.';
  END IF;
  SELECT settings.payable_account_id INTO v_payable_account_id
  FROM public.accounts_payable_settings settings
  WHERE settings.tenant_id = p_tenant_id;
  IF v_payable_account_id IS NULL THEN
    RAISE EXCEPTION 'Configure the accounts-payable liability account before approval.';
  END IF;

  v_journal := public.post_journal_voucher(
    p_tenant_id,
    p_period_id,
    v_bill.invoice_date,
    'Supplier bill ' || v_bill.bill_number,
    jsonb_build_array(
      jsonb_build_object(
        'account_id', v_bill.expense_account_id,
        'debit_kes', v_bill.amount_kes,
        'credit_kes', 0,
        'memo', v_bill.description
      ),
      jsonb_build_object(
        'account_id', v_payable_account_id,
        'debit_kes', 0,
        'credit_kes', v_bill.amount_kes,
        'memo', 'Accounts payable: ' || v_bill.bill_number
      )
    )
  );

  UPDATE public.accounts_payable_bills
  SET status = 'approved',
      payable_account_id = v_payable_account_id,
      approved_by = auth.uid(),
      approved_at = now(),
      approval_journal_entry_id = (v_journal->>'id')::UUID
  WHERE tenant_id = p_tenant_id AND id = p_bill_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.ap.bill.approve', 'finance',
    'accounts_payable_bill', p_bill_id,
    jsonb_build_object('journal_entry_id', v_journal->>'id', 'amount_kes', v_bill.amount_kes), true
  );
  RETURN jsonb_build_object('bill_id', p_bill_id, 'journal_entry', v_journal);
END;
$$;

CREATE OR REPLACE FUNCTION public.pay_accounts_payable_bill(
  p_tenant_id UUID,
  p_bill_id UUID,
  p_bank_account_id UUID,
  p_amount_kes NUMERIC,
  p_payment_reference TEXT,
  p_idempotency_key UUID,
  p_period_id UUID,
  p_payment_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill public.accounts_payable_bills%ROWTYPE;
  v_existing public.accounts_payable_payments%ROWTYPE;
  v_payable_account_id UUID;
  v_bank_gl_account_id UUID;
  v_payment_id UUID;
  v_journal JSONB;
  v_balance NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_amount_kes IS NULL OR p_amount_kes <= 0
    OR p_payment_reference IS NULL OR length(trim(p_payment_reference)) NOT BETWEEN 1 AND 100
    OR p_idempotency_key IS NULL OR p_payment_date IS NULL THEN
    RAISE EXCEPTION 'Enter a positive payment, unique reference, idempotency key, and date.';
  END IF;

  SELECT payment.* INTO v_existing
  FROM public.accounts_payable_payments payment
  WHERE payment.tenant_id = p_tenant_id AND payment.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.bill_id <> p_bill_id
      OR v_existing.bank_account_id <> p_bank_account_id
      OR v_existing.amount_kes <> p_amount_kes
      OR v_existing.payment_reference <> trim(p_payment_reference)
      OR v_existing.payment_date <> p_payment_date
      OR NOT EXISTS (
        SELECT 1 FROM public.journal_entries entry
        WHERE entry.tenant_id = p_tenant_id
          AND entry.id = v_existing.journal_entry_id
          AND entry.accounting_period_id = p_period_id
      ) THEN
      RAISE EXCEPTION 'The idempotency key was already used for a different payment.';
    END IF;
    RETURN jsonb_build_object(
      'payment_id', v_existing.id, 'journal_entry_id', v_existing.journal_entry_id,
      'amount_kes', v_existing.amount_kes, 'idempotent_replay', true
    );
  END IF;

  SELECT bill.* INTO v_bill
  FROM public.accounts_payable_bills bill
  WHERE bill.tenant_id = p_tenant_id AND bill.id = p_bill_id
  FOR UPDATE;
  IF NOT FOUND OR v_bill.status NOT IN ('approved', 'partial') THEN
    RAISE EXCEPTION 'Only approved, unpaid supplier bills can be paid.';
  END IF;
  v_balance := v_bill.amount_kes - v_bill.paid_amount_kes;
  IF p_amount_kes > v_balance THEN
    RAISE EXCEPTION 'Payment exceeds the supplier bill balance of KES %.', v_balance;
  END IF;

  v_payable_account_id := v_bill.payable_account_id;
  SELECT bank.gl_account_id INTO v_bank_gl_account_id
  FROM public.bank_accounts bank
  WHERE bank.tenant_id = p_tenant_id
    AND bank.id = p_bank_account_id
    AND bank.is_active;
  IF v_payable_account_id IS NULL OR v_bank_gl_account_id IS NULL THEN
    RAISE EXCEPTION 'Configure accounts payable and select an active bank account.';
  END IF;

  v_journal := public.post_journal_voucher(
    p_tenant_id,
    p_period_id,
    p_payment_date,
    'Supplier payment ' || trim(p_payment_reference),
    jsonb_build_array(
      jsonb_build_object(
        'account_id', v_payable_account_id,
        'debit_kes', p_amount_kes,
        'credit_kes', 0,
        'memo', 'Settlement of supplier bill ' || v_bill.bill_number
      ),
      jsonb_build_object(
        'account_id', v_bank_gl_account_id,
        'debit_kes', 0,
        'credit_kes', p_amount_kes,
        'memo', trim(p_payment_reference)
      )
    )
  );

  INSERT INTO public.accounts_payable_payments (
    tenant_id, bill_id, bank_account_id, amount_kes, payment_reference,
    idempotency_key, payment_date, journal_entry_id, paid_by
  ) VALUES (
    p_tenant_id, p_bill_id, p_bank_account_id, p_amount_kes,
    trim(p_payment_reference), p_idempotency_key, p_payment_date,
    (v_journal->>'id')::UUID, auth.uid()
  )
  RETURNING id INTO v_payment_id;

  UPDATE public.accounts_payable_bills
  SET paid_amount_kes = paid_amount_kes + p_amount_kes,
      status = CASE
        WHEN paid_amount_kes + p_amount_kes = amount_kes THEN 'paid'
        ELSE 'partial'
      END
  WHERE tenant_id = p_tenant_id AND id = p_bill_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.ap.bill.payment', 'finance',
    'accounts_payable_payment', v_payment_id,
    jsonb_build_object(
      'bill_id', p_bill_id, 'amount_kes', p_amount_kes,
      'payment_reference', trim(p_payment_reference), 'journal_entry_id', v_journal->>'id'
    ), true
  );
  RETURN jsonb_build_object(
    'payment_id', v_payment_id, 'journal_entry_id', v_journal->>'id',
    'amount_kes', p_amount_kes, 'idempotent_replay', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_accounts_payable_bill(
  p_tenant_id UUID,
  p_bill_id UUID,
  p_reason TEXT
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
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a cancellation reason.';
  END IF;

  UPDATE public.accounts_payable_bills
  SET status = 'cancelled'
  WHERE tenant_id = p_tenant_id AND id = p_bill_id AND status = 'pending';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only pending supplier bills can be cancelled.';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.ap.bill.cancel', 'finance',
    'accounts_payable_bill', p_bill_id, jsonb_build_object('reason', trim(p_reason)), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_accounts_payable_workspace(p_tenant_id UUID)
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
    'payable_account_id', (
      SELECT settings.payable_account_id
      FROM public.accounts_payable_settings settings
      WHERE settings.tenant_id = p_tenant_id
    ),
    'suppliers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', supplier.id, 'name', supplier.name, 'kra_pin', supplier.kra_pin,
        'email', supplier.email, 'phone', supplier.phone, 'category', supplier.category,
        'is_active', supplier.is_active,
        'outstanding_balance_kes', COALESCE((
          SELECT sum(bill.amount_kes - bill.paid_amount_kes)
          FROM public.accounts_payable_bills bill
          WHERE bill.tenant_id = supplier.tenant_id
            AND bill.supplier_id = supplier.id
            AND bill.status IN ('approved', 'partial')
        ), 0),
        'overdue_balance_kes', COALESCE((
          SELECT sum(bill.amount_kes - bill.paid_amount_kes)
          FROM public.accounts_payable_bills bill
          WHERE bill.tenant_id = supplier.tenant_id
            AND bill.supplier_id = supplier.id
            AND bill.status IN ('approved', 'partial')
            AND bill.due_date < CURRENT_DATE
        ), 0)
      ) ORDER BY supplier.name)
      FROM public.suppliers supplier
      WHERE supplier.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'bills', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', bill.id, 'supplier_id', bill.supplier_id, 'supplier_name', supplier.name,
        'bill_number', bill.bill_number, 'invoice_date', bill.invoice_date,
        'due_date', bill.due_date, 'description', bill.description,
        'amount_kes', bill.amount_kes, 'paid_amount_kes', bill.paid_amount_kes,
        'outstanding_kes', bill.amount_kes - bill.paid_amount_kes,
        'expense_account_id', bill.expense_account_id, 'status', bill.status,
        'approval_journal_entry_id', bill.approval_journal_entry_id
      ) ORDER BY bill.due_date, supplier.name)
      FROM public.accounts_payable_bills bill
      JOIN public.suppliers supplier
        ON supplier.tenant_id = bill.tenant_id AND supplier.id = bill.supplier_id
      WHERE bill.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'payments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', payment.id, 'bill_id', payment.bill_id,
        'bill_number', bill.bill_number, 'supplier_name', supplier.name,
        'bank_account_id', payment.bank_account_id, 'amount_kes', payment.amount_kes,
        'payment_reference', payment.payment_reference, 'payment_date', payment.payment_date,
        'journal_entry_id', payment.journal_entry_id
      ) ORDER BY payment.payment_date DESC, payment.created_at DESC)
      FROM public.accounts_payable_payments payment
      JOIN public.accounts_payable_bills bill
        ON bill.tenant_id = payment.tenant_id AND bill.id = payment.bill_id
      JOIN public.suppliers supplier
        ON supplier.tenant_id = bill.tenant_id AND supplier.id = bill.supplier_id
      WHERE payment.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_accounts_payable_supplier(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.configure_accounts_payable(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_accounts_payable_bill(UUID, UUID, TEXT, DATE, DATE, TEXT, NUMERIC, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_accounts_payable_bill(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.pay_accounts_payable_bill(UUID, UUID, UUID, NUMERIC, TEXT, UUID, UUID, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_accounts_payable_bill(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_accounts_payable_workspace(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_accounts_payable_supplier(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.configure_accounts_payable(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_accounts_payable_bill(UUID, UUID, TEXT, DATE, DATE, TEXT, NUMERIC, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_accounts_payable_bill(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.pay_accounts_payable_bill(UUID, UUID, UUID, NUMERIC, TEXT, UUID, UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_accounts_payable_bill(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_accounts_payable_workspace(UUID) TO authenticated;
