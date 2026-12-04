ALTER TABLE public.chart_of_accounts
  ADD COLUMN cash_flow_category VARCHAR(12)
    CHECK (cash_flow_category IN ('operating', 'investing', 'financing'));

UPDATE public.chart_of_accounts
SET cash_flow_category = CASE
  WHEN account_type IN ('income', 'expense') THEN 'operating'
  WHEN account_type = 'asset' THEN 'investing'
  ELSE 'financing'
END
WHERE cash_flow_category IS NULL;

CREATE OR REPLACE FUNCTION app_security.assign_default_cash_flow_category()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.cash_flow_category IS NULL THEN
    NEW.cash_flow_category := CASE
      WHEN NEW.account_type IN ('income', 'expense') THEN 'operating'
      WHEN NEW.account_type = 'asset' THEN 'investing'
      ELSE 'financing'
    END;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER assign_default_cash_flow_category
  BEFORE INSERT ON public.chart_of_accounts
  FOR EACH ROW EXECUTE FUNCTION app_security.assign_default_cash_flow_category();

CREATE INDEX journal_lines_account_entry_idx
  ON public.journal_lines (tenant_id, account_id, journal_entry_id);

CREATE TABLE public.journal_reversal_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  original_journal_entry_id UUID NOT NULL,
  reversal_journal_entry_id UUID,
  reason TEXT NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by UUID REFERENCES public.user_profiles(id),
  decided_by UUID REFERENCES public.user_profiles(id),
  decision_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, original_journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, reversal_journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX journal_reversal_one_pending_idx
  ON public.journal_reversal_requests (tenant_id, original_journal_entry_id)
  WHERE status = 'pending';
CREATE UNIQUE INDEX journal_reversal_one_approved_idx
  ON public.journal_reversal_requests (tenant_id, original_journal_entry_id)
  WHERE status = 'approved';
CREATE INDEX journal_reversal_requests_status_idx
  ON public.journal_reversal_requests (tenant_id, status, created_at DESC);

ALTER TABLE public.journal_reversal_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.fixed_assets
  DROP CONSTRAINT fixed_assets_status_check;
ALTER TABLE public.fixed_assets
  ADD CONSTRAINT fixed_assets_status_check
    CHECK (status IN ('active', 'fully_depreciated', 'retired', 'disposed'));

CREATE TABLE public.fixed_asset_disposals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  asset_id UUID NOT NULL,
  disposal_date DATE NOT NULL,
  proceeds_kes NUMERIC(14, 2) NOT NULL CHECK (proceeds_kes >= 0),
  gain_kes NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (gain_kes >= 0),
  loss_kes NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (loss_kes >= 0),
  proceeds_account_id UUID,
  journal_entry_id UUID NOT NULL,
  reason TEXT NOT NULL,
  disposed_by UUID REFERENCES public.user_profiles(id),
  disposed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, asset_id),
  FOREIGN KEY (tenant_id, asset_id)
    REFERENCES public.fixed_assets(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, proceeds_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.fixed_asset_disposals ENABLE ROW LEVEL SECURITY;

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
    WHERE period.tenant_id = p_tenant_id
      AND period.financial_year_id = p_financial_year_id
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

  UPDATE public.financial_years
  SET status = 'closed'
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

CREATE OR REPLACE FUNCTION public.set_chart_account_cash_flow_category(
  p_tenant_id UUID,
  p_account_id UUID,
  p_category TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_category TEXT;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_category NOT IN ('operating', 'investing', 'financing') THEN
    RAISE EXCEPTION 'Choose an operating, investing, or financing cash-flow category.';
  END IF;

  SELECT account.cash_flow_category INTO v_old_category
  FROM public.chart_of_accounts account
  WHERE account.tenant_id = p_tenant_id AND account.id = p_account_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chart-of-accounts entry not found.'; END IF;

  UPDATE public.chart_of_accounts
  SET cash_flow_category = p_category
  WHERE tenant_id = p_tenant_id AND id = p_account_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.account.cash_flow_category.update', 'finance',
    'chart_of_account', p_account_id,
    jsonb_build_object('cash_flow_category', v_old_category),
    jsonb_build_object('cash_flow_category', p_category), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.request_journal_reversal(
  p_tenant_id UUID,
  p_journal_entry_id UUID,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_entry public.journal_entries%ROWTYPE;
  v_request_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a reversal reason between 3 and 500 characters.';
  END IF;

  SELECT entry.* INTO v_entry
  FROM public.journal_entries entry
  WHERE entry.tenant_id = p_tenant_id AND entry.id = p_journal_entry_id
  FOR UPDATE;
  IF NOT FOUND OR NOT v_entry.is_posted THEN
    RAISE EXCEPTION 'Only posted journal entries can be reversed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.journal_reversal_requests reversal
    WHERE reversal.tenant_id = p_tenant_id
      AND reversal.status = 'approved'
      AND (reversal.original_journal_entry_id = p_journal_entry_id
        OR reversal.reversal_journal_entry_id = p_journal_entry_id)
  ) THEN
    RAISE EXCEPTION 'This journal is already reversed or is itself a reversal.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.journal_reversal_requests reversal
    WHERE reversal.tenant_id = p_tenant_id
      AND reversal.original_journal_entry_id = p_journal_entry_id
      AND reversal.status IN ('pending', 'approved')
  ) THEN
    RAISE EXCEPTION 'A pending or approved reversal request already exists for this journal.';
  END IF;

  INSERT INTO public.journal_reversal_requests (
    tenant_id, original_journal_entry_id, reason, requested_by
  ) VALUES (
    p_tenant_id, p_journal_entry_id, trim(p_reason), auth.uid()
  )
  RETURNING id INTO v_request_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.journal.reversal.request', 'finance',
    'journal_reversal_request', v_request_id,
    jsonb_build_object('journal_entry_id', p_journal_entry_id, 'reason', trim(p_reason)), true
  );
  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_journal_reversal(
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
  v_request public.journal_reversal_requests%ROWTYPE;
  v_original public.journal_entries%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_reversed_lines JSONB;
  v_journal JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_approve IS NULL OR length(trim(coalesce(p_decision_notes, ''))) > 500
    OR (NOT p_approve AND length(trim(coalesce(p_decision_notes, ''))) NOT BETWEEN 3 AND 500) THEN
    RAISE EXCEPTION 'Provide a valid reversal decision and a reason when rejecting.';
  END IF;

  SELECT request.* INTO v_request
  FROM public.journal_reversal_requests request
  WHERE request.tenant_id = p_tenant_id AND request.id = p_request_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Journal reversal request not found.'; END IF;
  SELECT entry.* INTO v_original
  FROM public.journal_entries entry
  WHERE entry.tenant_id = p_tenant_id AND entry.id = v_request.original_journal_entry_id
  FOR UPDATE;
  SELECT request.* INTO v_request
  FROM public.journal_reversal_requests request
  WHERE request.tenant_id = p_tenant_id AND request.id = p_request_id
  FOR UPDATE;
  IF v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'Journal reversal request has already been decided.';
  END IF;
  IF v_request.requested_by = auth.uid() THEN
    RAISE EXCEPTION 'A reversal requester cannot approve or reject their own request.';
  END IF;

  IF p_approve THEN
    IF NOT v_original.is_posted OR p_period_id IS NULL OR p_entry_date IS NULL THEN
      RAISE EXCEPTION 'Choose an open period and date for the reversal of a posted journal.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.journal_reversal_requests request
      WHERE request.tenant_id = p_tenant_id
        AND request.status = 'approved'
        AND (request.original_journal_entry_id = v_original.id
          OR request.reversal_journal_entry_id = v_original.id)
    ) THEN
      RAISE EXCEPTION 'This journal is already reversed or is itself a reversal.';
    END IF;
    SELECT period.* INTO v_period
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
    IF NOT FOUND OR v_period.status <> 'open'
      OR p_entry_date NOT BETWEEN v_period.starts_on AND v_period.ends_on THEN
      RAISE EXCEPTION 'Choose an open accounting period containing the reversal date.';
    END IF;
    SELECT jsonb_agg(jsonb_build_object(
      'account_id', line.account_id,
      'debit_kes', line.credit_kes,
      'credit_kes', line.debit_kes,
      'memo', 'Reversal: ' || COALESCE(line.memo, v_original.description)
    ) ORDER BY line.id)
    INTO v_reversed_lines
    FROM public.journal_lines line
    WHERE line.tenant_id = p_tenant_id AND line.journal_entry_id = v_original.id;

    v_journal := public.post_journal_voucher(
      p_tenant_id,
      p_period_id,
      p_entry_date,
      'Reversal of ' || v_original.entry_number || ': ' || trim(v_request.reason),
      v_reversed_lines
    );
  END IF;

  UPDATE public.journal_reversal_requests
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      reversal_journal_entry_id = CASE WHEN p_approve THEN (v_journal->>'id')::UUID ELSE NULL END,
      decided_by = auth.uid(),
      decision_notes = NULLIF(trim(coalesce(p_decision_notes, '')), ''),
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_request_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(),
    CASE WHEN p_approve THEN 'finance.journal.reversal.approve' ELSE 'finance.journal.reversal.reject' END,
    'finance', 'journal_reversal_request', p_request_id,
    jsonb_build_object(
      'original_journal_entry_id', v_original.id,
      'reversal_journal_entry_id', CASE WHEN p_approve THEN v_journal->>'id' ELSE NULL END,
      'decision_notes', NULLIF(trim(coalesce(p_decision_notes, '')), '')
    ), true
  );
  RETURN jsonb_build_object(
    'request_id', p_request_id,
    'status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
    'reversal_journal_entry_id', CASE WHEN p_approve THEN v_journal->>'id' ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_journal_reversal_workspace(p_tenant_id UUID)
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
    'requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', request.id,
        'original_journal_entry_id', request.original_journal_entry_id,
        'original_entry_number', original.entry_number,
        'original_entry_date', original.entry_date,
        'original_description', original.description,
        'reversal_journal_entry_id', request.reversal_journal_entry_id,
        'reason', request.reason,
        'status', request.status,
        'requested_by', request.requested_by,
        'decided_by', request.decided_by,
        'decision_notes', request.decision_notes,
        'created_at', request.created_at
      ) ORDER BY request.created_at DESC)
      FROM public.journal_reversal_requests request
      JOIN public.journal_entries original
        ON original.tenant_id = request.tenant_id AND original.id = request.original_journal_entry_id
      WHERE request.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.dispose_fixed_asset(
  p_tenant_id UUID,
  p_asset_id UUID,
  p_period_id UUID,
  p_disposal_date DATE,
  p_proceeds_kes NUMERIC,
  p_proceeds_account_id UUID,
  p_gain_account_id UUID,
  p_loss_account_id UUID,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_asset public.fixed_assets%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_total_depreciation NUMERIC(14, 2);
  v_book_value NUMERIC(14, 2);
  v_gain NUMERIC(14, 2);
  v_loss NUMERIC(14, 2);
  v_lines JSONB := '[]'::JSONB;
  v_journal JSONB;
  v_disposal_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_disposal_date IS NULL OR p_proceeds_kes IS NULL OR p_proceeds_kes < 0
    OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a disposal date, non-negative proceeds, and reason.';
  END IF;

  SELECT asset.* INTO v_asset
  FROM public.fixed_assets asset
  WHERE asset.tenant_id = p_tenant_id AND asset.id = p_asset_id
  FOR UPDATE;
  IF NOT FOUND OR v_asset.status NOT IN ('active', 'fully_depreciated') THEN
    RAISE EXCEPTION 'Only active or fully depreciated assets can be disposed.';
  END IF;
  IF p_disposal_date < v_asset.placed_in_service_date THEN
    RAISE EXCEPTION 'Disposal date cannot precede the asset service date.';
  END IF;
  SELECT period.* INTO v_period
  FROM public.accounting_periods period
  WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
  IF NOT FOUND OR v_period.status <> 'open'
    OR p_disposal_date NOT BETWEEN v_period.starts_on AND v_period.ends_on THEN
    RAISE EXCEPTION 'Choose an open accounting period containing the disposal date.';
  END IF;

  SELECT COALESCE(sum(depreciation.depreciation_amount_kes), 0)
  INTO v_total_depreciation
  FROM public.fixed_asset_depreciations depreciation
  WHERE depreciation.tenant_id = p_tenant_id AND depreciation.asset_id = p_asset_id;
  IF v_total_depreciation <> v_asset.accumulated_depreciation_kes THEN
    RAISE EXCEPTION 'Asset depreciation history does not match the register total.';
  END IF;

  v_book_value := v_asset.acquisition_cost_kes - v_total_depreciation;
  v_gain := GREATEST(p_proceeds_kes - v_book_value, 0);
  v_loss := GREATEST(v_book_value - p_proceeds_kes, 0);
  IF p_proceeds_kes > 0 AND NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_proceeds_account_id
      AND account.account_type = 'asset'
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active asset account for disposal proceeds.';
  END IF;
  IF v_gain > 0 AND NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_gain_account_id
      AND account.account_type = 'income'
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active income account for the disposal gain.';
  END IF;
  IF v_loss > 0 AND NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_loss_account_id
      AND account.account_type = 'expense'
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active expense account for the disposal loss.';
  END IF;

  IF v_total_depreciation > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_id', v_asset.accumulated_depreciation_account_id,
      'debit_kes', v_total_depreciation,
      'credit_kes', 0,
      'memo', 'Remove accumulated depreciation for ' || v_asset.asset_tag
    ));
  END IF;
  IF p_proceeds_kes > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_id', p_proceeds_account_id,
      'debit_kes', p_proceeds_kes,
      'credit_kes', 0,
      'memo', 'Proceeds from disposal of ' || v_asset.asset_tag
    ));
  END IF;
  IF v_loss > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_id', p_loss_account_id,
      'debit_kes', v_loss,
      'credit_kes', 0,
      'memo', 'Loss on disposal of ' || v_asset.asset_tag
    ));
  END IF;
  v_lines := v_lines || jsonb_build_array(jsonb_build_object(
    'account_id', v_asset.asset_account_id,
    'debit_kes', 0,
    'credit_kes', v_asset.acquisition_cost_kes,
    'memo', 'Derecognize asset ' || v_asset.asset_tag
  ));
  IF v_gain > 0 THEN
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_id', p_gain_account_id,
      'debit_kes', 0,
      'credit_kes', v_gain,
      'memo', 'Gain on disposal of ' || v_asset.asset_tag
    ));
  END IF;

  v_journal := public.post_journal_voucher(
    p_tenant_id,
    p_period_id,
    p_disposal_date,
    'Fixed asset disposal: ' || v_asset.asset_tag,
    v_lines
  );
  INSERT INTO public.fixed_asset_disposals (
    tenant_id, asset_id, disposal_date, proceeds_kes, gain_kes, loss_kes,
    proceeds_account_id, journal_entry_id, reason, disposed_by
  ) VALUES (
    p_tenant_id, p_asset_id, p_disposal_date, p_proceeds_kes, v_gain, v_loss,
    CASE WHEN p_proceeds_kes > 0 THEN p_proceeds_account_id ELSE NULL END,
    (v_journal->>'id')::UUID, trim(p_reason), auth.uid()
  )
  RETURNING id INTO v_disposal_id;

  UPDATE public.fixed_assets
  SET status = 'disposed'
  WHERE tenant_id = p_tenant_id AND id = p_asset_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.fixed_asset.dispose', 'finance',
    'fixed_asset_disposal', v_disposal_id,
    jsonb_build_object(
      'asset_id', p_asset_id, 'proceeds_kes', p_proceeds_kes,
      'gain_kes', v_gain, 'loss_kes', v_loss,
      'journal_entry_id', v_journal->>'id', 'reason', trim(p_reason)
    ), true
  );
  RETURN jsonb_build_object(
    'disposal_id', v_disposal_id,
    'journal_entry_id', v_journal->>'id',
    'proceeds_kes', p_proceeds_kes,
    'gain_kes', v_gain,
    'loss_kes', v_loss
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_fixed_asset_workspace(p_tenant_id UUID)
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
    'assets', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', asset.id, 'asset_tag', asset.asset_tag, 'asset_name', asset.asset_name,
        'category', asset.category, 'description', asset.description,
        'source_bill_id', asset.source_bill_id, 'source_journal_entry_id', asset.source_journal_entry_id,
        'acquisition_cost_kes', asset.acquisition_cost_kes,
        'salvage_value_kes', asset.salvage_value_kes,
        'useful_life_months', asset.useful_life_months,
        'placed_in_service_date', asset.placed_in_service_date,
        'accumulated_depreciation_kes', asset.accumulated_depreciation_kes,
        'book_value_kes', asset.acquisition_cost_kes - asset.accumulated_depreciation_kes,
        'status', asset.status
      ) ORDER BY asset.asset_tag)
      FROM public.fixed_assets asset
      WHERE asset.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'depreciations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', depreciation.id, 'asset_id', depreciation.asset_id,
        'asset_tag', asset.asset_tag, 'asset_name', asset.asset_name,
        'period_id', depreciation.period_id, 'period_name', period.period_name,
        'amount_kes', depreciation.depreciation_amount_kes,
        'journal_entry_id', depreciation.journal_entry_id,
        'posted_at', depreciation.posted_at
      ) ORDER BY period.starts_on DESC, asset.asset_tag)
      FROM public.fixed_asset_depreciations depreciation
      JOIN public.fixed_assets asset
        ON asset.tenant_id = depreciation.tenant_id AND asset.id = depreciation.asset_id
      JOIN public.accounting_periods period
        ON period.tenant_id = depreciation.tenant_id AND period.id = depreciation.period_id
      WHERE depreciation.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'disposals', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', disposal.id, 'asset_id', disposal.asset_id,
        'asset_tag', asset.asset_tag, 'asset_name', asset.asset_name,
        'disposal_date', disposal.disposal_date, 'proceeds_kes', disposal.proceeds_kes,
        'gain_kes', disposal.gain_kes, 'loss_kes', disposal.loss_kes,
        'journal_entry_id', disposal.journal_entry_id,
        'reason', disposal.reason, 'disposed_at', disposal.disposed_at
      ) ORDER BY disposal.disposal_date DESC, asset.asset_tag)
      FROM public.fixed_asset_disposals disposal
      JOIN public.fixed_assets asset
        ON asset.tenant_id = disposal.tenant_id AND asset.id = disposal.asset_id
      WHERE disposal.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_accounting_workspace(p_tenant_id UUID)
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
    'accounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', account.id, 'code', account.account_code, 'name', account.account_name,
        'type', account.account_type, 'active', account.is_active,
        'cash_flow_category', account.cash_flow_category
      ) ORDER BY account.account_code)
      FROM public.chart_of_accounts account
      WHERE account.tenant_id = p_tenant_id AND account.is_active
    ), '[]'::JSONB),
    'periods', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', period.id, 'name', period.period_name, 'starts_on', period.starts_on,
        'ends_on', period.ends_on, 'status', period.status, 'year_name', year.year_name
      ) ORDER BY period.starts_on DESC)
      FROM public.accounting_periods period
      JOIN public.financial_years year
        ON year.tenant_id = period.tenant_id AND year.id = period.financial_year_id
      WHERE period.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'bank_accounts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', bank.id, 'bank_name', bank.bank_name, 'branch_name', bank.branch_name,
        'account_number', bank.account_number, 'account_name', bank.account_name,
        'gl_account_id', bank.gl_account_id, 'current_balance_kes', bank.current_balance_kes,
        'is_active', bank.is_active
      ) ORDER BY bank.bank_name, bank.account_number)
      FROM public.bank_accounts bank
      WHERE bank.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'reconciliations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', session.id, 'bank_account_id', session.bank_account_id,
        'statement_date', session.statement_date,
        'statement_opening_kes', session.statement_opening_kes,
        'statement_closing_kes', session.statement_closing_kes,
        'gl_closing_kes', session.gl_closing_kes,
        'difference_kes', session.difference_kes, 'status', session.status
      ) ORDER BY session.statement_date DESC, session.created_at DESC)
      FROM public.bank_reconciliation_sessions session
      WHERE session.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_finance_cashbook(
  p_tenant_id UUID,
  p_account_id UUID,
  p_period_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account public.chart_of_accounts%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_opening_kes NUMERIC(14, 2);
  v_closing_kes NUMERIC(14, 2);
  v_rows JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  SELECT account.* INTO v_account
  FROM public.chart_of_accounts account
  WHERE account.tenant_id = p_tenant_id
    AND account.id = p_account_id
    AND account.account_type = 'asset';
  IF NOT FOUND THEN RAISE EXCEPTION 'Choose an asset account for the cashbook.'; END IF;

  IF p_period_id IS NOT NULL THEN
    SELECT period.* INTO v_period
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Accounting period not found.'; END IF;
  END IF;

  SELECT COALESCE((
    SELECT sum(bank.current_balance_kes)
    FROM public.bank_accounts bank
    WHERE bank.tenant_id = p_tenant_id AND bank.gl_account_id = p_account_id
  ), 0) + COALESCE((
    SELECT sum(line.debit_kes - line.credit_kes)
    FROM public.journal_lines line
    JOIN public.journal_entries entry
      ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
    WHERE line.tenant_id = p_tenant_id
      AND line.account_id = p_account_id
      AND entry.is_posted
      AND p_period_id IS NOT NULL
      AND entry.entry_date < v_period.starts_on
  ), 0)
  INTO v_opening_kes;

  WITH book_rows AS (
    SELECT
      entry.id AS journal_id,
      entry.entry_number,
      entry.entry_date,
      entry.description,
      line.memo,
      line.debit_kes,
      line.credit_kes,
      line.id AS line_id,
      string_agg(DISTINCT counter_account.account_code || ' · ' || counter_account.account_name, ', ')
        FILTER (WHERE counter_account.id <> p_account_id) AS counter_accounts
    FROM public.journal_entries entry
    JOIN public.journal_lines line
      ON line.tenant_id = entry.tenant_id AND line.journal_entry_id = entry.id
    LEFT JOIN public.journal_lines counter_line
      ON counter_line.tenant_id = entry.tenant_id
      AND counter_line.journal_entry_id = entry.id
      AND counter_line.id <> line.id
    LEFT JOIN public.chart_of_accounts counter_account
      ON counter_account.tenant_id = counter_line.tenant_id
      AND counter_account.id = counter_line.account_id
    WHERE entry.tenant_id = p_tenant_id
      AND entry.is_posted
      AND line.account_id = p_account_id
      AND (p_period_id IS NULL OR entry.entry_date BETWEEN v_period.starts_on AND v_period.ends_on)
    GROUP BY entry.id, entry.entry_number, entry.entry_date, entry.description,
      line.id, line.memo, line.debit_kes, line.credit_kes
  ), running_rows AS (
    SELECT book_rows.*,
      v_opening_kes + sum(debit_kes - credit_kes) OVER (
        ORDER BY entry_date, entry_number, line_id
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
      ) AS running_balance_kes
    FROM book_rows
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'journal_id', journal_id,
    'entry_number', entry_number,
    'entry_date', entry_date,
    'description', description,
    'counter_accounts', counter_accounts,
    'memo', memo,
    'debit_kes', debit_kes,
    'credit_kes', credit_kes,
    'running_balance_kes', running_balance_kes
  ) ORDER BY entry_date, entry_number, line_id), '[]'::JSONB),
  COALESCE(v_opening_kes + sum(debit_kes - credit_kes), v_opening_kes)
  INTO v_rows, v_closing_kes
  FROM running_rows;

  RETURN jsonb_build_object(
    'account_id', p_account_id, 'account_code', v_account.account_code,
    'account_name', v_account.account_name, 'period_id', p_period_id,
    'opening_balance_kes', v_opening_kes, 'closing_balance_kes', v_closing_kes,
    'rows', v_rows
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_trial_balance(p_tenant_id UUID, p_period_id UUID DEFAULT NULL)
RETURNS TABLE (
  account_id UUID,
  account_code VARCHAR,
  account_name VARCHAR,
  account_type VARCHAR,
  debit_kes NUMERIC,
  credit_kes NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_as_of_date DATE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  IF p_period_id IS NOT NULL THEN
    SELECT period.ends_on INTO v_as_of_date
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Accounting period not found.'; END IF;
  END IF;
  RETURN QUERY
  SELECT account.id, account.account_code, account.account_name, account.account_type,
    COALESCE(sum(line.debit_kes) FILTER (WHERE entry.id IS NOT NULL), 0)::NUMERIC,
    COALESCE(sum(line.credit_kes) FILTER (WHERE entry.id IS NOT NULL), 0)::NUMERIC
  FROM public.chart_of_accounts account
  LEFT JOIN public.journal_lines line
    ON line.tenant_id = account.tenant_id AND line.account_id = account.id
  LEFT JOIN public.journal_entries entry
    ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
    AND entry.is_posted
    AND (v_as_of_date IS NULL OR entry.entry_date <= v_as_of_date)
  WHERE account.tenant_id = p_tenant_id
  GROUP BY account.id, account.account_code, account.account_name, account.account_type
  ORDER BY account.account_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_balance_sheet(
  p_tenant_id UUID,
  p_period_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_as_of_date DATE;
  v_assets NUMERIC(14, 2);
  v_liabilities NUMERIC(14, 2);
  v_equity NUMERIC(14, 2);
  v_retained_surplus NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  IF p_period_id IS NOT NULL THEN
    SELECT period.ends_on INTO v_as_of_date
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Accounting period not found.'; END IF;
  END IF;

  SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
  INTO v_assets
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.tenant_id = account.tenant_id AND line.account_id = account.id
  JOIN public.journal_entries entry ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
  WHERE account.tenant_id = p_tenant_id AND account.account_type = 'asset'
    AND entry.is_posted AND (v_as_of_date IS NULL OR entry.entry_date <= v_as_of_date);

  SELECT COALESCE(sum(line.credit_kes - line.debit_kes), 0)
  INTO v_liabilities
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.tenant_id = account.tenant_id AND line.account_id = account.id
  JOIN public.journal_entries entry ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
  WHERE account.tenant_id = p_tenant_id AND account.account_type = 'liability'
    AND entry.is_posted AND (v_as_of_date IS NULL OR entry.entry_date <= v_as_of_date);

  SELECT COALESCE(sum(line.credit_kes - line.debit_kes), 0)
  INTO v_equity
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.tenant_id = account.tenant_id AND line.account_id = account.id
  JOIN public.journal_entries entry ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
  WHERE account.tenant_id = p_tenant_id AND account.account_type = 'equity'
    AND entry.is_posted AND (v_as_of_date IS NULL OR entry.entry_date <= v_as_of_date);

  SELECT COALESCE(sum(
    CASE WHEN account.account_type = 'income' THEN line.credit_kes - line.debit_kes
      ELSE line.debit_kes - line.credit_kes END
  ), 0)
  INTO v_retained_surplus
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.tenant_id = account.tenant_id AND line.account_id = account.id
  JOIN public.journal_entries entry ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
  WHERE account.tenant_id = p_tenant_id
    AND account.account_type IN ('income', 'expense')
    AND entry.is_posted AND (v_as_of_date IS NULL OR entry.entry_date <= v_as_of_date);

  v_equity := v_equity + v_retained_surplus;
  RETURN jsonb_build_object(
    'as_of_date', v_as_of_date,
    'total_assets_kes', v_assets,
    'total_liabilities_kes', v_liabilities,
    'total_equity_kes', v_equity,
    'liabilities_and_equity_kes', v_liabilities + v_equity,
    'balance_difference_kes', v_assets - v_liabilities - v_equity
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_cash_flow_statement(
  p_tenant_id UUID,
  p_period_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period public.accounting_periods%ROWTYPE;
  v_operating NUMERIC(14, 2);
  v_investing NUMERIC(14, 2);
  v_financing NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  IF p_period_id IS NOT NULL THEN
    SELECT period.* INTO v_period
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Accounting period not found.'; END IF;
  END IF;

  WITH cash_accounts AS (
    SELECT bank.gl_account_id AS account_id
    FROM public.bank_accounts bank
    WHERE bank.tenant_id = p_tenant_id AND bank.is_active
    UNION
    SELECT fund.cash_account_id AS account_id
    FROM public.petty_cash_funds fund
    WHERE fund.tenant_id = p_tenant_id AND fund.is_active
  ), cash_entries AS (
    SELECT DISTINCT entry.id AS entry_id
    FROM public.journal_entries entry
    JOIN public.journal_lines cash_line
      ON cash_line.tenant_id = entry.tenant_id AND cash_line.journal_entry_id = entry.id
    JOIN cash_accounts cash ON cash.account_id = cash_line.account_id
    WHERE entry.tenant_id = p_tenant_id AND entry.is_posted
      AND (p_period_id IS NULL OR entry.entry_date BETWEEN v_period.starts_on AND v_period.ends_on)
  ), categorized_movements AS (
    SELECT
      account.cash_flow_category AS category,
      sum(line.credit_kes - line.debit_kes) AS movement
    FROM cash_entries cash_entry
    JOIN public.journal_entries entry
      ON entry.tenant_id = p_tenant_id AND entry.id = cash_entry.entry_id
    JOIN public.journal_lines line
      ON line.tenant_id = entry.tenant_id AND line.journal_entry_id = entry.id
    JOIN public.chart_of_accounts account
      ON account.tenant_id = line.tenant_id AND account.id = line.account_id
    WHERE NOT EXISTS (
      SELECT 1 FROM cash_accounts cash WHERE cash.account_id = line.account_id
    )
    GROUP BY account.cash_flow_category
  )
  SELECT
    COALESCE(sum(movement) FILTER (WHERE category = 'operating'), 0),
    COALESCE(sum(movement) FILTER (WHERE category = 'investing'), 0),
    COALESCE(sum(movement) FILTER (WHERE category = 'financing'), 0)
  INTO v_operating, v_investing, v_financing
  FROM categorized_movements;

  RETURN jsonb_build_object(
    'operating_cash_kes', v_operating,
    'investing_cash_kes', v_investing,
    'financing_cash_kes', v_financing,
    'net_cash_change_kes', v_operating + v_investing + v_financing,
    'method', 'direct',
    'period_id', p_period_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.close_financial_year(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_chart_account_cash_flow_category(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_finance_cashbook(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_journal_reversal(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_journal_reversal(UUID, UUID, BOOLEAN, UUID, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_journal_reversal_workspace(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.dispose_fixed_asset(UUID, UUID, UUID, DATE, NUMERIC, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_financial_year(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_chart_account_cash_flow_category(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_finance_cashbook(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_journal_reversal(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_journal_reversal(UUID, UUID, BOOLEAN, UUID, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_journal_reversal_workspace(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dispose_fixed_asset(UUID, UUID, UUID, DATE, NUMERIC, UUID, UUID, UUID, TEXT) TO authenticated;
