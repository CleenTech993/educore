CREATE OR REPLACE FUNCTION public.bulk_import_students(
  p_tenant_id UUID,
  p_students JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_row JSONB;
  v_row_number BIGINT;
  v_school RECORD;
  v_programme RECORD;
  v_campus_id UUID;
  v_intake_id UUID;
  v_curriculum_version_id UUID;
  v_cohort_id UUID;
  v_student_id UUID;
  v_admission_number TEXT;
  v_status student_status;
  v_dob DATE;
  v_admission_date DATE;
  v_seen_admission_numbers TEXT[] := ARRAY[]::TEXT[];
  v_imported_admission_numbers TEXT[] := ARRAY[]::TEXT[];
  v_batch_id UUID := uuid_generate_v4();
  v_count INTEGER := 0;
  v_email TEXT;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'students.manage') THEN
    RAISE EXCEPTION 'Forbidden: students.manage permission required.';
  END IF;
  IF NOT app_security.is_module_enabled(p_tenant_id, 'students') THEN
    RAISE EXCEPTION 'The students module is not enabled for this institution.';
  END IF;
  IF p_students IS NULL OR jsonb_typeof(p_students) <> 'array' THEN
    RAISE EXCEPTION 'Student import must be a JSON array.';
  END IF;
  IF jsonb_array_length(p_students) < 1 OR jsonb_array_length(p_students) > 500 THEN
    RAISE EXCEPTION 'Import between 1 and 500 students per batch.';
  END IF;

  SELECT * INTO v_school
  FROM public.institutions
  WHERE id = p_tenant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Institution not found.';
  END IF;

  FOR v_row, v_row_number IN
    SELECT value, ordinality
    FROM jsonb_array_elements(p_students) WITH ORDINALITY
  LOOP
    v_admission_number := TRIM(COALESCE(v_row ->> 'admission_number', ''));
    v_email := LOWER(TRIM(COALESCE(v_row ->> 'email', '')));

    IF v_admission_number = ''
      OR COALESCE(TRIM(v_row ->> 'first_name'), '') = ''
      OR COALESCE(TRIM(v_row ->> 'last_name'), '') = ''
      OR COALESCE(TRIM(v_row ->> 'gender'), '') = ''
      OR COALESCE(TRIM(v_row ->> 'phone'), '') = ''
      OR COALESCE(TRIM(v_row ->> 'programme_code'), '') = ''
      OR COALESCE(TRIM(v_row ->> 'campus_code'), '') = ''
      OR COALESCE(TRIM(v_row ->> 'intake_code'), '') = ''
      OR v_email = '' THEN
      RAISE EXCEPTION 'Student row % is missing a required field.', v_row_number;
    END IF;

    IF v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
      RAISE EXCEPTION 'Student row % has an invalid email address.', v_row_number;
    END IF;

    IF COALESCE(v_row ->> 'date_of_birth', '') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
      RAISE EXCEPTION 'Student row % date_of_birth must use YYYY-MM-DD.', v_row_number;
    END IF;
    BEGIN
      v_dob := (v_row ->> 'date_of_birth')::DATE;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'Student row % contains an invalid date_of_birth.', v_row_number;
    END;
    IF v_dob > CURRENT_DATE THEN
      RAISE EXCEPTION 'Student row % date_of_birth cannot be in the future.', v_row_number;
    END IF;

    IF v_admission_number = ANY(v_seen_admission_numbers) THEN
      RAISE EXCEPTION 'Admission number % is duplicated in the import file.', v_admission_number;
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.students
      WHERE tenant_id = p_tenant_id AND admission_number = v_admission_number
    ) THEN
      RAISE EXCEPTION 'Admission number % already exists in this institution.', v_admission_number;
    END IF;
    v_seen_admission_numbers := array_append(v_seen_admission_numbers, v_admission_number);

    SELECT id, department_id INTO v_programme
    FROM public.programmes
    WHERE tenant_id = p_tenant_id
      AND UPPER(code) = UPPER(TRIM(v_row ->> 'programme_code'))
    LIMIT 1;
    IF v_programme.id IS NULL THEN
      RAISE EXCEPTION 'Student row % references an unknown programme code.', v_row_number;
    END IF;

    SELECT id INTO v_campus_id
    FROM public.campuses
    WHERE tenant_id = p_tenant_id
      AND UPPER(code) = UPPER(TRIM(v_row ->> 'campus_code'))
    LIMIT 1;
    IF v_campus_id IS NULL THEN
      RAISE EXCEPTION 'Student row % references an unknown campus code.', v_row_number;
    END IF;

    SELECT id INTO v_intake_id
    FROM public.intakes
    WHERE tenant_id = p_tenant_id
      AND UPPER(code) = UPPER(TRIM(v_row ->> 'intake_code'))
    LIMIT 1;
    IF v_intake_id IS NULL THEN
      RAISE EXCEPTION 'Student row % references an unknown intake code.', v_row_number;
    END IF;

    IF COALESCE(TRIM(v_row ->> 'curriculum_version_code'), '') = '' THEN
      SELECT id INTO v_curriculum_version_id
      FROM public.curriculum_versions
      WHERE tenant_id = p_tenant_id
        AND programme_id = v_programme.id
        AND status = 'active'
      ORDER BY effective_from DESC
      LIMIT 1;
    ELSE
      SELECT id INTO v_curriculum_version_id
      FROM public.curriculum_versions
      WHERE tenant_id = p_tenant_id
        AND programme_id = v_programme.id
        AND UPPER(version_code) = UPPER(TRIM(v_row ->> 'curriculum_version_code'))
      ORDER BY effective_from DESC
      LIMIT 1;
    END IF;
    IF v_curriculum_version_id IS NULL THEN
      RAISE EXCEPTION 'Student row % has no matching curriculum version for the programme.', v_row_number;
    END IF;

    v_cohort_id := NULL;
    IF COALESCE(TRIM(v_row ->> 'cohort_code'), '') <> '' THEN
      SELECT id INTO v_cohort_id
      FROM public.class_cohorts
      WHERE tenant_id = p_tenant_id
        AND UPPER(code) = UPPER(TRIM(v_row ->> 'cohort_code'))
        AND programme_id = v_programme.id
        AND curriculum_version_id = v_curriculum_version_id
        AND intake_id = v_intake_id
        AND campus_id = v_campus_id
      LIMIT 1;
      IF v_cohort_id IS NULL THEN
        RAISE EXCEPTION 'Student row % has a cohort that does not match its programme, curriculum, intake and campus.', v_row_number;
      END IF;
    END IF;

    v_status := COALESCE(NULLIF(LOWER(TRIM(v_row ->> 'status')), ''), 'admitted')::student_status;
    IF COALESCE(v_row ->> 'admission_date', '') = '' THEN
      v_admission_date := CURRENT_DATE;
    ELSE
      IF v_row ->> 'admission_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION 'Student row % admission_date must use YYYY-MM-DD.', v_row_number;
      END IF;
      BEGIN
        v_admission_date := (v_row ->> 'admission_date')::DATE;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Student row % contains an invalid admission_date.', v_row_number;
      END;
    END IF;

    INSERT INTO public.students (
      tenant_id, admission_number, first_name, middle_name, last_name, gender,
      date_of_birth, national_id, email, phone, county, department_id, programme_id,
      curriculum_version_id, campus_id, intake_id, cohort_id, status, admission_date
    ) VALUES (
      p_tenant_id,
      v_admission_number,
      TRIM(v_row ->> 'first_name'),
      NULLIF(TRIM(v_row ->> 'middle_name'), ''),
      TRIM(v_row ->> 'last_name'),
      TRIM(v_row ->> 'gender'),
      v_dob,
      NULLIF(TRIM(v_row ->> 'national_id'), ''),
      v_email,
      TRIM(v_row ->> 'phone'),
      NULLIF(TRIM(v_row ->> 'county'), ''),
      v_programme.department_id,
      v_programme.id,
      v_curriculum_version_id,
      v_campus_id,
      v_intake_id,
      v_cohort_id,
      v_status,
      v_admission_date
    )
    RETURNING id INTO v_student_id;

    INSERT INTO public.student_status_history (
      tenant_id, student_id, from_status, to_status, reason, changed_by
    ) VALUES (
      p_tenant_id, v_student_id, NULL, v_status, 'Student record imported in bulk.', v_actor
    );

    v_imported_admission_numbers := array_append(v_imported_admission_numbers, v_admission_number);
    v_count := v_count + 1;
  END LOOP;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'students.bulk_import', 'students', 'student_import_batch', v_batch_id,
    jsonb_build_object('count', v_count, 'admission_numbers', to_jsonb(v_imported_admission_numbers))
  );

  RETURN jsonb_build_object(
    'batch_id', v_batch_id,
    'imported_count', v_count,
    'admission_numbers', to_jsonb(v_imported_admission_numbers)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.bulk_import_students(UUID, JSONB) TO authenticated;
