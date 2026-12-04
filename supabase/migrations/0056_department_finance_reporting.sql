ALTER TABLE public.journal_lines
  ADD COLUMN department_id UUID,
  ADD CONSTRAINT journal_lines_department_fk
    FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE public.accounts_payable_bills
  ADD COLUMN department_id UUID,
  ADD CONSTRAINT accounts_payable_bills_department_fk
    FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT;

CREATE INDEX journal_lines_department_account_idx
  ON public.journal_lines (tenant_id, department_id, account_id);

CREATE OR REPLACE FUNCTION app_security.guard_accounts_payable_department()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.status <> 'pending'
    AND NEW.department_id IS DISTINCT FROM OLD.department_id THEN
    RAISE EXCEPTION 'Department attribution on an approved supplier bill is immutable.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER guard_accounts_payable_department
  BEFORE UPDATE ON public.accounts_payable_bills
  FOR EACH ROW EXECUTE FUNCTION app_security.guard_accounts_payable_department();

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
  v_department_id UUID;
  v_debit NUMERIC(14, 2);
  v_credit NUMERIC(14, 2);
  v_total_debits NUMERIC(14, 2) := 0;
  v_total_credits NUMERIC(14, 2) := 0;
  v_entry_id UUID;
  v_entry_number VARCHAR(50);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_entry_date IS NULL
    OR p_description IS NULL OR length(trim(p_description)) NOT BETWEEN 3 AND 500
    OR p_lines IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_lines) NOT BETWEEN 2 AND 100 THEN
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
    v_department_id := NULLIF(v_line->>'department_id', '')::UUID;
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
    IF v_department_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.departments department
      WHERE department.tenant_id = p_tenant_id
        AND department.id = v_department_id
        AND department.is_active
    ) THEN
      RAISE EXCEPTION 'Every journal department must be active and belong to this institution.';
    END IF;
    v_total_debits := v_total_debits + v_debit;
    v_total_credits := v_total_credits + v_credit;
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
      tenant_id, journal_entry_id, account_id, department_id, debit_kes, credit_kes, memo
    ) VALUES (
      p_tenant_id, v_entry_id, (v_line->>'account_id')::UUID,
      NULLIF(v_line->>'department_id', '')::UUID,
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
      'total_debits_kes', v_total_debits, 'total_credits_kes', v_total_credits,
      'department_attributed_lines', (
        SELECT count(*) FROM jsonb_array_elements(p_lines) line
        WHERE NULLIF(line->>'department_id', '') IS NOT NULL
      )
    ), true
  );

  RETURN jsonb_build_object(
    'id', v_entry_id, 'entry_number', v_entry_number,
    'total_debits_kes', v_total_debits, 'total_credits_kes', v_total_credits
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_accounts_payable_bill_with_department(
  p_tenant_id UUID,
  p_supplier_id UUID,
  p_bill_number TEXT,
  p_invoice_date DATE,
  p_due_date DATE,
  p_description TEXT,
  p_amount_kes NUMERIC,
  p_expense_account_id UUID,
  p_department_id UUID DEFAULT NULL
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
  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments department
    WHERE department.tenant_id = p_tenant_id
      AND department.id = p_department_id
      AND department.is_active
  ) THEN
    RAISE EXCEPTION 'Choose an active department in this institution.';
  END IF;

  v_bill_id := public.create_accounts_payable_bill(
    p_tenant_id, p_supplier_id, p_bill_number, p_invoice_date, p_due_date,
    p_description, p_amount_kes, p_expense_account_id
  );
  UPDATE public.accounts_payable_bills
  SET department_id = p_department_id
  WHERE tenant_id = p_tenant_id AND id = v_bill_id AND status = 'pending';

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.ap.bill.department.assign', 'finance',
    'accounts_payable_bill', v_bill_id,
    jsonb_build_object('department_id', p_department_id), true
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
        'department_id', v_bill.department_id,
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
    jsonb_build_object(
      'journal_entry_id', v_journal->>'id',
      'amount_kes', v_bill.amount_kes,
      'department_id', v_bill.department_id
    ), true
  );
  RETURN jsonb_build_object('bill_id', p_bill_id, 'journal_entry', v_journal);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_finance_department_expenditure_report(
  p_tenant_id UUID,
  p_financial_year_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year public.financial_years%ROWTYPE;
  v_rows JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;
  SELECT year.* INTO v_year
  FROM public.financial_years year
  WHERE year.tenant_id = p_tenant_id AND year.id = p_financial_year_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Financial year not found.'; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'department_id', report.department_id,
    'department_name', COALESCE(department.name, 'Unassigned'),
    'account_id', report.account_id,
    'account_code', account.account_code,
    'account_name', account.account_name,
    'actual_kes', report.actual_kes
  ) ORDER BY COALESCE(department.name, 'Unassigned'), account.account_code), '[]'::JSONB)
  INTO v_rows
  FROM (
    SELECT line.department_id, line.account_id,
      sum(line.debit_kes - line.credit_kes) AS actual_kes
    FROM public.journal_lines line
    JOIN public.journal_entries entry
      ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
    JOIN public.chart_of_accounts account
      ON account.tenant_id = line.tenant_id AND account.id = line.account_id
    WHERE line.tenant_id = p_tenant_id
      AND account.account_type = 'expense'
      AND entry.is_posted
      AND entry.entry_date BETWEEN v_year.starts_on AND v_year.ends_on
    GROUP BY line.department_id, line.account_id
    HAVING sum(line.debit_kes - line.credit_kes) <> 0
  ) report
  LEFT JOIN public.departments department
    ON department.tenant_id = p_tenant_id AND department.id = report.department_id
  JOIN public.chart_of_accounts account
    ON account.tenant_id = p_tenant_id AND account.id = report.account_id;

  RETURN jsonb_build_object(
    'financial_year_id', p_financial_year_id,
    'financial_year_name', v_year.year_name,
    'starts_on', v_year.starts_on,
    'ends_on', v_year.ends_on,
    'rows', v_rows
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_accounts_payable_bill_with_department(UUID, UUID, TEXT, DATE, DATE, TEXT, NUMERIC, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_finance_department_expenditure_report(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_accounts_payable_bill_with_department(UUID, UUID, TEXT, DATE, DATE, TEXT, NUMERIC, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_finance_department_expenditure_report(UUID, UUID) TO authenticated;
