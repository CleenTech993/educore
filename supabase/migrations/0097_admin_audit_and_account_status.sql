INSERT INTO public.permissions (code, module_code, action, description, is_sensitive)
VALUES ('audit.export', 'core', 'export', 'Export institutional audit records', true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN public.permissions permission ON permission.code = 'audit.export'
WHERE role.code = 'institution_administrator'
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.ensure_institution_administrator_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role_id UUID;
BEGIN
  INSERT INTO public.tenant_roles (
    tenant_id, code, name, description, is_system, hierarchy_level
  ) VALUES (
    NEW.tenant_id,
    'institution_administrator',
    'Institution Administrator',
    'Manage institution membership, roles, structure and settings without automatic access to financial, examination or confidential HR approvals.',
    true,
    95
  )
  ON CONFLICT (tenant_id, code) DO NOTHING;

  SELECT role.id INTO v_role_id
  FROM public.tenant_roles role
  WHERE role.tenant_id = NEW.tenant_id
    AND role.code = 'institution_administrator';

  INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
  SELECT NEW.tenant_id, v_role_id, permission.id
  FROM public.permissions permission
  WHERE permission.code = ANY(ARRAY[
    'rbac.members.read',
    'rbac.members.manage',
    'rbac.roles.manage',
    'institution.settings.update',
    'institution.structure.manage',
    'audit.read',
    'audit.export'
  ])
  ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE TABLE public.staff_account_status_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  previous_status membership_status NOT NULL,
  new_status membership_status NOT NULL,
  changed_by UUID NOT NULL REFERENCES public.user_profiles(id),
  reason TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_staff_account_status_history_membership
  ON public.staff_account_status_history(tenant_id, membership_id, changed_at DESC);
ALTER TABLE public.staff_account_status_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_account_status_history_read_admin
  ON public.staff_account_status_history
  FOR SELECT
  USING (app_security.has_permission(tenant_id, 'rbac.members.read'));
GRANT SELECT ON public.staff_account_status_history TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.staff_account_status_history FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_institution_staff_access(p_tenant_id UUID)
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
    RAISE EXCEPTION 'Forbidden: rbac.members.manage permission required.';
  END IF;

  RETURN QUERY
  SELECT
    membership.id,
    membership.user_id,
    profile.email::TEXT,
    profile.full_name::TEXT,
    membership.role_id,
    primary_role.code::TEXT,
    primary_role.name::TEXT,
    ARRAY[primary_role.name::TEXT] || COALESCE(
      ARRAY(
        SELECT extra_role.name::TEXT
        FROM public.tenant_membership_roles extra
        JOIN public.tenant_roles extra_role
          ON extra_role.tenant_id = extra.tenant_id AND extra_role.id = extra.role_id
        WHERE extra.tenant_id = membership.tenant_id
          AND extra.membership_id = membership.id
          AND extra_role.code NOT IN (
            'institution_administrator', 'principal', 'deputy_principal', 'student', 'guardian'
          )
        ORDER BY extra_role.name
      ),
      ARRAY[]::TEXT[]
    ),
    membership.status::TEXT
  FROM public.tenant_memberships membership
  JOIN public.user_profiles profile ON profile.id = membership.user_id
  JOIN public.tenant_roles primary_role
    ON primary_role.tenant_id = membership.tenant_id AND primary_role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND primary_role.code NOT IN (
      'institution_administrator', 'principal', 'deputy_principal', 'student', 'guardian'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM public.tenant_membership_roles extra
      JOIN public.tenant_roles extra_role
        ON extra_role.tenant_id = extra.tenant_id AND extra_role.id = extra.role_id
      WHERE extra.tenant_id = membership.tenant_id
        AND extra.membership_id = membership.id
        AND extra_role.code IN (
          'institution_administrator', 'principal', 'deputy_principal', 'student', 'guardian'
        )
    )
  ORDER BY profile.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.change_staff_account_status(
  p_tenant_id UUID,
  p_membership_id UUID,
  p_new_status membership_status,
  p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_level INTEGER;
  v_actor_role TEXT;
  v_user_id UUID;
  v_role_id UUID;
  v_role_code TEXT;
  v_current_status membership_status;
  v_reason TEXT := TRIM(COALESCE(p_reason, ''));
BEGIN
  IF v_actor IS NULL OR NOT app_security.has_permission(p_tenant_id, 'rbac.members.manage') THEN
    RAISE EXCEPTION 'Forbidden: rbac.members.manage permission required.';
  END IF;
  IF p_new_status IS NULL OR p_new_status NOT IN ('active', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'Choose active, suspended, or revoked status.';
  END IF;
  IF v_reason = '' OR LENGTH(v_reason) > 500 THEN
    RAISE EXCEPTION 'A reason of 1 to 500 characters is required.';
  END IF;

  SELECT MAX(role.hierarchy_level), (ARRAY_AGG(role.code ORDER BY role.hierarchy_level DESC))[1]
  INTO v_actor_level, v_actor_role
  FROM (
    SELECT role.id, role.hierarchy_level, role.code
    FROM public.tenant_memberships membership
    JOIN public.tenant_roles role
      ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
    UNION
    SELECT role.id, role.hierarchy_level, role.code
    FROM public.tenant_memberships membership
    JOIN public.tenant_membership_roles extra
      ON extra.tenant_id = membership.tenant_id AND extra.membership_id = membership.id
    JOIN public.tenant_roles role
      ON role.tenant_id = extra.tenant_id AND role.id = extra.role_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
  ) role;
  IF v_actor_level IS NULL THEN
    RAISE EXCEPTION 'An active institution role is required.';
  END IF;

  SELECT membership.user_id, membership.role_id, role.code, membership.status
  INTO v_user_id, v_role_id, v_role_code, v_current_status
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role
    ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.id = p_membership_id
  FOR UPDATE OF membership;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff membership not found.';
  END IF;
  IF v_user_id = v_actor THEN
    RAISE EXCEPTION 'You cannot change your own institution access status.';
  END IF;
  IF v_role_code IN (
    'institution_administrator', 'principal', 'deputy_principal', 'student', 'guardian'
  ) THEN
    RAISE EXCEPTION 'This privileged or self-service account cannot be changed from the staff workspace.';
  END IF;
  IF p_new_status = 'active' AND EXISTS (
    SELECT 1
    FROM public.staff_profiles staff
    WHERE staff.tenant_id = p_tenant_id
      AND staff.user_id = v_user_id
      AND staff.status IN ('terminated', 'retired')
  ) THEN
    RAISE EXCEPTION 'Staff with terminated or retired HR records cannot be reactivated.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.tenant_membership_roles extra
    JOIN public.tenant_roles extra_role
      ON extra_role.tenant_id = extra.tenant_id AND extra_role.id = extra.role_id
    WHERE extra.tenant_id = p_tenant_id
      AND extra.membership_id = p_membership_id
      AND (
        extra_role.hierarchy_level >= v_actor_level
        OR extra_role.code IN (
          'institution_administrator', 'principal', 'deputy_principal', 'student', 'guardian'
        )
      )
  ) OR EXISTS (
    SELECT 1
    FROM public.tenant_roles role
    WHERE role.tenant_id = p_tenant_id
      AND role.id = v_role_id
      AND role.hierarchy_level >= v_actor_level
  ) THEN
    RAISE EXCEPTION 'You cannot change access for a role at or above your authority level.';
  END IF;
  IF (p_new_status = 'active' AND v_current_status <> 'suspended')
    OR (p_new_status = 'suspended' AND v_current_status <> 'active')
    OR (p_new_status = 'revoked' AND v_current_status NOT IN ('active', 'invited', 'suspended')) THEN
    RAISE EXCEPTION 'The requested status transition is not allowed.';
  END IF;

  UPDATE public.tenant_memberships
  SET status = p_new_status,
      updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND id = p_membership_id;

  IF p_new_status = 'revoked' THEN
    UPDATE public.staff_account_invitations
    SET status = 'revoked'
    WHERE tenant_id = p_tenant_id
      AND user_id = v_user_id
      AND status IN ('pending', 'sent');
  END IF;

  INSERT INTO public.staff_account_status_history (
    tenant_id, membership_id, previous_status, new_status, changed_by, reason
  ) VALUES (
    p_tenant_id, p_membership_id, v_current_status, p_new_status, v_actor, v_reason
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, v_actor_role, 'admin.staff_account_status_changed', 'core',
    'tenant_membership', p_membership_id,
    jsonb_build_object('status', v_current_status),
    jsonb_build_object('status', p_new_status, 'user_id', v_user_id),
    v_reason, true
  );
  RETURN jsonb_build_object(
    'membership_id', p_membership_id,
    'user_id', v_user_id,
    'status', p_new_status
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_institution_audit_logs(
  p_tenant_id UUID,
  p_search TEXT DEFAULT NULL,
  p_module_code TEXT DEFAULT NULL,
  p_action TEXT DEFAULT NULL,
  p_from TIMESTAMPTZ DEFAULT NULL,
  p_to TIMESTAMPTZ DEFAULT NULL,
  p_limit INTEGER DEFAULT 100,
  p_offset INTEGER DEFAULT 0,
  p_export BOOLEAN DEFAULT false
)
RETURNS TABLE (
  id UUID,
  actor_user_id UUID,
  actor_name TEXT,
  actor_email TEXT,
  actor_role TEXT,
  action TEXT,
  module_code TEXT,
  entity_type TEXT,
  entity_id UUID,
  old_values JSONB,
  new_values JSONB,
  reason TEXT,
  is_sensitive_access BOOLEAN,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_search TEXT := NULLIF(TRIM(COALESCE(p_search, '')), '');
  v_limit INTEGER;
BEGIN
  IF p_export THEN
    IF NOT app_security.has_permission(p_tenant_id, 'audit.export') THEN
      RAISE EXCEPTION 'Forbidden: audit.export permission required.';
    END IF;
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 1000);
  ELSE
    IF NOT app_security.has_permission(p_tenant_id, 'audit.read') THEN
      RAISE EXCEPTION 'Forbidden: audit.read permission required.';
    END IF;
    v_limit := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 500);
  END IF;
  IF COALESCE(p_offset, 0) < 0 OR COALESCE(p_offset, 0) > 100000 THEN
    RAISE EXCEPTION 'Invalid audit result offset.';
  END IF;
  IF p_from IS NOT NULL AND p_to IS NOT NULL AND p_from > p_to THEN
    RAISE EXCEPTION 'The audit date range is invalid.';
  END IF;

  RETURN QUERY
  SELECT
    log.id,
    log.actor_user_id,
    profile.full_name::TEXT,
    profile.email::TEXT,
    log.actor_role::TEXT,
    log.action::TEXT,
    log.module_code::TEXT,
    log.entity_type::TEXT,
    log.entity_id,
    log.old_values,
    log.new_values,
    log.reason::TEXT,
    log.is_sensitive_access,
    log.created_at
  FROM public.audit_logs log
  LEFT JOIN public.user_profiles profile ON profile.id = log.actor_user_id
  WHERE log.tenant_id = p_tenant_id
    AND (p_module_code IS NULL OR log.module_code = p_module_code)
    AND (p_action IS NULL OR log.action = p_action)
    AND (p_from IS NULL OR log.created_at >= p_from)
    AND (p_to IS NULL OR log.created_at <= p_to)
    AND (
      v_search IS NULL
      OR CONCAT_WS(' ', log.action, log.module_code, log.entity_type, log.reason,
        profile.full_name, profile.email, log.actor_role) ILIKE '%' || v_search || '%'
    )
  ORDER BY log.created_at DESC
  LIMIT v_limit
  OFFSET COALESCE(p_offset, 0);
END;
$$;

REVOKE ALL ON FUNCTION public.list_institution_staff_access(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.change_staff_account_status(UUID, UUID, membership_status, TEXT)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_institution_audit_logs(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, INTEGER, BOOLEAN)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_institution_staff_access(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.change_staff_account_status(UUID, UUID, membership_status, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_institution_audit_logs(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, INTEGER, BOOLEAN)
  TO authenticated;
