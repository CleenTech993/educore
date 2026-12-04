CREATE TABLE public.student_academic_progression_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  from_stage_number SMALLINT NOT NULL CHECK (from_stage_number BETWEEN 1 AND 20),
  to_stage_number SMALLINT NOT NULL CHECK (to_stage_number BETWEEN 1 AND 20),
  from_cohort_id UUID,
  to_cohort_id UUID,
  outcome VARCHAR(16) NOT NULL CHECK (outcome IN ('advanced', 'completed')),
  reason TEXT NOT NULL,
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  changed_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, from_cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, to_cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX student_academic_progression_student_history
  ON public.student_academic_progression_records (tenant_id, student_id, created_at DESC);

ALTER TABLE public.student_academic_progression_records ENABLE ROW LEVEL SECURITY;

CREATE POLICY student_academic_progression_read
  ON public.student_academic_progression_records
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND (
      app_security.has_permission(tenant_id, 'academics.cohorts.manage')
      OR app_security.has_permission(tenant_id, 'students.read')
    )
  );

REVOKE INSERT, UPDATE, DELETE ON public.student_academic_progression_records
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.student_academic_progression_records TO authenticated;

CREATE OR REPLACE FUNCTION app_security.sync_published_exam_unit_outcome()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pass_mark NUMERIC;
  v_unit_registration_id UUID;
  v_registration_status VARCHAR(24);
  v_unit_action VARCHAR(24);
BEGIN
  SELECT NULLIF(institution.academic_config->>'pass_mark', '')::NUMERIC
  INTO v_pass_mark
  FROM public.institutions institution
  WHERE institution.id = NEW.tenant_id;
  IF v_pass_mark IS NULL OR v_pass_mark < 0 OR v_pass_mark > 100 THEN
    RAISE EXCEPTION 'Configure a valid institution pass mark between 0 and 100 before publishing examination results.';
  END IF;

  v_registration_status := CASE
    WHEN NEW.total_score IS NOT NULL AND NEW.total_score >= v_pass_mark THEN 'completed'
    ELSE 'retake'
  END;
  v_unit_action := v_registration_status;

  UPDATE public.student_unit_registrations unit_registration
  SET status = v_registration_status
  FROM public.exam_registrations exam_registration
  JOIN public.exam_sessions exam_session
    ON exam_session.tenant_id = exam_registration.tenant_id
   AND exam_session.id = exam_registration.exam_session_id
  WHERE exam_registration.tenant_id = NEW.tenant_id
    AND exam_registration.id = NEW.exam_registration_id
    AND exam_registration.student_id = NEW.student_id
    AND exam_registration.unit_id = NEW.unit_id
    AND unit_registration.tenant_id = exam_registration.tenant_id
    AND unit_registration.student_id = exam_registration.student_id
    AND unit_registration.unit_id = exam_registration.unit_id
    AND unit_registration.academic_term_id = exam_session.academic_term_id
    AND unit_registration.status IN ('registered', 'retake', 'completed')
    AND unit_registration.status IS DISTINCT FROM v_registration_status
  RETURNING unit_registration.id INTO v_unit_registration_id;

  IF v_unit_registration_id IS NOT NULL THEN
    INSERT INTO public.student_unit_registration_events (
      tenant_id, student_id, academic_term_id, unit_id, action, reason, actor_user_id
    )
    SELECT NEW.tenant_id, NEW.student_id, exam_session.academic_term_id,
           NEW.unit_id, v_unit_action,
           format('Published examination result %s at %s%% against pass mark %s%%.',
             NEW.id, COALESCE(NEW.total_score, 0), v_pass_mark),
           auth.uid()
    FROM public.exam_sessions exam_session
    WHERE exam_session.tenant_id = NEW.tenant_id
      AND exam_session.id = NEW.exam_session_id;
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER sync_published_exam_unit_outcome
  AFTER UPDATE OF status ON public.exam_results
  FOR EACH ROW
  WHEN (NEW.status = 'published' AND OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION app_security.sync_published_exam_unit_outcome();

CREATE OR REPLACE FUNCTION app_security.prepare_student_unit_retake()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_previous_attempt INTEGER;
  v_has_retake BOOLEAN;
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(
      hashtext(NEW.tenant_id::TEXT),
      hashtext(NEW.student_id::TEXT || ':' || NEW.unit_id::TEXT)
    );
    SELECT max(registration.attempt_number),
           COALESCE(bool_or(registration.status = 'retake'), false)
    INTO v_previous_attempt, v_has_retake
    FROM public.student_unit_registrations registration
    WHERE registration.tenant_id = NEW.tenant_id
      AND registration.student_id = NEW.student_id
      AND registration.unit_id = NEW.unit_id;

    IF EXISTS (
      SELECT 1
      FROM public.student_unit_registrations registration
      WHERE registration.tenant_id = NEW.tenant_id
        AND registration.student_id = NEW.student_id
        AND registration.unit_id = NEW.unit_id
        AND registration.status = 'completed'
    ) THEN
      RAISE EXCEPTION 'This unit is already completed; use the institution-approved credit or exemption process instead of registering it again.';
    END IF;
    IF v_previous_attempt IS NOT NULL THEN
      NEW.attempt_number := GREATEST(NEW.attempt_number, v_previous_attempt + 1);
      IF v_has_retake THEN
        NEW.status := 'retake';
      END IF;
    END IF;
  ELSIF OLD.status = 'retake' AND NEW.status = 'registered' THEN
    NEW.status := 'retake';
    NEW.attempt_number := GREATEST(NEW.attempt_number, OLD.attempt_number + 1);
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER prepare_student_unit_retake
  BEFORE INSERT OR UPDATE OF status, attempt_number ON public.student_unit_registrations
  FOR EACH ROW
  EXECUTE FUNCTION app_security.prepare_student_unit_retake();

CREATE OR REPLACE FUNCTION app_security.record_student_unit_retake()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_record_retake BOOLEAN := false;
BEGIN
  IF NEW.status = 'retake' THEN
    IF TG_OP = 'INSERT' THEN
      v_record_retake := true;
    ELSE
      v_record_retake := OLD.status IS DISTINCT FROM NEW.status
        OR OLD.attempt_number < NEW.attempt_number;
    END IF;
  END IF;

  IF v_record_retake THEN
    INSERT INTO public.student_unit_registration_events (
      tenant_id, student_id, academic_term_id, unit_id, action, reason, actor_user_id
    ) VALUES (
      NEW.tenant_id, NEW.student_id, NEW.academic_term_id, NEW.unit_id,
      'retake',
      format('Retake attempt %s registered.', NEW.attempt_number),
      auth.uid()
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER record_student_unit_retake
  AFTER INSERT OR UPDATE OF status, attempt_number ON public.student_unit_registrations
  FOR EACH ROW
  EXECUTE FUNCTION app_security.record_student_unit_retake();

CREATE OR REPLACE FUNCTION public.list_student_progression_candidates(p_tenant_id UUID)
RETURNS TABLE (
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  current_stage_number SMALLINT,
  max_stage_number SMALLINT,
  current_cohort_id UUID,
  required_mandatory_units INTEGER,
  completed_mandatory_units INTEGER,
  can_advance BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'academics')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.cohorts.manage') THEN
    RAISE EXCEPTION 'Active academics.cohorts.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT student.id, student.admission_number, student.first_name, student.last_name,
         student.current_stage_number, curriculum.max_stage_number, student.cohort_id,
         progress.required_units, progress.completed_units,
         progress.required_units > 0 AND progress.required_units = progress.completed_units
  FROM public.students student
  JOIN public.curriculum_versions version
    ON version.tenant_id = student.tenant_id
   AND version.id = student.curriculum_version_id
   AND version.programme_id = student.programme_id
  CROSS JOIN LATERAL (
    SELECT max(curriculum_unit.stage_number)::SMALLINT AS max_stage_number
    FROM public.curriculum_units curriculum_unit
    WHERE curriculum_unit.tenant_id = student.tenant_id
      AND curriculum_unit.curriculum_version_id = student.curriculum_version_id
  ) curriculum
  CROSS JOIN LATERAL (
    SELECT
      count(*) FILTER (WHERE curriculum_unit.is_mandatory)::INTEGER AS required_units,
      count(*) FILTER (
        WHERE curriculum_unit.is_mandatory
          AND EXISTS (
            SELECT 1
            FROM public.student_unit_registrations registration
            WHERE registration.tenant_id = student.tenant_id
              AND registration.student_id = student.id
              AND registration.unit_id = curriculum_unit.unit_id
              AND registration.status = 'completed'
          )
      )::INTEGER AS completed_units
    FROM public.curriculum_units curriculum_unit
    WHERE curriculum_unit.tenant_id = student.tenant_id
      AND curriculum_unit.curriculum_version_id = student.curriculum_version_id
      AND curriculum_unit.stage_number <= student.current_stage_number
  ) progress
  WHERE student.tenant_id = p_tenant_id
    AND student.status = 'active'
    AND curriculum.max_stage_number IS NOT NULL
  ORDER BY student.current_stage_number, student.admission_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.advance_student_academic_stage(
  p_tenant_id UUID,
  p_student_id UUID,
  p_target_cohort_id UUID,
  p_reason TEXT,
  p_effective_date DATE DEFAULT CURRENT_DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_target_cohort public.class_cohorts%ROWTYPE;
  v_max_stage SMALLINT;
  v_required_units INTEGER;
  v_completed_units INTEGER;
  v_next_stage SMALLINT;
  v_outcome VARCHAR(16);
  v_progression_id UUID;
  v_reason TEXT := trim(COALESCE(p_reason, ''));
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'academics')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.cohorts.manage') THEN
    RAISE EXCEPTION 'Active academics.cohorts.manage access is required.';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 1000 OR p_effective_date IS NULL THEN
    RAISE EXCEPTION 'Provide an effective date and a progression reason between 5 and 1,000 characters.';
  END IF;

  SELECT student.* INTO v_student
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.id = p_student_id
  FOR UPDATE;
  IF NOT FOUND OR v_student.status <> 'active' THEN
    RAISE EXCEPTION 'Only active students may progress or complete a programme.';
  END IF;

  SELECT max(curriculum_unit.stage_number)::SMALLINT
  INTO v_max_stage
  FROM public.curriculum_units curriculum_unit
  JOIN public.curriculum_versions version
    ON version.tenant_id = curriculum_unit.tenant_id
   AND version.id = curriculum_unit.curriculum_version_id
   AND version.programme_id = v_student.programme_id
  WHERE curriculum_unit.tenant_id = p_tenant_id
    AND curriculum_unit.curriculum_version_id = v_student.curriculum_version_id;

  SELECT count(*) FILTER (WHERE curriculum_unit.is_mandatory)::INTEGER,
         count(*) FILTER (
           WHERE curriculum_unit.is_mandatory
             AND EXISTS (
               SELECT 1
               FROM public.student_unit_registrations registration
               WHERE registration.tenant_id = p_tenant_id
                 AND registration.student_id = v_student.id
                 AND registration.unit_id = curriculum_unit.unit_id
                 AND registration.status = 'completed'
             )
         )::INTEGER
  INTO v_required_units, v_completed_units
  FROM public.curriculum_units curriculum_unit
  JOIN public.curriculum_versions version
    ON version.tenant_id = curriculum_unit.tenant_id
   AND version.id = curriculum_unit.curriculum_version_id
   AND version.programme_id = v_student.programme_id
  WHERE curriculum_unit.tenant_id = p_tenant_id
    AND curriculum_unit.curriculum_version_id = v_student.curriculum_version_id
    AND curriculum_unit.stage_number <= v_student.current_stage_number;
  IF v_max_stage IS NULL OR v_required_units = 0 THEN
    RAISE EXCEPTION 'The student curriculum has no mandatory units through the current stage.';
  END IF;
  IF v_required_units <> v_completed_units THEN
    RAISE EXCEPTION 'All mandatory units through the current stage must be completed before progression.';
  END IF;

  v_next_stage := v_student.current_stage_number + 1;
  IF v_student.current_stage_number < v_max_stage THEN
    IF p_target_cohort_id IS NULL THEN
      RAISE EXCEPTION 'Select a class for the next academic stage.';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::TEXT), hashtext(p_target_cohort_id::TEXT));
    SELECT cohort.* INTO v_target_cohort
    FROM public.class_cohorts cohort
    WHERE cohort.tenant_id = p_tenant_id
      AND cohort.id = p_target_cohort_id
      AND cohort.is_active
      AND cohort.programme_id = v_student.programme_id
      AND cohort.curriculum_version_id = v_student.curriculum_version_id
      AND cohort.intake_id = v_student.intake_id
      AND cohort.campus_id = v_student.campus_id
      AND cohort.stage_number = v_next_stage
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Choose an active class matching the student programme, curriculum, intake, campus, and next stage.';
    END IF;
    IF EXISTS (
      SELECT 1
      FROM public.student_class_memberships membership
      WHERE membership.tenant_id = p_tenant_id
        AND membership.student_id = p_student_id
        AND membership.valid_to IS NULL
        AND membership.valid_from > p_effective_date
    ) THEN
      RAISE EXCEPTION 'The progression effective date cannot precede the current class allocation.';
    END IF;
    IF v_student.cohort_id IS DISTINCT FROM p_target_cohort_id
       AND (SELECT count(*) FROM public.student_class_memberships membership
            WHERE membership.tenant_id = p_tenant_id
              AND membership.cohort_id = p_target_cohort_id
              AND membership.valid_to IS NULL) >= v_target_cohort.capacity THEN
      RAISE EXCEPTION 'The selected next-stage class has reached capacity.';
    END IF;

    UPDATE public.student_class_memberships
    SET valid_to = p_effective_date
    WHERE tenant_id = p_tenant_id
      AND student_id = p_student_id
      AND valid_to IS NULL;
    INSERT INTO public.student_class_memberships (
      tenant_id, student_id, cohort_id, valid_from, allocation_reason, allocated_by
    ) VALUES (
      p_tenant_id, p_student_id, p_target_cohort_id, p_effective_date, v_reason, auth.uid()
    );
    UPDATE public.students
    SET current_stage_number = v_next_stage,
        cohort_id = p_target_cohort_id,
        updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_student_id;
    v_outcome := 'advanced';
  ELSE
    IF p_target_cohort_id IS NOT NULL THEN
      RAISE EXCEPTION 'A final-stage student does not require another class allocation.';
    END IF;
    UPDATE public.students
    SET status = 'completed', updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_student_id;
    INSERT INTO public.student_status_history (
      tenant_id, student_id, from_status, to_status, reason, effective_date, changed_by
    ) VALUES (
      p_tenant_id, p_student_id, v_student.status, 'completed', v_reason, p_effective_date, auth.uid()
    );
    INSERT INTO public.student_clearances (tenant_id, student_id)
    SELECT p_tenant_id, p_student_id
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.student_clearances clearance
      WHERE clearance.tenant_id = p_tenant_id
        AND clearance.student_id = p_student_id
        AND clearance.graduation_batch_id IS NULL
    );
    v_next_stage := v_student.current_stage_number;
    v_outcome := 'completed';
  END IF;

  INSERT INTO public.student_academic_progression_records (
    tenant_id, student_id, from_stage_number, to_stage_number, from_cohort_id,
    to_cohort_id, outcome, reason, effective_date, changed_by
  ) VALUES (
    p_tenant_id, p_student_id, v_student.current_stage_number, v_next_stage,
    v_student.cohort_id,
    CASE WHEN v_outcome = 'advanced' THEN p_target_cohort_id ELSE NULL END,
    v_outcome, v_reason, p_effective_date, auth.uid()
  )
  RETURNING id INTO v_progression_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'student.academic_progressed', 'academics',
    'student', p_student_id,
    jsonb_build_object('stage_number', v_student.current_stage_number, 'cohort_id', v_student.cohort_id, 'status', v_student.status),
    jsonb_build_object('stage_number', v_next_stage, 'cohort_id', CASE WHEN v_outcome = 'advanced' THEN p_target_cohort_id ELSE NULL END, 'outcome', v_outcome),
    v_reason
  );

  RETURN v_progression_id;
END;
$$;

REVOKE ALL ON FUNCTION public.list_student_progression_candidates(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.advance_student_academic_stage(UUID, UUID, UUID, TEXT, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_student_progression_candidates(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.advance_student_academic_stage(UUID, UUID, UUID, TEXT, DATE) TO authenticated;
