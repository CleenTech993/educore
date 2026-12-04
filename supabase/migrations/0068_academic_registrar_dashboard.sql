CREATE OR REPLACE FUNCTION public.get_academic_dashboard(
  p_tenant_id UUID,
  p_academic_year_id UUID DEFAULT NULL,
  p_department_id UUID DEFAULT NULL,
  p_intake_id UUID DEFAULT NULL,
  p_programme_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_can_view_all BOOLEAN;
  v_hod_department_ids UUID[];
  v_active_students BIGINT;
  v_new_applicants BIGINT;
  v_applications_awaiting_review BIGINT;
  v_approved_applications BIGINT;
  v_students_awaiting_registration BIGINT;
  v_students_awaiting_class BIGINT;
  v_department_count BIGINT;
  v_programme_count BIGINT;
  v_active_class_count BIGINT;
  v_pending_clearance_count BIGINT;
  v_pending_results_count BIGINT;
  v_retake_count BIGINT;
  v_incomplete_unit_registration_count BIGINT;
  v_students_by_programme JSONB;
  v_students_by_department JSONB;
  v_upcoming_examinations JSONB;
  v_calendar_alerts JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'academics') THEN
    RAISE EXCEPTION 'Active academic module membership is required.';
  END IF;

  v_can_view_all := app_security.has_permission(p_tenant_id, 'academics.configure')
    OR app_security.has_permission(p_tenant_id, 'academics.cohorts.manage')
    OR app_security.has_permission(p_tenant_id, 'academics.programmes.manage')
    OR app_security.has_permission(p_tenant_id, 'students.manage')
    OR app_security.has_permission(p_tenant_id, 'admissions.configure')
    OR app_security.has_permission(p_tenant_id, 'admissions.approve');
  IF NOT v_can_view_all THEN
    IF NOT app_security.has_permission(p_tenant_id, 'students.read') THEN
      RAISE EXCEPTION 'Academic dashboard access is required.';
    END IF;
    SELECT array_agg(department.id)
    INTO v_hod_department_ids
    FROM public.departments department
    WHERE department.tenant_id = p_tenant_id
      AND department.hod_user_id = auth.uid();
    IF COALESCE(cardinality(v_hod_department_ids), 0) = 0 THEN
      RAISE EXCEPTION 'No department dashboard is assigned to this account.';
    END IF;
    IF p_department_id IS NOT NULL
       AND NOT (p_department_id = ANY(v_hod_department_ids)) THEN
      RAISE EXCEPTION 'You may only view your assigned department.';
    END IF;
  END IF;

  IF p_academic_year_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.academic_years academic_year
    WHERE academic_year.tenant_id = p_tenant_id AND academic_year.id = p_academic_year_id
  ) THEN
    RAISE EXCEPTION 'The selected academic year does not belong to this institution.';
  END IF;
  IF p_department_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.departments department
    WHERE department.tenant_id = p_tenant_id AND department.id = p_department_id
  ) THEN
    RAISE EXCEPTION 'The selected department does not belong to this institution.';
  END IF;
  IF p_intake_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.intakes intake
    WHERE intake.tenant_id = p_tenant_id AND intake.id = p_intake_id
  ) THEN
    RAISE EXCEPTION 'The selected intake does not belong to this institution.';
  END IF;
  IF p_programme_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.programmes programme
    WHERE programme.tenant_id = p_tenant_id AND programme.id = p_programme_id
  ) THEN
    RAISE EXCEPTION 'The selected programme does not belong to this institution.';
  END IF;

  SELECT count(*) INTO v_active_students
  FROM public.students student
  JOIN public.intakes intake
    ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
  WHERE student.tenant_id = p_tenant_id
    AND student.status = 'active'
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR student.department_id = p_department_id)
    AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
    AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_new_applicants
  FROM public.admission_applications application
  JOIN public.intakes intake
    ON intake.tenant_id = application.tenant_id AND intake.id = application.intake_id
  JOIN public.programmes programme
    ON programme.tenant_id = application.tenant_id
   AND programme.id = COALESCE(application.admitted_programme_id, application.first_choice_programme_id)
  WHERE application.tenant_id = p_tenant_id
    AND app_security.is_module_enabled(p_tenant_id, 'admissions')
    AND app_security.has_permission(p_tenant_id, 'admissions.read')
    AND application.status NOT IN ('rejected', 'withdrawn', 'enrolled')
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR programme.department_id = p_department_id)
    AND (p_intake_id IS NULL OR application.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR programme.id = p_programme_id)
    AND (v_can_view_all OR programme.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_applications_awaiting_review
  FROM public.admission_applications application
  JOIN public.intakes intake
    ON intake.tenant_id = application.tenant_id AND intake.id = application.intake_id
  JOIN public.programmes programme
    ON programme.tenant_id = application.tenant_id
   AND programme.id = COALESCE(application.admitted_programme_id, application.first_choice_programme_id)
  WHERE application.tenant_id = p_tenant_id
    AND app_security.is_module_enabled(p_tenant_id, 'admissions')
    AND app_security.has_permission(p_tenant_id, 'admissions.read')
    AND application.status IN ('submitted', 'under_verification', 'departmental_review')
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR programme.department_id = p_department_id)
    AND (p_intake_id IS NULL OR application.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR programme.id = p_programme_id)
    AND (v_can_view_all OR programme.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_approved_applications
  FROM public.admission_applications application
  JOIN public.intakes intake
    ON intake.tenant_id = application.tenant_id AND intake.id = application.intake_id
  JOIN public.programmes programme
    ON programme.tenant_id = application.tenant_id
   AND programme.id = COALESCE(application.admitted_programme_id, application.first_choice_programme_id)
  WHERE application.tenant_id = p_tenant_id
    AND app_security.is_module_enabled(p_tenant_id, 'admissions')
    AND app_security.has_permission(p_tenant_id, 'admissions.read')
    AND application.status IN ('approved', 'enrolled')
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR programme.department_id = p_department_id)
    AND (p_intake_id IS NULL OR application.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR programme.id = p_programme_id)
    AND (v_can_view_all OR programme.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_students_awaiting_registration
  FROM public.students student
  JOIN public.intakes intake
    ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
  WHERE student.tenant_id = p_tenant_id
    AND student.status = 'admitted'
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR student.department_id = p_department_id)
    AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
    AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_students_awaiting_class
  FROM public.students student
  JOIN public.intakes intake
    ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
  WHERE student.tenant_id = p_tenant_id
    AND student.status IN ('admitted', 'active')
    AND student.cohort_id IS NULL
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR student.department_id = p_department_id)
    AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
    AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_department_count
  FROM public.departments department
  WHERE department.tenant_id = p_tenant_id
    AND department.is_active
    AND (p_department_id IS NULL OR department.id = p_department_id)
    AND (
      p_programme_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.programmes programme
        WHERE programme.tenant_id = department.tenant_id
          AND programme.department_id = department.id
          AND programme.id = p_programme_id
      )
    )
    AND (v_can_view_all OR department.id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_programme_count
  FROM public.programmes programme
  WHERE programme.tenant_id = p_tenant_id
    AND programme.is_active
    AND (p_department_id IS NULL OR programme.department_id = p_department_id)
    AND (p_programme_id IS NULL OR programme.id = p_programme_id)
    AND (v_can_view_all OR programme.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_active_class_count
  FROM public.class_cohorts cohort
  JOIN public.programmes programme
    ON programme.tenant_id = cohort.tenant_id AND programme.id = cohort.programme_id
  JOIN public.intakes intake
    ON intake.tenant_id = cohort.tenant_id AND intake.id = cohort.intake_id
  WHERE cohort.tenant_id = p_tenant_id AND cohort.is_active
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR programme.department_id = p_department_id)
    AND (p_intake_id IS NULL OR cohort.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR programme.id = p_programme_id)
    AND (v_can_view_all OR programme.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_pending_clearance_count
  FROM public.student_clearances clearance
  JOIN public.students student
    ON student.tenant_id = clearance.tenant_id AND student.id = clearance.student_id
  JOIN public.intakes intake
    ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
  WHERE clearance.tenant_id = p_tenant_id
    AND app_security.is_module_enabled(p_tenant_id, 'graduation')
    AND app_security.has_permission(p_tenant_id, 'graduation.manage')
    AND (
      clearance.academic_status = 'pending'
      OR clearance.finance_status = 'pending'
      OR clearance.library_status = 'pending'
      OR clearance.hostel_status = 'pending'
      OR clearance.department_status = 'pending'
      OR clearance.registrar_final_status = 'pending'
    )
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR student.department_id = p_department_id)
    AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
    AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_pending_results_count
  FROM public.exam_results result
  JOIN public.students student
    ON student.tenant_id = result.tenant_id AND student.id = result.student_id
  JOIN public.intakes intake
    ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
  JOIN public.exam_sessions exam_session
    ON exam_session.tenant_id = result.tenant_id AND exam_session.id = result.exam_session_id
  WHERE result.tenant_id = p_tenant_id
    AND app_security.is_module_enabled(p_tenant_id, 'examinations')
    AND (
      app_security.has_permission(p_tenant_id, 'exams.results.read')
      OR app_security.has_permission(p_tenant_id, 'exams.results.approve')
    )
    AND result.status IN ('submitted', 'moderated', 'approved')
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR student.department_id = p_department_id)
    AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
    AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids));

  SELECT count(DISTINCT registration.student_id) INTO v_retake_count
  FROM public.student_unit_registrations registration
  JOIN public.students student
    ON student.tenant_id = registration.tenant_id AND student.id = registration.student_id
  JOIN public.intakes intake
    ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
  WHERE registration.tenant_id = p_tenant_id
    AND registration.status = 'retake'
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR student.department_id = p_department_id)
    AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
    AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids));

  SELECT count(*) INTO v_incomplete_unit_registration_count
  FROM public.students student
  JOIN public.intakes intake
    ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
  WHERE student.tenant_id = p_tenant_id
    AND student.status = 'active'
    AND EXISTS (
      SELECT 1
      FROM public.academic_terms current_term
      JOIN public.academic_years current_year
        ON current_year.tenant_id = current_term.tenant_id
       AND current_year.id = current_term.academic_year_id
      WHERE current_term.tenant_id = p_tenant_id
        AND current_term.is_current
        AND (p_academic_year_id IS NULL OR current_year.id = p_academic_year_id)
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.student_term_registrations registration
      JOIN public.academic_terms term
        ON term.tenant_id = registration.tenant_id AND term.id = registration.academic_term_id
      WHERE registration.tenant_id = student.tenant_id
        AND registration.student_id = student.id
        AND registration.registration_status = 'registered'
        AND term.is_current
    )
    AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
    AND (p_department_id IS NULL OR student.department_id = p_department_id)
    AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
    AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
    AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids));

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', grouped.id, 'name', grouped.name, 'student_count', grouped.student_count)
                            ORDER BY grouped.student_count DESC, grouped.name), '[]'::jsonb)
  INTO v_students_by_programme
  FROM (
    SELECT programme.id, programme.name, count(*) AS student_count
    FROM public.students student
    JOIN public.programmes programme
      ON programme.tenant_id = student.tenant_id AND programme.id = student.programme_id
    JOIN public.intakes intake
      ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
    WHERE student.tenant_id = p_tenant_id AND student.status = 'active'
      AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
      AND (p_department_id IS NULL OR student.department_id = p_department_id)
      AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
      AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
      AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids))
    GROUP BY programme.id, programme.name
    ORDER BY count(*) DESC, programme.name
    LIMIT 10
  ) grouped;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', grouped.id, 'name', grouped.name, 'student_count', grouped.student_count)
                            ORDER BY grouped.student_count DESC, grouped.name), '[]'::jsonb)
  INTO v_students_by_department
  FROM (
    SELECT department.id, department.name, count(*) AS student_count
    FROM public.students student
    JOIN public.departments department
      ON department.tenant_id = student.tenant_id AND department.id = student.department_id
    JOIN public.intakes intake
      ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
    WHERE student.tenant_id = p_tenant_id AND student.status = 'active'
      AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
      AND (p_department_id IS NULL OR student.department_id = p_department_id)
      AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
      AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
      AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids))
    GROUP BY department.id, department.name
    ORDER BY count(*) DESC, department.name
    LIMIT 10
  ) grouped;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', upcoming.id, 'name', upcoming.name, 'start_date', upcoming.start_date, 'end_date', upcoming.end_date
    ) ORDER BY upcoming.start_date), '[]'::jsonb)
  INTO v_upcoming_examinations
  FROM (
    SELECT DISTINCT session.id, session.name, session.start_date, session.end_date
    FROM public.exam_sessions session
    JOIN public.academic_terms term
      ON term.tenant_id = session.tenant_id AND term.id = session.academic_term_id
    JOIN public.exam_registrations registration
      ON registration.tenant_id = session.tenant_id AND registration.exam_session_id = session.id
    JOIN public.students student
      ON student.tenant_id = registration.tenant_id AND student.id = registration.student_id
    JOIN public.intakes intake
      ON intake.tenant_id = student.tenant_id AND intake.id = student.intake_id
    WHERE session.tenant_id = p_tenant_id
      AND app_security.is_module_enabled(p_tenant_id, 'examinations')
      AND (
        app_security.has_permission(p_tenant_id, 'exams.results.read')
        OR app_security.has_permission(p_tenant_id, 'exams.results.approve')
      )
      AND session.start_date >= CURRENT_DATE
      AND session.status NOT IN ('archived', 'published')
      AND (p_academic_year_id IS NULL OR intake.academic_year_id = p_academic_year_id)
      AND (p_department_id IS NULL OR student.department_id = p_department_id)
      AND (p_intake_id IS NULL OR student.intake_id = p_intake_id)
      AND (p_programme_id IS NULL OR student.programme_id = p_programme_id)
      AND (v_can_view_all OR student.department_id = ANY(v_hod_department_ids))
    ORDER BY session.start_date
    LIMIT 8
  ) upcoming;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', event.id, 'title', event.title, 'event_type', event.event_type,
      'starts_at', event.starts_at, 'ends_at', event.ends_at
    ) ORDER BY event.starts_at), '[]'::jsonb)
  INTO v_calendar_alerts
  FROM (
    SELECT calendar_event.id, calendar_event.title, calendar_event.event_type,
           calendar_event.starts_at, calendar_event.ends_at
    FROM public.academic_calendar_events calendar_event
    WHERE calendar_event.tenant_id = p_tenant_id
      AND calendar_event.ends_at >= CURRENT_DATE
      AND calendar_event.starts_at <= CURRENT_DATE + 30
      AND (p_academic_year_id IS NULL OR calendar_event.academic_year_id = p_academic_year_id)
      AND (p_department_id IS NULL OR calendar_event.department_id IS NULL OR calendar_event.department_id = p_department_id)
      AND (
        v_can_view_all
        OR calendar_event.department_id IS NULL
        OR calendar_event.department_id = ANY(v_hod_department_ids)
      )
    ORDER BY calendar_event.starts_at
    LIMIT 8
  ) event;

  RETURN jsonb_build_object(
    'total_active_students', v_active_students,
    'new_applicants', v_new_applicants,
    'applications_awaiting_review', v_applications_awaiting_review,
    'approved_applications', v_approved_applications,
    'students_awaiting_registration', v_students_awaiting_registration,
    'students_awaiting_class_allocation', v_students_awaiting_class,
    'total_departments', v_department_count,
    'total_programmes', v_programme_count,
    'total_active_classes', v_active_class_count,
    'pending_academic_clearances', v_pending_clearance_count,
    'pending_results_approvals', v_pending_results_count,
    'students_with_retake_units', v_retake_count,
    'students_missing_current_term_registration', v_incomplete_unit_registration_count,
    'students_by_programme', v_students_by_programme,
    'students_by_department', v_students_by_department,
    'upcoming_examinations', v_upcoming_examinations,
    'calendar_alerts', v_calendar_alerts
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_academic_dashboard(UUID, UUID, UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_academic_dashboard(UUID, UUID, UUID, UUID, UUID) TO authenticated;
