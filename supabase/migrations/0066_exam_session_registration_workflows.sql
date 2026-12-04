CREATE POLICY exam_sessions_read_staff
  ON public.exam_sessions
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      app_security.has_permission(tenant_id, 'exams.results.read')
      OR app_security.has_permission(tenant_id, 'academics.configure')
    )
  );

CREATE POLICY exam_timetables_read_staff
  ON public.exam_timetables
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      app_security.has_permission(tenant_id, 'exams.results.read')
      OR app_security.has_permission(tenant_id, 'academics.configure')
    )
  );

CREATE POLICY exam_registrations_read_scoped
  ON public.exam_registrations
  FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      app_security.is_student_self(tenant_id, student_id)
      OR (
        app_security.is_tenant_member(tenant_id)
        AND (
          app_security.has_permission(tenant_id, 'exams.results.read')
          OR app_security.has_permission(tenant_id, 'academics.configure')
        )
      )
    )
  );

REVOKE INSERT, UPDATE, DELETE ON public.exam_sessions, public.exam_timetables, public.exam_registrations
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.exam_sessions, public.exam_timetables, public.exam_registrations TO authenticated;

CREATE OR REPLACE FUNCTION public.create_exam_session(
  p_tenant_id UUID,
  p_academic_term_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_start_date DATE,
  p_end_date DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_term public.academic_terms%ROWTYPE;
  v_session_id UUID;
  v_code TEXT := upper(trim(COALESCE(p_code, '')));
  v_name TEXT := trim(COALESCE(p_name, ''));
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.configure') THEN
    RAISE EXCEPTION 'Active academics.configure access is required.';
  END IF;
  IF v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'
     OR length(v_name) < 3
     OR length(v_name) > 150
     OR p_start_date IS NULL
     OR p_end_date IS NULL
     OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'Enter a valid exam code, name, and date range.';
  END IF;

  SELECT term.* INTO v_term
  FROM public.academic_terms term
  WHERE term.tenant_id = p_tenant_id
    AND term.id = p_academic_term_id;
  IF NOT FOUND
     OR p_start_date < v_term.start_date
     OR p_end_date > v_term.end_date THEN
    RAISE EXCEPTION 'Exam dates must fall within the selected academic term.';
  END IF;

  INSERT INTO public.exam_sessions (
    tenant_id, academic_term_id, code, name, start_date, end_date, status
  ) VALUES (
    p_tenant_id, p_academic_term_id, v_code, v_name, p_start_date, p_end_date, 'registration_open'
  )
  RETURNING id INTO v_session_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'exam.session_created', 'examinations',
    'exam_session', v_session_id,
    jsonb_build_object(
      'academic_term_id', p_academic_term_id,
      'code', v_code,
      'name', v_name,
      'start_date', p_start_date,
      'end_date', p_end_date,
      'status', 'registration_open'
    )
  );

  RETURN v_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_exam_timetable_slot(
  p_tenant_id UUID,
  p_exam_session_id UUID,
  p_unit_id UUID,
  p_facility_id UUID,
  p_exam_date DATE,
  p_start_time TIME,
  p_end_time TIME,
  p_paper_type TEXT,
  p_invigilator_user_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.exam_sessions%ROWTYPE;
  v_facility public.facilities%ROWTYPE;
  v_slot_id UUID;
  v_candidate_count INTEGER;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.configure') THEN
    RAISE EXCEPTION 'Active academics.configure access is required.';
  END IF;
  IF p_exam_date IS NULL
     OR p_start_time IS NULL
     OR p_end_time IS NULL
     OR p_end_time <= p_start_time
     OR p_paper_type IS NULL
     OR p_paper_type NOT IN ('theory', 'practical')
     OR p_invigilator_user_id IS NULL THEN
    RAISE EXCEPTION 'Provide a valid exam date, time range, paper type, and invigilator.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.exam_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND session.id = p_exam_session_id
  FOR UPDATE;
  IF NOT FOUND
     OR v_session.status NOT IN ('registration_open', 'in_progress')
     OR p_exam_date NOT BETWEEN v_session.start_date AND v_session.end_date THEN
    RAISE EXCEPTION 'The timetable date must fall within an open exam session.';
  END IF;

  SELECT facility.* INTO v_facility
  FROM public.facilities facility
  WHERE facility.tenant_id = p_tenant_id
    AND facility.id = p_facility_id
    AND facility.is_active
  FOR SHARE;
  IF NOT FOUND
     OR (p_paper_type = 'practical' AND v_facility.facility_type NOT IN ('workshop', 'laboratory', 'computer_lab', 'exam_room'))
     OR (p_paper_type = 'theory' AND v_facility.facility_type NOT IN ('classroom', 'lecture_hall', 'exam_room')) THEN
    RAISE EXCEPTION 'Choose an active facility suitable for the selected paper type.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.units unit
    WHERE unit.tenant_id = p_tenant_id AND unit.id = p_unit_id
  ) THEN
    RAISE EXCEPTION 'The selected unit does not belong to this institution.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles staff
    WHERE staff.tenant_id = p_tenant_id
      AND staff.user_id = p_invigilator_user_id
      AND staff.status = 'active'
  ) THEN
    RAISE EXCEPTION 'The invigilator must be an active staff member of this institution.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::TEXT), hashtext(p_exam_date::TEXT));
  IF EXISTS (
    SELECT 1
    FROM public.exam_timetables timetable
    WHERE timetable.tenant_id = p_tenant_id
      AND timetable.exam_date = p_exam_date
      AND timetable.start_time < p_end_time
      AND timetable.end_time > p_start_time
      AND (
        timetable.facility_id = p_facility_id
        OR timetable.invigilator_user_id = p_invigilator_user_id
      )
  ) THEN
    RAISE EXCEPTION 'The facility or invigilator is already assigned during this time.';
  END IF;

  SELECT count(*) INTO v_candidate_count
  FROM public.exam_registrations registration
  WHERE registration.tenant_id = p_tenant_id
    AND registration.exam_session_id = p_exam_session_id
    AND registration.unit_id = p_unit_id
    AND registration.is_eligible;
  IF v_candidate_count > v_facility.capacity THEN
    RAISE EXCEPTION 'The facility capacity is below the number of eligible registered candidates.';
  END IF;

  INSERT INTO public.exam_timetables (
    tenant_id, exam_session_id, unit_id, facility_id, exam_date,
    start_time, end_time, paper_type, invigilator_user_id
  ) VALUES (
    p_tenant_id, p_exam_session_id, p_unit_id, p_facility_id, p_exam_date,
    p_start_time, p_end_time, p_paper_type, p_invigilator_user_id
  )
  RETURNING id INTO v_slot_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'exam.timetable_slot_created', 'examinations',
    'exam_timetable', v_slot_id,
    jsonb_build_object(
      'exam_session_id', p_exam_session_id,
      'unit_id', p_unit_id,
      'facility_id', p_facility_id,
      'exam_date', p_exam_date,
      'start_time', p_start_time,
      'end_time', p_end_time,
      'paper_type', p_paper_type,
      'invigilator_user_id', p_invigilator_user_id
    )
  );

  RETURN v_slot_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_exam_candidates(
  p_tenant_id UUID,
  p_exam_session_id UUID,
  p_unit_id UUID
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.exam_sessions%ROWTYPE;
  v_inserted_count INTEGER;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.configure') THEN
    RAISE EXCEPTION 'Active academics.configure access is required.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.exam_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND session.id = p_exam_session_id
  FOR UPDATE;
  IF NOT FOUND OR v_session.status <> 'registration_open' THEN
    RAISE EXCEPTION 'Candidates can only be registered while exam registration is open.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.units unit
    WHERE unit.tenant_id = p_tenant_id AND unit.id = p_unit_id
  ) THEN
    RAISE EXCEPTION 'The selected unit does not belong to this institution.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.student_unit_registrations registration
    JOIN public.student_term_registrations term_registration
      ON term_registration.tenant_id = registration.tenant_id
     AND term_registration.id = registration.term_registration_id
    JOIN public.students student
      ON student.tenant_id = registration.tenant_id
     AND student.id = registration.student_id
    WHERE registration.tenant_id = p_tenant_id
      AND registration.academic_term_id = v_session.academic_term_id
      AND registration.unit_id = p_unit_id
      AND registration.status IN ('registered', 'retake')
      AND term_registration.registration_status = 'registered'
      AND student.status IN ('admitted', 'active')
  ) THEN
    RAISE EXCEPTION 'No students are actively registered for this unit in the exam term.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::TEXT), hashtext(p_exam_session_id::TEXT));
  IF EXISTS (
    SELECT 1
    FROM public.exam_timetables timetable
    JOIN public.facilities facility
      ON facility.tenant_id = timetable.tenant_id
     AND facility.id = timetable.facility_id
    WHERE timetable.tenant_id = p_tenant_id
      AND timetable.exam_session_id = p_exam_session_id
      AND timetable.unit_id = p_unit_id
      AND (
        SELECT count(*)
        FROM public.exam_registrations existing_registration
        WHERE existing_registration.tenant_id = p_tenant_id
          AND existing_registration.exam_session_id = p_exam_session_id
          AND existing_registration.unit_id = p_unit_id
          AND existing_registration.is_eligible
      ) + (
        SELECT count(*)
        FROM public.student_unit_registrations unit_registration
        JOIN public.student_term_registrations term_registration
          ON term_registration.tenant_id = unit_registration.tenant_id
         AND term_registration.id = unit_registration.term_registration_id
        JOIN public.students student
          ON student.tenant_id = unit_registration.tenant_id
         AND student.id = unit_registration.student_id
        WHERE unit_registration.tenant_id = p_tenant_id
          AND unit_registration.academic_term_id = v_session.academic_term_id
          AND unit_registration.unit_id = p_unit_id
          AND unit_registration.status IN ('registered', 'retake')
          AND term_registration.registration_status = 'registered'
          AND student.status IN ('admitted', 'active')
          AND NOT EXISTS (
            SELECT 1
            FROM public.exam_registrations registered
            WHERE registered.tenant_id = p_tenant_id
              AND registered.exam_session_id = p_exam_session_id
              AND registered.student_id = unit_registration.student_id
              AND registered.unit_id = p_unit_id
          )
      ) > facility.capacity
  ) THEN
    RAISE EXCEPTION 'Registering these candidates would exceed the scheduled facility capacity.';
  END IF;

  WITH inserted_registrations AS (
    INSERT INTO public.exam_registrations (
      tenant_id, exam_session_id, student_id, unit_id, is_eligible, is_retake
    )
    SELECT
      p_tenant_id,
      v_session.id,
      unit_registration.student_id,
      unit_registration.unit_id,
      true,
      unit_registration.status = 'retake'
    FROM public.student_unit_registrations unit_registration
    JOIN public.student_term_registrations term_registration
      ON term_registration.tenant_id = unit_registration.tenant_id
     AND term_registration.id = unit_registration.term_registration_id
    JOIN public.students student
      ON student.tenant_id = unit_registration.tenant_id
     AND student.id = unit_registration.student_id
    WHERE unit_registration.tenant_id = p_tenant_id
      AND unit_registration.academic_term_id = v_session.academic_term_id
      AND unit_registration.unit_id = p_unit_id
      AND unit_registration.status IN ('registered', 'retake')
      AND term_registration.registration_status = 'registered'
      AND student.status IN ('admitted', 'active')
    ON CONFLICT (tenant_id, exam_session_id, student_id, unit_id) DO NOTHING
    RETURNING id, student_id, unit_id, exam_session_id
  )
  INSERT INTO public.exam_results (
    tenant_id, exam_registration_id, student_id, unit_id, exam_session_id, status, entered_by
  )
  SELECT p_tenant_id, registration.id, registration.student_id, registration.unit_id,
         registration.exam_session_id, 'draft', auth.uid()
  FROM inserted_registrations registration;

  GET DIAGNOSTICS v_inserted_count = ROW_COUNT;
  IF v_inserted_count > 0 THEN
    INSERT INTO public.audit_logs (
      tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
    ) VALUES (
      p_tenant_id, auth.uid(), 'exam.candidates_registered', 'examinations',
      'exam_session', p_exam_session_id,
      jsonb_build_object('unit_id', p_unit_id, 'candidate_count', v_inserted_count)
    );
  END IF;
  RETURN v_inserted_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_exam_registrations(
  p_tenant_id UUID,
  p_exam_session_id UUID
)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  exam_session_id UUID,
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  unit_id UUID,
  is_eligible BOOLEAN,
  eligibility_notes TEXT,
  seat_number VARCHAR,
  attendance_status VARCHAR,
  is_retake BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'exams.results.read')
       OR app_security.has_permission(p_tenant_id, 'academics.configure')
     ) THEN
    RAISE EXCEPTION 'Examination results access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.exam_sessions session
    WHERE session.tenant_id = p_tenant_id
      AND session.id = p_exam_session_id
  ) THEN
    RAISE EXCEPTION 'The selected exam session was not found in this institution.';
  END IF;

  RETURN QUERY
  SELECT registration.id, registration.tenant_id, registration.exam_session_id,
         registration.student_id, student.admission_number, student.first_name,
         student.last_name, registration.unit_id, registration.is_eligible,
         registration.eligibility_notes, registration.seat_number,
         registration.attendance_status, registration.is_retake
  FROM public.exam_registrations registration
  JOIN public.students student
    ON student.tenant_id = registration.tenant_id
   AND student.id = registration.student_id
  WHERE registration.tenant_id = p_tenant_id
    AND registration.exam_session_id = p_exam_session_id
  ORDER BY student.admission_number, registration.unit_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_exam_timetable(
  p_tenant_id UUID,
  p_exam_session_id UUID
)
RETURNS TABLE (
  id UUID,
  exam_session_id UUID,
  unit_id UUID,
  unit_code VARCHAR,
  unit_name VARCHAR,
  facility_id UUID,
  facility_name VARCHAR,
  facility_capacity INTEGER,
  exam_date DATE,
  start_time TIME,
  end_time TIME,
  paper_type VARCHAR,
  invigilator_user_id UUID,
  invigilator_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'exams.results.read')
       OR app_security.has_permission(p_tenant_id, 'academics.configure')
     ) THEN
    RAISE EXCEPTION 'Examination results access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.exam_sessions session
    WHERE session.tenant_id = p_tenant_id
      AND session.id = p_exam_session_id
  ) THEN
    RAISE EXCEPTION 'The selected exam session was not found in this institution.';
  END IF;

  RETURN QUERY
  SELECT timetable.id, timetable.exam_session_id, timetable.unit_id,
         unit.code, unit.name, timetable.facility_id, facility.name,
         facility.capacity, timetable.exam_date, timetable.start_time,
         timetable.end_time, timetable.paper_type,
         timetable.invigilator_user_id,
         concat_ws(' ', staff.first_name, staff.last_name)
  FROM public.exam_timetables timetable
  JOIN public.units unit
    ON unit.tenant_id = timetable.tenant_id AND unit.id = timetable.unit_id
  JOIN public.facilities facility
    ON facility.tenant_id = timetable.tenant_id AND facility.id = timetable.facility_id
  JOIN public.staff_profiles staff
    ON staff.tenant_id = timetable.tenant_id AND staff.user_id = timetable.invigilator_user_id
  WHERE timetable.tenant_id = p_tenant_id
    AND timetable.exam_session_id = p_exam_session_id
  ORDER BY timetable.exam_date, timetable.start_time, unit.code;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_exam_invigilators(p_tenant_id UUID)
RETURNS TABLE (
  user_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.configure') THEN
    RAISE EXCEPTION 'Active academics.configure access is required.';
  END IF;

  RETURN QUERY
  SELECT staff.user_id, staff.staff_number, staff.first_name, staff.last_name
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
    AND staff.status = 'active'
    AND staff.user_id IS NOT NULL
  ORDER BY staff.first_name, staff.last_name, staff.staff_number;
END;
$$;

REVOKE ALL ON FUNCTION public.create_exam_session(UUID, UUID, TEXT, TEXT, DATE, DATE)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.register_exam_candidates(UUID, UUID, UUID)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_exam_timetable_slot(UUID, UUID, UUID, UUID, DATE, TIME, TIME, TEXT, UUID)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_exam_registrations(UUID, UUID)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_exam_timetable(UUID, UUID)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_exam_invigilators(UUID)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_exam_session(UUID, UUID, TEXT, TEXT, DATE, DATE)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_exam_candidates(UUID, UUID, UUID)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_exam_timetable_slot(UUID, UUID, UUID, UUID, DATE, TIME, TIME, TEXT, UUID)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_exam_registrations(UUID, UUID)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_exam_timetable(UUID, UUID)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_exam_invigilators(UUID)
  TO authenticated;
