-- Unified online and walk-in admissions channels

ALTER TABLE public.admission_applications
  ALTER COLUMN guardian_name DROP NOT NULL,
  ALTER COLUMN guardian_phone DROP NOT NULL,
  ALTER COLUMN guardian_relationship DROP NOT NULL;

ALTER TABLE public.admission_applications
  ADD COLUMN IF NOT EXISTS application_channel VARCHAR(16) NOT NULL DEFAULT 'ONLINE'
    CHECK (application_channel IN ('ONLINE', 'WALK_IN')),
  ADD COLUMN IF NOT EXISTS captured_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS admissions_office_id UUID,
  ADD COLUMN IF NOT EXISTS campus_id UUID,
  ADD COLUMN IF NOT EXISTS application_date DATE NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN IF NOT EXISTS applicant_acknowledged_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS applicant_acknowledgement_method VARCHAR(24);

ALTER TABLE public.admission_applications
  ADD CONSTRAINT fk_admission_application_office
  FOREIGN KEY (tenant_id, admissions_office_id)
  REFERENCES public.institution_offices(tenant_id, id) ON DELETE SET NULL;

ALTER TABLE public.admission_applications
  ADD CONSTRAINT fk_admission_application_campus
  FOREIGN KEY (tenant_id, campus_id)
  REFERENCES public.campuses(tenant_id, id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_admission_applications_channel
  ON public.admission_applications(tenant_id, application_channel, application_date DESC);

CREATE OR REPLACE FUNCTION public.detect_admission_duplicates(
  p_tenant_id UUID,
  p_national_id TEXT DEFAULT NULL,
  p_phone TEXT DEFAULT NULL,
  p_email TEXT DEFAULT NULL,
  p_kcse_index TEXT DEFAULT NULL
)
RETURNS TABLE (
  application_id UUID,
  application_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  matched_on TEXT[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT application.id,
         application.application_number,
         application.first_name,
         application.last_name,
         ARRAY(
           SELECT matched.field
           FROM (
             SELECT 'National ID / birth certificate' AS field
             WHERE NULLIF(trim(COALESCE(p_national_id, '')), '') IS NOT NULL
               AND application.national_id_or_birth_cert = trim(p_national_id)
             UNION ALL
             SELECT 'Phone number'
             WHERE NULLIF(trim(COALESCE(p_phone, '')), '') IS NOT NULL
               AND application.phone = trim(p_phone)
             UNION ALL
             SELECT 'Email address'
             WHERE NULLIF(trim(COALESCE(p_email, '')), '') IS NOT NULL
               AND lower(application.email) = lower(trim(p_email))
             UNION ALL
             SELECT 'Examination index'
             WHERE NULLIF(trim(COALESCE(p_kcse_index, '')), '') IS NOT NULL
               AND application.kcse_index_number = trim(p_kcse_index)
           ) AS matched(field)
         ) AS matched_on
  FROM public.admission_applications application
  WHERE application.tenant_id = p_tenant_id
    AND (
      (NULLIF(trim(COALESCE(p_national_id, '')), '') IS NOT NULL
       AND application.national_id_or_birth_cert = trim(p_national_id))
      OR (NULLIF(trim(COALESCE(p_phone, '')), '') IS NOT NULL
       AND application.phone = trim(p_phone))
      OR (NULLIF(trim(COALESCE(p_email, '')), '') IS NOT NULL
       AND lower(application.email) = lower(trim(p_email)))
      OR (NULLIF(trim(COALESCE(p_kcse_index, '')), '') IS NOT NULL
       AND application.kcse_index_number = trim(p_kcse_index))
    )
  ORDER BY application.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.detect_admission_duplicates(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.detect_admission_duplicates(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.submit_walk_in_admission_application(
  p_tenant_id UUID,
  p_application JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_inst_code TEXT;
  v_application_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
  v_sequence BIGINT;
  v_application_id UUID := uuid_generate_v4();
  v_application_number TEXT;
  v_intake_id UUID;
  v_programme_id UUID;
  v_campus_id UUID;
  v_office_id UUID;
  v_status public.application_status;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions')
     OR NOT app_security.has_permission(p_tenant_id, 'admissions.create') THEN
    RAISE EXCEPTION 'Active admissions.create access is required.';
  END IF;
  IF jsonb_typeof(p_application) <> 'object' THEN
    RAISE EXCEPTION 'Application details must be provided.';
  END IF;

  SELECT code INTO v_inst_code
  FROM public.institutions
  WHERE id = p_tenant_id AND status = 'active';
  IF v_inst_code IS NULL THEN
    RAISE EXCEPTION 'The institution is unavailable.';
  END IF;

  v_intake_id := NULLIF(p_application->>'intake_id', '')::UUID;
  v_programme_id := NULLIF(p_application->>'first_choice_programme_id', '')::UUID;
  v_campus_id := NULLIF(p_application->>'campus_id', '')::UUID;
  v_office_id := NULLIF(p_application->>'admissions_office_id', '')::UUID;
  v_status := CASE WHEN COALESCE(p_application->>'submit', 'true') = 'false' THEN 'draft' ELSE 'submitted' END;

  IF v_intake_id IS NULL OR v_programme_id IS NULL
     OR NOT EXISTS (
       SELECT 1 FROM public.intakes
       WHERE tenant_id = p_tenant_id AND id = v_intake_id AND is_open
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.programmes
       WHERE tenant_id = p_tenant_id AND id = v_programme_id AND is_active
     ) THEN
    RAISE EXCEPTION 'Select an active intake and programme.';
  END IF;
  IF v_campus_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.campuses
    WHERE tenant_id = p_tenant_id AND id = v_campus_id AND is_active
  ) THEN
    RAISE EXCEPTION 'Select an active campus.';
  END IF;
  IF v_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_offices
    WHERE tenant_id = p_tenant_id AND id = v_office_id AND is_active
  ) THEN
    RAISE EXCEPTION 'Select an active admissions office.';
  END IF;
  IF NULLIF(trim(p_application->>'first_name'), '') IS NULL
     OR NULLIF(trim(p_application->>'last_name'), '') IS NULL
     OR NULLIF(trim(p_application->>'national_id_or_birth_cert'), '') IS NULL
     OR NULLIF(trim(p_application->>'phone'), '') IS NULL THEN
    RAISE EXCEPTION 'Complete the applicant name, identity number and phone fields.';
  END IF;
  IF p_application->>'gender' NOT IN ('male', 'female', 'other') THEN
    RAISE EXCEPTION 'Select a valid gender value.';
  END IF;

  INSERT INTO public.admission_application_number_sequences (tenant_id, application_year, last_value)
  VALUES (p_tenant_id, v_application_year, 1)
  ON CONFLICT (tenant_id, application_year)
  DO UPDATE SET last_value = public.admission_application_number_sequences.last_value + 1
  RETURNING last_value INTO v_sequence;
  v_application_number := format('%s/ADM/%s/%s', v_inst_code, v_application_year, lpad(v_sequence::TEXT, 5, '0'));

  INSERT INTO public.admission_applications (
    id, tenant_id, intake_id, application_number,
    first_name, middle_name, last_name, gender, date_of_birth,
    national_id_or_birth_cert, email, phone, county, sub_county, postal_address,
    guardian_name, guardian_phone, guardian_relationship,
    previous_school, kcse_index_number, kcse_year, kcse_mean_grade,
    first_choice_programme_id, second_choice_programme_id,
    application_channel, captured_by, admissions_office_id, campus_id,
    application_date, applicant_acknowledged_at, applicant_acknowledgement_method,
    status, application_fee_kes, application_fee_paid, submitted_at
  ) VALUES (
    v_application_id, p_tenant_id, v_intake_id, v_application_number,
    trim(p_application->>'first_name'), NULLIF(trim(p_application->>'middle_name'), ''),
    trim(p_application->>'last_name'), p_application->>'gender',
    (p_application->>'date_of_birth')::DATE,
    trim(p_application->>'national_id_or_birth_cert'),
    lower(NULLIF(trim(p_application->>'email'), '')),
    trim(p_application->>'phone'),
    NULLIF(trim(p_application->>'county'), ''), NULLIF(trim(p_application->>'sub_county'), ''),
    NULLIF(trim(p_application->>'postal_address'), ''),
    NULLIF(trim(p_application->>'guardian_name'), ''),
    NULLIF(trim(p_application->>'guardian_phone'), ''),
    NULLIF(trim(p_application->>'guardian_relationship'), ''),
    NULLIF(trim(p_application->>'previous_school'), ''),
    NULLIF(trim(p_application->>'kcse_index_number'), ''),
    NULLIF(p_application->>'kcse_year', '')::INTEGER,
    NULLIF(trim(p_application->>'kcse_mean_grade'), ''),
    v_programme_id, NULLIF(p_application->>'second_choice_programme_id', '')::UUID,
    'WALK_IN', v_actor, v_office_id, v_campus_id,
    COALESCE(NULLIF(p_application->>'application_date', '')::DATE, CURRENT_DATE),
    CASE WHEN COALESCE(p_application->>'acknowledged', 'false') = 'true' THEN now() ELSE NULL END,
    NULLIF(trim(p_application->>'acknowledgement_method'), ''),
    v_status, 0, false,
    CASE WHEN v_status = 'submitted' THEN now() ELSE now() END
  );

  RETURN jsonb_build_object(
    'id', v_application_id,
    'application_number', v_application_number,
    'status', v_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_walk_in_admission_application(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_walk_in_admission_application(UUID, JSONB) TO authenticated;

-- Public submissions are always tagged as online.
CREATE OR REPLACE FUNCTION public.submit_public_admission_application(
  p_tenant_id UUID,
  p_application JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_email TEXT;
  v_email_confirmed_at TIMESTAMPTZ;
  v_inst_code TEXT;
  v_application_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
  v_sequence BIGINT;
  v_application_id UUID := uuid_generate_v4();
  v_application_number TEXT;
  v_intake_id UUID;
  v_programme_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to an applicant account before submitting an application.';
  END IF;
  IF jsonb_typeof(p_application) <> 'object' THEN
    RAISE EXCEPTION 'Application details must be provided.';
  END IF;
  SELECT email, email_confirmed_at INTO v_email, v_email_confirmed_at
  FROM auth.users WHERE id = v_actor;
  IF v_email IS NULL OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verify the email address on your applicant account before applying.';
  END IF;
  IF lower(COALESCE(p_application->>'email', '')) <> lower(v_email) THEN
    RAISE EXCEPTION 'The application email must match the verified applicant account.';
  END IF;
  SELECT code INTO v_inst_code
  FROM public.institutions
  WHERE id = p_tenant_id AND status = 'active';
  IF v_inst_code IS NULL OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions') THEN
    RAISE EXCEPTION 'The institution admission portal is unavailable.';
  END IF;
  v_intake_id := (p_application->>'intake_id')::UUID;
  v_programme_id := (p_application->>'first_choice_programme_id')::UUID;
  IF NOT EXISTS (
    SELECT 1 FROM public.intakes intake
    WHERE intake.tenant_id = p_tenant_id AND intake.id = v_intake_id
      AND intake.is_open
      AND CURRENT_DATE BETWEEN intake.application_open_date AND intake.application_close_date
  ) THEN
    RAISE EXCEPTION 'The selected intake is closed or unavailable.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.programmes programme
    WHERE programme.tenant_id = p_tenant_id AND programme.id = v_programme_id AND programme.is_active
  ) THEN
    RAISE EXCEPTION 'The selected programme is unavailable.';
  END IF;
  IF NULLIF(trim(p_application->>'first_name'), '') IS NULL
     OR NULLIF(trim(p_application->>'last_name'), '') IS NULL
     OR NULLIF(trim(p_application->>'national_id_or_birth_cert'), '') IS NULL
     OR NULLIF(trim(p_application->>'phone'), '') IS NULL THEN
    RAISE EXCEPTION 'Complete all required applicant information.';
  END IF;
  IF p_application->>'gender' NOT IN ('male', 'female', 'other') THEN
    RAISE EXCEPTION 'Select a valid gender value.';
  END IF;

  INSERT INTO public.admission_application_number_sequences (tenant_id, application_year, last_value)
  VALUES (p_tenant_id, v_application_year, 1)
  ON CONFLICT (tenant_id, application_year)
  DO UPDATE SET last_value = public.admission_application_number_sequences.last_value + 1
  RETURNING last_value INTO v_sequence;
  v_application_number := format('%s/APP/%s/%s', v_inst_code, v_application_year, lpad(v_sequence::TEXT, 6, '0'));

  INSERT INTO public.admission_applications (
    id, tenant_id, intake_id, applicant_user_id, application_number,
    first_name, middle_name, last_name, gender, date_of_birth,
    national_id_or_birth_cert, email, phone, county, sub_county, postal_address,
    guardian_name, guardian_phone, guardian_relationship,
    previous_school, kcse_index_number, kcse_year, kcse_mean_grade,
    first_choice_programme_id, second_choice_programme_id,
    application_channel, application_date, status, application_fee_kes, application_fee_paid, submitted_at
  ) VALUES (
    v_application_id, p_tenant_id, v_intake_id, v_actor, v_application_number,
    trim(p_application->>'first_name'), NULLIF(trim(p_application->>'middle_name'), ''),
    trim(p_application->>'last_name'), p_application->>'gender',
    (p_application->>'date_of_birth')::DATE,
    trim(p_application->>'national_id_or_birth_cert'), lower(v_email),
    trim(p_application->>'phone'), NULLIF(trim(p_application->>'county'), ''),
    NULLIF(trim(p_application->>'sub_county'), ''), NULLIF(trim(p_application->>'postal_address'), ''),
    NULLIF(trim(p_application->>'guardian_name'), ''), NULLIF(trim(p_application->>'guardian_phone'), ''),
    NULLIF(trim(p_application->>'guardian_relationship'), ''),
    NULLIF(trim(p_application->>'previous_school'), ''),
    NULLIF(trim(p_application->>'kcse_index_number'), ''),
    NULLIF(p_application->>'kcse_year', '')::INTEGER,
    NULLIF(trim(p_application->>'kcse_mean_grade'), ''),
    v_programme_id, NULLIF(p_application->>'second_choice_programme_id', '')::UUID,
    'ONLINE', CURRENT_DATE, 'submitted', 0, false, now()
  );
  RETURN jsonb_build_object('id', v_application_id, 'application_number', v_application_number, 'status', 'submitted');
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_admission_application(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_public_admission_application(UUID, JSONB) TO authenticated;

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
  student_admission_number VARCHAR,
  application_channel VARCHAR,
  captured_by UUID,
  admissions_office_id UUID,
  campus_id UUID,
  application_date DATE
)
LANGUAGE plpgsql
STABLE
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
  SELECT application.id, application.tenant_id, application.intake_id,
         application.application_number, application.first_name, application.middle_name,
         application.last_name, application.gender, application.date_of_birth,
         application.national_id_or_birth_cert, application.email, application.phone,
         application.county, application.guardian_name, application.guardian_phone,
         application.guardian_relationship, application.previous_school,
         application.kcse_index_number, application.kcse_year, application.kcse_mean_grade,
         application.first_choice_programme_id, application.second_choice_programme_id,
         application.admitted_programme_id, application.application_fee_kes,
         application.application_fee_paid, application.admission_fee_required,
         application.admission_fee_amount_kes, application.admission_fee_paid,
         application.admission_fee_payment_method, application.admission_fee_paid_at,
         application.status, application.departmental_review_status, application.submitted_at,
         workflow_request.status, workflow_request.current_step_name,
         enrolled_student.admission_number,
         application.application_channel, application.captured_by,
         application.admissions_office_id, application.campus_id, application.application_date
  FROM public.admission_applications application
  LEFT JOIN LATERAL (
    SELECT request.status::VARCHAR AS status,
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
    AND app_security.has_admission_department_scope(p_tenant_id, application.id)
  ORDER BY application.submitted_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.list_admission_applications(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_admission_applications(UUID) TO authenticated;
