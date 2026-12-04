CREATE TABLE public.financial_years (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  year_name VARCHAR(80) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, year_name),
  CHECK (ends_on >= starts_on)
);

CREATE TABLE public.accounting_periods (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  financial_year_id UUID NOT NULL,
  period_name VARCHAR(80) NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  closed_by UUID REFERENCES public.user_profiles(id),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, financial_year_id, period_name),
  FOREIGN KEY (tenant_id, financial_year_id)
    REFERENCES public.financial_years(tenant_id, id) ON DELETE RESTRICT,
  CHECK (ends_on >= starts_on)
);

ALTER TABLE public.journal_entries
  ADD COLUMN accounting_period_id UUID,
  ADD CONSTRAINT journal_entries_period_fk
    FOREIGN KEY (tenant_id, accounting_period_id)
    REFERENCES public.accounting_periods(tenant_id, id) ON DELETE RESTRICT;

CREATE INDEX journal_entries_period_date_idx
  ON public.journal_entries (tenant_id, accounting_period_id, entry_date)
  WHERE is_posted;

CREATE OR REPLACE FUNCTION app_security.assign_open_accounting_period()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_period public.accounting_periods%ROWTYPE;
  v_years_configured BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM public.financial_years year WHERE year.tenant_id = NEW.tenant_id
  ) INTO v_years_configured;

  IF NEW.accounting_period_id IS NOT NULL THEN
    SELECT period.* INTO v_period
    FROM public.accounting_periods period
    WHERE period.tenant_id = NEW.tenant_id AND period.id = NEW.accounting_period_id
    FOR SHARE;
  ELSE
    SELECT period.* INTO v_period
    FROM public.accounting_periods period
    WHERE period.tenant_id = NEW.tenant_id
      AND NEW.entry_date BETWEEN period.starts_on AND period.ends_on
    LIMIT 1
    FOR SHARE;
    IF FOUND THEN
      NEW.accounting_period_id := v_period.id;
    END IF;
  END IF;

  IF v_years_configured AND NOT FOUND AND NEW.accounting_period_id IS NULL THEN
    RAISE EXCEPTION 'No accounting period is configured for journal date %.', NEW.entry_date;
  END IF;
  IF NEW.accounting_period_id IS NOT NULL AND (
    v_period.id IS NULL
    OR v_period.status <> 'open'
    OR NEW.entry_date NOT BETWEEN v_period.starts_on AND v_period.ends_on
  ) THEN
    RAISE EXCEPTION 'Journals can only be posted to an open accounting period containing the journal date.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER assign_open_accounting_period
  BEFORE INSERT ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION app_security.assign_open_accounting_period();

ALTER TABLE public.financial_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounting_periods ENABLE ROW LEVEL SECURITY;

CREATE POLICY financial_years_read
  ON public.financial_years FOR SELECT
  USING (app_security.is_module_enabled(tenant_id, 'finance') AND app_security.has_permission(tenant_id, 'finance.read'));

CREATE POLICY accounting_periods_read
  ON public.accounting_periods FOR SELECT
  USING (app_security.is_module_enabled(tenant_id, 'finance') AND app_security.has_permission(tenant_id, 'finance.read'));

CREATE OR REPLACE FUNCTION app_security.guard_posted_journal_entry()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.is_posted THEN
    RAISE EXCEPTION 'Posted journal entries are immutable. Use an authorized reversing journal.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_posted_journal_entry_update
  BEFORE UPDATE OR DELETE ON public.journal_entries
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_posted_journal_entry();

CREATE OR REPLACE FUNCTION app_security.guard_posted_journal_line_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_tenant_id UUID;
  v_entry_id UUID;
BEGIN
  v_tenant_id := COALESCE(NEW.tenant_id, OLD.tenant_id);
  v_entry_id := COALESCE(NEW.journal_entry_id, OLD.journal_entry_id);
  IF EXISTS (
    SELECT 1
    FROM public.journal_entries entry
    WHERE entry.tenant_id = v_tenant_id
      AND entry.id = v_entry_id
      AND entry.is_posted
  ) THEN
    RAISE EXCEPTION 'Lines on posted journal entries are immutable.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_posted_journal_line_change
  BEFORE UPDATE OR DELETE ON public.journal_lines
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_posted_journal_line_change();

CREATE OR REPLACE FUNCTION app_security.assert_journal_balanced(p_tenant_id UUID, p_entry_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_debits NUMERIC(14, 2);
  v_credits NUMERIC(14, 2);
  v_line_count INTEGER;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.journal_entries entry
    WHERE entry.tenant_id = p_tenant_id
      AND entry.id = p_entry_id
      AND entry.is_posted
  ) THEN
    SELECT COALESCE(sum(line.debit_kes), 0), COALESCE(sum(line.credit_kes), 0), count(*)
    INTO v_debits, v_credits, v_line_count
    FROM public.journal_lines line
    WHERE line.tenant_id = p_tenant_id
      AND line.journal_entry_id = p_entry_id;

    IF v_line_count < 2 OR v_debits <= 0 OR v_debits <> v_credits THEN
      RAISE EXCEPTION 'Journal entry % must have at least two lines and equal positive debit and credit totals.', p_entry_id;
    END IF;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.assert_balanced_posted_journal()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    IF TG_OP = 'DELETE' THEN
      PERFORM app_security.assert_journal_balanced(OLD.tenant_id, OLD.id);
    ELSE
      PERFORM app_security.assert_journal_balanced(NEW.tenant_id, NEW.id);
    END IF;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM app_security.assert_journal_balanced(OLD.tenant_id, OLD.journal_entry_id);
  ELSE
    PERFORM app_security.assert_journal_balanced(NEW.tenant_id, NEW.journal_entry_id);
  END IF;

  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER assert_balanced_journal_after_entry
  AFTER INSERT OR UPDATE ON public.journal_entries
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_security.assert_balanced_posted_journal();

CREATE CONSTRAINT TRIGGER assert_balanced_journal_after_line
  AFTER INSERT OR UPDATE OR DELETE ON public.journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_security.assert_balanced_posted_journal();

CREATE OR REPLACE FUNCTION app_security.assert_student_payment_has_journal()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.journal_entries entry
    WHERE entry.tenant_id = NEW.tenant_id
      AND entry.source_module = 'finance'
      AND entry.source_record_id = NEW.id
      AND entry.is_posted
  ) THEN
    RAISE EXCEPTION 'A student payment cannot be committed without its posted accounting journal.';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER assert_student_payment_has_journal
  AFTER INSERT ON public.student_payments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app_security.assert_student_payment_has_journal();

REVOKE INSERT, UPDATE, DELETE ON public.journal_entries, public.journal_lines FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.create_financial_year(
  p_tenant_id UUID,
  p_year_name TEXT,
  p_starts_on DATE,
  p_ends_on DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year_id UUID;
  v_period_start DATE;
  v_period_end DATE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_year_name IS NULL OR length(trim(p_year_name)) NOT BETWEEN 2 AND 80
    OR p_starts_on IS NULL OR p_ends_on IS NULL OR p_ends_on < p_starts_on THEN
    RAISE EXCEPTION 'Enter a valid financial year name and date range.';
  END IF;
  PERFORM 1 FROM public.institutions institution WHERE institution.id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Institution not found.'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.financial_years existing
    WHERE existing.tenant_id = p_tenant_id
      AND daterange(existing.starts_on, existing.ends_on, '[]') && daterange(p_starts_on, p_ends_on, '[]')
  ) THEN
    RAISE EXCEPTION 'Financial year dates cannot overlap another year.';
  END IF;

  INSERT INTO public.financial_years (tenant_id, year_name, starts_on, ends_on, created_by)
  VALUES (p_tenant_id, trim(p_year_name), p_starts_on, p_ends_on, auth.uid())
  RETURNING id INTO v_year_id;

  v_period_start := p_starts_on;
  WHILE v_period_start <= p_ends_on LOOP
    v_period_end := LEAST(
      (date_trunc('month', v_period_start) + interval '1 month - 1 day')::DATE,
      p_ends_on
    );
    INSERT INTO public.accounting_periods (
      tenant_id, financial_year_id, period_name, starts_on, ends_on
    ) VALUES (
      p_tenant_id, v_year_id,
      to_char(v_period_start, 'YYYY-MM') || ' ' || to_char(v_period_start, 'Mon'),
      v_period_start, v_period_end
    );
    v_period_start := v_period_end + 1;
  END LOOP;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.financial_year.create', 'finance', 'financial_year', v_year_id,
    jsonb_build_object('year_name', trim(p_year_name), 'starts_on', p_starts_on, 'ends_on', p_ends_on)
  );
  RETURN v_year_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_accounting_period(p_tenant_id UUID, p_period_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period public.accounting_periods%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;

  SELECT period.* INTO v_period
  FROM public.accounting_periods period
  WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Accounting period not found.'; END IF;
  IF v_period.status = 'closed' THEN RAISE EXCEPTION 'Accounting period is already closed.'; END IF;

  UPDATE public.accounting_periods
  SET status = 'closed', closed_by = auth.uid(), closed_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_period_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id
      AND period.financial_year_id = v_period.financial_year_id
      AND period.status <> 'closed'
  ) THEN
    UPDATE public.financial_years
    SET status = 'closed'
    WHERE tenant_id = p_tenant_id AND id = v_period.financial_year_id;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.period.close', 'finance', 'accounting_period', p_period_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_chart_account(
  p_tenant_id UUID,
  p_account_code TEXT,
  p_account_name TEXT,
  p_account_type TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_account_code IS NULL OR trim(p_account_code) !~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$'
    OR p_account_name IS NULL OR length(trim(p_account_name)) NOT BETWEEN 2 AND 150
    OR p_account_type IS NULL
    OR p_account_type NOT IN ('asset', 'liability', 'equity', 'income', 'expense') THEN
    RAISE EXCEPTION 'Enter a valid account code, name, and accounting type.';
  END IF;

  INSERT INTO public.chart_of_accounts (tenant_id, account_code, account_name, account_type)
  VALUES (p_tenant_id, upper(trim(p_account_code)), trim(p_account_name), p_account_type)
  RETURNING id INTO v_account_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.account.create', 'finance', 'chart_of_account', v_account_id,
    jsonb_build_object(
      'account_code', upper(trim(p_account_code)),
      'account_name', trim(p_account_name),
      'account_type', p_account_type
    )
  );
  RETURN v_account_id;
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
        'type', account.account_type, 'active', account.is_active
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
        'id', bank_account.id,
        'bank_name', bank_account.bank_name,
        'branch_name', bank_account.branch_name,
        'account_number', bank_account.account_number,
        'account_name', bank_account.account_name,
        'gl_account_id', bank_account.gl_account_id,
        'current_balance_kes', bank_account.current_balance_kes,
        'is_active', bank_account.is_active
      ) ORDER BY bank_account.bank_name, bank_account.account_number)
      FROM public.bank_accounts bank_account
      WHERE bank_account.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'reconciliations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', session.id,
        'bank_account_id', session.bank_account_id,
        'statement_date', session.statement_date,
        'statement_opening_kes', session.statement_opening_kes,
        'statement_closing_kes', session.statement_closing_kes,
        'gl_closing_kes', session.gl_closing_kes,
        'difference_kes', session.difference_kes,
        'status', session.status
      ) ORDER BY session.statement_date DESC, session.created_at DESC)
      FROM public.bank_reconciliation_sessions session
      WHERE session.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.post_journal_voucher(
  p_tenant_id UUID,
  p_period_id UUID,
  p_entry_date DATE,
  p_description TEXT,
  p_lines JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period public.accounting_periods%ROWTYPE;
  v_line JSONB;
  v_account_id UUID;
  v_debit NUMERIC(14, 2);
  v_credit NUMERIC(14, 2);
  v_total_debits NUMERIC(14, 2) := 0;
  v_total_credits NUMERIC(14, 2) := 0;
  v_entry_id UUID;
  v_entry_number VARCHAR(50);
  v_line_count INTEGER := 0;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_description IS NULL OR length(trim(p_description)) NOT BETWEEN 3 AND 500
    OR p_lines IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'A description and between 2 and 100 journal lines are required.';
  END IF;
  IF jsonb_array_length(p_lines) NOT BETWEEN 2 AND 100 THEN
    RAISE EXCEPTION 'A description and between 2 and 100 journal lines are required.';
  END IF;

  SELECT period.* INTO v_period
  FROM public.accounting_periods period
  WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id
  FOR UPDATE;
  IF NOT FOUND OR v_period.status <> 'open'
    OR p_entry_date NOT BETWEEN v_period.starts_on AND v_period.ends_on THEN
    RAISE EXCEPTION 'Choose an open accounting period that contains the journal date.';
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    v_account_id := (v_line->>'account_id')::UUID;
    v_debit := COALESCE((v_line->>'debit_kes')::NUMERIC, 0);
    v_credit := COALESCE((v_line->>'credit_kes')::NUMERIC, 0);
    IF v_debit < 0 OR v_credit < 0
      OR (v_debit > 0 AND v_credit > 0)
      OR (v_debit = 0 AND v_credit = 0) THEN
      RAISE EXCEPTION 'Each journal line must have one positive debit or credit amount.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.chart_of_accounts account
      WHERE account.tenant_id = p_tenant_id
        AND account.id = v_account_id
        AND account.is_active
    ) THEN
      RAISE EXCEPTION 'Every journal line must reference an active account in this institution.';
    END IF;
    v_total_debits := v_total_debits + v_debit;
    v_total_credits := v_total_credits + v_credit;
    v_line_count := v_line_count + 1;
  END LOOP;

  IF v_total_debits <= 0 OR v_total_debits <> v_total_credits THEN
    RAISE EXCEPTION 'Journal debits (KES %) must equal credits (KES %).', v_total_debits, v_total_credits;
  END IF;

  v_entry_id := uuid_generate_v4();
  v_entry_number := 'JV-' || upper(substr(replace(v_entry_id::TEXT, '-', ''), 1, 12));
  INSERT INTO public.journal_entries (
    id, tenant_id, accounting_period_id, entry_number, entry_date, description,
    source_module, source_record_id, is_posted, posted_by
  ) VALUES (
    v_entry_id, p_tenant_id, p_period_id, v_entry_number, p_entry_date, trim(p_description),
    'journal_voucher', v_entry_id, true, auth.uid()
  );

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    INSERT INTO public.journal_lines (
      tenant_id, journal_entry_id, account_id, debit_kes, credit_kes, memo
    ) VALUES (
      p_tenant_id, v_entry_id, (v_line->>'account_id')::UUID,
      COALESCE((v_line->>'debit_kes')::NUMERIC, 0),
      COALESCE((v_line->>'credit_kes')::NUMERIC, 0),
      NULLIF(trim(v_line->>'memo'), '')
    );
  END LOOP;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.journal.post', 'finance', 'journal_entry', v_entry_id,
    jsonb_build_object(
      'entry_number', v_entry_number, 'period_id', p_period_id,
      'total_debits_kes', v_total_debits, 'total_credits_kes', v_total_credits
    ), true
  );

  RETURN jsonb_build_object(
    'id', v_entry_id, 'entry_number', v_entry_number,
    'total_debits_kes', v_total_debits, 'total_credits_kes', v_total_credits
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
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  IF p_period_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id
  ) THEN
    RAISE EXCEPTION 'Accounting period not found.';
  END IF;

  RETURN QUERY
  SELECT
    account.id, account.account_code, account.account_name, account.account_type,
    COALESCE(sum(line.debit_kes) FILTER (WHERE entry.id IS NOT NULL), 0)::NUMERIC,
    COALESCE(sum(line.credit_kes) FILTER (WHERE entry.id IS NOT NULL), 0)::NUMERIC
  FROM public.chart_of_accounts account
  LEFT JOIN public.journal_lines line
    ON line.tenant_id = account.tenant_id AND line.account_id = account.id
  LEFT JOIN public.journal_entries entry
    ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id)
  WHERE account.tenant_id = p_tenant_id
  GROUP BY account.id, account.account_code, account.account_name, account.account_type
  ORDER BY account.account_code;
END;
$$;

REVOKE ALL ON FUNCTION public.create_financial_year(UUID, TEXT, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_accounting_period(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_chart_account(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_accounting_workspace(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_journal_voucher(UUID, UUID, DATE, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_trial_balance(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_financial_year(UUID, TEXT, DATE, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_accounting_period(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_chart_account(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_accounting_workspace(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_journal_voucher(UUID, UUID, DATE, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_trial_balance(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_general_ledger(
  p_tenant_id UUID,
  p_period_id UUID DEFAULT NULL,
  p_account_id UUID DEFAULT NULL
)
RETURNS TABLE (
  journal_id UUID,
  entry_number VARCHAR,
  entry_date DATE,
  description TEXT,
  source_module VARCHAR,
  account_id UUID,
  account_code VARCHAR,
  account_name VARCHAR,
  debit_kes NUMERIC,
  credit_kes NUMERIC,
  memo TEXT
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
  IF p_period_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id
  ) THEN
    RAISE EXCEPTION 'Accounting period not found.';
  END IF;

  RETURN QUERY
  SELECT
    entry.id,
    entry.entry_number,
    entry.entry_date,
    entry.description,
    entry.source_module,
    account.id,
    account.account_code,
    account.account_name,
    line.debit_kes,
    line.credit_kes,
    line.memo
  FROM public.journal_entries entry
  JOIN public.journal_lines line
    ON line.tenant_id = entry.tenant_id
    AND line.journal_entry_id = entry.id
  JOIN public.chart_of_accounts account
    ON account.tenant_id = line.tenant_id
    AND account.id = line.account_id
  WHERE entry.tenant_id = p_tenant_id
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id)
    AND (p_account_id IS NULL OR account.id = p_account_id)
  ORDER BY entry.entry_date, entry.entry_number, account.account_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_income_and_expenditure(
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
  v_income NUMERIC(14, 2);
  v_expenditure NUMERIC(14, 2);
  v_income_rows JSONB;
  v_expenditure_rows JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  IF p_period_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id
  ) THEN
    RAISE EXCEPTION 'Accounting period not found.';
  END IF;

  SELECT COALESCE(sum(line.credit_kes - line.debit_kes), 0)
  INTO v_income
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.account_id = account.id AND line.tenant_id = account.tenant_id
  JOIN public.journal_entries entry ON entry.id = line.journal_entry_id AND entry.tenant_id = line.tenant_id
  WHERE account.tenant_id = p_tenant_id
    AND account.account_type = 'income'
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id);

  SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
  INTO v_expenditure
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.account_id = account.id AND line.tenant_id = account.tenant_id
  JOIN public.journal_entries entry ON entry.id = line.journal_entry_id AND entry.tenant_id = line.tenant_id
  WHERE account.tenant_id = p_tenant_id
    AND account.account_type = 'expense'
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'account_id', account.id,
    'account_code', account.account_code,
    'account_name', account.account_name,
    'amount_kes', COALESCE((
      SELECT sum(line.credit_kes - line.debit_kes)
      FROM public.journal_lines line
      JOIN public.journal_entries entry ON entry.id = line.journal_entry_id
        AND entry.tenant_id = line.tenant_id
      WHERE line.tenant_id = p_tenant_id
        AND line.account_id = account.id
        AND entry.is_posted
        AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id)
    ), 0)
  ) ORDER BY account.account_code), '[]'::JSONB)
  INTO v_income_rows
  FROM public.chart_of_accounts account
  WHERE account.tenant_id = p_tenant_id AND account.account_type = 'income';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'account_id', account.id,
    'account_code', account.account_code,
    'account_name', account.account_name,
    'amount_kes', COALESCE((
      SELECT sum(line.debit_kes - line.credit_kes)
      FROM public.journal_lines line
      JOIN public.journal_entries entry ON entry.id = line.journal_entry_id
        AND entry.tenant_id = line.tenant_id
      WHERE line.tenant_id = p_tenant_id
        AND line.account_id = account.id
        AND entry.is_posted
        AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id)
    ), 0)
  ) ORDER BY account.account_code), '[]'::JSONB)
  INTO v_expenditure_rows
  FROM public.chart_of_accounts account
  WHERE account.tenant_id = p_tenant_id AND account.account_type = 'expense';

  RETURN jsonb_build_object(
    'income', v_income_rows,
    'expenditure', v_expenditure_rows,
    'total_income_kes', v_income,
    'total_expenditure_kes', v_expenditure,
    'surplus_or_deficit_kes', v_income - v_expenditure
  );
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
  v_assets NUMERIC(14, 2);
  v_liabilities NUMERIC(14, 2);
  v_equity NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  IF p_period_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id
  ) THEN
    RAISE EXCEPTION 'Accounting period not found.';
  END IF;

  SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
  INTO v_assets
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.account_id = account.id AND line.tenant_id = account.tenant_id
  JOIN public.journal_entries entry ON entry.id = line.journal_entry_id AND entry.tenant_id = line.tenant_id
  WHERE account.tenant_id = p_tenant_id
    AND account.account_type = 'asset'
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id);

  SELECT COALESCE(sum(line.credit_kes - line.debit_kes), 0)
  INTO v_liabilities
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.account_id = account.id AND line.tenant_id = account.tenant_id
  JOIN public.journal_entries entry ON entry.id = line.journal_entry_id AND entry.tenant_id = line.tenant_id
  WHERE account.tenant_id = p_tenant_id
    AND account.account_type = 'liability'
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id);

  SELECT COALESCE(sum(line.credit_kes - line.debit_kes), 0)
  INTO v_equity
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.account_id = account.id AND line.tenant_id = account.tenant_id
  JOIN public.journal_entries entry ON entry.id = line.journal_entry_id AND entry.tenant_id = line.tenant_id
  WHERE account.tenant_id = p_tenant_id
    AND account.account_type = 'equity'
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id);

  RETURN jsonb_build_object(
    'total_assets_kes', v_assets,
    'total_liabilities_kes', v_liabilities,
    'total_equity_kes', v_equity,
    'liabilities_and_equity_kes', v_liabilities + v_equity
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_general_ledger(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_income_and_expenditure(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_balance_sheet(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_general_ledger(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_income_and_expenditure(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_balance_sheet(UUID, UUID) TO authenticated;

CREATE UNIQUE INDEX IF NOT EXISTS bank_accounts_tenant_id_id_idx
  ON public.bank_accounts (tenant_id, id);

CREATE TABLE public.bank_reconciliation_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  bank_account_id UUID NOT NULL,
  period_id UUID,
  statement_date DATE NOT NULL,
  statement_opening_kes NUMERIC(14, 2) NOT NULL CHECK (statement_opening_kes >= 0),
  statement_closing_kes NUMERIC(14, 2) NOT NULL CHECK (statement_closing_kes >= 0),
  gl_opening_kes NUMERIC(14, 2) NOT NULL DEFAULT 0,
  gl_closing_kes NUMERIC(14, 2) NOT NULL DEFAULT 0,
  difference_kes NUMERIC(14, 2) NOT NULL DEFAULT 0,
  status VARCHAR(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'completed')),
  reconciled_by UUID REFERENCES public.user_profiles(id),
  reconciled_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, bank_account_id)
    REFERENCES public.bank_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, period_id)
    REFERENCES public.accounting_periods(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.bank_reconciliation_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  session_id UUID NOT NULL,
  description TEXT NOT NULL,
  transaction_date DATE NOT NULL,
  reference TEXT,
  amount_kes NUMERIC(14, 2) NOT NULL,
  item_type VARCHAR(12) NOT NULL CHECK (item_type IN ('deposit', 'withdrawal')),
  matched_journal_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, session_id)
    REFERENCES public.bank_reconciliation_sessions(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, matched_journal_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE SET NULL
);

ALTER TABLE public.bank_reconciliation_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_reconciliation_items ENABLE ROW LEVEL SECURITY;

CREATE POLICY bank_reconciliations_read
  ON public.bank_reconciliation_sessions FOR SELECT
  USING (app_security.is_module_enabled(tenant_id, 'finance') AND app_security.has_permission(tenant_id, 'finance.read'));

CREATE POLICY bank_reconciliation_items_read
  ON public.bank_reconciliation_items FOR SELECT
  USING (app_security.is_module_enabled(tenant_id, 'finance') AND app_security.has_permission(tenant_id, 'finance.read'));

CREATE OR REPLACE FUNCTION public.create_bank_account(
  p_tenant_id UUID,
  p_gl_account_id UUID,
  p_bank_name TEXT,
  p_branch_name TEXT,
  p_account_number TEXT,
  p_account_name TEXT,
  p_opening_balance_kes NUMERIC DEFAULT 0
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_account_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_bank_name IS NULL OR length(trim(p_bank_name)) NOT BETWEEN 2 AND 120
    OR p_account_number IS NULL OR length(trim(p_account_number)) NOT BETWEEN 3 AND 64
    OR p_account_name IS NULL OR length(trim(p_account_name)) NOT BETWEEN 2 AND 150
    OR p_opening_balance_kes IS NULL OR p_opening_balance_kes < 0 THEN
    RAISE EXCEPTION 'Enter valid bank account details and a non-negative opening balance.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_gl_account_id
      AND account.account_type = 'asset'
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'The bank account must reference an active asset chart-of-accounts entry.';
  END IF;

  INSERT INTO public.bank_accounts (
    tenant_id, gl_account_id, bank_name, branch_name, account_number, account_name, current_balance_kes
  ) VALUES (
    p_tenant_id, p_gl_account_id, trim(p_bank_name), NULLIF(trim(COALESCE(p_branch_name, '')), ''),
    trim(p_account_number), trim(p_account_name), p_opening_balance_kes
  ) RETURNING id INTO v_account_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.bank_account.create', 'finance', 'bank_account', v_account_id,
    jsonb_build_object(
      'bank_name', trim(p_bank_name),
      'account_number', trim(p_account_number),
      'opening_balance_kes', p_opening_balance_kes
    )
  );
  RETURN v_account_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_bank_reconciliation(
  p_tenant_id UUID,
  p_bank_account_id UUID,
  p_period_id UUID,
  p_statement_date DATE,
  p_statement_opening_kes NUMERIC,
  p_statement_closing_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session_id UUID;
  v_gl_closing NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_statement_opening_kes IS NULL OR p_statement_closing_kes IS NULL
    OR p_statement_opening_kes < 0 OR p_statement_closing_kes < 0 THEN
    RAISE EXCEPTION 'Statement opening and closing balances must be non-negative.';
  END IF;
  IF p_period_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id
      AND period.id = p_period_id
  ) THEN
    RAISE EXCEPTION 'Accounting period not found.';
  END IF;

  SELECT bank_account.id
  INTO v_session_id
  FROM public.bank_accounts bank_account
  WHERE bank_account.tenant_id = p_tenant_id
    AND bank_account.id = p_bank_account_id
    AND bank_account.is_active;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'Active bank account not found.';
  END IF;

  SELECT bank_account.current_balance_kes + COALESCE(sum(
    CASE WHEN entry.id IS NOT NULL THEN line.debit_kes - line.credit_kes ELSE 0 END
  ), 0)
  INTO v_gl_closing
  FROM public.bank_accounts bank_account
  JOIN public.chart_of_accounts account
    ON account.tenant_id = bank_account.tenant_id
    AND account.id = bank_account.gl_account_id
  LEFT JOIN public.journal_lines line
    ON line.tenant_id = account.tenant_id
    AND line.account_id = account.id
  LEFT JOIN public.journal_entries entry
    ON entry.tenant_id = line.tenant_id
    AND entry.id = line.journal_entry_id
    AND entry.is_posted
    AND entry.entry_date <= p_statement_date
  WHERE bank_account.tenant_id = p_tenant_id
    AND bank_account.id = p_bank_account_id
  GROUP BY bank_account.current_balance_kes;

  INSERT INTO public.bank_reconciliation_sessions (
    tenant_id, bank_account_id, period_id, statement_date,
    statement_opening_kes, statement_closing_kes,
    gl_opening_kes, gl_closing_kes, difference_kes, created_by
  ) VALUES (
    p_tenant_id, p_bank_account_id, p_period_id, p_statement_date,
    p_statement_opening_kes, p_statement_closing_kes,
    0, v_gl_closing, p_statement_closing_kes - v_gl_closing, auth.uid()
  ) RETURNING id INTO v_session_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.bank_reconciliation.create', 'finance',
    'bank_reconciliation', v_session_id,
    jsonb_build_object(
      'bank_account_id', p_bank_account_id,
      'statement_closing_kes', p_statement_closing_kes,
      'gl_closing_kes', v_gl_closing
    )
  );
  RETURN v_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_bank_reconciliation(
  p_tenant_id UUID,
  p_session_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.bank_reconciliation_sessions%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;

  SELECT session.*
  INTO v_session
  FROM public.bank_reconciliation_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND session.id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bank reconciliation not found.'; END IF;
  IF v_session.status = 'completed' THEN RAISE EXCEPTION 'Bank reconciliation is already completed.'; END IF;
  IF v_session.difference_kes <> 0 THEN
    RAISE EXCEPTION 'Only a reconciled session with zero difference can be completed.';
  END IF;

  UPDATE public.bank_reconciliation_sessions
  SET status = 'completed',
      reconciled_by = auth.uid(),
      reconciled_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_session_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.bank_reconciliation.complete', 'finance',
    'bank_reconciliation', p_session_id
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
  v_operating NUMERIC(14, 2);
  v_investing NUMERIC(14, 2);
  v_financing NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  IF p_period_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.accounting_periods period
    WHERE period.tenant_id = p_tenant_id
      AND period.id = p_period_id
  ) THEN
    RAISE EXCEPTION 'Accounting period not found.';
  END IF;

  SELECT COALESCE(sum(
    CASE WHEN account.account_type IN ('income', 'expense') THEN
      CASE WHEN account.account_type = 'income' THEN line.credit_kes - line.debit_kes
      ELSE -(line.debit_kes - line.credit_kes)
      END
    ELSE 0 END
  ), 0)
  INTO v_operating
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.account_id = account.id AND line.tenant_id = account.tenant_id
  JOIN public.journal_entries entry ON entry.id = line.journal_entry_id AND entry.tenant_id = line.tenant_id
  WHERE account.tenant_id = p_tenant_id
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id);

  SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
  INTO v_investing
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.account_id = account.id AND line.tenant_id = account.tenant_id
  JOIN public.journal_entries entry ON entry.id = line.journal_entry_id AND entry.tenant_id = line.tenant_id
  WHERE account.tenant_id = p_tenant_id
    AND account.account_type = 'asset'
    AND account.account_code ~ '^(15|16|17)'
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id);

  SELECT COALESCE(sum(line.credit_kes - line.debit_kes), 0)
  INTO v_financing
  FROM public.chart_of_accounts account
  JOIN public.journal_lines line ON line.account_id = account.id AND line.tenant_id = account.tenant_id
  JOIN public.journal_entries entry ON entry.id = line.journal_entry_id AND entry.tenant_id = line.tenant_id
  WHERE account.tenant_id = p_tenant_id
    AND account.account_type IN ('liability', 'equity')
    AND account.account_code ~ '^(21|22|23|30)'
    AND entry.is_posted
    AND (p_period_id IS NULL OR entry.accounting_period_id = p_period_id);

  RETURN jsonb_build_object(
    'operating_cash_kes', v_operating,
    'investing_cash_kes', v_investing,
    'financing_cash_kes', v_financing,
    'net_cash_change_kes', v_operating + v_investing + v_financing
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_bank_account(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_bank_reconciliation(UUID, UUID, UUID, DATE, NUMERIC, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_bank_reconciliation(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_cash_flow_statement(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_bank_account(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_bank_reconciliation(UUID, UUID, UUID, DATE, NUMERIC, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_bank_reconciliation(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_cash_flow_statement(UUID, UUID) TO authenticated;
