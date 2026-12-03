CREATE TABLE public.institution_acting_appointments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  office_id UUID NOT NULL,
  substantive_membership_id UUID,
  acting_membership_id UUID NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'approved'
    CHECK (status IN ('approved', 'cancelled')),
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_by UUID REFERENCES public.user_profiles(id),
  cancelled_at TIMESTAMPTZ,
  cancellation_reason TEXT,
  FOREIGN KEY (tenant_id, office_id)
    REFERENCES public.institution_offices(tenant_id, id),
  FOREIGN KEY (tenant_id, substantive_membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id),
  FOREIGN KEY (tenant_id, acting_membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id),
  CHECK (ends_on >= starts_on),
  CHECK (substantive_membership_id IS NULL OR substantive_membership_id <> acting_membership_id),
  CHECK (
    (status = 'approved' AND cancelled_by IS NULL AND cancelled_at IS NULL)
    OR (status = 'cancelled' AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
  ),
  CHECK (length(trim(reason)) BETWEEN 5 AND 1000)
);

CREATE INDEX idx_acting_appointments_office_dates
  ON public.institution_acting_appointments(tenant_id, office_id, starts_on, ends_on);
CREATE INDEX idx_acting_appointments_acting_member
  ON public.institution_acting_appointments(tenant_id, acting_membership_id, starts_on, ends_on);

ALTER TABLE public.institution_acting_appointments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.institution_acting_appointments TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.institution_acting_appointments FROM anon, authenticated;

CREATE POLICY "acting_appointments_read_structure_managers"
  ON public.institution_acting_appointments FOR SELECT
  USING (app_security.has_permission(tenant_id, 'institution.structure.manage'));

CREATE OR REPLACE FUNCTION public.list_institution_acting_appointments(p_tenant_id UUID)
RETURNS TABLE (
  appointment_id UUID,
  office_id UUID,
  office_name TEXT,
  substantive_membership_id UUID,
  substantive_name TEXT,
  acting_membership_id UUID,
  acting_name TEXT,
  starts_on DATE,
  ends_on DATE,
  reason TEXT,
  status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'institution.structure.manage') THEN
    RAISE EXCEPTION 'Forbidden: institution structure management permission required.';
  END IF;

  RETURN QUERY
  SELECT
    appointment.id,
    appointment.office_id,
    office.name::TEXT,
    appointment.substantive_membership_id,
    substantive_profile.full_name::TEXT,
    appointment.acting_membership_id,
    acting_profile.full_name::TEXT,
    appointment.starts_on,
    appointment.ends_on,
    appointment.reason::TEXT,
    CASE
      WHEN appointment.status = 'cancelled' THEN 'cancelled'
      WHEN appointment.ends_on < CURRENT_DATE THEN 'completed'
      WHEN appointment.starts_on > CURRENT_DATE THEN 'scheduled'
      ELSE 'active'
    END::TEXT
  FROM public.institution_acting_appointments appointment
  JOIN public.institution_offices office
    ON office.tenant_id = appointment.tenant_id AND office.id = appointment.office_id
  LEFT JOIN public.tenant_memberships substantive
    ON substantive.tenant_id = appointment.tenant_id
      AND substantive.id = appointment.substantive_membership_id
  LEFT JOIN public.user_profiles substantive_profile ON substantive_profile.id = substantive.user_id
  JOIN public.tenant_memberships acting
    ON acting.tenant_id = appointment.tenant_id
      AND acting.id = appointment.acting_membership_id
  JOIN public.user_profiles acting_profile ON acting_profile.id = acting.user_id
  WHERE appointment.tenant_id = p_tenant_id
  ORDER BY appointment.starts_on DESC, office.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institution_acting_appointment(
  p_tenant_id UUID,
  p_office_id UUID,
  p_substantive_membership_id UUID,
  p_acting_membership_id UUID,
  p_starts_on DATE,
  p_ends_on DATE,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_appointment_id UUID;
  v_reason TEXT := trim(coalesce(p_reason, ''));
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'institution.structure.manage') THEN
    RAISE EXCEPTION 'Forbidden: institution structure management permission required.';
  END IF;
  PERFORM 1 FROM public.institutions WHERE id = p_tenant_id FOR UPDATE;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required.';
  END IF;
  IF p_starts_on IS NULL OR p_ends_on IS NULL
     OR p_starts_on < CURRENT_DATE OR p_ends_on < p_starts_on THEN
    RAISE EXCEPTION 'Choose a start date today or later and an end date on or after the start date.';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'Enter an appointment reason between 5 and 1000 characters.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.institution_offices office
    WHERE office.tenant_id = p_tenant_id AND office.id = p_office_id AND office.is_active
  ) THEN
    RAISE EXCEPTION 'The office must be active and belong to this institution.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.tenant_memberships acting
    JOIN public.tenant_roles role
      ON role.tenant_id = acting.tenant_id AND role.id = acting.role_id
    WHERE acting.tenant_id = p_tenant_id
      AND acting.id = p_acting_membership_id
      AND acting.status = 'active'
      AND role.code NOT IN ('student', 'guardian')
  ) THEN
    RAISE EXCEPTION 'The acting person must be an active staff membership in this institution.';
  END IF;
  IF p_substantive_membership_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.tenant_memberships substantive
    JOIN public.tenant_roles role
      ON role.tenant_id = substantive.tenant_id AND role.id = substantive.role_id
    JOIN public.tenant_membership_org_assignments assignment
      ON assignment.tenant_id = substantive.tenant_id
        AND assignment.membership_id = substantive.id
        AND assignment.office_id = p_office_id
    WHERE substantive.tenant_id = p_tenant_id
      AND substantive.id = p_substantive_membership_id
      AND substantive.status = 'active'
      AND role.code NOT IN ('student', 'guardian')
      AND substantive.id <> p_acting_membership_id
  ) THEN
    RAISE EXCEPTION 'The substantive office holder must be active staff assigned to this office and differ from the acting person.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_acting_appointments existing
    WHERE existing.tenant_id = p_tenant_id
      AND existing.office_id = p_office_id
      AND existing.status = 'approved'
      AND existing.starts_on <= p_ends_on
      AND existing.ends_on >= p_starts_on
  ) THEN
    RAISE EXCEPTION 'This office already has an acting appointment that overlaps the selected dates.';
  END IF;

  INSERT INTO public.institution_acting_appointments (
    tenant_id, office_id, substantive_membership_id, acting_membership_id,
    starts_on, ends_on, reason, created_by
  ) VALUES (
    p_tenant_id, p_office_id, p_substantive_membership_id, p_acting_membership_id,
    p_starts_on, p_ends_on, v_reason, v_actor
  )
  RETURNING id INTO v_appointment_id;

  SELECT role.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id AND membership.user_id = v_actor AND membership.status = 'active'
  LIMIT 1;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, new_values, reason, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, COALESCE(v_actor_role, 'institution_structure_manager'),
    'institution.acting_appointment_created', 'institutions',
    'institution_acting_appointment', v_appointment_id,
    jsonb_build_object(
      'office_id', p_office_id,
      'substantive_membership_id', p_substantive_membership_id,
      'acting_membership_id', p_acting_membership_id,
      'starts_on', p_starts_on,
      'ends_on', p_ends_on
    ),
    v_reason, false
  );

  RETURN v_appointment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_institution_acting_appointment(
  p_tenant_id UUID,
  p_appointment_id UUID,
  p_cancellation_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_old_values JSONB;
  v_cancellation_reason TEXT := trim(coalesce(p_cancellation_reason, ''));
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'institution.structure.manage') THEN
    RAISE EXCEPTION 'Forbidden: institution structure management permission required.';
  END IF;
  PERFORM 1 FROM public.institutions WHERE id = p_tenant_id FOR UPDATE;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required.';
  END IF;
  IF length(v_cancellation_reason) < 5 OR length(v_cancellation_reason) > 1000 THEN
    RAISE EXCEPTION 'Enter a cancellation reason between 5 and 1000 characters.';
  END IF;

  SELECT jsonb_build_object(
    'office_id', appointment.office_id,
    'acting_membership_id', appointment.acting_membership_id,
    'starts_on', appointment.starts_on,
    'ends_on', appointment.ends_on,
    'reason', appointment.reason
  )
  INTO v_old_values
  FROM public.institution_acting_appointments appointment
  WHERE appointment.tenant_id = p_tenant_id
    AND appointment.id = p_appointment_id
    AND appointment.status = 'approved'
    AND appointment.ends_on >= CURRENT_DATE
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The acting appointment does not exist, has ended, or is already cancelled.';
  END IF;

  UPDATE public.institution_acting_appointments
  SET status = 'cancelled',
      cancelled_by = v_actor,
      cancelled_at = now(),
      cancellation_reason = v_cancellation_reason
  WHERE tenant_id = p_tenant_id AND id = p_appointment_id;

  SELECT role.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id AND membership.user_id = v_actor AND membership.status = 'active'
  LIMIT 1;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, COALESCE(v_actor_role, 'institution_structure_manager'),
    'institution.acting_appointment_cancelled', 'institutions',
    'institution_acting_appointment', p_appointment_id,
    v_old_values,
    jsonb_build_object('status', 'cancelled'),
    v_cancellation_reason, false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_institution_acting_appointments(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institution_acting_appointment(UUID, UUID, UUID, UUID, DATE, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_institution_acting_appointment(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_institution_acting_appointments(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_institution_acting_appointment(UUID, UUID, UUID, UUID, DATE, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_institution_acting_appointment(UUID, UUID, TEXT) TO authenticated;
