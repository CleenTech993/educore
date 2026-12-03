ALTER TABLE public.payslips
  ADD CONSTRAINT payslips_tenant_id_id_key UNIQUE (tenant_id, id);

CREATE TABLE public.staff_payout_accounts (
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  staff_id UUID NOT NULL,
  bank_name VARCHAR(120) NOT NULL CHECK (length(trim(bank_name)) BETWEEN 2 AND 120),
  branch_name VARCHAR(120) NOT NULL DEFAULT '',
  account_name VARCHAR(150) NOT NULL CHECK (length(trim(account_name)) BETWEEN 2 AND 150),
  account_number VARCHAR(64) NOT NULL CHECK (length(trim(account_number)) BETWEEN 4 AND 64),
  updated_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, staff_id),
  FOREIGN KEY (tenant_id, staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(trim(branch_name)) <= 120)
);

CREATE TABLE public.payroll_payout_details (
  tenant_id UUID NOT NULL,
  payroll_run_id UUID NOT NULL,
  payslip_id UUID NOT NULL,
  beneficiary_name VARCHAR(150) NOT NULL,
  bank_name VARCHAR(120) NOT NULL,
  branch_name VARCHAR(120) NOT NULL,
  account_number VARCHAR(64) NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, payslip_id),
  FOREIGN KEY (tenant_id, payroll_run_id)
    REFERENCES public.payroll_runs(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, payslip_id)
    REFERENCES public.payslips(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.payroll_disbursements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  payroll_run_id UUID NOT NULL,
  payslip_id UUID NOT NULL,
  bank_batch_reference VARCHAR(120) NOT NULL
    CHECK (length(trim(bank_batch_reference)) BETWEEN 3 AND 120),
  bank_transfer_reference VARCHAR(120)
    CHECK (bank_transfer_reference IS NULL OR length(trim(bank_transfer_reference)) BETWEEN 3 AND 120),
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  status VARCHAR(16) NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'reversed')),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  reversed_at TIMESTAMPTZ,
  reversed_by UUID REFERENCES public.user_profiles(id),
  reversal_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, payroll_run_id)
    REFERENCES public.payroll_runs(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, payslip_id)
    REFERENCES public.payslips(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (status = 'paid' AND reversed_at IS NULL AND reversed_by IS NULL AND reversal_reason IS NULL)
    OR (status = 'reversed'
      AND reversed_at IS NOT NULL
      AND reversed_by IS NOT NULL
      AND length(trim(coalesce(reversal_reason, ''))) BETWEEN 3 AND 1000)
  )
);

CREATE INDEX idx_payroll_disbursements_run
  ON public.payroll_disbursements(tenant_id, payroll_run_id, created_at DESC);
CREATE UNIQUE INDEX idx_payroll_disbursements_active_payslip
  ON public.payroll_disbursements(tenant_id, payslip_id)
  WHERE status = 'paid';
CREATE UNIQUE INDEX idx_payroll_disbursements_transfer_reference
  ON public.payroll_disbursements(tenant_id, bank_transfer_reference)
  WHERE bank_transfer_reference IS NOT NULL;

ALTER TABLE public.staff_payout_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_payout_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_disbursements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.staff_payout_accounts, public.payroll_payout_details, public.payroll_disbursements
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.validate_payroll_accounts_before_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'approved' THEN
    IF EXISTS (
      SELECT 1
      FROM public.payslips slip
      LEFT JOIN public.staff_payout_accounts payout_account
        ON payout_account.tenant_id = slip.tenant_id
        AND payout_account.staff_id = slip.staff_id
      WHERE slip.tenant_id = NEW.tenant_id
        AND slip.payroll_run_id = NEW.id
        AND slip.net_pay_kes > 0
        AND payout_account.staff_id IS NULL
    ) THEN
      RAISE EXCEPTION 'Add payout bank details for every staff member before approving this payroll run.';
    END IF;

    PERFORM payout_account.staff_id
    FROM public.staff_payout_accounts payout_account
    JOIN public.payslips slip
      ON slip.tenant_id = payout_account.tenant_id
      AND slip.staff_id = payout_account.staff_id
    WHERE slip.tenant_id = NEW.tenant_id
      AND slip.payroll_run_id = NEW.id
      AND slip.net_pay_kes > 0
    ORDER BY payout_account.staff_id
    FOR SHARE OF payout_account;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_payroll_accounts_before_approval
  BEFORE UPDATE OF status ON public.payroll_runs
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_payroll_accounts_before_approval();

CREATE OR REPLACE FUNCTION app_security.snapshot_payroll_accounts_on_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'draft' AND NEW.status = 'approved' THEN
    INSERT INTO public.payroll_payout_details (
      tenant_id, payroll_run_id, payslip_id, beneficiary_name,
      bank_name, branch_name, account_number
    )
    SELECT
      slip.tenant_id,
      slip.payroll_run_id,
      slip.id,
      payout_account.account_name,
      payout_account.bank_name,
      payout_account.branch_name,
      payout_account.account_number
    FROM public.payslips slip
    JOIN public.staff_payout_accounts payout_account
      ON payout_account.tenant_id = slip.tenant_id
      AND payout_account.staff_id = slip.staff_id
    WHERE slip.tenant_id = NEW.tenant_id
      AND slip.payroll_run_id = NEW.id
      AND slip.net_pay_kes > 0
    ON CONFLICT (tenant_id, payslip_id) DO NOTHING;
  END IF;

  IF OLD.status = 'draft' AND NEW.status = 'approved'
     AND NOT EXISTS (
       SELECT 1
       FROM public.payslips slip
       WHERE slip.tenant_id = NEW.tenant_id
         AND slip.payroll_run_id = NEW.id
         AND slip.net_pay_kes > 0
     ) THEN
    UPDATE public.payroll_runs
    SET status = 'paid',
        updated_at = now()
    WHERE tenant_id = NEW.tenant_id
      AND id = NEW.id;

    INSERT INTO public.audit_logs (
      tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
      new_values, is_sensitive_access
    ) VALUES (
      NEW.tenant_id,
      NEW.approved_by,
      'payroll.run_closed_no_payment_due',
      'hr',
      'payroll_run',
      NEW.id,
      jsonb_build_object('reason', 'All payslips have zero net pay.'),
      true
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER snapshot_payroll_accounts_on_approval
  AFTER UPDATE OF status ON public.payroll_runs
  FOR EACH ROW
  EXECUTE FUNCTION app_security.snapshot_payroll_accounts_on_approval();

CREATE OR REPLACE FUNCTION public.list_staff_payout_accounts(p_tenant_id UUID)
RETURNS TABLE (
  staff_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  staff_status VARCHAR,
  bank_name VARCHAR,
  branch_name VARCHAR,
  account_name VARCHAR,
  account_number_last4 TEXT,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    auth.uid(),
    'payroll.payout_accounts_viewed',
    'hr',
    'staff_payout_account',
    jsonb_build_object('account_numbers_masked', true),
    true
  );

  RETURN QUERY
  SELECT
    staff.id,
    staff.staff_number,
    staff.first_name,
    staff.last_name,
    staff.status,
    payout_account.bank_name,
    payout_account.branch_name,
    payout_account.account_name,
    CASE WHEN payout_account.account_number IS NULL
      THEN NULL::TEXT
      ELSE right(payout_account.account_number, 4)
    END,
    payout_account.updated_at
  FROM public.staff_profiles staff
  LEFT JOIN public.staff_payout_accounts payout_account
    ON payout_account.tenant_id = staff.tenant_id
    AND payout_account.staff_id = staff.id
  WHERE staff.tenant_id = p_tenant_id
    AND staff.status IN ('active', 'on_leave')
  ORDER BY staff.staff_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.upsert_staff_payout_account(
  p_tenant_id UUID,
  p_staff_id UUID,
  p_bank_name TEXT,
  p_branch_name TEXT,
  p_account_name TEXT,
  p_account_number TEXT,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_staff public.staff_profiles%ROWTYPE;
  v_existing public.staff_payout_accounts%ROWTYPE;
  v_bank_name TEXT := trim(coalesce(p_bank_name, ''));
  v_branch_name TEXT := trim(coalesce(p_branch_name, ''));
  v_account_name TEXT := trim(coalesce(p_account_name, ''));
  v_account_number TEXT := nullif(trim(coalesce(p_account_number, '')), '');
  v_reason TEXT := trim(coalesce(p_reason, ''));
  v_old_values JSONB;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;
  IF length(v_bank_name) < 2 OR length(v_bank_name) > 120
     OR length(v_branch_name) > 120
     OR length(v_account_name) < 2 OR length(v_account_name) > 150
     OR length(v_reason) < 3 OR length(v_reason) > 1000
     OR (v_account_number IS NOT NULL AND (
       length(v_account_number) < 4
       OR length(v_account_number) > 64
       OR v_account_number !~ '^[A-Za-z0-9][A-Za-z0-9 ./-]{3,63}$'
     )) THEN
    RAISE EXCEPTION 'Enter valid bank, beneficiary, account, and change-reason details.';
  END IF;

  SELECT staff.*
  INTO v_staff
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
    AND staff.id = p_staff_id
    AND staff.status IN ('active', 'on_leave')
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active or on-leave staff member not found in this institution.';
  END IF;

  SELECT payout_account.*
  INTO v_existing
  FROM public.staff_payout_accounts payout_account
  WHERE payout_account.tenant_id = p_tenant_id
    AND payout_account.staff_id = p_staff_id
  FOR UPDATE;

  IF NOT FOUND AND v_account_number IS NULL THEN
    RAISE EXCEPTION 'A bank account number is required when adding a payout account.';
  END IF;

  v_old_values := CASE WHEN v_existing.staff_id IS NULL THEN NULL ELSE jsonb_build_object(
    'bank_name', v_existing.bank_name,
    'branch_name', v_existing.branch_name,
    'account_name', v_existing.account_name,
    'account_number_last4', right(v_existing.account_number, 4)
  ) END;

  INSERT INTO public.staff_payout_accounts (
    tenant_id, staff_id, bank_name, branch_name, account_name, account_number, updated_by
  ) VALUES (
    p_tenant_id,
    p_staff_id,
    v_bank_name,
    v_branch_name,
    v_account_name,
    coalesce(v_account_number, v_existing.account_number),
    v_actor
  )
  ON CONFLICT (tenant_id, staff_id) DO UPDATE
  SET bank_name = EXCLUDED.bank_name,
      branch_name = EXCLUDED.branch_name,
      account_name = EXCLUDED.account_name,
      account_number = coalesce(v_account_number, public.staff_payout_accounts.account_number),
      updated_by = v_actor,
      updated_at = now();

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    'payroll.payout_account_updated',
    'hr',
    'staff_payout_account',
    p_staff_id,
    v_old_values,
    jsonb_build_object(
      'bank_name', v_bank_name,
      'branch_name', v_branch_name,
      'account_name', v_account_name,
      'account_number_last4', right(coalesce(v_account_number, v_existing.account_number), 4)
    ),
    v_reason,
    true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_payroll_bank_export(
  p_tenant_id UUID,
  p_payroll_run_id UUID
)
RETURNS TABLE (
  payslip_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  bank_name VARCHAR,
  branch_name VARCHAR,
  beneficiary_name VARCHAR,
  account_number VARCHAR,
  amount_kes NUMERIC,
  payment_reference TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_run public.payroll_runs%ROWTYPE;
  v_export_count INTEGER;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;

  SELECT run.*
  INTO v_run
  FROM public.payroll_runs run
  WHERE run.tenant_id = p_tenant_id
    AND run.id = p_payroll_run_id
  FOR UPDATE;

  IF NOT FOUND OR v_run.status <> 'approved' THEN
    RAISE EXCEPTION 'Only approved, not-yet-paid payroll runs can be exported for disbursement.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.payslips slip
    LEFT JOIN public.payroll_payout_details payout_detail
      ON payout_detail.tenant_id = slip.tenant_id
      AND payout_detail.payslip_id = slip.id
    WHERE slip.tenant_id = p_tenant_id
      AND slip.payroll_run_id = p_payroll_run_id
      AND slip.net_pay_kes > 0
      AND payout_detail.payslip_id IS NULL
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM public.payslips slip
      LEFT JOIN public.staff_payout_accounts payout_account
        ON payout_account.tenant_id = slip.tenant_id
        AND payout_account.staff_id = slip.staff_id
      WHERE slip.tenant_id = p_tenant_id
        AND slip.payroll_run_id = p_payroll_run_id
        AND slip.net_pay_kes > 0
        AND payout_account.staff_id IS NULL
    ) THEN
      RAISE EXCEPTION 'Add payout bank details for every staff member before exporting this payroll run.';
    END IF;

    PERFORM payout_account.staff_id
    FROM public.payslips slip
    JOIN public.staff_payout_accounts payout_account
      ON payout_account.tenant_id = slip.tenant_id
      AND payout_account.staff_id = slip.staff_id
    WHERE slip.tenant_id = p_tenant_id
      AND slip.payroll_run_id = p_payroll_run_id
      AND slip.net_pay_kes > 0
    ORDER BY payout_account.staff_id
    FOR SHARE OF payout_account;

    INSERT INTO public.payroll_payout_details (
      tenant_id, payroll_run_id, payslip_id, beneficiary_name,
      bank_name, branch_name, account_number
    )
    SELECT
      slip.tenant_id,
      slip.payroll_run_id,
      slip.id,
      payout_account.account_name,
      payout_account.bank_name,
      payout_account.branch_name,
      payout_account.account_number
    FROM public.payslips slip
    JOIN public.staff_payout_accounts payout_account
      ON payout_account.tenant_id = slip.tenant_id
      AND payout_account.staff_id = slip.staff_id
    WHERE slip.tenant_id = p_tenant_id
      AND slip.payroll_run_id = p_payroll_run_id
      AND slip.net_pay_kes > 0
    ON CONFLICT (tenant_id, payslip_id) DO NOTHING;
  END IF;

  SELECT count(*)::INTEGER
  INTO v_export_count
  FROM public.payslips slip
  WHERE slip.tenant_id = p_tenant_id
    AND slip.payroll_run_id = p_payroll_run_id
    AND slip.net_pay_kes > 0
    AND NOT EXISTS (
      SELECT 1
      FROM public.payroll_disbursements disbursement
      WHERE disbursement.tenant_id = slip.tenant_id
        AND disbursement.payslip_id = slip.id
        AND disbursement.status = 'paid'
    );

  IF v_export_count = 0 THEN
    RAISE EXCEPTION 'All payslips in this payroll run have already been recorded as paid.';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    auth.uid(),
    'payroll.bank_batch_exported',
    'hr',
    'payroll_run',
    p_payroll_run_id,
    jsonb_build_object('unpaid_payslip_count', v_export_count),
    true
  );

  RETURN QUERY
  SELECT
    slip.id,
    staff.staff_number,
    staff.first_name,
    staff.last_name,
    payout_detail.bank_name,
    payout_detail.branch_name,
    payout_detail.beneficiary_name,
    payout_detail.account_number,
    slip.net_pay_kes,
    format('PAY-%s-%s', to_char(v_run.payroll_month, 'YYYYMM'), staff.staff_number)
  FROM public.payslips slip
  JOIN public.staff_profiles staff
    ON staff.tenant_id = slip.tenant_id
    AND staff.id = slip.staff_id
  JOIN public.payroll_payout_details payout_detail
    ON payout_detail.tenant_id = slip.tenant_id
    AND payout_detail.payslip_id = slip.id
  WHERE slip.tenant_id = p_tenant_id
    AND slip.payroll_run_id = p_payroll_run_id
    AND slip.net_pay_kes > 0
    AND NOT EXISTS (
      SELECT 1
      FROM public.payroll_disbursements disbursement
      WHERE disbursement.tenant_id = slip.tenant_id
        AND disbursement.payslip_id = slip.id
        AND disbursement.status = 'paid'
    )
  ORDER BY staff.staff_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_payroll_disbursements(
  p_tenant_id UUID,
  p_payroll_run_id UUID
)
RETURNS TABLE (
  payslip_id UUID,
  disbursement_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  amount_kes NUMERIC,
  payout_status VARCHAR,
  bank_batch_reference VARCHAR,
  bank_transfer_reference VARCHAR,
  paid_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.payroll_runs run
    WHERE run.tenant_id = p_tenant_id
      AND run.id = p_payroll_run_id
  ) THEN
    RAISE EXCEPTION 'Payroll run not found in this institution.';
  END IF;

  RETURN QUERY
  SELECT
    slip.id,
    latest_disbursement.id,
    staff.staff_number,
    staff.first_name,
    staff.last_name,
    slip.net_pay_kes,
    CASE
      WHEN slip.net_pay_kes <= 0 THEN 'not_required'::VARCHAR
      ELSE latest_disbursement.status
    END,
    latest_disbursement.bank_batch_reference,
    latest_disbursement.bank_transfer_reference,
    latest_disbursement.paid_at
  FROM public.payslips slip
  JOIN public.staff_profiles staff
    ON staff.tenant_id = slip.tenant_id
    AND staff.id = slip.staff_id
  LEFT JOIN LATERAL (
    SELECT
      disbursement.status::VARCHAR AS status,
      disbursement.id,
      disbursement.bank_batch_reference,
      disbursement.bank_transfer_reference,
      disbursement.paid_at
    FROM public.payroll_disbursements disbursement
    WHERE disbursement.tenant_id = slip.tenant_id
      AND disbursement.payslip_id = slip.id
    ORDER BY disbursement.created_at DESC, disbursement.id DESC
    LIMIT 1
  ) latest_disbursement ON true
  WHERE slip.tenant_id = p_tenant_id
    AND slip.payroll_run_id = p_payroll_run_id
  ORDER BY staff.staff_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_payroll_disbursement(
  p_tenant_id UUID,
  p_payslip_id UUID,
  p_bank_batch_reference TEXT,
  p_bank_transfer_reference TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_run public.payroll_runs%ROWTYPE;
  v_slip public.payslips%ROWTYPE;
  v_disbursement_id UUID;
  v_batch_reference TEXT := trim(coalesce(p_bank_batch_reference, ''));
  v_transfer_reference TEXT := nullif(trim(coalesce(p_bank_transfer_reference, '')), '');
  v_total_slips INTEGER;
  v_paid_slips INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;
  IF length(v_batch_reference) < 3 OR length(v_batch_reference) > 120
     OR (v_transfer_reference IS NOT NULL AND length(v_transfer_reference) NOT BETWEEN 3 AND 120) THEN
    RAISE EXCEPTION 'Enter a bank batch reference between 3 and 120 characters and a valid optional transfer reference.';
  END IF;

  SELECT run.*
  INTO v_run
  FROM public.payroll_runs run
  JOIN public.payslips slip
    ON slip.tenant_id = run.tenant_id
    AND slip.payroll_run_id = run.id
  WHERE run.tenant_id = p_tenant_id
    AND slip.id = p_payslip_id
  FOR UPDATE OF run;

  IF NOT FOUND OR v_run.status <> 'approved' THEN
    RAISE EXCEPTION 'Only payslips in an approved, unpaid payroll run can be reconciled.';
  END IF;

  SELECT slip.*
  INTO v_slip
  FROM public.payslips slip
  WHERE slip.tenant_id = p_tenant_id
    AND slip.id = p_payslip_id
    AND slip.payroll_run_id = v_run.id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payslip not found in this institution.';
  END IF;
  IF v_slip.net_pay_kes <= 0 THEN
    RAISE EXCEPTION 'This payslip has no positive net amount requiring a bank disbursement.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.payroll_payout_details payout_detail
    WHERE payout_detail.tenant_id = p_tenant_id
      AND payout_detail.payroll_run_id = v_run.id
      AND payout_detail.payslip_id = v_slip.id
  ) THEN
    RAISE EXCEPTION 'This payroll run has no approved bank-account snapshot for the payslip.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.payroll_disbursements disbursement
    WHERE disbursement.tenant_id = p_tenant_id
      AND disbursement.payslip_id = v_slip.id
      AND disbursement.status = 'paid'
  ) THEN
    RAISE EXCEPTION 'This payslip already has a confirmed active disbursement.';
  END IF;

  INSERT INTO public.payroll_disbursements (
    tenant_id, payroll_run_id, payslip_id, bank_batch_reference,
    bank_transfer_reference, amount_kes, recorded_by
  ) VALUES (
    p_tenant_id, v_run.id, v_slip.id, v_batch_reference,
    v_transfer_reference, v_slip.net_pay_kes, v_actor
  )
  RETURNING id INTO v_disbursement_id;

  SELECT count(*)::INTEGER
  INTO v_total_slips
  FROM public.payslips slip
  WHERE slip.tenant_id = p_tenant_id
    AND slip.payroll_run_id = v_run.id
    AND slip.net_pay_kes > 0;

  SELECT count(DISTINCT disbursement.payslip_id)::INTEGER
  INTO v_paid_slips
  FROM public.payroll_disbursements disbursement
  WHERE disbursement.tenant_id = p_tenant_id
    AND disbursement.payroll_run_id = v_run.id
    AND disbursement.status = 'paid';

  IF v_total_slips > 0 AND v_paid_slips = v_total_slips THEN
    UPDATE public.payroll_runs
    SET status = 'paid',
        updated_at = now()
    WHERE tenant_id = p_tenant_id
      AND id = v_run.id;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    'payroll.disbursement_recorded',
    'hr',
    'payroll_disbursement',
    v_disbursement_id,
    jsonb_build_object(
      'payroll_run_id', v_run.id,
      'payslip_id', v_slip.id,
      'amount_kes', v_slip.net_pay_kes,
      'bank_batch_reference', v_batch_reference,
      'bank_transfer_reference', v_transfer_reference
    ),
    true
  );

  RETURN v_disbursement_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.reverse_payroll_disbursement(
  p_tenant_id UUID,
  p_disbursement_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_disbursement public.payroll_disbursements%ROWTYPE;
  v_run public.payroll_runs%ROWTYPE;
  v_reason TEXT := trim(coalesce(p_reason, ''));
  v_total_slips INTEGER;
  v_paid_slips INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;
  IF length(v_reason) < 3 OR length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'Enter a reversal reason between 3 and 1000 characters.';
  END IF;

  SELECT disbursement.*
  INTO v_disbursement
  FROM public.payroll_disbursements disbursement
  WHERE disbursement.tenant_id = p_tenant_id
    AND disbursement.id = p_disbursement_id
  FOR UPDATE;

  IF NOT FOUND OR v_disbursement.status <> 'paid' THEN
    RAISE EXCEPTION 'An active confirmed disbursement was not found.';
  END IF;

  SELECT run.*
  INTO v_run
  FROM public.payroll_runs run
  WHERE run.tenant_id = p_tenant_id
    AND run.id = v_disbursement.payroll_run_id
  FOR UPDATE;

  IF NOT FOUND OR v_run.status NOT IN ('approved', 'paid') THEN
    RAISE EXCEPTION 'The linked payroll run cannot reverse this disbursement.';
  END IF;

  UPDATE public.payroll_disbursements
  SET status = 'reversed',
      reversed_at = now(),
      reversed_by = v_actor,
      reversal_reason = v_reason
  WHERE tenant_id = p_tenant_id
    AND id = v_disbursement.id;

  SELECT count(*)::INTEGER
  INTO v_total_slips
  FROM public.payslips slip
  WHERE slip.tenant_id = p_tenant_id
    AND slip.payroll_run_id = v_run.id
    AND slip.net_pay_kes > 0;

  SELECT count(DISTINCT disbursement.payslip_id)::INTEGER
  INTO v_paid_slips
  FROM public.payroll_disbursements disbursement
  WHERE disbursement.tenant_id = p_tenant_id
    AND disbursement.payroll_run_id = v_run.id
    AND disbursement.status = 'paid';

  IF v_run.status = 'paid' AND v_paid_slips < v_total_slips THEN
    UPDATE public.payroll_runs
    SET status = 'approved',
        updated_at = now()
    WHERE tenant_id = p_tenant_id
      AND id = v_run.id;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    'payroll.disbursement_reversed',
    'hr',
    'payroll_disbursement',
    v_disbursement.id,
    jsonb_build_object('status', 'paid', 'amount_kes', v_disbursement.amount_kes),
    jsonb_build_object('status', 'reversed', 'payroll_run_id', v_run.id),
    v_reason,
    true
  );
END;
$$;

REVOKE ALL ON FUNCTION app_security.validate_payroll_accounts_before_approval()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.snapshot_payroll_accounts_on_approval()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_staff_payout_accounts(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.upsert_staff_payout_account(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_payroll_bank_export(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_payroll_disbursements(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_payroll_disbursement(UUID, UUID, TEXT, TEXT)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reverse_payroll_disbursement(UUID, UUID, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_staff_payout_accounts(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_staff_payout_account(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_payroll_bank_export(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_payroll_disbursements(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_payroll_disbursement(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reverse_payroll_disbursement(UUID, UUID, TEXT) TO authenticated;
