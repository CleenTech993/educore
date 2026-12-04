ALTER TABLE public.attendance_records
  ADD COLUMN correction_state VARCHAR(16) NOT NULL DEFAULT 'none'
    CHECK (correction_state IN ('none', 'pending', 'approved', 'rejected')),
  ADD COLUMN correction_requested_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  ADD COLUMN correction_requested_at TIMESTAMPTZ;

ALTER TABLE public.attendance_records
  ADD CONSTRAINT uq_attendance_records_tenant_id UNIQUE (tenant_id, id);

CREATE TABLE public.attendance_record_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  attendance_record_id UUID NOT NULL,
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  action VARCHAR(24) NOT NULL
    CHECK (action IN ('marked', 'correction_requested', 'correction_approved', 'correction_rejected')),
  previous_status VARCHAR(20),
  requested_status VARCHAR(20),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, attendance_record_id)
    REFERENCES public.attendance_records(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_attendance_record_events_history
  ON public.attendance_record_events (tenant_id, attendance_record_id, created_at DESC);

ALTER TABLE public.attendance_record_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY attendance_sessions_read_scoped
  ON public.attendance_sessions
  FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'attendance')
    AND (
      (
        app_security.is_tenant_member(tenant_id)
        AND app_security.has_permission(tenant_id, 'timetable.manage')
      )
      OR (
        app_security.is_tenant_member(tenant_id)
        AND trainer_user_id = auth.uid()
      )
    )
  );

CREATE POLICY attendance_records_read_scoped
  ON public.attendance_records
  FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'attendance')
    AND (
      app_security.is_student_self(tenant_id, student_id)
      OR (
        app_security.is_tenant_member(tenant_id)
        AND EXISTS (
        SELECT 1
        FROM public.attendance_sessions session
        WHERE session.tenant_id = attendance_records.tenant_id
          AND session.id = attendance_records.attendance_session_id
          AND (
            session.trainer_user_id = auth.uid()
            OR (
              app_security.is_tenant_member(session.tenant_id)
              AND app_security.has_permission(session.tenant_id, 'timetable.manage')
              )
            )
          )
      )
    )
  );

CREATE POLICY attendance_record_events_read_scoped
  ON public.attendance_record_events
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'attendance')
    AND app_security.has_permission(tenant_id, 'timetable.manage')
  );

REVOKE INSERT, UPDATE, DELETE ON public.attendance_sessions, public.attendance_records FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.attendance_record_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.attendance_sessions, public.attendance_records, public.attendance_record_events TO authenticated;

CREATE OR REPLACE FUNCTION public.list_attendance_sessions(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  timetable_slot_id UUID,
  cohort_id UUID,
  unit_id UUID,
  trainer_user_id UUID,
  session_date DATE,
  session_type VARCHAR,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attendance')
     OR NOT app_security.has_permission(p_tenant_id, 'attendance.mark') THEN
    RAISE EXCEPTION 'Active attendance.mark access is required.';
  END IF;

  RETURN QUERY
  SELECT session.id, session.tenant_id, session.timetable_slot_id,
         session.cohort_id, session.unit_id, session.trainer_user_id,
         session.session_date, session.session_type, session.created_at
  FROM public.attendance_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND (
      session.trainer_user_id = auth.uid()
      OR app_security.has_permission(p_tenant_id, 'timetable.manage')
    )
  ORDER BY session.session_date DESC, session.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_attendance_session(
  p_tenant_id UUID,
  p_timetable_slot_id UUID,
  p_session_date DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slot public.timetable_slots%ROWTYPE;
  v_trainer_user_id UUID;
  v_session_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attendance')
     OR NOT app_security.has_permission(p_tenant_id, 'attendance.mark') THEN
    RAISE EXCEPTION 'Active attendance.mark access is required.';
  END IF;
  IF p_session_date IS NULL THEN
    RAISE EXCEPTION 'A session date is required.';
  END IF;

  SELECT slot.* INTO v_slot
  FROM public.timetable_slots slot
  JOIN public.staff_profiles staff
    ON staff.tenant_id = slot.tenant_id
   AND staff.id = slot.trainer_staff_id
  JOIN public.academic_terms term
    ON term.tenant_id = slot.tenant_id
   AND term.id = slot.academic_term_id
  WHERE slot.tenant_id = p_tenant_id
    AND slot.id = p_timetable_slot_id
    AND slot.is_published
    AND staff.status = 'active'
    AND staff.user_id IS NOT NULL
    AND p_session_date BETWEEN term.start_date AND term.end_date
    AND extract(isodow FROM p_session_date)::INTEGER = slot.day_of_week;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose a published timetable session on its scheduled day within the academic term.';
  END IF;
  SELECT staff.user_id INTO v_trainer_user_id
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
    AND staff.id = v_slot.trainer_staff_id;
  IF v_trainer_user_id <> auth.uid()
     AND NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'You can only open attendance for your assigned teaching sessions.';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext(p_tenant_id::TEXT),
    hashtext(v_slot.id::TEXT || ':' || p_session_date::TEXT)
  );
  SELECT session.id INTO v_session_id
  FROM public.attendance_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND session.timetable_slot_id = v_slot.id
    AND session.session_date = p_session_date
  ORDER BY session.created_at
  LIMIT 1;
  IF FOUND THEN
    RETURN v_session_id;
  END IF;

  INSERT INTO public.attendance_sessions (
    tenant_id, academic_term_id, timetable_slot_id, cohort_id, unit_id,
    trainer_user_id, session_date, session_type
  ) VALUES (
    p_tenant_id, v_slot.academic_term_id, v_slot.id, v_slot.cohort_id,
    v_slot.unit_id, v_trainer_user_id, p_session_date, v_slot.session_type
  )
  RETURNING id INTO v_session_id;

  RETURN v_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_attendance_roster(
  p_tenant_id UUID,
  p_session_id UUID
)
RETURNS TABLE (
  record_id UUID,
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  status VARCHAR,
  marked_at TIMESTAMPTZ,
  correction_state VARCHAR,
  correction_requested_status VARCHAR,
  correction_reason TEXT,
  correction_requested_by UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.attendance_sessions%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attendance')
     OR NOT app_security.has_permission(p_tenant_id, 'attendance.mark') THEN
    RAISE EXCEPTION 'Active attendance.mark access is required.';
  END IF;

  SELECT * INTO v_session
  FROM public.attendance_sessions session
  WHERE session.tenant_id = p_tenant_id AND session.id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance session not found.';
  END IF;
  IF v_session.trainer_user_id <> auth.uid()
     AND NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'You can only view the register for your assigned teaching sessions.';
  END IF;

  RETURN QUERY
  SELECT record.id, student.id, student.admission_number, student.first_name, student.last_name,
         record.status, record.marked_at, COALESCE(record.correction_state, 'none'),
         record.correction_requested_status, record.correction_reason, record.correction_requested_by
  FROM public.student_class_memberships membership
  JOIN public.students student
    ON student.tenant_id = membership.tenant_id
   AND student.id = membership.student_id
  LEFT JOIN public.attendance_records record
    ON record.tenant_id = membership.tenant_id
   AND record.attendance_session_id = p_session_id
   AND record.student_id = student.id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.cohort_id = v_session.cohort_id
    AND membership.valid_from <= v_session.session_date
    AND (membership.valid_to IS NULL OR membership.valid_to >= v_session.session_date)
    AND student.status IN ('admitted', 'active')
  ORDER BY student.admission_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_student_attendance(
  p_tenant_id UUID,
  p_session_id UUID,
  p_student_id UUID,
  p_status TEXT,
  p_correction_reason TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.attendance_sessions%ROWTYPE;
  v_record public.attendance_records%ROWTYPE;
  v_reason TEXT := NULLIF(trim(COALESCE(p_correction_reason, '')), '');
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attendance')
     OR NOT app_security.has_permission(p_tenant_id, 'attendance.mark') THEN
    RAISE EXCEPTION 'Active attendance.mark access is required.';
  END IF;
  IF p_status IS NULL OR p_status NOT IN ('present', 'absent', 'late', 'excused') THEN
    RAISE EXCEPTION 'Choose a valid attendance status.';
  END IF;

  SELECT * INTO v_session
  FROM public.attendance_sessions session
  WHERE session.tenant_id = p_tenant_id AND session.id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance session not found.';
  END IF;
  IF v_session.trainer_user_id <> auth.uid()
     AND NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'You can only mark attendance for your assigned teaching sessions.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.student_class_memberships membership
    WHERE membership.tenant_id = p_tenant_id
      AND membership.student_id = p_student_id
      AND membership.cohort_id = v_session.cohort_id
      AND membership.valid_from <= v_session.session_date
      AND (membership.valid_to IS NULL OR membership.valid_to >= v_session.session_date)
  ) THEN
    RAISE EXCEPTION 'The student was not enrolled in this class on the session date.';
  END IF;

  SELECT * INTO v_record
  FROM public.attendance_records record
  WHERE record.tenant_id = p_tenant_id
    AND record.attendance_session_id = p_session_id
    AND record.student_id = p_student_id
  FOR UPDATE;

  IF NOT FOUND THEN
    INSERT INTO public.attendance_records (
      tenant_id, attendance_session_id, student_id, status, capture_method,
      marked_by, marked_at
    ) VALUES (
      p_tenant_id, p_session_id, p_student_id, p_status, 'manual',
      auth.uid(), now()
    )
    RETURNING * INTO v_record;

    INSERT INTO public.attendance_record_events (
      tenant_id, attendance_record_id, actor_user_id, action, requested_status
    ) VALUES (p_tenant_id, v_record.id, auth.uid(), 'marked', p_status);
    RETURN v_record.id;
  END IF;

  IF v_record.status = p_status THEN
    RETURN v_record.id;
  END IF;
  IF v_record.correction_state = 'pending' THEN
    RAISE EXCEPTION 'A correction request is already awaiting review.';
  END IF;
  IF length(COALESCE(v_reason, '')) < 10 THEN
    RAISE EXCEPTION 'Changing a recorded status requires a correction reason of at least ten characters.';
  END IF;

  UPDATE public.attendance_records
  SET correction_requested_status = p_status,
      correction_reason = v_reason,
      correction_requested_by = auth.uid(),
      correction_requested_at = now(),
      correction_approved_by = NULL,
      correction_state = 'pending'
  WHERE tenant_id = p_tenant_id AND id = v_record.id;

  INSERT INTO public.attendance_record_events (
    tenant_id, attendance_record_id, actor_user_id, action,
    previous_status, requested_status, reason
  ) VALUES (
    p_tenant_id, v_record.id, auth.uid(), 'correction_requested',
    v_record.status, p_status, v_reason
  );
  RETURN v_record.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_attendance_correction(
  p_tenant_id UUID,
  p_record_id UUID,
  p_approve BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_record public.attendance_records%ROWTYPE;
  v_session public.attendance_sessions%ROWTYPE;
  v_reason TEXT := NULLIF(trim(COALESCE(p_reason, '')), '');
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attendance')
     OR NOT app_security.has_permission(p_tenant_id, 'attendance.mark') THEN
    RAISE EXCEPTION 'Active attendance.mark access is required.';
  END IF;
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'Choose whether to approve or reject the attendance correction.';
  END IF;

  SELECT * INTO v_record
  FROM public.attendance_records record
  WHERE record.tenant_id = p_tenant_id AND record.id = p_record_id
  FOR UPDATE;
  IF NOT FOUND OR v_record.correction_state <> 'pending' THEN
    RAISE EXCEPTION 'No pending attendance correction was found.';
  END IF;
  SELECT * INTO v_session
  FROM public.attendance_sessions session
  WHERE session.tenant_id = p_tenant_id AND session.id = v_record.attendance_session_id;
  IF v_session.trainer_user_id <> auth.uid()
     AND NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'You can only review corrections for your assigned teaching sessions.';
  END IF;
  IF v_record.correction_requested_by = auth.uid() THEN
    RAISE EXCEPTION 'A correction request must be reviewed by a different authorized user.';
  END IF;
  IF NOT p_approve AND length(COALESCE(v_reason, '')) < 10 THEN
    RAISE EXCEPTION 'Provide a rejection reason of at least ten characters.';
  END IF;

  IF p_approve THEN
    UPDATE public.attendance_records
    SET status = correction_requested_status,
        correction_state = 'approved',
        correction_approved_by = auth.uid(),
        marked_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_record_id;
  ELSE
    UPDATE public.attendance_records
    SET correction_state = 'rejected',
        correction_approved_by = auth.uid()
    WHERE tenant_id = p_tenant_id AND id = p_record_id;
  END IF;

  INSERT INTO public.attendance_record_events (
    tenant_id, attendance_record_id, actor_user_id, action,
    previous_status, requested_status, reason
  ) VALUES (
    p_tenant_id, v_record.id, auth.uid(),
    CASE WHEN p_approve THEN 'correction_approved' ELSE 'correction_rejected' END,
    v_record.status, v_record.correction_requested_status,
    COALESCE(v_reason, v_record.correction_reason)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_attendance_sessions(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_attendance_session(UUID, UUID, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_attendance_roster(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_student_attendance(UUID, UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_attendance_correction(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_attendance_sessions(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_attendance_session(UUID, UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_attendance_roster(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_student_attendance(UUID, UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_attendance_correction(UUID, UUID, BOOLEAN, TEXT) TO authenticated;
