CREATE INDEX idx_timetable_slots_conflicts
  ON public.timetable_slots (tenant_id, academic_term_id, day_of_week, start_time, end_time);

ALTER TABLE public.trainer_unit_allocations
  ADD CONSTRAINT uq_trainer_unit_allocations_tenant_id UNIQUE (tenant_id, id);
ALTER TABLE public.timetable_slots
  ADD CONSTRAINT uq_timetable_slots_tenant_id UNIQUE (tenant_id, id);

CREATE TABLE public.trainer_unit_allocation_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  allocation_id UUID NOT NULL,
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  action VARCHAR(16) NOT NULL CHECK (action IN ('created', 'updated')),
  previous_values JSONB,
  new_values JSONB NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, allocation_id)
    REFERENCES public.trainer_unit_allocations(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.timetable_slot_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  timetable_slot_id UUID NOT NULL,
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  action VARCHAR(16) NOT NULL CHECK (action IN ('created', 'updated')),
  previous_values JSONB,
  new_values JSONB NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, timetable_slot_id)
    REFERENCES public.timetable_slots(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_trainer_allocation_events_history
  ON public.trainer_unit_allocation_events (tenant_id, allocation_id, created_at DESC);
CREATE INDEX idx_timetable_slot_events_history
  ON public.timetable_slot_events (tenant_id, timetable_slot_id, created_at DESC);

ALTER TABLE public.trainer_unit_allocation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_slot_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY trainer_unit_allocations_read
  ON public.trainer_unit_allocations
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'timetable')
    AND (
      app_security.has_permission(tenant_id, 'timetable.manage')
      OR trainer_user_id = auth.uid()
    )
  );
CREATE POLICY timetable_slots_read
  ON public.timetable_slots
  FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'timetable')
    AND (
      (
        app_security.is_tenant_member(tenant_id)
        AND app_security.has_permission(tenant_id, 'timetable.manage')
      )
      OR EXISTS (
        SELECT 1
        FROM public.trainer_unit_allocations allocation
        WHERE allocation.tenant_id = timetable_slots.tenant_id
          AND allocation.academic_term_id = timetable_slots.academic_term_id
          AND allocation.cohort_id = timetable_slots.cohort_id
          AND allocation.unit_id = timetable_slots.unit_id
          AND allocation.staff_id = timetable_slots.trainer_staff_id
          AND allocation.trainer_user_id = auth.uid()
      )
      OR (
        timetable_slots.is_published
        AND EXISTS (
          SELECT 1
          FROM public.students student
          WHERE student.tenant_id = timetable_slots.tenant_id
            AND student.cohort_id = timetable_slots.cohort_id
            AND app_security.is_student_self(student.tenant_id, student.id)
        )
      )
    )
  );
CREATE POLICY trainer_unit_allocation_events_read
  ON public.trainer_unit_allocation_events
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'timetable')
    AND app_security.has_permission(tenant_id, 'timetable.manage')
  );
CREATE POLICY timetable_slot_events_read
  ON public.timetable_slot_events
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'timetable')
    AND app_security.has_permission(tenant_id, 'timetable.manage')
  );

REVOKE INSERT, UPDATE, DELETE ON public.trainer_unit_allocations, public.timetable_slots FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.trainer_unit_allocation_events, public.timetable_slot_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.trainer_unit_allocations, public.timetable_slots,
  public.trainer_unit_allocation_events, public.timetable_slot_events TO authenticated;

CREATE OR REPLACE FUNCTION public.list_timetable_trainers(p_tenant_id UUID)
RETURNS TABLE (
  staff_id UUID,
  user_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  department_id UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'timetable')
     OR NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'Active timetable.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT staff.id, staff.user_id, staff.staff_number, staff.first_name,
         staff.last_name, staff.department_id
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
    AND staff.is_trainer
    AND staff.status = 'active'
    AND staff.user_id IS NOT NULL
  ORDER BY staff.first_name, staff.last_name, staff.staff_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_trainer_unit_allocations(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  academic_term_id UUID,
  staff_id UUID,
  trainer_user_id UUID,
  cohort_id UUID,
  unit_id UUID,
  weekly_hours INTEGER,
  trainer_name TEXT,
  staff_number VARCHAR
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'timetable')
     OR NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'Active timetable.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT allocation.id, allocation.tenant_id, allocation.academic_term_id,
         allocation.staff_id, allocation.trainer_user_id, allocation.cohort_id,
         allocation.unit_id, allocation.weekly_hours,
         staff.first_name || ' ' || staff.last_name, staff.staff_number
  FROM public.trainer_unit_allocations allocation
  JOIN public.staff_profiles staff
    ON staff.tenant_id = allocation.tenant_id AND staff.id = allocation.staff_id
  WHERE allocation.tenant_id = p_tenant_id
  ORDER BY allocation.academic_term_id, staff.first_name, staff.last_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_trainer_unit_allocation(
  p_tenant_id UUID,
  p_academic_term_id UUID,
  p_staff_id UUID,
  p_cohort_id UUID,
  p_unit_id UUID,
  p_weekly_hours INTEGER,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff public.staff_profiles%ROWTYPE;
  v_allocation public.trainer_unit_allocations%ROWTYPE;
  v_action TEXT := 'created';
  v_scheduled_hours INTERVAL;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'timetable')
     OR NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'Active timetable.manage access is required.';
  END IF;
  IF p_weekly_hours NOT BETWEEN 1 AND 60
     OR length(trim(COALESCE(p_reason, ''))) < 5 THEN
    RAISE EXCEPTION 'Provide weekly hours between 1 and 60 and a reason of at least five characters.';
  END IF;

  SELECT * INTO v_staff
  FROM public.staff_profiles
  WHERE tenant_id = p_tenant_id
    AND id = p_staff_id
    AND is_trainer
    AND status = 'active'
    AND user_id IS NOT NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Select an active trainer with a linked staff account.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.academic_terms term
    JOIN public.class_cohorts cohort
      ON cohort.tenant_id = term.tenant_id
      AND cohort.id = p_cohort_id
      AND cohort.is_active
    JOIN public.curriculum_units curriculum_unit
      ON curriculum_unit.tenant_id = cohort.tenant_id
      AND curriculum_unit.curriculum_version_id = cohort.curriculum_version_id
      AND curriculum_unit.unit_id = p_unit_id
      AND curriculum_unit.stage_number = cohort.stage_number
      AND curriculum_unit.term_sequence = term.sequence_number
    WHERE term.tenant_id = p_tenant_id
      AND term.id = p_academic_term_id
  ) THEN
    RAISE EXCEPTION 'The term, class and unit must match the cohort curriculum and stage.';
  END IF;

  SELECT * INTO v_allocation
  FROM public.trainer_unit_allocations
  WHERE tenant_id = p_tenant_id
    AND academic_term_id = p_academic_term_id
    AND cohort_id = p_cohort_id
    AND unit_id = p_unit_id
  FOR UPDATE;

  IF FOUND THEN
    v_action := 'updated';
    IF v_allocation.staff_id <> p_staff_id
       AND EXISTS (
         SELECT 1
         FROM public.timetable_slots slot
         WHERE slot.tenant_id = p_tenant_id
           AND slot.academic_term_id = p_academic_term_id
           AND slot.cohort_id = p_cohort_id
           AND slot.unit_id = p_unit_id
           AND slot.trainer_staff_id = v_allocation.staff_id
       ) THEN
      RAISE EXCEPTION 'Reschedule existing timetable slots before changing the allocated trainer.';
    END IF;
    SELECT COALESCE(sum(slot.end_time - slot.start_time), INTERVAL '0')
    INTO v_scheduled_hours
    FROM public.timetable_slots slot
    WHERE slot.tenant_id = p_tenant_id
      AND slot.academic_term_id = p_academic_term_id
      AND slot.cohort_id = p_cohort_id
      AND slot.unit_id = p_unit_id
      AND slot.trainer_staff_id = v_allocation.staff_id;
    IF v_scheduled_hours > make_interval(hours => p_weekly_hours) THEN
      RAISE EXCEPTION 'Weekly hours cannot be reduced below the duration of scheduled sessions.';
    END IF;
    UPDATE public.trainer_unit_allocations
    SET staff_id = p_staff_id,
        trainer_user_id = v_staff.user_id,
        weekly_hours = p_weekly_hours
    WHERE tenant_id = p_tenant_id AND id = v_allocation.id;
  ELSE
    INSERT INTO public.trainer_unit_allocations (
      tenant_id, academic_term_id, staff_id, trainer_user_id,
      cohort_id, unit_id, weekly_hours
    ) VALUES (
      p_tenant_id, p_academic_term_id, p_staff_id, v_staff.user_id,
      p_cohort_id, p_unit_id, p_weekly_hours
    )
    RETURNING * INTO v_allocation;
  END IF;

  INSERT INTO public.trainer_unit_allocation_events (
    tenant_id, allocation_id, actor_user_id, action, previous_values, new_values, reason
  ) VALUES (
    p_tenant_id,
    v_allocation.id,
    auth.uid(),
    v_action,
    CASE WHEN v_action = 'updated' THEN to_jsonb(v_allocation) ELSE NULL END,
    jsonb_build_object(
      'academic_term_id', p_academic_term_id,
      'staff_id', p_staff_id,
      'trainer_user_id', v_staff.user_id,
      'cohort_id', p_cohort_id,
      'unit_id', p_unit_id,
      'weekly_hours', p_weekly_hours
    ),
    trim(p_reason)
  );
  RETURN v_allocation.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_timetable_slot(
  p_tenant_id UUID,
  p_slot_id UUID,
  p_expected_revision INTEGER,
  p_academic_term_id UUID,
  p_cohort_id UUID,
  p_unit_id UUID,
  p_trainer_staff_id UUID,
  p_facility_id UUID,
  p_day_of_week INTEGER,
  p_start_time TIME,
  p_end_time TIME,
  p_session_type TEXT,
  p_is_published BOOLEAN,
  p_override_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slot public.timetable_slots%ROWTYPE;
  v_previous_slot public.timetable_slots%ROWTYPE;
  v_conflicts JSONB;
  v_weekly_hours INTEGER;
  v_scheduled_hours INTERVAL;
  v_facility_capacity INTEGER;
  v_facility_type VARCHAR(32);
  v_cohort_size INTEGER;
  v_reason TEXT := NULLIF(trim(COALESCE(p_override_reason, '')), '');
  v_slot_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'timetable')
     OR NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'Active timetable.manage access is required.';
  END IF;
  IF p_day_of_week NOT BETWEEN 1 AND 7
     OR p_start_time >= p_end_time
     OR p_session_type NOT IN ('theory', 'practical', 'workshop', 'tutorial') THEN
    RAISE EXCEPTION 'Enter a valid day, time range and session type.';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtext(p_tenant_id::TEXT),
    hashtext(p_academic_term_id::TEXT || ':' || p_day_of_week::TEXT)
  );

  IF p_slot_id IS NOT NULL THEN
    SELECT * INTO v_slot
    FROM public.timetable_slots
    WHERE tenant_id = p_tenant_id AND id = p_slot_id
    FOR UPDATE;
    IF NOT FOUND OR p_expected_revision IS NULL OR v_slot.revision_number <> p_expected_revision THEN
      RAISE EXCEPTION 'This timetable slot changed. Refresh the timetable before saving.';
    END IF;
    v_previous_slot := v_slot;
  ELSIF p_expected_revision IS NOT NULL THEN
    RAISE EXCEPTION 'A revision number cannot be supplied when creating a timetable slot.';
  END IF;

  SELECT allocation.weekly_hours, facility.capacity, facility.facility_type
    INTO v_weekly_hours, v_facility_capacity, v_facility_type
    FROM public.trainer_unit_allocations allocation
    JOIN public.staff_profiles staff
      ON staff.tenant_id = allocation.tenant_id AND staff.id = allocation.staff_id
    JOIN public.class_cohorts cohort
      ON cohort.tenant_id = allocation.tenant_id AND cohort.id = allocation.cohort_id
    JOIN public.facilities facility
      ON facility.tenant_id = cohort.tenant_id
      AND facility.id = p_facility_id
      AND facility.campus_id = cohort.campus_id
      AND facility.is_active
    WHERE allocation.tenant_id = p_tenant_id
      AND allocation.academic_term_id = p_academic_term_id
      AND allocation.cohort_id = p_cohort_id
      AND allocation.unit_id = p_unit_id
      AND allocation.staff_id = p_trainer_staff_id
      AND staff.is_trainer
      AND staff.status = 'active'
      AND cohort.is_active
    FOR UPDATE OF allocation;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The trainer must be allocated to this active class and unit, and the room must be active on the same campus.';
  END IF;

  SELECT count(*) INTO v_cohort_size
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.cohort_id = p_cohort_id
    AND student.status IN ('admitted', 'active');
  IF v_cohort_size > v_facility_capacity THEN
    RAISE EXCEPTION 'The selected room capacity is smaller than the current class size.';
  END IF;
  IF p_session_type IN ('practical', 'workshop')
     AND v_facility_type NOT IN ('workshop', 'laboratory', 'computer_lab') THEN
    RAISE EXCEPTION 'Practical and workshop sessions require a workshop or laboratory facility.';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'slot_id', slot.id,
    'conflict_type', CASE
      WHEN slot.facility_id = p_facility_id THEN 'facility_conflict'
      WHEN slot.trainer_staff_id = p_trainer_staff_id THEN 'trainer_conflict'
      ELSE 'cohort_conflict'
    END,
    'start_time', slot.start_time,
    'end_time', slot.end_time
  )), '[]'::jsonb)
  INTO v_conflicts
  FROM public.timetable_slots slot
  WHERE slot.tenant_id = p_tenant_id
    AND slot.academic_term_id = p_academic_term_id
    AND slot.day_of_week = p_day_of_week
    AND (p_slot_id IS NULL OR slot.id <> p_slot_id)
    AND slot.start_time < p_end_time
    AND slot.end_time > p_start_time
    AND (
      slot.facility_id = p_facility_id
      OR slot.trainer_staff_id = p_trainer_staff_id
      OR slot.cohort_id = p_cohort_id
    );

  IF jsonb_array_length(v_conflicts) > 0
     AND (v_reason IS NULL OR length(v_reason) < 10) THEN
    RAISE EXCEPTION 'Timetable conflicts require an override reason of at least ten characters: %', v_conflicts;
  END IF;

  SELECT COALESCE(sum(slot.end_time - slot.start_time), INTERVAL '0')
  INTO v_scheduled_hours
  FROM public.timetable_slots slot
  WHERE slot.tenant_id = p_tenant_id
    AND slot.academic_term_id = p_academic_term_id
    AND slot.cohort_id = p_cohort_id
    AND slot.unit_id = p_unit_id
    AND slot.trainer_staff_id = p_trainer_staff_id
    AND (p_slot_id IS NULL OR slot.id <> p_slot_id);
  IF v_scheduled_hours + (p_end_time - p_start_time) > make_interval(hours => v_weekly_hours) THEN
    RAISE EXCEPTION 'Scheduled sessions exceed the trainer allocation of % weekly hours.', v_weekly_hours;
  END IF;

  IF p_slot_id IS NULL THEN
    INSERT INTO public.timetable_slots (
      tenant_id, academic_term_id, cohort_id, unit_id, trainer_staff_id,
      facility_id, day_of_week, start_time, end_time, session_type,
      is_published, conflict_override_reason, override_approved_by
    ) VALUES (
      p_tenant_id, p_academic_term_id, p_cohort_id, p_unit_id, p_trainer_staff_id,
      p_facility_id, p_day_of_week, p_start_time, p_end_time, p_session_type,
      p_is_published, CASE WHEN jsonb_array_length(v_conflicts) > 0 THEN v_reason ELSE NULL END,
      CASE WHEN jsonb_array_length(v_conflicts) > 0 THEN auth.uid() ELSE NULL END
    )
    RETURNING id INTO v_slot_id;
    SELECT * INTO v_slot FROM public.timetable_slots WHERE id = v_slot_id;
  ELSE
    UPDATE public.timetable_slots
    SET academic_term_id = p_academic_term_id,
        cohort_id = p_cohort_id,
        unit_id = p_unit_id,
        trainer_staff_id = p_trainer_staff_id,
        facility_id = p_facility_id,
        day_of_week = p_day_of_week,
        start_time = p_start_time,
        end_time = p_end_time,
        session_type = p_session_type,
        is_published = p_is_published,
        conflict_override_reason = CASE WHEN jsonb_array_length(v_conflicts) > 0 THEN v_reason ELSE NULL END,
        override_approved_by = CASE WHEN jsonb_array_length(v_conflicts) > 0 THEN auth.uid() ELSE NULL END,
        revision_number = revision_number + 1
    WHERE tenant_id = p_tenant_id AND id = p_slot_id
    RETURNING * INTO v_slot;
    v_slot_id := v_slot.id;
  END IF;

  INSERT INTO public.timetable_slot_events (
    tenant_id, timetable_slot_id, actor_user_id, action, previous_values, new_values, reason
  ) VALUES (
    p_tenant_id, v_slot_id, auth.uid(),
    CASE WHEN p_slot_id IS NULL THEN 'created' ELSE 'updated' END,
    CASE WHEN p_slot_id IS NULL THEN NULL ELSE to_jsonb(v_previous_slot) END,
    jsonb_build_object(
      'academic_term_id', p_academic_term_id,
      'cohort_id', p_cohort_id,
      'unit_id', p_unit_id,
      'trainer_staff_id', p_trainer_staff_id,
      'facility_id', p_facility_id,
      'day_of_week', p_day_of_week,
      'start_time', p_start_time,
      'end_time', p_end_time,
      'session_type', p_session_type,
      'is_published', p_is_published,
      'conflict_override_reason', v_reason
    ),
    v_reason
  );
  RETURN v_slot_id;
END;
$$;

REVOKE ALL ON FUNCTION public.list_timetable_trainers(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_trainer_unit_allocations(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_trainer_unit_allocation(UUID, UUID, UUID, UUID, UUID, INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_timetable_slot(UUID, UUID, INTEGER, UUID, UUID, UUID, UUID, UUID, INTEGER, TIME, TIME, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_timetable_conflicts(UUID, UUID, UUID, UUID, UUID, INTEGER, TIME, TIME, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_timetable_trainers(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_trainer_unit_allocations(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_trainer_unit_allocation(UUID, UUID, UUID, UUID, UUID, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_timetable_slot(UUID, UUID, INTEGER, UUID, UUID, UUID, UUID, UUID, INTEGER, TIME, TIME, TEXT, BOOLEAN, TEXT) TO authenticated;
