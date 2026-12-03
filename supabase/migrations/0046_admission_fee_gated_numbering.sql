ALTER TABLE public.institutions
  ADD COLUMN admission_fee_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN admission_fee_kes NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (admission_fee_kes >= 0 AND admission_fee_kes = trunc(admission_fee_kes)),
  ADD COLUMN admission_sequence_start INTEGER NOT NULL DEFAULT 1 CHECK (admission_sequence_start > 0);

UPDATE public.institutions
SET admission_number_template = '{INST_CODE}/{INTAKE_CODE}/{YEAR}/{SEQ:4}'
WHERE admission_number_template = '{INST_CODE}/{PROG_CODE}/{YEAR}/{SEQ:4}';

WITH repaired_templates AS (
  SELECT
    institution.id,
    concat_ws(
      '/',
      NULLIF(trim(BOTH '/' FROM institution.admission_number_template), ''),
      CASE WHEN institution.admission_number_template NOT LIKE '%{INST_CODE}%' THEN '{INST_CODE}' END,
      CASE WHEN institution.admission_number_template NOT LIKE '%{INTAKE_CODE}%' THEN '{INTAKE_CODE}' END,
      CASE WHEN institution.admission_number_template !~ '\{SEQ:[1-9][0-9]?\}' THEN '{SEQ:4}' END
    ) AS template
  FROM public.institutions institution
  WHERE institution.admission_number_template NOT LIKE '%{INST_CODE}%'
    OR institution.admission_number_template NOT LIKE '%{INTAKE_CODE}%'
    OR institution.admission_number_template !~ '\{SEQ:[1-9][0-9]?\}'
    OR institution.admission_number_template ~ '\{SEQ:[^}]*\}.*\{SEQ:'
)
UPDATE public.institutions institution
SET admission_number_template = CASE
  WHEN repaired_templates.template ~ '\{SEQ:[^}]*\}.*\{SEQ:' THEN '{INST_CODE}/{INTAKE_CODE}/{YEAR}/{SEQ:4}'
  WHEN length(repaired_templates.template) <= 80 THEN repaired_templates.template
  ELSE '{INST_CODE}/{INTAKE_CODE}/{YEAR}/{SEQ:4}'
END
FROM repaired_templates
WHERE institution.id = repaired_templates.id;

ALTER TABLE public.institutions
  ALTER COLUMN admission_number_template SET DEFAULT '{INST_CODE}/{INTAKE_CODE}/{YEAR}/{SEQ:4}';

ALTER TABLE public.admission_applications
  ADD COLUMN admission_fee_required BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN admission_fee_amount_kes NUMERIC(12, 2) NOT NULL DEFAULT 0
    CHECK (admission_fee_amount_kes >= 0 AND admission_fee_amount_kes = trunc(admission_fee_amount_kes)),
  ADD COLUMN admission_fee_paid BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN admission_fee_paid_at TIMESTAMPTZ,
  ADD COLUMN admission_fee_payment_method VARCHAR(24);

ALTER TABLE public.payment_transactions
  ADD COLUMN admission_application_id UUID,
  ADD CONSTRAINT payment_transactions_application_fk
    FOREIGN KEY (tenant_id, admission_application_id)
    REFERENCES public.admission_applications(tenant_id, id) ON DELETE RESTRICT,
  ADD CONSTRAINT payment_transactions_student_or_application_check
    CHECK (student_id IS NULL OR admission_application_id IS NULL);

ALTER TABLE public.student_invoices
  ALTER COLUMN academic_term_id DROP NOT NULL;

CREATE TABLE public.admission_number_sequences (
  tenant_id UUID NOT NULL,
  intake_id UUID NOT NULL,
  last_issued INTEGER NOT NULL CHECK (last_issued >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, intake_id),
  FOREIGN KEY (tenant_id, intake_id) REFERENCES public.intakes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.admission_fee_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  admission_application_id UUID NOT NULL,
  payment_transaction_id UUID NOT NULL,
  payment_method VARCHAR(24) NOT NULL CHECK (
    payment_method IN ('mpesa_stk', 'bank_deposit', 'helb', 'bursary', 'sponsor')
  ),
  external_reference VARCHAR(120) NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  payer_phone VARCHAR(40),
  verified_by UUID REFERENCES public.user_profiles(id),
  verified_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, admission_application_id),
  UNIQUE (tenant_id, payment_transaction_id),
  FOREIGN KEY (tenant_id, admission_application_id)
    REFERENCES public.admission_applications(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, payment_transaction_id)
    REFERENCES public.payment_transactions(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX admission_fee_payments_application_idx
  ON public.admission_fee_payments (tenant_id, admission_application_id);

CREATE UNIQUE INDEX one_pending_admission_fee_stk_per_application
  ON public.payment_transactions (tenant_id, admission_application_id)
  WHERE admission_application_id IS NOT NULL
    AND provider = 'mpesa_daraja'
    AND status IN ('initiated', 'pending');

ALTER TABLE public.admission_number_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admission_fee_payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY invoice_items_read_by_owner_or_finance
  ON public.student_invoice_items
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.student_invoices invoice
      WHERE invoice.tenant_id = student_invoice_items.tenant_id
        AND invoice.id = student_invoice_items.invoice_id
        AND app_security.is_module_enabled(invoice.tenant_id, 'finance')
        AND (
          app_security.is_student_self(invoice.tenant_id, invoice.student_id)
          OR app_security.is_linked_guardian(invoice.tenant_id, invoice.student_id)
          OR app_security.has_permission(invoice.tenant_id, 'finance.read')
        )
    )
  );

CREATE OR REPLACE FUNCTION app_security.snapshot_admission_fee()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  SELECT institution.admission_fee_required, institution.admission_fee_kes
  INTO NEW.admission_fee_required, NEW.admission_fee_amount_kes
  FROM public.institutions institution
  WHERE institution.id = NEW.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Institution not found for admission application.';
  END IF;

  NEW.admission_fee_paid := false;
  NEW.admission_fee_paid_at := NULL;
  NEW.admission_fee_payment_method := NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER snapshot_admission_fee
  BEFORE INSERT ON public.admission_applications
  FOR EACH ROW
  EXECUTE FUNCTION app_security.snapshot_admission_fee();

CREATE OR REPLACE FUNCTION public.get_admission_number_settings(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.has_permission(p_tenant_id, 'institution.settings.update') THEN
    RAISE EXCEPTION 'Active institution.settings.update access is required.';
  END IF;

  SELECT jsonb_build_object(
    'admission_fee_required', institution.admission_fee_required,
    'admission_fee_kes', institution.admission_fee_kes,
    'admission_number_template', institution.admission_number_template,
    'admission_sequence_start', institution.admission_sequence_start
  )
  INTO v_settings
  FROM public.institutions institution
  WHERE institution.id = p_tenant_id;

  RETURN v_settings;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_admission_number_settings(
  p_tenant_id UUID,
  p_admission_fee_required BOOLEAN,
  p_admission_fee_kes NUMERIC,
  p_admission_number_template TEXT,
  p_admission_sequence_start INTEGER
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.has_permission(p_tenant_id, 'institution.settings.update') THEN
    RAISE EXCEPTION 'Active institution.settings.update access is required.';
  END IF;
  IF p_admission_fee_kes IS NULL OR p_admission_fee_kes < 0
    OR p_admission_fee_kes <> trunc(p_admission_fee_kes)
    OR (p_admission_fee_required AND p_admission_fee_kes <= 0) THEN
    RAISE EXCEPTION 'A positive admission fee is required when the payment gate is enabled.';
  END IF;
  IF p_admission_sequence_start IS NULL OR p_admission_sequence_start < 1 THEN
    RAISE EXCEPTION 'The admission sequence must start at 1 or higher.';
  END IF;
  IF p_admission_number_template IS NULL
    OR length(trim(p_admission_number_template)) = 0
    OR length(trim(p_admission_number_template)) > 80
    OR p_admission_number_template NOT LIKE '%{INST_CODE}%'
    OR p_admission_number_template NOT LIKE '%{INTAKE_CODE}%'
    OR p_admission_number_template !~ '\{SEQ:[1-9][0-9]?\}' THEN
    RAISE EXCEPTION 'The admission number format must include {INST_CODE}, {INTAKE_CODE}, and a {SEQ:n} token.';
  END IF;
  IF p_admission_fee_required
    AND NOT app_security.is_module_enabled(p_tenant_id, 'finance') THEN
    RAISE EXCEPTION 'The Finance module must be enabled before requiring an admission fee.';
  END IF;

  UPDATE public.institutions
  SET admission_fee_required = p_admission_fee_required,
      admission_fee_kes = p_admission_fee_kes,
      admission_number_template = trim(p_admission_number_template),
      admission_sequence_start = p_admission_sequence_start,
      updated_at = now()
  WHERE id = p_tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Institution not found.';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admission_number_settings(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_admission_number_settings(UUID, BOOLEAN, NUMERIC, TEXT, INTEGER)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admission_number_settings(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_admission_number_settings(UUID, BOOLEAN, NUMERIC, TEXT, INTEGER)
  TO authenticated;

CREATE OR REPLACE FUNCTION public.reserve_admission_fee_stk_payment(
  p_tenant_id UUID,
  p_application_id UUID,
  p_idempotency_key TEXT,
  p_payer_phone TEXT,
  p_account_reference TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.admission_applications%ROWTYPE;
  v_transaction_id UUID;
BEGIN
  SELECT application.*
  INTO v_app
  FROM public.admission_applications application
  WHERE application.tenant_id = p_tenant_id
    AND application.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND
    OR NOT v_app.admission_fee_required
    OR v_app.admission_fee_paid
    OR v_app.admission_fee_amount_kes <= 0
    OR v_app.status IN ('enrolled', 'rejected', 'withdrawn') THEN
    RAISE EXCEPTION 'This application is not eligible for an admission-fee payment.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.payment_transactions transaction
    WHERE transaction.tenant_id = p_tenant_id
      AND transaction.admission_application_id = p_application_id
      AND transaction.provider = 'mpesa_daraja'
      AND transaction.status IN ('initiated', 'pending')
  ) THEN
    RAISE EXCEPTION 'An admission-fee STK request is already pending for this application.';
  END IF;

  INSERT INTO public.payment_transactions (
    tenant_id, admission_application_id, provider, transaction_channel,
    idempotency_key, payer_phone, account_reference, amount_kes, status
  ) VALUES (
    p_tenant_id, p_application_id, 'mpesa_daraja', 'stk_push',
    p_idempotency_key, p_payer_phone, p_account_reference,
    v_app.admission_fee_amount_kes, 'initiated'
  ) RETURNING id INTO v_transaction_id;

  RETURN v_transaction_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.enroll_approved_admission(
  p_tenant_id UUID,
  p_application_id UUID,
  p_admitted_programme_id UUID,
  p_campus_id UUID,
  p_cohort_id UUID,
  p_actor_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.admission_applications%ROWTYPE;
  v_inst public.institutions%ROWTYPE;
  v_prog public.programmes%ROWTYPE;
  v_curr public.curriculum_versions%ROWTYPE;
  v_intake public.intakes%ROWTYPE;
  v_sequence public.admission_number_sequences%ROWTYPE;
  v_fee_payment public.admission_fee_payments%ROWTYPE;
  v_actor UUID;
  v_seq INTEGER;
  v_seq_width INTEGER;
  v_seq_match TEXT[];
  v_adm_no TEXT;
  v_student_id UUID;
  v_invoice_id UUID;
  v_fee_category_id UUID;
  v_student_payment_id UUID;
  v_receipt_no VARCHAR(50);
  v_ref_no VARCHAR(80);
  v_income_account UUID;
  v_receivable_account UUID;
  v_cash_account UUID;
  v_journal_id UUID;
  v_funding_source VARCHAR(30);
BEGIN
  SELECT application.*
  INTO v_app
  FROM public.admission_applications application
  WHERE application.tenant_id = p_tenant_id
    AND application.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admission application not found.';
  END IF;

  SELECT student.id, student.admission_number
  INTO v_student_id, v_adm_no
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.admission_application_id = p_application_id
  LIMIT 1;

  IF v_student_id IS NOT NULL THEN
    RETURN jsonb_build_object('student_id', v_student_id, 'admission_number', v_adm_no, 'already_enrolled', true);
  END IF;

  IF v_app.admission_fee_required AND NOT v_app.admission_fee_paid THEN
    RAISE EXCEPTION 'The verified non-cash admission fee must be paid before issuing an admission number.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = p_tenant_id
      AND request.entity_type = 'admission_application'
      AND request.entity_id = p_application_id
      AND request.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Final admission approval is required before registering a student.';
  END IF;

  SELECT institution.*
  INTO v_inst
  FROM public.institutions institution
  WHERE institution.id = p_tenant_id
  FOR UPDATE;
  SELECT programme.*
  INTO v_prog
  FROM public.programmes programme
  WHERE programme.tenant_id = p_tenant_id
    AND programme.id = p_admitted_programme_id;
  SELECT curriculum.*
  INTO v_curr
  FROM public.curriculum_versions curriculum
  WHERE curriculum.tenant_id = p_tenant_id
    AND curriculum.programme_id = p_admitted_programme_id
    AND curriculum.status = 'active'
  ORDER BY curriculum.effective_from DESC
  LIMIT 1;
  SELECT intake.*
  INTO v_intake
  FROM public.intakes intake
  WHERE intake.tenant_id = p_tenant_id
    AND intake.id = v_app.intake_id;

  IF v_curr.id IS NULL THEN
    RAISE EXCEPTION 'No active curriculum version configured for programme %.', v_prog.code;
  END IF;
  IF v_intake.id IS NULL THEN
    RAISE EXCEPTION 'The application intake no longer exists.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.campuses campus
    WHERE campus.tenant_id = p_tenant_id AND campus.id = p_campus_id AND campus.is_active
  ) THEN
    RAISE EXCEPTION 'An active campus must be configured before admission.';
  END IF;

  INSERT INTO public.admission_number_sequences (tenant_id, intake_id, last_issued)
  VALUES (p_tenant_id, v_app.intake_id, v_inst.admission_sequence_start - 1)
  ON CONFLICT (tenant_id, intake_id) DO NOTHING;

  SELECT sequence.*
  INTO v_sequence
  FROM public.admission_number_sequences sequence
  WHERE sequence.tenant_id = p_tenant_id
    AND sequence.intake_id = v_app.intake_id
  FOR UPDATE;

  v_seq := v_sequence.last_issued + 1;
  UPDATE public.admission_number_sequences
  SET last_issued = v_seq,
      updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND intake_id = v_app.intake_id;

  v_seq_match := regexp_match(v_inst.admission_number_template, '\{SEQ:([1-9][0-9]?)\}');
  v_seq_width := COALESCE(v_seq_match[1]::INTEGER, 4);
  v_adm_no := replace(v_inst.admission_number_template, '{INST_CODE}', v_inst.code);
  v_adm_no := replace(v_adm_no, '{PROG_CODE}', v_prog.code);
  v_adm_no := replace(v_adm_no, '{INTAKE_CODE}', v_intake.code);
  v_adm_no := replace(v_adm_no, '{YEAR}', EXTRACT(YEAR FROM CURRENT_DATE)::TEXT);
  v_adm_no := replace(v_adm_no, '{SEQ:' || v_seq_width::TEXT || '}', lpad(v_seq::TEXT, v_seq_width, '0'));

  IF length(v_adm_no) > 64 THEN
    RAISE EXCEPTION 'The generated admission number exceeds 64 characters; shorten the institution format.';
  END IF;

  v_actor := COALESCE(p_actor_user_id, v_app.approved_by);
  INSERT INTO public.students (
    tenant_id, user_id, admission_application_id, admission_number,
    first_name, middle_name, last_name, gender, date_of_birth,
    national_id, email, phone, county, physical_address,
    guardian_name, guardian_phone, guardian_relationship,
    department_id, programme_id, curriculum_version_id, campus_id, intake_id, cohort_id,
    status, admission_date
  ) VALUES (
    p_tenant_id, v_app.applicant_user_id, v_app.id, v_adm_no,
    v_app.first_name, v_app.middle_name, v_app.last_name, v_app.gender, v_app.date_of_birth,
    v_app.national_id_or_birth_cert, v_app.email, v_app.phone, v_app.county, v_app.postal_address,
    v_app.guardian_name, v_app.guardian_phone, v_app.guardian_relationship,
    v_prog.department_id, p_admitted_programme_id, v_curr.id, p_campus_id, v_app.intake_id, p_cohort_id,
    'admitted', CURRENT_DATE
  ) RETURNING id INTO v_student_id;

  UPDATE public.admission_applications
  SET status = 'enrolled',
      admitted_programme_id = p_admitted_programme_id,
      approved_by = COALESCE(approved_by, v_actor),
      decided_at = COALESCE(decided_at, now()),
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_application_id;

  INSERT INTO public.student_status_history (tenant_id, student_id, from_status, to_status, reason, changed_by)
  VALUES (p_tenant_id, v_student_id, 'applicant', 'admitted', 'Admission approved and verified fee requirements completed', v_actor);

  v_ref_no := v_inst.code || '/ADM/' || v_intake.code || '/' ||
    EXTRACT(YEAR FROM CURRENT_DATE)::TEXT || '/' || lpad(v_seq::TEXT, v_seq_width, '0');
  INSERT INTO public.generated_documents (
    tenant_id, document_type, reference_number, verification_hash, entity_type, entity_id, metadata, issued_by
  ) VALUES (
    p_tenant_id, 'admission_letter', v_ref_no,
    encode(digest(p_tenant_id::TEXT || v_student_id::TEXT || v_ref_no || now()::TEXT, 'sha256'), 'hex'),
    'student', v_student_id,
    jsonb_build_object('admission_number', v_adm_no, 'programme', v_prog.name, 'intake', v_intake.name),
    v_actor
  );

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (
    p_tenant_id, v_actor, 'admission.approve_and_enroll', 'admissions', 'student', v_student_id,
    jsonb_build_object('admission_number', v_adm_no, 'application_id', p_application_id, 'intake_code', v_intake.code)
  );

  INSERT INTO public.notifications_queue (
    tenant_id, recipient_user_id, recipient_contact, channel, subject, body,
    status, provider_name, provider_confirmed_at
  ) VALUES (
    p_tenant_id, v_app.applicant_user_id, v_app.email, 'in_app',
    'Admission Number Issued — EduCore IMS',
    format(
      'Your verified admission fee has been received and your admission is finalized. Your admission number is %s.',
      v_adm_no
    ),
    'delivered', 'educore_in_app', now()
  );

  IF v_app.admission_fee_required THEN
    SELECT fee_payment.*
    INTO v_fee_payment
    FROM public.admission_fee_payments fee_payment
    WHERE fee_payment.tenant_id = p_tenant_id
      AND fee_payment.admission_application_id = p_application_id
    FOR UPDATE;
    IF NOT FOUND OR v_fee_payment.amount_kes <> v_app.admission_fee_amount_kes THEN
      RAISE EXCEPTION 'A verified admission-fee payment matching the configured fee is required.';
    END IF;

    INSERT INTO public.fee_categories (tenant_id, code, name, description)
    VALUES (p_tenant_id, 'ADMISSION_FEE', 'Admission Fee', 'Verified non-cash admission and enrolment fee')
    ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_fee_category_id;

    INSERT INTO public.student_invoices (
      tenant_id, student_id, academic_term_id, invoice_number, total_amount_kes,
      paid_amount_kes, status, due_date, issued_by
    ) VALUES (
      p_tenant_id, v_student_id, NULL,
      'ADM-FEE-' || upper(substr(p_application_id::TEXT, 1, 8)),
      v_app.admission_fee_amount_kes, v_app.admission_fee_amount_kes, 'paid', CURRENT_DATE, v_actor
    ) RETURNING id INTO v_invoice_id;

    INSERT INTO public.student_invoice_items (tenant_id, invoice_id, fee_category_id, description, amount_kes)
    VALUES (
      p_tenant_id, v_invoice_id, v_fee_category_id,
      'Admission fee - ' || v_intake.name, v_app.admission_fee_amount_kes
    );

    v_funding_source := CASE v_fee_payment.payment_method
      WHEN 'mpesa_stk' THEN 'mpesa'
      WHEN 'helb' THEN 'helb'
      WHEN 'bursary' THEN 'cdf_bursary'
      WHEN 'sponsor' THEN 'sponsor'
      ELSE 'bank'
    END;
    v_receipt_no := 'RCT-' || upper(substr(v_fee_payment.id::TEXT, 1, 8));

    INSERT INTO public.student_payments (
      tenant_id, student_id, transaction_id, receipt_number, amount_kes,
      funding_source, paid_at, recorded_by
    ) VALUES (
      p_tenant_id, v_student_id, v_fee_payment.payment_transaction_id, v_receipt_no,
      v_fee_payment.amount_kes, v_funding_source, v_fee_payment.verified_at, v_fee_payment.verified_by
    ) RETURNING id INTO v_student_payment_id;

    INSERT INTO public.payment_allocations (tenant_id, payment_id, invoice_id, amount_kes)
    VALUES (p_tenant_id, v_student_payment_id, v_invoice_id, v_fee_payment.amount_kes);

    SELECT id INTO v_receivable_account FROM public.chart_of_accounts
      WHERE tenant_id = p_tenant_id AND account_code = '1200' LIMIT 1;
    SELECT id INTO v_income_account FROM public.chart_of_accounts
      WHERE tenant_id = p_tenant_id AND account_code = '4000' LIMIT 1;
    SELECT id INTO v_cash_account FROM public.chart_of_accounts
      WHERE tenant_id = p_tenant_id AND account_code = '1010' LIMIT 1;

    IF v_receivable_account IS NOT NULL AND v_income_account IS NOT NULL THEN
      INSERT INTO public.journal_entries (
        tenant_id, entry_number, description, source_module, source_record_id, posted_by
      ) VALUES (
        p_tenant_id, 'ADM-INV-' || upper(substr(v_invoice_id::TEXT, 1, 8)),
        'Admission fee invoice ' || v_receipt_no, 'finance', v_invoice_id, v_actor
      ) RETURNING id INTO v_journal_id;

      INSERT INTO public.journal_lines (tenant_id, journal_entry_id, account_id, debit_kes, credit_kes, memo)
      VALUES
        (p_tenant_id, v_journal_id, v_receivable_account, v_app.admission_fee_amount_kes, 0, 'Admission fee receivable'),
        (p_tenant_id, v_journal_id, v_income_account, 0, v_app.admission_fee_amount_kes, 'Admission fee income');
    END IF;

    IF v_receivable_account IS NOT NULL AND v_cash_account IS NOT NULL THEN
      INSERT INTO public.journal_entries (
        tenant_id, entry_number, description, source_module, source_record_id, posted_by
      ) VALUES (
        p_tenant_id, 'ADM-PAY-' || upper(substr(v_student_payment_id::TEXT, 1, 8)),
        'Admission fee payment ' || v_receipt_no, 'finance', v_student_payment_id, v_actor
      ) RETURNING id INTO v_journal_id;

      INSERT INTO public.journal_lines (tenant_id, journal_entry_id, account_id, debit_kes, credit_kes, memo)
      VALUES
        (p_tenant_id, v_journal_id, v_cash_account, v_fee_payment.amount_kes, 0, 'Verified non-cash admission fee'),
        (p_tenant_id, v_journal_id, v_receivable_account, 0, v_fee_payment.amount_kes, 'Admission fee receivable cleared');
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'student_id', v_student_id,
    'admission_number', v_adm_no,
    'reference_number', v_ref_no,
    'admission_fee_invoice_id', v_invoice_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_admission_and_register_student(
  p_tenant_id UUID,
  p_application_id UUID,
  p_admitted_programme_id UUID,
  p_campus_id UUID,
  p_cohort_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'admissions.approve') THEN
    RAISE EXCEPTION 'Forbidden: Missing admissions.approve permission.';
  END IF;
  IF NOT app_security.is_module_enabled(p_tenant_id, 'admissions') THEN
    RAISE EXCEPTION 'Admissions module is not active for this institution.';
  END IF;

  RETURN app_security.enroll_approved_admission(
    p_tenant_id,
    p_application_id,
    p_admitted_programme_id,
    p_campus_id,
    p_cohort_id,
    auth.uid()
  );
END;
$$;

CREATE OR REPLACE FUNCTION app_security.apply_admission_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decider UUID;
  v_comment TEXT;
  v_application public.admission_applications%ROWTYPE;
  v_campus_id UUID;
BEGIN
  IF NEW.entity_type <> 'admission_application'
    OR OLD.status <> 'pending'
    OR NEW.status NOT IN ('approved', 'rejected') THEN
    RETURN NEW;
  END IF;

  SELECT workflow_action.actor_user_id, workflow_action.comment
  INTO v_decider, v_comment
  FROM public.institution_workflow_actions workflow_action
  WHERE workflow_action.tenant_id = NEW.tenant_id
    AND workflow_action.request_id = NEW.id
    AND workflow_action.decision = NEW.status
  ORDER BY workflow_action.step_order DESC, workflow_action.acted_at DESC
  LIMIT 1;

  IF v_decider IS NULL THEN
    RAISE EXCEPTION 'A completed admissions workflow must have a matching final decision.';
  END IF;

  SELECT application.*
  INTO v_application
  FROM public.admission_applications application
  WHERE application.tenant_id = NEW.tenant_id
    AND application.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_application.status NOT IN ('submitted', 'under_verification', 'departmental_review', 'waitlisted') THEN
    RAISE EXCEPTION 'The linked application is no longer awaiting admission review.';
  END IF;

  IF NEW.status = 'rejected' THEN
    UPDATE public.admission_applications
    SET status = 'rejected',
        decision_reason = v_comment,
        reviewed_by = v_decider,
        decided_at = now(),
        updated_at = now()
    WHERE tenant_id = NEW.tenant_id AND id = NEW.entity_id;
    RETURN NEW;
  END IF;

  IF v_application.admission_fee_required AND NOT v_application.admission_fee_paid THEN
    UPDATE public.admission_applications
    SET status = 'approved',
        approved_by = v_decider,
        decision_reason = v_comment,
        decided_at = now(),
        updated_at = now()
    WHERE tenant_id = NEW.tenant_id AND id = NEW.entity_id;

    INSERT INTO public.notifications_queue (
      tenant_id, recipient_user_id, recipient_contact, channel, subject, body,
      status, provider_name, provider_confirmed_at
    ) VALUES (
      NEW.tenant_id, v_application.applicant_user_id, v_application.email, 'in_app',
      'Admission Approved — Fee Payment Required',
      format(
        'Congratulations %s! Your admission has been approved. A verified non-cash admission fee of KES %s is required before your student record and admission number are issued. Contact the institution Finance Office to pay.',
        v_application.first_name, to_char(v_application.admission_fee_amount_kes, 'FM999,999,990.00')
      ),
      'delivered', 'educore_in_app', now()
    );
    RETURN NEW;
  END IF;

  SELECT campus.id
  INTO v_campus_id
  FROM public.campuses campus
  WHERE campus.tenant_id = NEW.tenant_id AND campus.is_active
  ORDER BY campus.is_main DESC, campus.created_at, campus.id
  LIMIT 1;

  IF v_campus_id IS NULL THEN
    RAISE EXCEPTION 'Configure an active campus before approving admissions.';
  END IF;

  PERFORM public.approve_admission_and_register_student(
    NEW.tenant_id,
    v_application.id,
    v_application.first_choice_programme_id,
    v_campus_id,
    NULL
  );

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_admission_fee_payment(
  p_tenant_id UUID,
  p_application_id UUID,
  p_payment_method TEXT,
  p_external_reference TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.admission_applications%ROWTYPE;
  v_transaction_id UUID;
  v_campus_id UUID;
  v_payment_id UUID;
  v_enrollment JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions')
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_payment_method NOT IN ('bank_deposit', 'helb', 'bursary', 'sponsor') THEN
    RAISE EXCEPTION 'Cash and unsupported payment methods cannot qualify for admission.';
  END IF;
  IF length(trim(COALESCE(p_external_reference, ''))) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'Enter a payment reference between 3 and 80 characters.';
  END IF;

  SELECT application.*
  INTO v_app
  FROM public.admission_applications application
  WHERE application.tenant_id = p_tenant_id
    AND application.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_app.status IN ('enrolled', 'rejected', 'withdrawn')
    OR NOT v_app.admission_fee_required
    OR v_app.admission_fee_amount_kes <= 0 THEN
    RAISE EXCEPTION 'This application is not eligible for an admission-fee payment.';
  END IF;
  IF v_app.admission_fee_paid THEN
    RAISE EXCEPTION 'The admission fee is already paid.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.payment_transactions transaction
    WHERE transaction.tenant_id = p_tenant_id
      AND transaction.admission_application_id = p_application_id
      AND transaction.provider = 'mpesa_daraja'
      AND transaction.status IN ('initiated', 'pending')
  ) THEN
    RAISE EXCEPTION 'An admission-fee M-Pesa payment is pending; reconcile it before recording another payment.';
  END IF;

  INSERT INTO public.payment_transactions (
    tenant_id, admission_application_id, provider, transaction_channel,
    external_receipt_number, idempotency_key, amount_kes, status, verified_at
  ) VALUES (
    p_tenant_id, p_application_id, 'admission_fee_' || p_payment_method, p_payment_method,
    trim(p_external_reference), 'ADM-FEE-' || gen_random_uuid()::TEXT,
    v_app.admission_fee_amount_kes, 'completed', now()
  ) RETURNING id INTO v_transaction_id;

  INSERT INTO public.admission_fee_payments (
    tenant_id, admission_application_id, payment_transaction_id, payment_method,
    external_reference, amount_kes, verified_by
  ) VALUES (
    p_tenant_id, p_application_id, v_transaction_id, p_payment_method,
    trim(p_external_reference), v_app.admission_fee_amount_kes, auth.uid()
  ) RETURNING id INTO v_payment_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'admission.fee_payment_verified', 'finance', 'admission_fee_payment',
    v_payment_id,
    jsonb_build_object(
      'application_id', p_application_id,
      'payment_method', p_payment_method,
      'amount_kes', v_app.admission_fee_amount_kes
    ),
    true
  );

  UPDATE public.admission_applications
  SET admission_fee_paid = true,
      admission_fee_paid_at = now(),
      admission_fee_payment_method = p_payment_method,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_application_id;

  IF v_app.status = 'approved' THEN
    SELECT campus.id
    INTO v_campus_id
    FROM public.campuses campus
    WHERE campus.tenant_id = p_tenant_id AND campus.is_active
    ORDER BY campus.is_main DESC, campus.created_at, campus.id
    LIMIT 1;
    IF v_campus_id IS NULL THEN
      RAISE EXCEPTION 'Configure an active campus before completing admission.';
    END IF;

    v_enrollment := app_security.enroll_approved_admission(
      p_tenant_id,
      p_application_id,
      COALESCE(v_app.admitted_programme_id, v_app.first_choice_programme_id),
      v_campus_id,
      NULL,
      auth.uid()
    );
  END IF;

  RETURN jsonb_build_object(
    'payment_id', v_payment_id,
    'admission_number', v_enrollment->>'admission_number',
    'enrolled', v_enrollment IS NOT NULL
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_verified_admission_fee_payment(
  p_tenant_id UUID,
  p_application_id UUID,
  p_transaction_id UUID,
  p_external_receipt TEXT,
  p_amount_kes NUMERIC,
  p_payer_phone TEXT,
  p_callback_hash TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_app public.admission_applications%ROWTYPE;
  v_transaction public.payment_transactions%ROWTYPE;
  v_payment_id UUID;
  v_campus_id UUID;
  v_enrollment JSONB;
BEGIN
  SELECT transaction.*
  INTO v_transaction
  FROM public.payment_transactions transaction
  WHERE transaction.tenant_id = p_tenant_id
    AND transaction.id = p_transaction_id
    AND transaction.admission_application_id = p_application_id
    AND transaction.provider = 'mpesa_daraja'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Matching admission-fee transaction not found.';
  END IF;
  IF v_transaction.status = 'completed' THEN
    RETURN jsonb_build_object('idempotent_replay', true, 'status', 'completed');
  END IF;
  IF p_amount_kes <> v_transaction.amount_kes THEN
    RAISE EXCEPTION 'M-Pesa callback amount does not match the admission-fee request.';
  END IF;
  IF length(trim(COALESCE(p_external_receipt, ''))) = 0 THEN
    RAISE EXCEPTION 'M-Pesa callback did not contain a receipt number.';
  END IF;

  SELECT application.*
  INTO v_app
  FROM public.admission_applications application
  WHERE application.tenant_id = p_tenant_id
    AND application.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_app.status IN ('enrolled', 'rejected', 'withdrawn')
    OR NOT v_app.admission_fee_required
    OR v_app.admission_fee_paid
    OR p_amount_kes <> v_app.admission_fee_amount_kes THEN
    RAISE EXCEPTION 'The application is not eligible for this admission-fee payment.';
  END IF;

  UPDATE public.payment_transactions
  SET status = 'completed',
      external_receipt_number = trim(p_external_receipt),
      payer_phone = p_payer_phone,
      callback_payload_hash = p_callback_hash,
      verified_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_transaction_id;

  INSERT INTO public.admission_fee_payments (
    tenant_id, admission_application_id, payment_transaction_id, payment_method,
    external_reference, amount_kes, payer_phone
  ) VALUES (
    p_tenant_id, p_application_id, p_transaction_id, 'mpesa_stk',
    trim(p_external_receipt), p_amount_kes, p_payer_phone
  ) RETURNING id INTO v_payment_id;

  INSERT INTO public.audit_logs (
    tenant_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, 'admission.fee_payment_verified', 'finance', 'admission_fee_payment',
    v_payment_id,
    jsonb_build_object(
      'application_id', p_application_id,
      'payment_method', 'mpesa_stk',
      'amount_kes', p_amount_kes
    ),
    true
  );

  UPDATE public.admission_applications
  SET admission_fee_paid = true,
      admission_fee_paid_at = now(),
      admission_fee_payment_method = 'mpesa_stk',
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_application_id;

  IF v_app.status = 'approved' THEN
    SELECT campus.id
    INTO STRICT v_campus_id
    FROM public.campuses campus
    WHERE campus.tenant_id = p_tenant_id AND campus.is_active
    ORDER BY campus.is_main DESC, campus.created_at, campus.id
    LIMIT 1;

    v_enrollment := app_security.enroll_approved_admission(
      p_tenant_id,
      p_application_id,
      COALESCE(v_app.admitted_programme_id, v_app.first_choice_programme_id),
      v_campus_id,
      NULL,
      v_app.approved_by
    );
  END IF;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'payment_id', v_payment_id,
    'admission_number', v_enrollment->>'admission_number',
    'enrolled', v_enrollment IS NOT NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_admission_fee_payment(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reserve_admission_fee_stk_payment(UUID, UUID, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_verified_admission_fee_payment(UUID, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.enroll_approved_admission(UUID, UUID, UUID, UUID, UUID, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_admission_fee_payment(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_admission_fee_stk_payment(UUID, UUID, TEXT, TEXT, TEXT)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_verified_admission_fee_payment(UUID, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT)
  TO service_role;

DROP FUNCTION public.list_admission_applications(UUID);

CREATE FUNCTION public.list_admission_applications(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  intake_id UUID,
  application_number VARCHAR,
  first_name VARCHAR,
  middle_name VARCHAR,
  last_name VARCHAR,
  gender VARCHAR,
  date_of_birth DATE,
  national_id_or_birth_cert VARCHAR,
  email VARCHAR,
  phone VARCHAR,
  county VARCHAR,
  guardian_name VARCHAR,
  guardian_phone VARCHAR,
  guardian_relationship VARCHAR,
  previous_school VARCHAR,
  kcse_index_number VARCHAR,
  kcse_year INTEGER,
  kcse_mean_grade VARCHAR,
  first_choice_programme_id UUID,
  second_choice_programme_id UUID,
  admitted_programme_id UUID,
  application_fee_kes NUMERIC,
  application_fee_paid BOOLEAN,
  admission_fee_required BOOLEAN,
  admission_fee_amount_kes NUMERIC,
  admission_fee_paid BOOLEAN,
  admission_fee_payment_method VARCHAR,
  admission_fee_paid_at TIMESTAMPTZ,
  status public.application_status,
  departmental_review_status VARCHAR,
  submitted_at TIMESTAMPTZ,
  workflow_request_status VARCHAR,
  current_step_name TEXT,
  student_admission_number VARCHAR
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions')
    OR NOT app_security.has_permission(p_tenant_id, 'admissions.read') THEN
    RAISE EXCEPTION 'Active admissions.read access is required.';
  END IF;

  RETURN QUERY
  SELECT
    application.id,
    application.tenant_id,
    application.intake_id,
    application.application_number,
    application.first_name,
    application.middle_name,
    application.last_name,
    application.gender,
    application.date_of_birth,
    application.national_id_or_birth_cert,
    application.email,
    application.phone,
    application.county,
    application.guardian_name,
    application.guardian_phone,
    application.guardian_relationship,
    application.previous_school,
    application.kcse_index_number,
    application.kcse_year,
    application.kcse_mean_grade,
    application.first_choice_programme_id,
    application.second_choice_programme_id,
    application.admitted_programme_id,
    application.application_fee_kes,
    application.application_fee_paid,
    application.admission_fee_required,
    application.admission_fee_amount_kes,
    application.admission_fee_paid,
    application.admission_fee_payment_method,
    application.admission_fee_paid_at,
    application.status,
    application.departmental_review_status,
    application.submitted_at,
    workflow_request.status,
    workflow_request.current_step_name,
    enrolled_student.admission_number
  FROM public.admission_applications application
  LEFT JOIN LATERAL (
    SELECT
      request.status::VARCHAR AS status,
      (
        SELECT step.value->>'step_name'
        FROM jsonb_array_elements(request.step_snapshot) AS step(value)
        WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
      ) AS current_step_name
    FROM public.institution_workflow_requests request
    JOIN public.institution_workflow_definitions workflow
      ON workflow.tenant_id = request.tenant_id
      AND workflow.id = request.workflow_id
      AND workflow.code = 'admissions_approval'
    WHERE request.tenant_id = application.tenant_id
      AND request.entity_type = 'admission_application'
      AND request.entity_id = application.id
    ORDER BY request.submitted_at DESC
    LIMIT 1
  ) workflow_request ON true
  LEFT JOIN LATERAL (
    SELECT student.admission_number
    FROM public.students student
    WHERE student.tenant_id = application.tenant_id
      AND student.admission_application_id = application.id
    ORDER BY student.created_at DESC
    LIMIT 1
  ) enrolled_student ON true
  WHERE application.tenant_id = p_tenant_id
  ORDER BY application.submitted_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_admission_applications(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_admission_applications(UUID) TO authenticated;
