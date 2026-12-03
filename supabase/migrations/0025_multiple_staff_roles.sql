CREATE TABLE public.tenant_membership_roles (
  tenant_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  role_id UUID NOT NULL,
  assigned_by UUID REFERENCES public.user_profiles(id),
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, membership_id, role_id),
  FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, role_id)
    REFERENCES public.tenant_roles(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_membership_roles_user_roles
  ON public.tenant_membership_roles(tenant_id, membership_id);

ALTER TABLE public.tenant_membership_roles ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.tenant_membership_roles TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.tenant_membership_roles FROM anon, authenticated;

CREATE POLICY "membership_roles_read_self_or_admin"
  ON public.tenant_membership_roles
  FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'rbac.members.read')
    OR EXISTS (
      SELECT 1
      FROM public.tenant_memberships tm
      WHERE tm.tenant_id = tenant_membership_roles.tenant_id
        AND tm.id = tenant_membership_roles.membership_id
        AND tm.user_id = auth.uid()
    )
  );

CREATE OR REPLACE FUNCTION app_security.has_permission(p_tenant_id UUID, p_permission_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenant_role_permissions trp
      ON trp.tenant_id = tm.tenant_id
      AND (
        trp.role_id = tm.role_id
        OR EXISTS (
          SELECT 1
          FROM public.tenant_membership_roles tmr
          WHERE tmr.tenant_id = tm.tenant_id
            AND tmr.membership_id = tm.id
            AND tmr.role_id = trp.role_id
        )
      )
    JOIN public.permissions p ON p.id = trp.permission_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.status = 'active'
      AND (p.code = p_permission_code OR p.code = '*')
  );
$$;

CREATE OR REPLACE FUNCTION public.list_tenant_staff_roles(p_tenant_id UUID)
RETURNS TABLE (
  membership_id UUID,
  user_id UUID,
  email TEXT,
  full_name TEXT,
  role_id UUID,
  role_code TEXT,
  role_name TEXT,
  role_names TEXT[],
  status TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.members.manage') THEN
    RAISE EXCEPTION 'Forbidden: Membership management permission required.';
  END IF;

  RETURN QUERY
  SELECT
    tm.id,
    tm.user_id,
    up.email::TEXT,
    up.full_name::TEXT,
    tm.role_id,
    primary_role.code::TEXT,
    primary_role.name::TEXT,
    ARRAY[primary_role.name::TEXT] || COALESCE(
      ARRAY(
        SELECT extra_role.name::TEXT
        FROM public.tenant_membership_roles tmr
        JOIN public.tenant_roles extra_role
          ON extra_role.tenant_id = tmr.tenant_id AND extra_role.id = tmr.role_id
        WHERE tmr.tenant_id = tm.tenant_id
          AND tmr.membership_id = tm.id
        ORDER BY extra_role.name
      ),
      ARRAY[]::TEXT[]
    ),
    tm.status::TEXT
  FROM public.tenant_memberships tm
  JOIN public.user_profiles up ON up.id = tm.user_id
  JOIN public.tenant_roles primary_role
    ON primary_role.tenant_id = tm.tenant_id AND primary_role.id = tm.role_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.status IN ('active', 'invited')
    AND primary_role.code NOT IN ('principal', 'deputy_principal', 'student', 'guardian')
    AND NOT EXISTS (
      SELECT 1
      FROM public.tenant_membership_roles tmr
      JOIN public.tenant_roles extra_role
        ON extra_role.tenant_id = tmr.tenant_id AND extra_role.id = tmr.role_id
      WHERE tmr.tenant_id = tm.tenant_id
        AND tmr.membership_id = tm.id
        AND extra_role.code IN ('principal', 'deputy_principal', 'student', 'guardian')
    )
  ORDER BY up.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_existing_staff_roles(
  p_tenant_id UUID,
  p_email TEXT,
  p_primary_role_id UUID,
  p_additional_role_ids UUID[] DEFAULT ARRAY[]::UUID[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_level INTEGER;
  v_actor_roles TEXT;
  v_user_id UUID;
  v_membership_id UUID;
  v_target_role_ids UUID[];
  v_additional_role_ids UUID[] := COALESCE(p_additional_role_ids, ARRAY[]::UUID[]);
  v_target_role_count INTEGER;
  v_old_role_codes TEXT[];
  v_new_role_codes TEXT[];
  v_email TEXT := LOWER(TRIM(p_email));
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.members.manage') THEN
    RAISE EXCEPTION 'Forbidden: Membership management permission required.';
  END IF;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required.';
  END IF;
  IF p_primary_role_id IS NULL THEN
    RAISE EXCEPTION 'Select a primary staff role.';
  END IF;
  IF p_primary_role_id = ANY(v_additional_role_ids) OR CARDINALITY(v_additional_role_ids) <> (
    SELECT COUNT(DISTINCT selected_role_id)
    FROM UNNEST(v_additional_role_ids) AS selected(selected_role_id)
  ) THEN
    RAISE EXCEPTION 'A role cannot be selected more than once.';
  END IF;
  v_target_role_ids := ARRAY[p_primary_role_id] || v_additional_role_ids;

  SELECT
    MAX(role_level),
    CASE WHEN COUNT(DISTINCT role_code) = 1 THEN MIN(role_code) ELSE 'multiple_roles' END
  INTO v_actor_level, v_actor_roles
  FROM (
    SELECT primary_role.hierarchy_level AS role_level, primary_role.code AS role_code
    FROM public.tenant_memberships tm
    JOIN public.tenant_roles primary_role
      ON primary_role.tenant_id = tm.tenant_id AND primary_role.id = tm.role_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = v_actor
      AND tm.status = 'active'
    UNION
    SELECT extra_role.hierarchy_level, extra_role.code
    FROM public.tenant_memberships tm
    JOIN public.tenant_membership_roles tmr
      ON tmr.tenant_id = tm.tenant_id AND tmr.membership_id = tm.id
    JOIN public.tenant_roles extra_role
      ON extra_role.tenant_id = tmr.tenant_id AND extra_role.id = tmr.role_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = v_actor
      AND tm.status = 'active'
  ) actor_roles;

  IF v_actor_level IS NULL THEN
    RAISE EXCEPTION 'An active institution role is required.';
  END IF;

  SELECT COUNT(*) INTO v_target_role_count
  FROM public.tenant_roles target_role
  WHERE target_role.tenant_id = p_tenant_id
    AND target_role.id = ANY(v_target_role_ids)
    AND target_role.code NOT IN ('principal', 'deputy_principal', 'student', 'guardian')
    AND target_role.hierarchy_level < v_actor_level;

  IF v_target_role_count <> CARDINALITY(v_target_role_ids) THEN
    RAISE EXCEPTION 'Every selected role must belong to this institution, be assignable, and have lower authority than yours.';
  END IF;

  SELECT up.id INTO v_user_id
  FROM public.user_profiles up
  JOIN auth.users au ON au.id = up.id
  WHERE LOWER(up.email) = v_email
    AND au.email_confirmed_at IS NOT NULL
  LIMIT 1;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'No verified account exists for this email. Ask the staff member to create and confirm an account first.';
  END IF;
  IF v_user_id = v_actor THEN
    RAISE EXCEPTION 'You cannot change your own institution roles.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenant_roles primary_role
      ON primary_role.tenant_id = tm.tenant_id AND primary_role.id = tm.role_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = v_user_id
      AND tm.status IN ('active', 'invited')
      AND primary_role.code IN ('principal', 'deputy_principal', 'student', 'guardian')
  ) OR EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenant_membership_roles tmr
      ON tmr.tenant_id = tm.tenant_id AND tmr.membership_id = tm.id
    JOIN public.tenant_roles extra_role
      ON extra_role.tenant_id = tmr.tenant_id AND extra_role.id = tmr.role_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = v_user_id
      AND tm.status IN ('active', 'invited')
      AND extra_role.code IN ('principal', 'deputy_principal', 'student', 'guardian')
  ) THEN
    RAISE EXCEPTION 'Principal, deputy principal, student and guardian memberships cannot be reassigned as staff.';
  END IF;

  SELECT ARRAY[primary_role.code::TEXT] || COALESCE(
    ARRAY(
      SELECT extra_role.code::TEXT
      FROM public.tenant_membership_roles tmr
      JOIN public.tenant_roles extra_role
        ON extra_role.tenant_id = tmr.tenant_id AND extra_role.id = tmr.role_id
      WHERE tmr.tenant_id = tm.tenant_id AND tmr.membership_id = tm.id
      ORDER BY extra_role.code
    ),
    ARRAY[]::TEXT[]
  )
  INTO v_old_role_codes
  FROM public.tenant_memberships tm
  JOIN public.tenant_roles primary_role
    ON primary_role.tenant_id = tm.tenant_id AND primary_role.id = tm.role_id
  WHERE tm.tenant_id = p_tenant_id AND tm.user_id = v_user_id;

  INSERT INTO public.tenant_memberships (
    tenant_id, user_id, role_id, status, is_default, invited_by
  ) VALUES (
    p_tenant_id, v_user_id, p_primary_role_id, 'active', false, v_actor
  )
  ON CONFLICT (tenant_id, user_id) DO UPDATE
    SET role_id = EXCLUDED.role_id,
        status = 'active',
        is_default = false,
        invited_by = EXCLUDED.invited_by,
        updated_at = now()
    WHERE public.tenant_memberships.status IN ('active', 'invited')
  RETURNING id INTO v_membership_id;

  IF v_membership_id IS NULL THEN
    RAISE EXCEPTION 'This staff account is suspended or revoked and cannot be reassigned.';
  END IF;

  DELETE FROM public.tenant_membership_roles
  WHERE tenant_id = p_tenant_id AND membership_id = v_membership_id;

  INSERT INTO public.tenant_membership_roles (
    tenant_id, membership_id, role_id, assigned_by
  )
  SELECT p_tenant_id, v_membership_id, selected_role_id, v_actor
  FROM UNNEST(v_additional_role_ids) AS selected(selected_role_id);

  SELECT ARRAY[primary_role.code::TEXT] || COALESCE(
    ARRAY(
      SELECT extra_role.code::TEXT
      FROM public.tenant_membership_roles tmr
      JOIN public.tenant_roles extra_role
        ON extra_role.tenant_id = tmr.tenant_id AND extra_role.id = tmr.role_id
      WHERE tmr.tenant_id = p_tenant_id AND tmr.membership_id = v_membership_id
      ORDER BY extra_role.code
    ),
    ARRAY[]::TEXT[]
  )
  INTO v_new_role_codes
  FROM public.tenant_roles primary_role
  WHERE primary_role.tenant_id = p_tenant_id AND primary_role.id = p_primary_role_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, v_actor_roles, 'rbac.staff_roles_assigned',
    'core', 'tenant_membership', v_membership_id,
    CASE WHEN v_old_role_codes IS NULL THEN NULL
      ELSE jsonb_build_object('role_codes', v_old_role_codes)
    END,
    jsonb_build_object('user_id', v_user_id, 'email', v_email, 'role_codes', v_new_role_codes),
    true
  );

  RETURN jsonb_build_object(
    'membership_id', v_membership_id,
    'email', v_email,
    'role_codes', v_new_role_codes
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_tenant_staff_roles(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.assign_existing_staff_roles(UUID, TEXT, UUID, UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.assign_existing_staff_role(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_tenant_staff_roles(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_existing_staff_roles(UUID, TEXT, UUID, UUID[]) TO authenticated;
