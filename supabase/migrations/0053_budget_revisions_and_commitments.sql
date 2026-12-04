CREATE TABLE public.finance_budget_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  financial_year_id UUID NOT NULL,
  account_id UUID NOT NULL,
  allocated_amount_kes NUMERIC(14, 2) NOT NULL CHECK (allocated_amount_kes >= 0),
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, financial_year_id, account_id),
  FOREIGN KEY (tenant_id, financial_year_id)
    REFERENCES public.financial_years(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.finance_budget_revisions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  budget_line_id UUID NOT NULL,
  previous_amount_kes NUMERIC(14, 2) NOT NULL CHECK (previous_amount_kes >= 0),
  proposed_amount_kes NUMERIC(14, 2) NOT NULL CHECK (proposed_amount_kes >= 0),
  reason TEXT NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID REFERENCES public.user_profiles(id),
  decided_by UUID REFERENCES public.user_profiles(id),
  decision_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, budget_line_id)
    REFERENCES public.finance_budget_lines(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.finance_budget_commitments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  budget_line_id UUID NOT NULL,
  description TEXT NOT NULL,
  amount_kes NUMERIC(14, 2) NOT NULL CHECK (amount_kes > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'released', 'spent')),
  requested_by UUID REFERENCES public.user_profiles(id),
  decided_by UUID REFERENCES public.user_profiles(id),
  decision_notes TEXT,
  fulfillment_journal_entry_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  fulfilled_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, budget_line_id)
    REFERENCES public.finance_budget_lines(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, fulfillment_journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX finance_budget_pending_revision_idx
  ON public.finance_budget_revisions (tenant_id, budget_line_id)
  WHERE status = 'pending';
CREATE INDEX finance_budget_commitments_line_status_idx
  ON public.finance_budget_commitments (tenant_id, budget_line_id, status);

ALTER TABLE public.finance_budget_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_budget_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_budget_commitments ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.create_finance_budget_line(
  p_tenant_id UUID,
  p_financial_year_id UUID,
  p_account_id UUID,
  p_allocated_amount_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_budget_line_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_allocated_amount_kes IS NULL OR p_allocated_amount_kes < 0 THEN
    RAISE EXCEPTION 'Budget allocation must be non-negative.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_years year
    WHERE year.tenant_id = p_tenant_id
      AND year.id = p_financial_year_id
      AND year.status = 'open'
  ) THEN
    RAISE EXCEPTION 'Choose an open financial year.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_account_id
      AND account.account_type IN ('asset', 'expense')
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active expense or asset account.';
  END IF;

  INSERT INTO public.finance_budget_lines (
    tenant_id, financial_year_id, account_id, allocated_amount_kes, created_by
  ) VALUES (
    p_tenant_id, p_financial_year_id, p_account_id, p_allocated_amount_kes, auth.uid()
  )
  RETURNING id INTO v_budget_line_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.budget.create', 'finance',
    'finance_budget_line', v_budget_line_id,
    jsonb_build_object(
      'financial_year_id', p_financial_year_id,
      'account_id', p_account_id,
      'allocated_amount_kes', p_allocated_amount_kes
    ), true
  );
  RETURN v_budget_line_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_finance_budget_revision(
  p_tenant_id UUID,
  p_budget_line_id UUID,
  p_proposed_amount_kes NUMERIC,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_budget public.finance_budget_lines%ROWTYPE;
  v_revision_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_proposed_amount_kes IS NULL OR p_proposed_amount_kes < 0
    OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a non-negative proposed budget and revision reason.';
  END IF;

  SELECT budget.* INTO v_budget
  FROM public.finance_budget_lines budget
  WHERE budget.tenant_id = p_tenant_id AND budget.id = p_budget_line_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget line not found.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_years year
    WHERE year.tenant_id = p_tenant_id
      AND year.id = v_budget.financial_year_id
      AND year.status = 'open'
  ) THEN
    RAISE EXCEPTION 'Budgets can only be revised in an open financial year.';
  END IF;

  INSERT INTO public.finance_budget_revisions (
    tenant_id, budget_line_id, previous_amount_kes,
    proposed_amount_kes, reason, requested_by
  ) VALUES (
    p_tenant_id, p_budget_line_id, v_budget.allocated_amount_kes,
    p_proposed_amount_kes, trim(p_reason), auth.uid()
  )
  RETURNING id INTO v_revision_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.budget.revision.request', 'finance',
    'finance_budget_revision', v_revision_id,
    jsonb_build_object(
      'budget_line_id', p_budget_line_id,
      'previous_amount_kes', v_budget.allocated_amount_kes,
      'proposed_amount_kes', p_proposed_amount_kes,
      'reason', trim(p_reason)
    ), true
  );
  RETURN v_revision_id;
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
      AND entry.entry_date BETWEEN v_year.starts_on AND v_year.ends_on;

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

CREATE OR REPLACE FUNCTION public.request_finance_budget_commitment(
  p_tenant_id UUID,
  p_budget_line_id UUID,
  p_description TEXT,
  p_amount_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_budget public.finance_budget_lines%ROWTYPE;
  v_commitment_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_description IS NULL OR length(trim(p_description)) NOT BETWEEN 3 AND 500
    OR p_amount_kes IS NULL OR p_amount_kes <= 0 THEN
    RAISE EXCEPTION 'Enter a commitment description and positive amount.';
  END IF;

  SELECT budget.* INTO v_budget
  FROM public.finance_budget_lines budget
  WHERE budget.tenant_id = p_tenant_id AND budget.id = p_budget_line_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget line not found.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_years year
    WHERE year.tenant_id = p_tenant_id
      AND year.id = v_budget.financial_year_id
      AND year.status = 'open'
  ) THEN
    RAISE EXCEPTION 'Commitments can only be requested in an open financial year.';
  END IF;

  INSERT INTO public.finance_budget_commitments (
    tenant_id, budget_line_id, description, amount_kes, requested_by
  ) VALUES (
    p_tenant_id, p_budget_line_id, trim(p_description), p_amount_kes, auth.uid()
  )
  RETURNING id INTO v_commitment_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.budget.commitment.request', 'finance',
    'finance_budget_commitment', v_commitment_id,
    jsonb_build_object('budget_line_id', p_budget_line_id, 'amount_kes', p_amount_kes), true
  );
  RETURN v_commitment_id;
END;
$$;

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
      AND entry.entry_date BETWEEN v_year.starts_on AND v_year.ends_on;

    SELECT COALESCE(sum(commitment.amount_kes), 0)
    INTO v_other_commitments_kes
    FROM public.finance_budget_commitments commitment
    WHERE commitment.tenant_id = p_tenant_id
      AND commitment.budget_line_id = v_budget.id
      AND commitment.status = 'approved';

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
    jsonb_build_object('amount_kes', v_commitment.amount_kes, 'decision_notes', NULLIF(trim(coalesce(p_decision_notes, '')), '')),
    true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.release_finance_budget_commitment(
  p_tenant_id UUID,
  p_commitment_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_commitment public.finance_budget_commitments%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a reason for releasing the commitment.';
  END IF;

  SELECT commitment.* INTO v_commitment
  FROM public.finance_budget_commitments commitment
  JOIN public.finance_budget_lines budget
    ON budget.tenant_id = commitment.tenant_id AND budget.id = commitment.budget_line_id
  WHERE commitment.tenant_id = p_tenant_id AND commitment.id = p_commitment_id
  FOR UPDATE OF budget;
  IF NOT FOUND THEN RAISE EXCEPTION 'Budget commitment not found.'; END IF;
  SELECT commitment.* INTO v_commitment
  FROM public.finance_budget_commitments commitment
  WHERE commitment.tenant_id = p_tenant_id AND commitment.id = p_commitment_id
  FOR UPDATE;
  IF v_commitment.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved, unspent commitments can be released.';
  END IF;

  UPDATE public.finance_budget_commitments
  SET status = 'released',
      decided_by = auth.uid(),
      decision_notes = trim(p_reason),
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_commitment_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.budget.commitment.release', 'finance',
    'finance_budget_commitment', p_commitment_id,
    jsonb_build_object('reason', trim(p_reason)), true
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
    AND entry.entry_date BETWEEN v_year.starts_on AND v_year.ends_on;

  SELECT COALESCE(sum(commitment.amount_kes), 0)
  INTO v_other_commitments_kes
  FROM public.finance_budget_commitments commitment
  WHERE commitment.tenant_id = p_tenant_id
    AND commitment.budget_line_id = v_budget.id
    AND commitment.id <> v_commitment.id
    AND commitment.status = 'approved';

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
        'debit_kes', v_commitment.amount_kes,
        'credit_kes', 0,
        'memo', v_commitment.description
      ),
      jsonb_build_object(
        'account_id', p_credit_account_id,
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
      'amount_kes', v_commitment.amount_kes,
      'journal_entry_id', v_journal->>'id',
      'period_id', p_period_id
    ), true
  );
  RETURN jsonb_build_object(
    'commitment_id', p_commitment_id,
    'journal_entry_id', v_journal->>'id',
    'amount_kes', v_commitment.amount_kes
  );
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
        'id', budget.id, 'financial_year_id', budget.financial_year_id,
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
        ), 0),
        'committed_kes', COALESCE((
          SELECT sum(commitment.amount_kes)
          FROM public.finance_budget_commitments commitment
          WHERE commitment.tenant_id = p_tenant_id
            AND commitment.budget_line_id = budget.id
            AND commitment.status = 'approved'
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
          ), 0)
          - COALESCE((
            SELECT sum(commitment.amount_kes)
            FROM public.finance_budget_commitments commitment
            WHERE commitment.tenant_id = p_tenant_id
              AND commitment.budget_line_id = budget.id
              AND commitment.status = 'approved'
          ), 0)
      ) ORDER BY year.starts_on DESC, account.account_code)
      FROM public.finance_budget_lines budget
      JOIN public.financial_years year
        ON year.tenant_id = budget.tenant_id AND year.id = budget.financial_year_id
      JOIN public.chart_of_accounts account
        ON account.tenant_id = budget.tenant_id AND account.id = budget.account_id
      WHERE budget.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'revisions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', revision.id, 'budget_line_id', revision.budget_line_id,
        'financial_year_id', budget.financial_year_id, 'account_name', account.account_name,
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
      WHERE revision.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'commitments', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', commitment.id, 'budget_line_id', commitment.budget_line_id,
        'financial_year_id', budget.financial_year_id, 'account_id', budget.account_id,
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
      WHERE commitment.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_finance_budget_line(UUID, UUID, UUID, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_finance_budget_revision(UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_finance_budget_revision(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_finance_budget_commitment(UUID, UUID, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_finance_budget_commitment(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_finance_budget_commitment(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.fulfill_finance_budget_commitment(UUID, UUID, UUID, DATE, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_finance_budget_workspace(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_finance_budget_line(UUID, UUID, UUID, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_finance_budget_revision(UUID, UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_finance_budget_revision(UUID, UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_finance_budget_commitment(UUID, UUID, TEXT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_finance_budget_commitment(UUID, UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.release_finance_budget_commitment(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.fulfill_finance_budget_commitment(UUID, UUID, UUID, DATE, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_finance_budget_workspace(UUID) TO authenticated;
