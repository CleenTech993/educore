CREATE TABLE public.institution_offices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  office_type VARCHAR(32) NOT NULL DEFAULT 'other'
    CHECK (office_type IN ('executive', 'administration', 'academic', 'finance', 'human_resources', 'student_services', 'operations', 'other')),
  parent_office_id UUID,
  campus_id UUID,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, parent_office_id)
    REFERENCES public.institution_offices(tenant_id, id),
  FOREIGN KEY (tenant_id, campus_id)
    REFERENCES public.campuses(tenant_id, id)
);

CREATE TABLE public.tenant_membership_org_assignments (
  tenant_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  office_id UUID,
  reports_to_membership_id UUID REFERENCES public.tenant_memberships(id) ON DELETE SET NULL,
  assigned_by UUID REFERENCES public.user_profiles(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, membership_id),
  FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, office_id)
    REFERENCES public.institution_offices(tenant_id, id),
  CHECK (reports_to_membership_id IS NULL OR reports_to_membership_id <> membership_id)
);

CREATE INDEX idx_institution_offices_parent ON public.institution_offices(tenant_id, parent_office_id);
CREATE INDEX idx_org_assignments_supervisor
  ON public.tenant_membership_org_assignments(tenant_id, reports_to_membership_id);

ALTER TABLE public.institution_offices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_membership_org_assignments ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.institution_offices, public.tenant_membership_org_assignments TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.institution_offices, public.tenant_membership_org_assignments FROM anon, authenticated;

CREATE POLICY "institution_offices_read_member"
  ON public.institution_offices FOR SELECT
  USING (app_security.is_tenant_member(tenant_id));

CREATE POLICY "membership_org_assignments_read_scoped"
  ON public.tenant_membership_org_assignments FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'institution.structure.manage')
    OR app_security.has_permission(tenant_id, 'rbac.members.read')
    OR EXISTS (
      SELECT 1
      FROM public.tenant_memberships tm
      WHERE tm.tenant_id = tenant_membership_org_assignments.tenant_id
        AND tm.id = tenant_membership_org_assignments.membership_id
        AND tm.user_id = auth.uid()
    )
  );

CREATE OR REPLACE FUNCTION app_security.validate_org_assignment_supervisor()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.reports_to_membership_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    WHERE tm.id = NEW.reports_to_membership_id
      AND tm.tenant_id = NEW.tenant_id
      AND tm.status = 'active'
  ) THEN
    RAISE EXCEPTION 'A reporting supervisor must be an active member of the same institution.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_org_assignment_supervisor
  BEFORE INSERT OR UPDATE OF tenant_id, reports_to_membership_id
  ON public.tenant_membership_org_assignments
  FOR EACH ROW EXECUTE FUNCTION app_security.validate_org_assignment_supervisor();

CREATE OR REPLACE FUNCTION public.list_institution_offices(p_tenant_id UUID)
RETURNS TABLE (
  office_id UUID,
  code TEXT,
  name TEXT,
  description TEXT,
  office_type TEXT,
  parent_office_id UUID,
  parent_office_name TEXT,
  campus_id UUID,
  campus_name TEXT,
  is_active BOOLEAN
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
    o.id,
    o.code::TEXT,
    o.name::TEXT,
    o.description::TEXT,
    o.office_type::TEXT,
    o.parent_office_id,
    parent.name::TEXT,
    o.campus_id,
    c.name::TEXT,
    o.is_active
  FROM public.institution_offices o
  LEFT JOIN public.institution_offices parent
    ON parent.tenant_id = o.tenant_id AND parent.id = o.parent_office_id
  LEFT JOIN public.campuses c
    ON c.tenant_id = o.tenant_id AND c.id = o.campus_id
  WHERE o.tenant_id = p_tenant_id
  ORDER BY parent.name NULLS FIRST, o.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_tenant_org_members(p_tenant_id UUID)
RETURNS TABLE (
  membership_id UUID,
  user_id UUID,
  full_name TEXT,
  email TEXT,
  role_code TEXT,
  role_name TEXT,
  status TEXT,
  office_id UUID,
  office_name TEXT,
  reports_to_membership_id UUID,
  reports_to_name TEXT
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
    tm.id,
    tm.user_id,
    up.full_name::TEXT,
    up.email::TEXT,
    tr.code::TEXT,
    tr.name::TEXT,
    tm.status::TEXT,
    assignment.office_id,
    office.name::TEXT,
    assignment.reports_to_membership_id,
    supervisor_profile.full_name::TEXT
  FROM public.tenant_memberships tm
  JOIN public.user_profiles up ON up.id = tm.user_id
  JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  LEFT JOIN public.tenant_membership_org_assignments assignment
    ON assignment.tenant_id = tm.tenant_id AND assignment.membership_id = tm.id
  LEFT JOIN public.institution_offices office
    ON office.tenant_id = assignment.tenant_id AND office.id = assignment.office_id
  LEFT JOIN public.tenant_memberships supervisor
    ON supervisor.tenant_id = assignment.tenant_id
      AND supervisor.id = assignment.reports_to_membership_id
  LEFT JOIN public.user_profiles supervisor_profile ON supervisor_profile.id = supervisor.user_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.status IN ('active', 'invited')
    AND tr.code NOT IN ('student', 'guardian')
  ORDER BY up.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_institution_office(
  p_tenant_id UUID,
  p_office_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_office_type TEXT,
  p_description TEXT,
  p_parent_office_id UUID,
  p_campus_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_office_id UUID;
  v_code TEXT := UPPER(TRIM(p_code));
  v_name TEXT := TRIM(p_name);
  v_old_values JSONB;
  v_new_values JSONB;
  v_parent_is_descendant BOOLEAN;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'institution.structure.manage') THEN
    RAISE EXCEPTION 'Forbidden: institution structure management permission required.';
  END IF;
  PERFORM 1 FROM public.institutions WHERE id = p_tenant_id FOR UPDATE;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required.';
  END IF;
  IF v_code IS NULL OR v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,23}$' OR v_name IS NULL OR v_name = '' THEN
    RAISE EXCEPTION 'Office code and name are required; codes must be 2-24 letters, numbers, underscores, or hyphens.';
  END IF;
  IF p_office_type IS NULL OR p_office_type NOT IN ('executive', 'administration', 'academic', 'finance', 'human_resources', 'student_services', 'operations', 'other') THEN
    RAISE EXCEPTION 'Select a valid office type.';
  END IF;
  IF p_parent_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_offices o
    WHERE o.tenant_id = p_tenant_id AND o.id = p_parent_office_id AND o.is_active
  ) THEN
    RAISE EXCEPTION 'The parent office must be active and belong to this institution.';
  END IF;
  IF p_campus_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.campuses c
    WHERE c.tenant_id = p_tenant_id AND c.id = p_campus_id AND c.is_active
  ) THEN
    RAISE EXCEPTION 'The campus must be active and belong to this institution.';
  END IF;
  IF p_office_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.institution_offices o
      WHERE o.tenant_id = p_tenant_id AND o.id = p_office_id
    ) THEN
      RAISE EXCEPTION 'The office does not belong to this institution.';
    END IF;
    IF p_parent_office_id = p_office_id THEN
      RAISE EXCEPTION 'An office cannot be its own parent.';
    END IF;

    WITH RECURSIVE descendants(office_id) AS (
      SELECT o.id
      FROM public.institution_offices o
      WHERE o.tenant_id = p_tenant_id AND o.parent_office_id = p_office_id
      UNION
      SELECT child.id
      FROM public.institution_offices child
      JOIN descendants d ON child.parent_office_id = d.office_id
      WHERE child.tenant_id = p_tenant_id
    )
    SELECT EXISTS (
      SELECT 1 FROM descendants WHERE office_id = p_parent_office_id
    ) INTO v_parent_is_descendant;

    IF v_parent_is_descendant THEN
      RAISE EXCEPTION 'An office cannot be moved beneath one of its descendants.';
    END IF;

    SELECT jsonb_build_object(
      'code', o.code,
      'name', o.name,
      'office_type', o.office_type,
      'description', o.description,
      'parent_office_id', o.parent_office_id,
      'campus_id', o.campus_id
    ) INTO v_old_values
    FROM public.institution_offices o
    WHERE o.tenant_id = p_tenant_id AND o.id = p_office_id;

    UPDATE public.institution_offices
    SET code = v_code,
        name = v_name,
        office_type = p_office_type,
        description = NULLIF(TRIM(COALESCE(p_description, '')), ''),
        parent_office_id = p_parent_office_id,
        campus_id = p_campus_id,
        updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_office_id
    RETURNING id INTO v_office_id;
  ELSE
    INSERT INTO public.institution_offices (
      tenant_id, code, name, office_type, description, parent_office_id, campus_id
    ) VALUES (
      p_tenant_id, v_code, v_name, p_office_type,
      NULLIF(TRIM(COALESCE(p_description, '')), ''),
      p_parent_office_id, p_campus_id
    )
    RETURNING id INTO v_office_id;
  END IF;

  SELECT tr.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships tm
  JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  WHERE tm.tenant_id = p_tenant_id AND tm.user_id = v_actor AND tm.status = 'active'
  LIMIT 1;

  SELECT jsonb_build_object(
    'code', o.code,
    'name', o.name,
    'office_type', o.office_type,
    'description', o.description,
    'parent_office_id', o.parent_office_id,
    'campus_id', o.campus_id
  ) INTO v_new_values
  FROM public.institution_offices o
  WHERE o.tenant_id = p_tenant_id AND o.id = v_office_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, COALESCE(v_actor_role, 'institution_structure_manager'),
    CASE WHEN p_office_id IS NULL THEN 'institution.office_created' ELSE 'institution.office_updated' END,
    'institutions', 'institution_office', v_office_id, v_old_values, v_new_values, false
  );

  RETURN v_office_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_tenant_member_org(
  p_tenant_id UUID,
  p_membership_id UUID,
  p_office_id UUID,
  p_reports_to_membership_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_target_user_id UUID;
  v_old_values JSONB;
  v_new_values JSONB;
  v_reporting_cycle BOOLEAN;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'institution.structure.manage') THEN
    RAISE EXCEPTION 'Forbidden: institution structure management permission required.';
  END IF;
  PERFORM 1 FROM public.institutions WHERE id = p_tenant_id FOR UPDATE;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.id = p_membership_id
      AND tm.status IN ('active', 'invited')
      AND tr.code NOT IN ('student', 'guardian')
  ) THEN
    RAISE EXCEPTION 'Select an active or invited staff member in this institution.';
  END IF;
  IF p_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_offices o
    WHERE o.tenant_id = p_tenant_id AND o.id = p_office_id AND o.is_active
  ) THEN
    RAISE EXCEPTION 'The office must be active and belong to this institution.';
  END IF;
  IF p_reports_to_membership_id IS NOT NULL AND (
    p_reports_to_membership_id = p_membership_id
    OR NOT EXISTS (
      SELECT 1
      FROM public.tenant_memberships supervisor
      JOIN public.tenant_roles supervisor_role
        ON supervisor_role.tenant_id = supervisor.tenant_id AND supervisor_role.id = supervisor.role_id
      WHERE supervisor.tenant_id = p_tenant_id
        AND supervisor.id = p_reports_to_membership_id
        AND supervisor.status = 'active'
        AND supervisor_role.code NOT IN ('student', 'guardian')
    )
  ) THEN
    RAISE EXCEPTION 'Select a different active staff member from the same institution as supervisor.';
  END IF;
  IF p_reports_to_membership_id IS NOT NULL THEN
    WITH RECURSIVE reporting_chain(membership_id) AS (
      SELECT p_reports_to_membership_id
      UNION
      SELECT assignment.reports_to_membership_id
      FROM public.tenant_membership_org_assignments assignment
      JOIN reporting_chain chain ON assignment.membership_id = chain.membership_id
      WHERE assignment.tenant_id = p_tenant_id
        AND assignment.reports_to_membership_id IS NOT NULL
    )
    SELECT EXISTS (
      SELECT 1 FROM reporting_chain WHERE membership_id = p_membership_id
    ) INTO v_reporting_cycle;

    IF v_reporting_cycle THEN
      RAISE EXCEPTION 'This reporting assignment would create a cycle.';
    END IF;
  END IF;

  SELECT up.id INTO v_target_user_id
  FROM public.tenant_memberships tm
  JOIN public.user_profiles up ON up.id = tm.user_id
  WHERE tm.tenant_id = p_tenant_id AND tm.id = p_membership_id;

  SELECT tr.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships tm
  JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  WHERE tm.tenant_id = p_tenant_id AND tm.user_id = v_actor AND tm.status = 'active'
  LIMIT 1;

  SELECT jsonb_build_object(
    'office_id', assignment.office_id,
    'reports_to_membership_id', assignment.reports_to_membership_id
  ) INTO v_old_values
  FROM public.tenant_membership_org_assignments assignment
  WHERE assignment.tenant_id = p_tenant_id AND assignment.membership_id = p_membership_id;

  IF p_office_id IS NULL AND p_reports_to_membership_id IS NULL THEN
    DELETE FROM public.tenant_membership_org_assignments
    WHERE tenant_id = p_tenant_id AND membership_id = p_membership_id;
  ELSE
    INSERT INTO public.tenant_membership_org_assignments (
      tenant_id, membership_id, office_id, reports_to_membership_id, assigned_by
    ) VALUES (
      p_tenant_id, p_membership_id, p_office_id, p_reports_to_membership_id, v_actor
    )
    ON CONFLICT (tenant_id, membership_id) DO UPDATE
      SET office_id = EXCLUDED.office_id,
          reports_to_membership_id = EXCLUDED.reports_to_membership_id,
          assigned_by = EXCLUDED.assigned_by,
          updated_at = now();
  END IF;

  IF p_office_id IS NULL AND p_reports_to_membership_id IS NULL THEN
    v_new_values := NULL;
  ELSE
    v_new_values := jsonb_build_object(
      'office_id', p_office_id,
      'reports_to_membership_id', p_reports_to_membership_id
    );
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, COALESCE(v_actor_role, 'institution_structure_manager'),
    'institution.reporting_assignment_updated', 'institutions',
    'tenant_membership_org_assignment', p_membership_id,
    v_old_values, v_new_values, false
  );

  RETURN jsonb_build_object(
    'membership_id', p_membership_id,
    'user_id', v_target_user_id,
    'office_id', p_office_id,
    'reports_to_membership_id', p_reports_to_membership_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_institution_offices(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_tenant_org_members(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_institution_office(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.assign_tenant_member_org(UUID, UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.validate_org_assignment_supervisor() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_institution_offices(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_tenant_org_members(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_institution_office(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_tenant_member_org(UUID, UUID, UUID, UUID) TO authenticated;
