CREATE TABLE public.petty_cash_funds (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  fund_name VARCHAR(120) NOT NULL,
  cash_account_id UUID NOT NULL,
  maximum_float_kes NUMERIC(14, 2) NOT NULL CHECK (maximum_float_kes > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, cash_account_id),
  FOREIGN KEY (tenant_id, cash_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.petty_cash_expense_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  fund_id UUID NOT NULL,
  expense_account_id UUID NOT NULL,
  description TEXT NOT NULL,
  receipt_reference VARCHAR(120),
  amount_kes NUMERIC(14, 2) NOT NULL CHECK (amount_kes > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'posted', 'rejected')),
  requested_by UUID REFERENCES public.user_profiles(id),
  decided_by UUID REFERENCES public.user_profiles(id),
  decision_notes TEXT,
  journal_entry_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, fund_id)
    REFERENCES public.petty_cash_funds(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, expense_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.petty_cash_replenishments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  fund_id UUID NOT NULL,
  bank_account_id UUID NOT NULL,
  amount_kes NUMERIC(14, 2) NOT NULL CHECK (amount_kes > 0),
  replenishment_date DATE NOT NULL,
  reference VARCHAR(120) NOT NULL,
  idempotency_key UUID NOT NULL,
  journal_entry_id UUID NOT NULL,
  recorded_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, idempotency_key),
  FOREIGN KEY (tenant_id, fund_id)
    REFERENCES public.petty_cash_funds(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, bank_account_id)
    REFERENCES public.bank_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.imprest_settings (
  tenant_id UUID PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
  receivable_account_id UUID NOT NULL,
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, receivable_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.imprest_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  amount_kes NUMERIC(14, 2) NOT NULL CHECK (amount_kes > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'issued', 'rejected', 'retired')),
  requested_by UUID REFERENCES public.user_profiles(id),
  decided_by UUID REFERENCES public.user_profiles(id),
  disbursement_account_id UUID,
  issue_period_id UUID,
  issue_journal_entry_id UUID,
  decision_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  retired_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, disbursement_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, issue_period_id)
    REFERENCES public.accounting_periods(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, issue_journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.imprest_retirements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  imprest_request_id UUID NOT NULL,
  expense_breakdown JSONB NOT NULL DEFAULT '[]'::JSONB,
  expenses_total_kes NUMERIC(14, 2) NOT NULL CHECK (expenses_total_kes >= 0),
  cash_returned_kes NUMERIC(14, 2) NOT NULL CHECK (cash_returned_kes >= 0),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  submitted_by UUID REFERENCES public.user_profiles(id),
  decided_by UUID REFERENCES public.user_profiles(id),
  decision_notes TEXT,
  journal_entry_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, imprest_request_id)
    REFERENCES public.imprest_requests(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX imprest_retirement_pending_idx
  ON public.imprest_retirements (tenant_id, imprest_request_id)
  WHERE status = 'pending';
CREATE UNIQUE INDEX imprest_retirement_approved_idx
  ON public.imprest_retirements (tenant_id, imprest_request_id)
  WHERE status = 'approved';
CREATE INDEX petty_cash_requests_status_idx
  ON public.petty_cash_expense_requests (tenant_id, fund_id, status, created_at DESC);
CREATE INDEX imprest_requests_status_idx
  ON public.imprest_requests (tenant_id, status, created_at DESC);

ALTER TABLE public.petty_cash_funds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.petty_cash_expense_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.petty_cash_replenishments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imprest_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imprest_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.imprest_retirements ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.create_petty_cash_fund(
  p_tenant_id UUID,
  p_fund_name TEXT,
  p_cash_account_id UUID,
  p_maximum_float_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fund_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_fund_name IS NULL OR length(trim(p_fund_name)) NOT BETWEEN 2 AND 120
    OR p_maximum_float_kes IS NULL OR p_maximum_float_kes <= 0 THEN
    RAISE EXCEPTION 'Enter a fund name and positive maximum float.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id AND account.id = p_cash_account_id
      AND account.account_type = 'asset' AND account.is_active
  ) OR EXISTS (
    SELECT 1 FROM public.bank_accounts bank
    WHERE bank.tenant_id = p_tenant_id AND bank.gl_account_id = p_cash_account_id
  ) THEN
    RAISE EXCEPTION 'Choose an active asset account not already configured as a bank account.';
  END IF;

  INSERT INTO public.petty_cash_funds (
    tenant_id, fund_name, cash_account_id, maximum_float_kes, created_by
  ) VALUES (
    p_tenant_id, trim(p_fund_name), p_cash_account_id, p_maximum_float_kes, auth.uid()
  )
  RETURNING id INTO v_fund_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.petty_cash.fund.create', 'finance',
    'petty_cash_fund', v_fund_id,
    jsonb_build_object(
      'fund_name', trim(p_fund_name),
      'cash_account_id', p_cash_account_id,
      'maximum_float_kes', p_maximum_float_kes
    ), true
  );
  RETURN v_fund_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_petty_cash_expense(
  p_tenant_id UUID,
  p_fund_id UUID,
  p_expense_account_id UUID,
  p_description TEXT,
  p_amount_kes NUMERIC,
  p_receipt_reference TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_description IS NULL OR length(trim(p_description)) NOT BETWEEN 3 AND 500
    OR p_amount_kes IS NULL OR p_amount_kes <= 0
    OR length(trim(coalesce(p_receipt_reference, ''))) > 120 THEN
    RAISE EXCEPTION 'Enter a description, positive amount, and valid receipt reference.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.petty_cash_funds fund
    WHERE fund.tenant_id = p_tenant_id AND fund.id = p_fund_id AND fund.is_active
  ) THEN
    RAISE EXCEPTION 'Select an active petty-cash fund.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id AND account.id = p_expense_account_id
      AND account.account_type = 'expense' AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Select an active expense account.';
  END IF;

  INSERT INTO public.petty_cash_expense_requests (
    tenant_id, fund_id, expense_account_id, description,
    receipt_reference, amount_kes, requested_by
  ) VALUES (
    p_tenant_id, p_fund_id, p_expense_account_id, trim(p_description),
    NULLIF(trim(coalesce(p_receipt_reference, '')), ''), p_amount_kes, auth.uid()
  )
  RETURNING id INTO v_request_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.petty_cash.expense.request', 'finance',
    'petty_cash_expense_request', v_request_id,
    jsonb_build_object('fund_id', p_fund_id, 'amount_kes', p_amount_kes, 'description', trim(p_description)),
    true
  );
  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_petty_cash_expense(
  p_tenant_id UUID,
  p_request_id UUID,
  p_approve BOOLEAN,
  p_period_id UUID DEFAULT NULL,
  p_entry_date DATE DEFAULT NULL,
  p_decision_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.petty_cash_expense_requests%ROWTYPE;
  v_fund public.petty_cash_funds%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_balance NUMERIC(14, 2);
  v_journal JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_approve IS NULL OR length(trim(coalesce(p_decision_notes, ''))) > 500
    OR (NOT p_approve AND length(trim(coalesce(p_decision_notes, ''))) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'Provide a valid petty-cash decision and a reason when rejecting.';
  END IF;
  SELECT fund.* INTO v_fund
  FROM public.petty_cash_funds fund
  JOIN public.petty_cash_expense_requests request
    ON request.tenant_id = fund.tenant_id AND request.fund_id = fund.id
  WHERE fund.tenant_id = p_tenant_id AND request.id = p_request_id
  FOR UPDATE OF fund;
  IF NOT FOUND THEN RAISE EXCEPTION 'Petty-cash request not found.'; END IF;
  SELECT request.* INTO v_request
  FROM public.petty_cash_expense_requests request
  WHERE request.tenant_id = p_tenant_id AND request.id = p_request_id
  FOR UPDATE;
  IF v_request.status <> 'pending' THEN RAISE EXCEPTION 'Petty-cash request is no longer pending.'; END IF;
  IF v_request.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'A petty-cash requester cannot approve or reject their own request.';
  END IF;

  IF p_approve THEN
    IF p_period_id IS NULL OR p_entry_date IS NULL THEN
      RAISE EXCEPTION 'Choose an open period and date to post the petty-cash expense.';
    END IF;
    SELECT period.* INTO v_period
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
    IF NOT FOUND OR v_period.status <> 'open'
      OR p_entry_date NOT BETWEEN v_period.starts_on AND v_period.ends_on THEN
      RAISE EXCEPTION 'Choose an open accounting period containing the expense date.';
    END IF;
    SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
    INTO v_balance
    FROM public.journal_lines line
    JOIN public.journal_entries entry
      ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
    WHERE line.tenant_id = p_tenant_id
      AND line.account_id = v_fund.cash_account_id
      AND entry.is_posted;
    IF v_balance < v_request.amount_kes THEN
      RAISE EXCEPTION 'Insufficient petty-cash balance. Available KES %, requested KES %.',
        v_balance, v_request.amount_kes;
    END IF;
    v_journal := public.post_journal_voucher(
      p_tenant_id, p_period_id, p_entry_date,
      'Petty-cash expense: ' || v_request.description,
      jsonb_build_array(
        jsonb_build_object(
          'account_id', v_request.expense_account_id,
          'debit_kes', v_request.amount_kes, 'credit_kes', 0,
          'memo', v_request.description
        ),
        jsonb_build_object(
          'account_id', v_fund.cash_account_id,
          'debit_kes', 0, 'credit_kes', v_request.amount_kes,
          'memo', 'Petty-cash disbursement'
        )
      )
    );
  END IF;

  UPDATE public.petty_cash_expense_requests
  SET status = CASE WHEN p_approve THEN 'posted' ELSE 'rejected' END,
      decided_by = auth.uid(),
      decision_notes = NULLIF(trim(coalesce(p_decision_notes, '')), ''),
      journal_entry_id = CASE WHEN p_approve THEN (v_journal->>'id')::UUID ELSE NULL END,
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_request_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(),
    CASE WHEN p_approve THEN 'finance.petty_cash.expense.post' ELSE 'finance.petty_cash.expense.reject' END,
    'finance', 'petty_cash_expense_request', p_request_id,
    jsonb_build_object(
      'amount_kes', v_request.amount_kes,
      'journal_entry_id', CASE WHEN p_approve THEN v_journal->>'id' ELSE NULL END,
      'decision_notes', NULLIF(trim(coalesce(p_decision_notes, '')), '')
    ), true
  );
  RETURN jsonb_build_object(
    'request_id', p_request_id,
    'status', CASE WHEN p_approve THEN 'posted' ELSE 'rejected' END,
    'journal_entry_id', CASE WHEN p_approve THEN v_journal->>'id' ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.replenish_petty_cash(
  p_tenant_id UUID,
  p_fund_id UUID,
  p_bank_account_id UUID,
  p_period_id UUID,
  p_replenishment_date DATE,
  p_amount_kes NUMERIC,
  p_reference TEXT,
  p_idempotency_key UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_fund public.petty_cash_funds%ROWTYPE;
  v_bank public.bank_accounts%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_balance NUMERIC(14, 2);
  v_existing public.petty_cash_replenishments%ROWTYPE;
  v_existing_journal public.journal_entries%ROWTYPE;
  v_journal JSONB;
  v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_amount_kes IS NULL OR p_amount_kes <= 0
    OR p_period_id IS NULL
    OR p_replenishment_date IS NULL
    OR p_reference IS NULL OR length(trim(p_reference)) NOT BETWEEN 2 AND 120
    OR p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Enter a positive amount, date, reference, and idempotency key.';
  END IF;

  SELECT fund.* INTO v_fund
  FROM public.petty_cash_funds fund
  WHERE fund.tenant_id = p_tenant_id AND fund.id = p_fund_id AND fund.is_active
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active petty-cash fund not found.'; END IF;
  SELECT replenishment.* INTO v_existing
  FROM public.petty_cash_replenishments replenishment
  WHERE replenishment.tenant_id = p_tenant_id
    AND replenishment.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.fund_id <> p_fund_id OR v_existing.amount_kes <> p_amount_kes
      OR v_existing.bank_account_id <> p_bank_account_id
      OR v_existing.reference <> trim(p_reference)
      OR v_existing.replenishment_date <> p_replenishment_date THEN
      RAISE EXCEPTION 'Idempotency key was already used for a different petty-cash replenishment.';
    END IF;
    SELECT entry.* INTO v_existing_journal
    FROM public.journal_entries entry
    WHERE entry.tenant_id = p_tenant_id AND entry.id = v_existing.journal_entry_id;
    IF v_existing_journal.accounting_period_id <> p_period_id THEN
      RAISE EXCEPTION 'Idempotency key was already used in a different accounting period.';
    END IF;
    RETURN jsonb_build_object(
      'replenishment_id', v_existing.id,
      'journal_entry_id', v_existing.journal_entry_id,
      'amount_kes', v_existing.amount_kes,
      'idempotent_replay', true
    );
  END IF;

  SELECT bank.* INTO v_bank
  FROM public.bank_accounts bank
  WHERE bank.tenant_id = p_tenant_id AND bank.id = p_bank_account_id AND bank.is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active bank account.'; END IF;
  IF v_bank.gl_account_id = v_fund.cash_account_id THEN
    RAISE EXCEPTION 'The source bank account and petty-cash account must differ.';
  END IF;
  SELECT period.* INTO v_period
  FROM public.accounting_periods period
  WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
  IF NOT FOUND OR v_period.status <> 'open'
    OR p_replenishment_date NOT BETWEEN v_period.starts_on AND v_period.ends_on THEN
    RAISE EXCEPTION 'Choose an open accounting period containing the replenishment date.';
  END IF;
  SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
  INTO v_balance
  FROM public.journal_lines line
  JOIN public.journal_entries entry
    ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
  WHERE line.tenant_id = p_tenant_id
    AND line.account_id = v_fund.cash_account_id
    AND entry.is_posted;
  IF v_balance + p_amount_kes > v_fund.maximum_float_kes THEN
    RAISE EXCEPTION 'Replenishment would exceed the petty-cash float limit of KES %.',
      v_fund.maximum_float_kes;
  END IF;

  v_journal := public.post_journal_voucher(
    p_tenant_id, p_period_id, p_replenishment_date,
    'Petty-cash replenishment: ' || trim(p_reference),
    jsonb_build_array(
      jsonb_build_object(
        'account_id', v_fund.cash_account_id,
        'debit_kes', p_amount_kes, 'credit_kes', 0,
        'memo', 'Petty-cash float replenishment'
      ),
      jsonb_build_object(
        'account_id', v_bank.gl_account_id,
        'debit_kes', 0, 'credit_kes', p_amount_kes,
        'memo', 'Petty-cash replenishment from ' || v_bank.bank_name
      )
    )
  );
  INSERT INTO public.petty_cash_replenishments (
    tenant_id, fund_id, bank_account_id, amount_kes, replenishment_date,
    reference, idempotency_key, journal_entry_id, recorded_by
  ) VALUES (
    p_tenant_id, p_fund_id, p_bank_account_id, p_amount_kes, p_replenishment_date,
    trim(p_reference), p_idempotency_key, (v_journal->>'id')::UUID, auth.uid()
  )
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.petty_cash.replenish', 'finance',
    'petty_cash_replenishment', v_id,
    jsonb_build_object(
      'amount_kes', p_amount_kes, 'bank_account_id', p_bank_account_id,
      'journal_entry_id', v_journal->>'id', 'reference', trim(p_reference)
    ), true
  );
  RETURN jsonb_build_object(
    'replenishment_id', v_id,
    'journal_entry_id', v_journal->>'id',
    'amount_kes', p_amount_kes,
    'idempotent_replay', false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.configure_imprest_account(
  p_tenant_id UUID,
  p_receivable_account_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_account UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_receivable_account_id
      AND account.account_type = 'asset'
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active asset account for imprest receivables.';
  END IF;
  SELECT settings.receivable_account_id INTO v_old_account
  FROM public.imprest_settings settings
  WHERE settings.tenant_id = p_tenant_id;
  IF EXISTS (
    SELECT 1 FROM public.imprest_requests request
    WHERE request.tenant_id = p_tenant_id AND request.status = 'issued'
      AND request.issue_journal_entry_id IS NOT NULL
  ) AND v_old_account IS DISTINCT FROM p_receivable_account_id THEN
    RAISE EXCEPTION 'The imprest receivable account cannot change while imprests are outstanding.';
  END IF;
  INSERT INTO public.imprest_settings (tenant_id, receivable_account_id, updated_by, updated_at)
  VALUES (p_tenant_id, p_receivable_account_id, auth.uid(), now())
  ON CONFLICT (tenant_id) DO UPDATE
  SET receivable_account_id = EXCLUDED.receivable_account_id,
      updated_by = EXCLUDED.updated_by,
      updated_at = EXCLUDED.updated_at;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.imprest.configure', 'finance',
    'imprest_settings', p_tenant_id,
    jsonb_build_object('receivable_account_id', v_old_account),
    jsonb_build_object('receivable_account_id', p_receivable_account_id), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.request_imprest(
  p_tenant_id UUID,
  p_purpose TEXT,
  p_amount_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_purpose IS NULL OR length(trim(p_purpose)) NOT BETWEEN 3 AND 500
    OR p_amount_kes IS NULL OR p_amount_kes <= 0 THEN
    RAISE EXCEPTION 'Enter an imprest purpose and positive amount.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.imprest_settings settings
    WHERE settings.tenant_id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Configure an imprest receivable account before requesting imprests.';
  END IF;
  INSERT INTO public.imprest_requests (tenant_id, purpose, amount_kes, requested_by)
  VALUES (p_tenant_id, trim(p_purpose), p_amount_kes, auth.uid())
  RETURNING id INTO v_request_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.imprest.request', 'finance',
    'imprest_request', v_request_id,
    jsonb_build_object('purpose', trim(p_purpose), 'amount_kes', p_amount_kes), true
  );
  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_imprest_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_approve BOOLEAN,
  p_period_id UUID DEFAULT NULL,
  p_entry_date DATE DEFAULT NULL,
  p_disbursement_account_id UUID DEFAULT NULL,
  p_decision_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.imprest_requests%ROWTYPE;
  v_settings public.imprest_settings%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_journal JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_approve IS NULL OR length(trim(coalesce(p_decision_notes, ''))) > 500
    OR (NOT p_approve AND length(trim(coalesce(p_decision_notes, ''))) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'Provide a valid imprest decision and a reason when rejecting.';
  END IF;
  SELECT request.* INTO v_request
  FROM public.imprest_requests request
  WHERE request.tenant_id = p_tenant_id AND request.id = p_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Imprest request not found or no longer pending.';
  END IF;
  IF v_request.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'An imprest requester cannot approve or reject their own request.';
  END IF;

  SELECT settings.* INTO v_settings
  FROM public.imprest_settings settings
  WHERE settings.tenant_id = p_tenant_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Imprest receivable account is not configured.'; END IF;

  IF p_approve THEN
    IF p_period_id IS NULL OR p_entry_date IS NULL OR p_disbursement_account_id IS NULL THEN
      RAISE EXCEPTION 'Select a disbursement account, open period, and issue date.';
    END IF;
    SELECT period.* INTO v_period
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
    IF NOT FOUND OR v_period.status <> 'open'
      OR p_entry_date NOT BETWEEN v_period.starts_on AND v_period.ends_on THEN
      RAISE EXCEPTION 'Choose an open accounting period containing the issue date.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.chart_of_accounts account
      WHERE account.tenant_id = p_tenant_id AND account.id = p_disbursement_account_id
        AND account.account_type = 'asset' AND account.is_active
        AND account.id <> v_settings.receivable_account_id
        AND (
          EXISTS (
            SELECT 1 FROM public.bank_accounts bank
            WHERE bank.tenant_id = p_tenant_id AND bank.gl_account_id = account.id AND bank.is_active
          )
          OR EXISTS (
            SELECT 1 FROM public.petty_cash_funds fund
            WHERE fund.tenant_id = p_tenant_id AND fund.cash_account_id = account.id AND fund.is_active
          )
        )
    ) THEN
      RAISE EXCEPTION 'Choose an active bank or petty-cash account different from the imprest receivable account.';
    END IF;
    v_journal := public.post_journal_voucher(
      p_tenant_id, p_period_id, p_entry_date,
      'Imprest issued: ' || v_request.purpose,
      jsonb_build_array(
        jsonb_build_object(
          'account_id', v_settings.receivable_account_id,
          'debit_kes', v_request.amount_kes, 'credit_kes', 0,
          'memo', 'Imprest receivable'
        ),
        jsonb_build_object(
          'account_id', p_disbursement_account_id,
          'debit_kes', 0, 'credit_kes', v_request.amount_kes,
          'memo', 'Imprest issued'
        )
      )
    );
  END IF;

  UPDATE public.imprest_requests
  SET status = CASE WHEN p_approve THEN 'issued' ELSE 'rejected' END,
      decided_by = auth.uid(),
      disbursement_account_id = CASE WHEN p_approve THEN p_disbursement_account_id ELSE NULL END,
      issue_period_id = CASE WHEN p_approve THEN p_period_id ELSE NULL END,
      issue_journal_entry_id = CASE WHEN p_approve THEN (v_journal->>'id')::UUID ELSE NULL END,
      decision_notes = NULLIF(trim(coalesce(p_decision_notes, '')), ''),
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_request_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(),
    CASE WHEN p_approve THEN 'finance.imprest.issue' ELSE 'finance.imprest.reject' END,
    'finance', 'imprest_request', p_request_id,
    jsonb_build_object(
      'amount_kes', v_request.amount_kes,
      'journal_entry_id', CASE WHEN p_approve THEN v_journal->>'id' ELSE NULL END,
      'decision_notes', NULLIF(trim(coalesce(p_decision_notes, '')), '')
    ), true
  );
  RETURN jsonb_build_object(
    'request_id', p_request_id,
    'status', CASE WHEN p_approve THEN 'issued' ELSE 'rejected' END,
    'journal_entry_id', CASE WHEN p_approve THEN v_journal->>'id' ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_imprest_retirement(
  p_tenant_id UUID,
  p_imprest_request_id UUID,
  p_expense_breakdown JSONB,
  p_cash_returned_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.imprest_requests%ROWTYPE;
  v_lines JSONB;
  v_total NUMERIC(14, 2) := 0;
  v_item JSONB;
  v_account_id UUID;
  v_amount NUMERIC(14, 2);
  v_retirement_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT (
      app_security.has_permission(p_tenant_id, 'finance.invoices.manage')
      OR app_security.has_permission(p_tenant_id, 'finance.accounting.manage')
    ) THEN
    RAISE EXCEPTION 'Active finance access is required.';
  END IF;
  IF p_cash_returned_kes IS NULL OR p_cash_returned_kes < 0
    OR p_expense_breakdown IS NULL
    OR jsonb_typeof(p_expense_breakdown) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_expense_breakdown) > 100 THEN
    RAISE EXCEPTION 'Enter valid imprest receipts and a non-negative cash return.';
  END IF;
  SELECT request.* INTO v_request
  FROM public.imprest_requests request
  WHERE request.tenant_id = p_tenant_id AND request.id = p_imprest_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'issued' THEN
    RAISE EXCEPTION 'Only issued imprests can be retired.';
  END IF;
  IF v_request.requested_by <> auth.uid()
    AND NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage')
    AND NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Only the imprest holder or authorized Finance staff can submit retirement.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_expense_breakdown)
  LOOP
    v_account_id := (v_item->>'account_id')::UUID;
    v_amount := (v_item->>'amount_kes')::NUMERIC;
    IF v_amount IS NULL OR v_amount <= 0
      OR NOT EXISTS (
        SELECT 1 FROM public.chart_of_accounts account
        WHERE account.tenant_id = p_tenant_id
          AND account.id = v_account_id
          AND account.account_type = 'expense'
          AND account.is_active
      ) THEN
      RAISE EXCEPTION 'Each receipt line must use an active expense account and positive amount.';
    END IF;
    v_total := v_total + v_amount;
  END LOOP;
  IF round(v_total + p_cash_returned_kes, 2) <> v_request.amount_kes THEN
    RAISE EXCEPTION 'Receipts (KES %) plus returned cash (KES %) must equal the issued imprest (KES %).',
      v_total, p_cash_returned_kes, v_request.amount_kes;
  END IF;

  INSERT INTO public.imprest_retirements (
    tenant_id, imprest_request_id, expense_breakdown,
    expenses_total_kes, cash_returned_kes, submitted_by
  ) VALUES (
    p_tenant_id, p_imprest_request_id, p_expense_breakdown,
    v_total, p_cash_returned_kes, auth.uid()
  )
  RETURNING id INTO v_retirement_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.imprest.retirement.submit', 'finance',
    'imprest_retirement', v_retirement_id,
    jsonb_build_object(
      'imprest_request_id', p_imprest_request_id,
      'expenses_total_kes', v_total, 'cash_returned_kes', p_cash_returned_kes
    ), true
  );
  RETURN v_retirement_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_imprest_retirement(
  p_tenant_id UUID,
  p_retirement_id UUID,
  p_approve BOOLEAN,
  p_period_id UUID DEFAULT NULL,
  p_entry_date DATE DEFAULT NULL,
  p_decision_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_retirement public.imprest_retirements%ROWTYPE;
  v_request public.imprest_requests%ROWTYPE;
  v_settings public.imprest_settings%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_item JSONB;
  v_lines JSONB := '[]'::JSONB;
  v_journal JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_approve IS NULL OR length(trim(coalesce(p_decision_notes, ''))) > 500
    OR (NOT p_approve AND length(trim(coalesce(p_decision_notes, ''))) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'Provide a valid retirement decision and a reason when rejecting.';
  END IF;
  SELECT request.* INTO v_request
  FROM public.imprest_requests request
  JOIN public.imprest_retirements retirement
    ON retirement.tenant_id = request.tenant_id AND retirement.imprest_request_id = request.id
  WHERE request.tenant_id = p_tenant_id AND retirement.id = p_retirement_id
  FOR UPDATE OF request;
  IF NOT FOUND THEN RAISE EXCEPTION 'Imprest retirement not found.'; END IF;
  SELECT retirement.* INTO v_retirement
  FROM public.imprest_retirements retirement
  WHERE retirement.tenant_id = p_tenant_id AND retirement.id = p_retirement_id
  FOR UPDATE;
  IF v_retirement.status <> 'pending' THEN RAISE EXCEPTION 'Imprest retirement is no longer pending.'; END IF;
  IF v_retirement.submitted_by = auth.uid() THEN
    RAISE EXCEPTION 'An imprest retirement submitter cannot approve or reject their own retirement.';
  END IF;

  IF p_approve THEN
    IF v_request.status <> 'issued' THEN RAISE EXCEPTION 'The imprest is not available for retirement.'; END IF;
    SELECT settings.* INTO v_settings
    FROM public.imprest_settings settings
    WHERE settings.tenant_id = p_tenant_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Imprest receivable account is not configured.'; END IF;
    IF p_period_id IS NULL OR p_entry_date IS NULL THEN
      RAISE EXCEPTION 'Choose an open period and date to post the retirement.';
    END IF;
    SELECT period.* INTO v_period
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
    IF NOT FOUND OR v_period.status <> 'open'
      OR p_entry_date NOT BETWEEN v_period.starts_on AND v_period.ends_on THEN
      RAISE EXCEPTION 'Choose an open accounting period containing the retirement date.';
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(v_retirement.expense_breakdown)
    LOOP
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'account_id', (v_item->>'account_id')::UUID,
        'debit_kes', (v_item->>'amount_kes')::NUMERIC,
        'credit_kes', 0,
        'memo', COALESCE(NULLIF(trim(v_item->>'memo'), ''), 'Imprest expense')
      ));
    END LOOP;
    IF v_retirement.cash_returned_kes > 0 THEN
      v_lines := v_lines || jsonb_build_array(jsonb_build_object(
        'account_id', v_request.disbursement_account_id,
        'debit_kes', v_retirement.cash_returned_kes,
        'credit_kes', 0,
        'memo', 'Unspent imprest returned'
      ));
    END IF;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_id', v_settings.receivable_account_id,
      'debit_kes', 0,
      'credit_kes', v_request.amount_kes,
      'memo', 'Retire imprest: ' || v_request.purpose
    ));
    v_journal := public.post_journal_voucher(
      p_tenant_id, p_period_id, p_entry_date,
      'Imprest retirement: ' || v_request.purpose, v_lines
    );
  END IF;

  UPDATE public.imprest_retirements
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      decided_by = auth.uid(),
      decision_notes = NULLIF(trim(coalesce(p_decision_notes, '')), ''),
      journal_entry_id = CASE WHEN p_approve THEN (v_journal->>'id')::UUID ELSE NULL END,
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_retirement_id;
  IF p_approve THEN
    UPDATE public.imprest_requests
    SET status = 'retired', retired_at = now()
    WHERE tenant_id = p_tenant_id AND id = v_request.id;
  END IF;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(),
    CASE WHEN p_approve THEN 'finance.imprest.retirement.approve' ELSE 'finance.imprest.retirement.reject' END,
    'finance', 'imprest_retirement', p_retirement_id,
    jsonb_build_object(
      'journal_entry_id', CASE WHEN p_approve THEN v_journal->>'id' ELSE NULL END,
      'decision_notes', NULLIF(trim(coalesce(p_decision_notes, '')), '')
    ), true
  );
  RETURN jsonb_build_object(
    'retirement_id', p_retirement_id,
    'status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    'journal_entry_id', CASE WHEN p_approve THEN v_journal->>'id' ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_petty_cash_imprest_workspace(p_tenant_id UUID)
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
    'imprest_receivable_account_id', (
      SELECT settings.receivable_account_id
      FROM public.imprest_settings settings
      WHERE settings.tenant_id = p_tenant_id
    ),
    'funds', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', fund.id, 'fund_name', fund.fund_name,
        'cash_account_id', fund.cash_account_id,
        'account_code', account.account_code, 'account_name', account.account_name,
        'maximum_float_kes', fund.maximum_float_kes, 'is_active', fund.is_active,
        'balance_kes', COALESCE((
          SELECT sum(line.debit_kes - line.credit_kes)
          FROM public.journal_lines line
          JOIN public.journal_entries entry
            ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
          WHERE line.tenant_id = p_tenant_id AND line.account_id = fund.cash_account_id
            AND entry.is_posted
        ), 0)
      ) ORDER BY fund.fund_name)
      FROM public.petty_cash_funds fund
      JOIN public.chart_of_accounts account
        ON account.tenant_id = fund.tenant_id AND account.id = fund.cash_account_id
      WHERE fund.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'expense_requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', request.id, 'fund_id', request.fund_id,
        'fund_name', fund.fund_name, 'expense_account_id', request.expense_account_id,
        'expense_account_name', account.account_name, 'description', request.description,
        'receipt_reference', request.receipt_reference, 'amount_kes', request.amount_kes,
        'status', request.status, 'requested_by', request.requested_by,
        'decided_by', request.decided_by, 'decision_notes', request.decision_notes,
        'journal_entry_id', request.journal_entry_id, 'created_at', request.created_at
      ) ORDER BY request.created_at DESC)
      FROM public.petty_cash_expense_requests request
      JOIN public.petty_cash_funds fund
        ON fund.tenant_id = request.tenant_id AND fund.id = request.fund_id
      JOIN public.chart_of_accounts account
        ON account.tenant_id = request.tenant_id AND account.id = request.expense_account_id
      WHERE request.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'replenishments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', replenishment.id, 'fund_id', replenishment.fund_id,
        'fund_name', fund.fund_name, 'bank_name', bank.bank_name,
        'amount_kes', replenishment.amount_kes, 'replenishment_date', replenishment.replenishment_date,
        'reference', replenishment.reference, 'journal_entry_id', replenishment.journal_entry_id,
        'created_at', replenishment.created_at
      ) ORDER BY replenishment.replenishment_date DESC, replenishment.created_at DESC)
      FROM public.petty_cash_replenishments replenishment
      JOIN public.petty_cash_funds fund
        ON fund.tenant_id = replenishment.tenant_id AND fund.id = replenishment.fund_id
      JOIN public.bank_accounts bank
        ON bank.tenant_id = replenishment.tenant_id AND bank.id = replenishment.bank_account_id
      WHERE replenishment.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'imprest_requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', request.id, 'purpose', request.purpose,
        'amount_kes', request.amount_kes, 'status', request.status,
        'requested_by', request.requested_by, 'decided_by', request.decided_by,
        'disbursement_account_id', request.disbursement_account_id,
        'issue_period_id', request.issue_period_id,
        'disbursement_account_name', account.account_name,
        'issue_journal_entry_id', request.issue_journal_entry_id,
        'decision_notes', request.decision_notes,
        'created_at', request.created_at, 'retired_at', request.retired_at
      ) ORDER BY request.created_at DESC)
      FROM public.imprest_requests request
      LEFT JOIN public.chart_of_accounts account
        ON account.tenant_id = request.tenant_id AND account.id = request.disbursement_account_id
      WHERE request.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'imprest_retirements', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', retirement.id, 'imprest_request_id', retirement.imprest_request_id,
        'purpose', request.purpose, 'amount_kes', request.amount_kes,
        'expense_breakdown', retirement.expense_breakdown,
        'expenses_total_kes', retirement.expenses_total_kes,
        'cash_returned_kes', retirement.cash_returned_kes,
        'status', retirement.status, 'submitted_by', retirement.submitted_by,
        'decided_by', retirement.decided_by, 'decision_notes', retirement.decision_notes,
        'journal_entry_id', retirement.journal_entry_id, 'created_at', retirement.created_at
      ) ORDER BY retirement.created_at DESC)
      FROM public.imprest_retirements retirement
      JOIN public.imprest_requests request
        ON request.tenant_id = retirement.tenant_id AND request.id = retirement.imprest_request_id
      WHERE retirement.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.close_financial_year(
  p_tenant_id UUID,
  p_financial_year_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year public.financial_years%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  SELECT year.* INTO v_year
  FROM public.financial_years year
  WHERE year.tenant_id = p_tenant_id AND year.id = p_financial_year_id
  FOR UPDATE;
  IF NOT FOUND OR v_year.status <> 'open' THEN
    RAISE EXCEPTION 'The financial year is not open.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.financial_year_id = p_financial_year_id
      AND period.status <> 'closed'
  ) THEN
    RAISE EXCEPTION 'Close every accounting period before closing the financial year.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.finance_budget_revisions revision
    JOIN public.finance_budget_lines budget
      ON budget.tenant_id = revision.tenant_id AND budget.id = revision.budget_line_id
    WHERE revision.tenant_id = p_tenant_id
      AND budget.financial_year_id = p_financial_year_id
      AND revision.status = 'pending'
  ) OR EXISTS (
    SELECT 1 FROM public.finance_budget_commitments commitment
    JOIN public.finance_budget_lines budget
      ON budget.tenant_id = commitment.tenant_id AND budget.id = commitment.budget_line_id
    WHERE commitment.tenant_id = p_tenant_id
      AND budget.financial_year_id = p_financial_year_id
      AND commitment.status IN ('pending', 'approved')
  ) THEN
    RAISE EXCEPTION 'Resolve pending revisions and commitments before closing the financial year.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.bank_reconciliation_sessions reconciliation
    JOIN public.accounting_periods period
      ON period.tenant_id = reconciliation.tenant_id AND period.id = reconciliation.period_id
    WHERE reconciliation.tenant_id = p_tenant_id
      AND period.financial_year_id = p_financial_year_id
      AND reconciliation.status = 'draft'
  ) THEN
    RAISE EXCEPTION 'Complete or cancel draft bank reconciliations before closing the financial year.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.journal_reversal_requests reversal
    JOIN public.journal_entries original
      ON original.tenant_id = reversal.tenant_id
      AND original.id = reversal.original_journal_entry_id
    JOIN public.accounting_periods period
      ON period.tenant_id = original.tenant_id
      AND period.id = original.accounting_period_id
    WHERE reversal.tenant_id = p_tenant_id
      AND period.financial_year_id = p_financial_year_id
      AND reversal.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Resolve pending journal reversals before closing the financial year.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.petty_cash_expense_requests request
    WHERE request.tenant_id = p_tenant_id
      AND request.status = 'pending'
  ) OR EXISTS (
    SELECT 1 FROM public.imprest_requests request
    JOIN public.accounting_periods period
      ON period.tenant_id = request.tenant_id AND period.id = request.issue_period_id
    WHERE request.tenant_id = p_tenant_id
      AND request.status = 'issued'
      AND period.financial_year_id = p_financial_year_id
  ) OR EXISTS (
    SELECT 1 FROM public.imprest_retirements retirement
    JOIN public.imprest_requests request
      ON request.tenant_id = retirement.tenant_id AND request.id = retirement.imprest_request_id
    JOIN public.accounting_periods period
      ON period.tenant_id = request.tenant_id AND period.id = request.issue_period_id
    WHERE retirement.tenant_id = p_tenant_id
      AND retirement.status = 'pending'
      AND period.financial_year_id = p_financial_year_id
  ) THEN
    RAISE EXCEPTION 'Resolve pending petty-cash requests and outstanding imprests for this financial year before closing it.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.imprest_requests request
    WHERE request.tenant_id = p_tenant_id AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Decide pending imprest requests before closing a financial year.';
  END IF;

  UPDATE public.financial_years SET status = 'closed'
  WHERE tenant_id = p_tenant_id AND id = p_financial_year_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.year.close', 'finance',
    'financial_year', p_financial_year_id,
    jsonb_build_object('status', v_year.status),
    jsonb_build_object('status', 'closed'), true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_petty_cash_fund(UUID, TEXT, UUID, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_petty_cash_expense(UUID, UUID, UUID, TEXT, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_petty_cash_expense(UUID, UUID, BOOLEAN, UUID, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.replenish_petty_cash(UUID, UUID, UUID, UUID, DATE, NUMERIC, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.configure_imprest_account(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_imprest(UUID, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_imprest_request(UUID, UUID, BOOLEAN, UUID, DATE, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_imprest_retirement(UUID, UUID, JSONB, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_imprest_retirement(UUID, UUID, BOOLEAN, UUID, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_petty_cash_imprest_workspace(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_petty_cash_fund(UUID, TEXT, UUID, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_petty_cash_expense(UUID, UUID, UUID, TEXT, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_petty_cash_expense(UUID, UUID, BOOLEAN, UUID, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.replenish_petty_cash(UUID, UUID, UUID, UUID, DATE, NUMERIC, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.configure_imprest_account(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_imprest(UUID, TEXT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_imprest_request(UUID, UUID, BOOLEAN, UUID, DATE, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_imprest_retirement(UUID, UUID, JSONB, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_imprest_retirement(UUID, UUID, BOOLEAN, UUID, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_petty_cash_imprest_workspace(UUID) TO authenticated;
