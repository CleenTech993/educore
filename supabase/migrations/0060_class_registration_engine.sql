CREATE TABLE public.unit_prerequisites (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL,
  prerequisite_unit_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, unit_id, prerequisite_unit_id),
  CHECK (unit_id <> prerequisite_unit_id),
  FOREIGN KEY (tenant_id, unit_id)
    REFERENCES public.units(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, prerequisite_unit_id)
    REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.academic_terms
  ADD COLUMN sequence_number SMALLINT NOT NULL DEFAULT 1
  CHECK (sequence_number BETWEEN 1 AND 20);
ALTER TABLE public.class_cohorts
  ADD COLUMN stage_number SMALLINT NOT NULL DEFAULT 1
  CHECK (stage_number BETWEEN 1 AND 20);
ALTER TABLE public.students
  ADD COLUMN current_stage_number SMALLINT NOT NULL DEFAULT 1
  CHECK (current_stage_number BETWEEN 1 AND 20);

CREATE TABLE public.student_class_memberships (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  cohort_id UUID NOT NULL,
  valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to DATE,
  allocation_reason TEXT NOT NULL,
  allocated_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, student_id, cohort_id, valid_from),
  CHECK (valid_to IS NULL OR valid_to >= valid_from),
  FOREIGN KEY (tenant_id, student_id)
    REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cohort_id)
    REFERENCES public.class_cohorts(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX idx_student_one_active_class
  ON public.student_class_memberships (tenant_id, student_id)
  WHERE valid_to IS NULL;
CREATE INDEX idx_student_class_memberships_cohort
  ON public.student_class_memberships (tenant_id, cohort_id, valid_from);

CREATE OR REPLACE FUNCTION app_security.record_initial_student_class_membership()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.cohort_id IS NOT NULL THEN
    INSERT INTO public.student_class_memberships (
      tenant_id, student_id, cohort_id, valid_from, allocation_reason, allocated_by
    ) VALUES (
      NEW.tenant_id, NEW.id, NEW.cohort_id, NEW.admission_date,
      'Initial class assignment recorded during student registration.', auth.uid()
    )
    ON CONFLICT (tenant_id, student_id, cohort_id, valid_from) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER record_initial_student_class_membership
  AFTER INSERT ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION app_security.record_initial_student_class_membership();

CREATE TABLE public.student_unit_registration_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  action VARCHAR(24) NOT NULL CHECK (action IN ('registered', 'dropped', 'retake', 'completed', 'exempted')),
  reason TEXT NOT NULL,
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, student_id)
    REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id)
    REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id)
    REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.unit_prerequisites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_class_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_unit_registration_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_status_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY student_term_registrations_read
  ON public.student_term_registrations
  FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'academics')
      AND (
        app_security.has_permission(tenant_id, 'students.read')
        OR app_security.has_permission(tenant_id, 'academics.curriculum.manage')
      )
    )
  );
CREATE POLICY student_unit_registrations_read
  ON public.student_unit_registrations
  FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'academics')
      AND (
        app_security.has_permission(tenant_id, 'students.read')
        OR app_security.has_permission(tenant_id, 'academics.curriculum.manage')
      )
    )
  );

CREATE POLICY curriculum_units_read
  ON public.curriculum_units
  FOR SELECT
  USING (app_security.is_tenant_member(tenant_id) AND app_security.is_module_enabled(tenant_id, 'academics'));
CREATE POLICY curriculum_units_manage
  ON public.curriculum_units
  FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
  );

CREATE POLICY unit_prerequisites_read
  ON public.unit_prerequisites
  FOR SELECT
  USING (app_security.is_tenant_member(tenant_id) AND app_security.is_module_enabled(tenant_id, 'academics'));
CREATE POLICY unit_prerequisites_manage
  ON public.unit_prerequisites
  FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
  );

CREATE POLICY student_class_memberships_read
  ON public.student_class_memberships
  FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'academics')
      AND (
        app_security.has_permission(tenant_id, 'academics.cohorts.manage')
        OR app_security.has_permission(tenant_id, 'students.read')
      )
    )
  );
CREATE POLICY student_class_memberships_manage
  ON public.student_class_memberships
  FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.cohorts.manage')
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.cohorts.manage')
  );

CREATE POLICY student_unit_registration_events_read
  ON public.student_unit_registration_events
  FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'academics')
      AND (
        app_security.has_permission(tenant_id, 'students.read')
        OR app_security.has_permission(tenant_id, 'academics.curriculum.manage')
      )
    )
  );
CREATE POLICY student_status_history_read
  ON public.student_status_history
  FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'students')
      AND app_security.has_permission(tenant_id, 'students.read')
    )
  );

INSERT INTO public.student_class_memberships (
  tenant_id, student_id, cohort_id, valid_from, allocation_reason, allocated_by
)
SELECT tenant_id, id, cohort_id, admission_date, 'Historical class allocation preserved during migration.', NULL
FROM public.students
WHERE cohort_id IS NOT NULL
ON CONFLICT (tenant_id, student_id, cohort_id, valid_from) DO NOTHING;

UPDATE public.students student
SET current_stage_number = cohort.stage_number
FROM public.class_cohorts cohort
WHERE cohort.tenant_id = student.tenant_id
  AND cohort.id = student.cohort_id;

CREATE OR REPLACE FUNCTION public.create_class_cohort(
  p_tenant_id UUID,
  p_programme_id UUID,
  p_curriculum_version_id UUID,
  p_intake_id UUID,
  p_campus_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_capacity INTEGER,
  p_stage_number SMALLINT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cohort_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'academics')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.cohorts.manage') THEN
    RAISE EXCEPTION 'Active academics.cohorts.manage access is required.';
  END IF;
  IF p_capacity < 1 OR p_capacity > 1000 OR p_stage_number < 1 OR p_stage_number > 20
     OR length(trim(p_code)) < 2 OR length(trim(p_name)) < 3 THEN
    RAISE EXCEPTION 'Enter a valid class code, name, and capacity.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.programmes programme
    JOIN public.curriculum_versions curriculum
      ON curriculum.tenant_id = programme.tenant_id
      AND curriculum.programme_id = programme.id
      AND curriculum.id = p_curriculum_version_id
      AND curriculum.status = 'active'
    JOIN public.intakes intake
      ON intake.tenant_id = programme.tenant_id
      AND intake.id = p_intake_id
    JOIN public.campuses campus
      ON campus.tenant_id = programme.tenant_id
      AND campus.id = p_campus_id
      AND campus.is_active
    WHERE programme.tenant_id = p_tenant_id
      AND programme.id = p_programme_id
      AND programme.is_active
  ) THEN
    RAISE EXCEPTION 'The programme, active curriculum, intake, and campus must belong to this institution.';
  END IF;

  INSERT INTO public.class_cohorts (
    tenant_id, programme_id, curriculum_version_id, intake_id, campus_id, code, name, capacity, stage_number
  ) VALUES (
    p_tenant_id, p_programme_id, p_curriculum_version_id, p_intake_id, p_campus_id,
    trim(p_code), trim(p_name), p_capacity, p_stage_number
  )
  RETURNING id INTO v_cohort_id;
  RETURN v_cohort_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.allocate_student_to_class(
  p_tenant_id UUID,
  p_student_id UUID,
  p_cohort_id UUID,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_cohort public.class_cohorts%ROWTYPE;
  v_membership_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'academics')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.cohorts.manage') THEN
    RAISE EXCEPTION 'Active academics.cohorts.manage access is required.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'Provide a reason for the class allocation.';
  END IF;

  SELECT * INTO v_student
  FROM public.students
  WHERE tenant_id = p_tenant_id AND id = p_student_id
  FOR UPDATE;
  IF NOT FOUND OR v_student.status NOT IN ('admitted', 'active') THEN
    RAISE EXCEPTION 'Only admitted or active students can be allocated to a class.';
  END IF;

  SELECT * INTO v_cohort
  FROM public.class_cohorts
  WHERE tenant_id = p_tenant_id AND id = p_cohort_id AND is_active
  FOR UPDATE;
  IF NOT FOUND
     OR v_cohort.programme_id <> v_student.programme_id
     OR v_cohort.curriculum_version_id <> v_student.curriculum_version_id
     OR v_cohort.intake_id <> v_student.intake_id
     OR v_cohort.campus_id <> v_student.campus_id
     OR v_cohort.stage_number <> v_student.current_stage_number THEN
    RAISE EXCEPTION 'The class must match the student programme, curriculum, intake, and campus.';
  END IF;

  IF (SELECT count(*) FROM public.student_class_memberships
      WHERE tenant_id = p_tenant_id AND cohort_id = p_cohort_id AND valid_to IS NULL) >= v_cohort.capacity
     AND v_student.cohort_id IS DISTINCT FROM p_cohort_id THEN
    RAISE EXCEPTION 'The selected class has reached its capacity.';
  END IF;
  IF v_student.cohort_id = p_cohort_id THEN
    SELECT id INTO v_membership_id
    FROM public.student_class_memberships
    WHERE tenant_id = p_tenant_id
      AND student_id = p_student_id
      AND cohort_id = p_cohort_id
      AND valid_to IS NULL
    LIMIT 1;
    IF v_membership_id IS NOT NULL THEN
      RETURN v_membership_id;
    END IF;
  END IF;

  UPDATE public.student_class_memberships
  SET valid_to = CURRENT_DATE
  WHERE tenant_id = p_tenant_id AND student_id = p_student_id AND valid_to IS NULL;

  INSERT INTO public.student_class_memberships (
    tenant_id, student_id, cohort_id, valid_from, allocation_reason, allocated_by
  ) VALUES (
    p_tenant_id, p_student_id, p_cohort_id, CURRENT_DATE, trim(p_reason), auth.uid()
  )
  RETURNING id INTO v_membership_id;

  UPDATE public.students
  SET cohort_id = p_cohort_id, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_student_id;

  RETURN v_membership_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_student_for_term_units(
  p_tenant_id UUID,
  p_student_id UUID,
  p_academic_term_id UUID,
  p_cohort_id UUID,
  p_unit_ids UUID[],
  p_reason TEXT DEFAULT 'Student academic registration'
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_term public.academic_terms%ROWTYPE;
  v_term_registration_id UUID;
  v_unit_id UUID;
  v_registration public.student_unit_registrations%ROWTYPE;
  v_missing_prerequisite UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'academics')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'academics.curriculum.manage')
       OR app_security.has_permission(p_tenant_id, 'students.manage')
     ) THEN
    RAISE EXCEPTION 'Academic unit-registration permission is required.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'Provide a reason for the unit registration.';
  END IF;
  IF COALESCE(cardinality(p_unit_ids), 0) = 0 THEN
    RAISE EXCEPTION 'Select at least one unit to register.';
  END IF;
  IF cardinality(p_unit_ids) <> (
    SELECT count(DISTINCT selected_unit)
    FROM unnest(p_unit_ids) AS units(selected_unit)
  ) THEN
    RAISE EXCEPTION 'A unit cannot be selected more than once.';
  END IF;

  SELECT * INTO v_student
  FROM public.students
  WHERE tenant_id = p_tenant_id AND id = p_student_id
  FOR UPDATE;
  IF NOT FOUND OR v_student.status NOT IN ('admitted', 'active') THEN
    RAISE EXCEPTION 'Only admitted or active students can register for units.';
  END IF;

  SELECT * INTO v_term
  FROM public.academic_terms
  WHERE tenant_id = p_tenant_id AND id = p_academic_term_id
  FOR UPDATE;
  IF NOT FOUND OR NOT v_term.registration_open THEN
    RAISE EXCEPTION 'Registration is not open for the selected academic term.';
  END IF;

  IF p_cohort_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.class_cohorts cohort
    WHERE cohort.tenant_id = p_tenant_id
      AND cohort.id = p_cohort_id
      AND cohort.is_active
      AND cohort.programme_id = v_student.programme_id
      AND cohort.curriculum_version_id = v_student.curriculum_version_id
      AND cohort.intake_id = v_student.intake_id
      AND cohort.stage_number = v_student.current_stage_number
  ) THEN
    RAISE EXCEPTION 'The selected class does not match the student programme, curriculum, and intake.';
  END IF;

  INSERT INTO public.student_term_registrations (
    tenant_id, student_id, academic_term_id, cohort_id, registration_status, registered_by, registered_at
  ) VALUES (
    p_tenant_id, p_student_id, p_academic_term_id, p_cohort_id, 'registered', auth.uid(), now()
  )
  ON CONFLICT (tenant_id, student_id, academic_term_id)
  DO UPDATE SET
    cohort_id = EXCLUDED.cohort_id,
    registration_status = 'registered',
    registered_by = EXCLUDED.registered_by,
    registered_at = EXCLUDED.registered_at
  RETURNING id INTO v_term_registration_id;

  FOREACH v_unit_id IN ARRAY p_unit_ids LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM public.curriculum_units curriculum_unit
      WHERE curriculum_unit.tenant_id = p_tenant_id
        AND curriculum_unit.curriculum_version_id = v_student.curriculum_version_id
        AND curriculum_unit.unit_id = v_unit_id
        AND curriculum_unit.stage_number = v_student.current_stage_number
        AND curriculum_unit.term_sequence = v_term.sequence_number
    ) THEN
      RAISE EXCEPTION 'Unit % is not included in the student curriculum version.', v_unit_id;
    END IF;

    SELECT prerequisite.prerequisite_unit_id INTO v_missing_prerequisite
    FROM public.unit_prerequisites prerequisite
    WHERE prerequisite.tenant_id = p_tenant_id
      AND prerequisite.unit_id = v_unit_id
      AND NOT EXISTS (
        SELECT 1
        FROM public.student_unit_registrations completed
        WHERE completed.tenant_id = p_tenant_id
          AND completed.student_id = p_student_id
          AND completed.unit_id = prerequisite.prerequisite_unit_id
          AND completed.status = 'completed'
      )
    LIMIT 1;
    IF v_missing_prerequisite IS NOT NULL THEN
      RAISE EXCEPTION 'Complete prerequisite unit % before registering for unit %.',
        v_missing_prerequisite, v_unit_id;
    END IF;

    SELECT * INTO v_registration
    FROM public.student_unit_registrations
    WHERE tenant_id = p_tenant_id
      AND student_id = p_student_id
      AND academic_term_id = p_academic_term_id
      AND unit_id = v_unit_id
    FOR UPDATE;

    IF FOUND AND v_registration.status NOT IN ('dropped', 'retake') THEN
      RAISE EXCEPTION 'Unit % is already registered for this academic term.', v_unit_id;
    END IF;

    INSERT INTO public.student_unit_registrations (
      tenant_id, student_id, term_registration_id, academic_term_id, unit_id, attempt_number, status
    ) VALUES (
      p_tenant_id, p_student_id, v_term_registration_id, p_academic_term_id,
      v_unit_id, COALESCE(v_registration.attempt_number, 0) + 1, 'registered'
    )
    ON CONFLICT (tenant_id, student_id, academic_term_id, unit_id)
    DO UPDATE SET
      term_registration_id = EXCLUDED.term_registration_id,
      attempt_number = EXCLUDED.attempt_number,
      status = 'registered';

    INSERT INTO public.student_unit_registration_events (
      tenant_id, student_id, academic_term_id, unit_id, action, reason, actor_user_id
    ) VALUES (
      p_tenant_id, p_student_id, p_academic_term_id, v_unit_id, 'registered', trim(p_reason), auth.uid()
    );
    v_registration := NULL;
    v_missing_prerequisite := NULL;
  END LOOP;

  RETURN v_term_registration_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_student_status(
  p_tenant_id UUID,
  p_student_id UUID,
  p_from_status student_status,
  p_to_status student_status,
  p_reason TEXT,
  p_effective_date DATE DEFAULT CURRENT_DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'students')
     OR NOT app_security.has_permission(p_tenant_id, 'students.manage') THEN
    RAISE EXCEPTION 'Active students.manage access is required.';
  END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 5 OR p_effective_date > CURRENT_DATE THEN
    RAISE EXCEPTION 'Provide a valid reason and effective date for the status change.';
  END IF;

  SELECT * INTO v_student
  FROM public.students
  WHERE tenant_id = p_tenant_id AND id = p_student_id
  FOR UPDATE;
  IF NOT FOUND OR v_student.status <> p_from_status THEN
    RAISE EXCEPTION 'The student record changed; refresh the page before retrying.';
  END IF;
  IF NOT (
    (p_from_status = 'admitted' AND p_to_status IN ('active', 'deferred', 'withdrawn'))
    OR (p_from_status = 'active' AND p_to_status IN ('deferred', 'suspended', 'withdrawn', 'completed'))
    OR (p_from_status = 'deferred' AND p_to_status IN ('active', 'withdrawn'))
    OR (p_from_status = 'suspended' AND p_to_status IN ('active', 'withdrawn'))
    OR (p_from_status = 'completed' AND p_to_status = 'graduated')
  ) THEN
    RAISE EXCEPTION 'This student status transition is not permitted.';
  END IF;

  UPDATE public.students
  SET status = p_to_status, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_student_id;
  INSERT INTO public.student_status_history (
    tenant_id, student_id, from_status, to_status, reason, effective_date, changed_by
  ) VALUES (
    p_tenant_id, p_student_id, p_from_status, p_to_status, trim(p_reason), p_effective_date, auth.uid()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_class_cohort(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, INTEGER, SMALLINT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_class_cohort(UUID, UUID, UUID, UUID, UUID, TEXT, TEXT, INTEGER, SMALLINT) TO authenticated;
REVOKE ALL ON FUNCTION public.allocate_student_to_class(UUID, UUID, UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_student_to_class(UUID, UUID, UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.register_student_for_term_units(UUID, UUID, UUID, UUID, UUID[], TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_student_for_term_units(UUID, UUID, UUID, UUID, UUID[], TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.transition_student_status(UUID, UUID, student_status, student_status, TEXT, DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transition_student_status(UUID, UUID, student_status, student_status, TEXT, DATE) TO authenticated;
