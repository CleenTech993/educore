-- ============================================================================
-- EduCore IMS — Migration 0012: Transactional Cross-Module Workflow Functions
-- ============================================================================

-- 1. Secure Institution Switcher (validates active membership & logs switch)
CREATE OR REPLACE FUNCTION public.switch_active_tenant(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_membership RECORD;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT tm.id, tm.role_id, tr.code AS role_code, tr.name AS role_name, i.name AS institution_name, i.status AS institution_status
  INTO v_membership
  FROM public.tenant_memberships tm
  JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  JOIN public.institutions i ON i.id = tm.tenant_id
  WHERE tm.tenant_id = p_tenant_id AND tm.user_id = v_user_id AND tm.status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Unauthorized: Active membership not found for target institution';
  END IF;

  IF v_membership.institution_status IN ('suspended', 'deactivated') THEN
    RAISE EXCEPTION 'Institution is currently % and cannot be accessed', v_membership.institution_status;
  END IF;

  UPDATE public.user_profiles SET active_tenant_id = p_tenant_id, updated_at = now() WHERE id = v_user_id;
  UPDATE public.tenant_memberships SET last_switched_at = now() WHERE id = v_membership.id;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, v_user_id, v_membership.role_code, 'tenant.switch', 'core', 'institution', p_tenant_id,
          jsonb_build_object('institution_name', v_membership.institution_name));

  RETURN jsonb_build_object(
    'tenant_id', p_tenant_id,
    'role_code', v_membership.role_code,
    'role_name', v_membership.role_name,
    'institution_name', v_membership.institution_name
  );
END;
$$;

-- 2. Workflow A: Atomic Admission Approval & Student Registration
CREATE OR REPLACE FUNCTION public.approve_admission_and_register_student(
  p_tenant_id UUID,
  p_application_id UUID,
  p_admitted_programme_id UUID,
  p_campus_id UUID,
  p_cohort_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_app RECORD;
  v_inst RECORD;
  v_prog RECORD;
  v_curr RECORD;
  v_seq INTEGER;
  v_adm_no VARCHAR(64);
  v_student_id UUID;
  v_doc_id UUID;
  v_ref_no VARCHAR(80);
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'admissions.approve') THEN
    RAISE EXCEPTION 'Forbidden: Missing admissions.approve permission';
  END IF;

  IF NOT app_security.is_module_enabled(p_tenant_id, 'admissions') THEN
    RAISE EXCEPTION 'Module disabled: admissions module is not active for this institution';
  END IF;

  SELECT * INTO v_app FROM public.admission_applications
  WHERE tenant_id = p_tenant_id AND id = p_application_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Application not found in tenant';
  END IF;

  IF v_app.status = 'enrolled' THEN
    RAISE EXCEPTION 'Application has already been enrolled';
  END IF;

  SELECT * INTO v_inst FROM public.institutions WHERE id = p_tenant_id FOR UPDATE;
  SELECT * INTO v_prog FROM public.programmes WHERE tenant_id = p_tenant_id AND id = p_admitted_programme_id;
  SELECT * INTO v_curr FROM public.curriculum_versions
  WHERE tenant_id = p_tenant_id AND programme_id = p_admitted_programme_id AND status = 'active'
  ORDER BY effective_from DESC LIMIT 1;

  IF v_curr.id IS NULL THEN
    RAISE EXCEPTION 'No active curriculum version configured for programme %', v_prog.code;
  END IF;

  -- Generate institutional unique admission number
  v_seq := v_inst.admission_sequence_counter + 1;
  UPDATE public.institutions SET admission_sequence_counter = v_seq WHERE id = p_tenant_id;

  v_adm_no := REPLACE(
    REPLACE(
      REPLACE(
        REPLACE(v_inst.admission_number_template, '{INST_CODE}', v_inst.code),
        '{PROG_CODE}', v_prog.code
      ),
      '{YEAR}', EXTRACT(YEAR FROM CURRENT_DATE)::TEXT
    ),
    '{SEQ:4}', LPAD(v_seq::TEXT, 4, '0')
  );

  -- Create student record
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
      approved_by = v_actor,
      decided_at = now(),
      updated_at = now()
  WHERE id = v_app.id;

  INSERT INTO public.student_status_history (tenant_id, student_id, from_status, to_status, reason, changed_by)
  VALUES (p_tenant_id, v_student_id, 'applicant', 'admitted', 'Admission approved and student registered', v_actor);

  -- Generate verifiable admission letter record
  v_ref_no := v_inst.code || '/ADM/' || EXTRACT(YEAR FROM CURRENT_DATE)::TEXT || '/' || LPAD(v_seq::TEXT, 4, '0');
  INSERT INTO public.generated_documents (
    tenant_id, document_type, reference_number, verification_hash, entity_type, entity_id, metadata, issued_by
  ) VALUES (
    p_tenant_id, 'admission_letter', v_ref_no,
    encode(digest(p_tenant_id::text || v_student_id::text || v_ref_no || now()::text, 'sha256'), 'hex'),
    'student', v_student_id,
    jsonb_build_object('admission_number', v_adm_no, 'programme', v_prog.name),
    v_actor
  ) RETURNING id INTO v_doc_id;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, v_actor, 'admission.approve_and_enroll', 'admissions', 'student', v_student_id,
          jsonb_build_object('admission_number', v_adm_no, 'application_id', p_application_id));

  RETURN jsonb_build_object(
    'student_id', v_student_id,
    'admission_number', v_adm_no,
    'admission_letter_doc_id', v_doc_id,
    'reference_number', v_ref_no
  );
END;
$$;

-- 3. Workflow B: Idempotent Payment Settlement & Double-Entry GL Posting
CREATE OR REPLACE FUNCTION public.settle_verified_student_payment(
  p_tenant_id UUID,
  p_student_id UUID,
  p_provider VARCHAR,
  p_channel VARCHAR,
  p_external_receipt VARCHAR,
  p_idempotency_key VARCHAR,
  p_amount_kes NUMERIC,
  p_payer_phone VARCHAR DEFAULT NULL,
  p_callback_hash VARCHAR DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_existing RECORD;
  v_tx_id UUID;
  v_payment_id UUID;
  v_receipt_no VARCHAR(50);
  v_remaining NUMERIC(12,2) := p_amount_kes;
  v_inv RECORD;
  v_alloc NUMERIC(12,2);
  v_cash_acct UUID;
  v_receivable_acct UUID;
  v_je_id UUID;
BEGIN
  -- Idempotency check: duplicate callbacks MUST safely return existing settlement
  SELECT * INTO v_existing FROM public.payment_transactions
  WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key;

  IF FOUND AND v_existing.status = 'completed' THEN
    RETURN jsonb_build_object('idempotent_replay', true, 'transaction_id', v_existing.id, 'status', 'completed');
  END IF;

  INSERT INTO public.payment_transactions (
    tenant_id, student_id, provider, transaction_channel, external_receipt_number,
    idempotency_key, payer_phone, amount_kes, status, callback_payload_hash, verified_at
  ) VALUES (
    p_tenant_id, p_student_id, p_provider, p_channel, p_external_receipt,
    p_idempotency_key, p_payer_phone, p_amount_kes, 'completed', p_callback_hash, now()
  )
  ON CONFLICT (tenant_id, idempotency_key) DO UPDATE
    SET status = 'completed', external_receipt_number = EXCLUDED.external_receipt_number, verified_at = now()
  RETURNING id INTO v_tx_id;

  v_receipt_no := 'RCT-' || UPPER(SUBSTRING(v_tx_id::text, 1, 8));

  INSERT INTO public.student_payments (
    tenant_id, student_id, transaction_id, receipt_number, amount_kes, funding_source
  ) VALUES (
    p_tenant_id, p_student_id, v_tx_id, v_receipt_no, p_amount_kes,
    CASE WHEN p_provider = 'mpesa_daraja' THEN 'mpesa' ELSE 'bank' END
  ) RETURNING id INTO v_payment_id;

  -- FIFO allocation across unpaid/partial student invoices
  FOR v_inv IN
    SELECT id, total_amount_kes, paid_amount_kes
    FROM public.student_invoices
    WHERE tenant_id = p_tenant_id AND student_id = p_student_id AND status IN ('unpaid', 'partial')
    ORDER BY due_date ASC, issued_at ASC
    FOR UPDATE
  LOOP
    EXIT WHEN v_remaining <= 0;
    v_alloc := LEAST(v_remaining, v_inv.total_amount_kes - v_inv.paid_amount_kes);
    IF v_alloc > 0 THEN
      INSERT INTO public.payment_allocations (tenant_id, payment_id, invoice_id, amount_kes)
      VALUES (p_tenant_id, v_payment_id, v_inv.id, v_alloc);

      UPDATE public.student_invoices
      SET paid_amount_kes = paid_amount_kes + v_alloc,
          status = CASE WHEN paid_amount_kes + v_alloc >= total_amount_kes THEN 'paid' ELSE 'partial' END
      WHERE id = v_inv.id;

      v_remaining := v_remaining - v_alloc;
    END IF;
  END LOOP;

  -- Post balanced General Ledger entry if Chart of Accounts configured
  SELECT id INTO v_cash_acct FROM public.chart_of_accounts WHERE tenant_id = p_tenant_id AND account_code = '1010' LIMIT 1;
  SELECT id INTO v_receivable_acct FROM public.chart_of_accounts WHERE tenant_id = p_tenant_id AND account_code = '1200' LIMIT 1;

  IF v_cash_acct IS NOT NULL AND v_receivable_acct IS NOT NULL THEN
    INSERT INTO public.journal_entries (tenant_id, entry_number, description, source_module, source_record_id)
    VALUES (p_tenant_id, 'JE-' || v_receipt_no, 'Student fee payment ' || v_receipt_no, 'finance', v_payment_id)
    RETURNING id INTO v_je_id;

    INSERT INTO public.journal_lines (tenant_id, journal_entry_id, account_id, debit_kes, credit_kes, memo)
    VALUES
      (p_tenant_id, v_je_id, v_cash_acct, p_amount_kes, 0, 'Cash/M-Pesa receipt ' || v_receipt_no),
      (p_tenant_id, v_je_id, v_receivable_acct, 0, p_amount_kes, 'Student receivable settlement');
  END IF;

  RETURN jsonb_build_object(
    'idempotent_replay', false,
    'transaction_id', v_tx_id,
    'payment_id', v_payment_id,
    'receipt_number', v_receipt_no,
    'unallocated_credit_kes', v_remaining
  );
END;
$$;

-- 4. Timetable Conflict Detection RPC
CREATE OR REPLACE FUNCTION public.check_timetable_conflicts(
  p_tenant_id UUID,
  p_academic_term_id UUID,
  p_cohort_id UUID,
  p_trainer_staff_id UUID,
  p_facility_id UUID,
  p_day_of_week INTEGER,
  p_start_time TIME,
  p_end_time TIME,
  p_exclude_slot_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_conflicts JSONB;
BEGIN
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'slot_id', ts.id,
    'conflict_type', CASE
      WHEN ts.facility_id = p_facility_id THEN 'facility_conflict'
      WHEN ts.trainer_staff_id = p_trainer_staff_id THEN 'trainer_conflict'
      ELSE 'cohort_conflict'
    END,
    'start_time', ts.start_time,
    'end_time', ts.end_time
  )), '[]'::jsonb)
  INTO v_conflicts
  FROM public.timetable_slots ts
  WHERE ts.tenant_id = p_tenant_id
    AND ts.academic_term_id = p_academic_term_id
    AND ts.day_of_week = p_day_of_week
    AND (p_exclude_slot_id IS NULL OR ts.id <> p_exclude_slot_id)
    AND ts.start_time < p_end_time
    AND ts.end_time > p_start_time
    AND (
      ts.facility_id = p_facility_id
      OR ts.trainer_staff_id = p_trainer_staff_id
      OR ts.cohort_id = p_cohort_id
    );

  RETURN jsonb_build_object(
    'has_conflict', jsonb_array_length(v_conflicts) > 0,
    'conflicts', v_conflicts
  );
END;
$$;
