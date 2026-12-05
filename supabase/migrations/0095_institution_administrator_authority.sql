CREATE OR REPLACE FUNCTION app_security.seed_facility_operations_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_permission_code TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.permissions permission
    WHERE permission.id = NEW.permission_id
      AND permission.code = 'institution.structure.manage'
  ) OR EXISTS (
    SELECT 1
    FROM public.tenant_roles role
    WHERE role.tenant_id = NEW.tenant_id
      AND role.id = NEW.role_id
      AND (role.code = 'institution_administrator' OR role.is_system = false)
  ) THEN
    RETURN NEW;
  END IF;

  FOREACH v_permission_code IN ARRAY ARRAY[
    'events.venues.manage', 'events.operations.manage', 'events.reports.view',
    'utilities.view', 'utilities.manage', 'utilities.readings.record', 'utilities.reports.view',
    'printing.view', 'printing.rates.manage', 'printing.reports.view'
  ] LOOP
    INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
    SELECT NEW.tenant_id, NEW.role_id, permission.id
    FROM public.permissions permission
    WHERE permission.code = v_permission_code
    ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END;
$$;

INSERT INTO public.tenant_roles (
  tenant_id, code, name, description, is_system, hierarchy_level
)
SELECT institution.id,
  'institution_administrator',
  'Institution Administrator',
  'Manage institution membership, roles, structure and settings without automatic access to financial, examination or confidential HR approvals.',
  true,
  95
FROM public.institutions institution
WHERE EXISTS (
  SELECT 1
  FROM public.tenant_roles principal
  WHERE principal.tenant_id = institution.id
    AND principal.code = 'principal'
)
ON CONFLICT (tenant_id, code) DO NOTHING;

INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN public.permissions permission
  ON permission.code = ANY(ARRAY[
    'rbac.members.read',
    'rbac.members.manage',
    'rbac.roles.manage',
    'institution.settings.update',
    'institution.structure.manage',
    'audit.read'
  ])
WHERE role.code = 'institution_administrator'
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

DELETE FROM public.tenant_role_permissions role_permission
USING public.tenant_roles role, public.permissions permission
WHERE role_permission.tenant_id = role.tenant_id
  AND role_permission.role_id = role.id
  AND role_permission.permission_id = permission.id
  AND role.code = 'institution_administrator'
  AND permission.code = ANY(ARRAY[
    'events.venues.manage', 'events.operations.manage', 'events.reports.view',
    'utilities.view', 'utilities.manage', 'utilities.readings.record', 'utilities.reports.view',
    'printing.view', 'printing.rates.manage', 'printing.reports.view'
  ]);

UPDATE public.tenant_memberships membership
SET role_id = institution_admin.id,
    updated_at = now()
FROM public.initial_institution_admin_approvals approval
JOIN public.tenant_roles institution_admin
  ON institution_admin.tenant_id = approval.tenant_id
 AND institution_admin.code = 'institution_administrator'
WHERE membership.tenant_id = approval.tenant_id
  AND membership.id = approval.membership_id
  AND membership.user_id = approval.user_id
  AND approval.status = 'approved';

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
    'audit.read'
  ])
  ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE TRIGGER create_institution_administrator_role
  AFTER INSERT ON public.tenant_roles
  FOR EACH ROW
  WHEN (NEW.code = 'principal')
  EXECUTE FUNCTION public.ensure_institution_administrator_role();

CREATE OR REPLACE FUNCTION app_security.protect_institution_administrator_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.tenant_roles role
    WHERE role.tenant_id = NEW.tenant_id
      AND role.id = NEW.role_id
      AND role.code = 'institution_administrator'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.initial_institution_admin_approvals approval
    WHERE approval.tenant_id = NEW.tenant_id
      AND approval.membership_id = NEW.id
      AND approval.user_id = NEW.user_id
      AND approval.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Institution Administrator access requires Platform Super Admin approval.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_institution_administrator_assignment
  BEFORE INSERT OR UPDATE OF role_id ON public.tenant_memberships
  FOR EACH ROW
  EXECUTE FUNCTION app_security.protect_institution_administrator_assignment();

CREATE OR REPLACE FUNCTION public.approve_initial_institution_admin(p_approval_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_approval public.initial_institution_admin_approvals%ROWTYPE;
  v_admin_role_id UUID;
BEGIN
  IF NOT app_security.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Active Platform Super Admin privilege required.';
  END IF;

  SELECT approval.* INTO v_approval
  FROM public.initial_institution_admin_approvals approval
  WHERE approval.id = p_approval_id
  FOR UPDATE;
  IF NOT FOUND OR v_approval.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending initial administrator approval not found.';
  END IF;

  SELECT role.id INTO v_admin_role_id
  FROM public.tenant_roles role
  WHERE role.tenant_id = v_approval.tenant_id
    AND role.code = 'institution_administrator';
  IF v_admin_role_id IS NULL THEN
    RAISE EXCEPTION 'Institution Administrator role is not provisioned.';
  END IF;

  UPDATE public.initial_institution_admin_approvals
  SET status = 'approved',
      reviewed_by = v_actor,
      reviewed_at = now(),
      rejection_reason = NULL
  WHERE id = p_approval_id;

  UPDATE public.tenant_memberships
  SET role_id = v_admin_role_id,
      status = 'active',
      is_default = true,
      updated_at = now()
  WHERE tenant_id = v_approval.tenant_id
    AND id = v_approval.membership_id
    AND user_id = v_approval.user_id
    AND status = 'invited';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The initial administrator membership is no longer pending.';
  END IF;

  UPDATE public.pending_institution_principals pending
  SET assigned_at = COALESCE(pending.assigned_at, now())
  FROM public.user_profiles profile
  WHERE pending.tenant_id = v_approval.tenant_id
    AND LOWER(pending.email) = LOWER(profile.email)
    AND profile.id = v_approval.user_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    NULL, v_actor, 'platform_super_admin', 'platform.initial_admin_approved',
    'platform', 'initial_institution_admin_approval', p_approval_id,
    jsonb_build_object(
      'tenant_id', v_approval.tenant_id,
      'user_id', v_approval.user_id,
      'role_code', 'institution_administrator'
    )
  );

  RETURN jsonb_build_object(
    'approved', true,
    'tenant_id', v_approval.tenant_id,
    'role_code', 'institution_administrator'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_initial_institution_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_initial_institution_admin(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION app_security.enforce_custom_role_permission_ceiling()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_system BOOLEAN;
  v_permission_code TEXT;
BEGIN
  SELECT role.is_system, permission.code
  INTO v_is_system, v_permission_code
  FROM public.tenant_roles role
  JOIN public.permissions permission ON permission.id = NEW.permission_id
  WHERE role.tenant_id = NEW.tenant_id
    AND role.id = NEW.role_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role permission must reference a role and permission.';
  END IF;
  IF NOT v_is_system AND (
    auth.uid() IS NULL
    OR NOT app_security.has_permission(NEW.tenant_id, v_permission_code)
  ) THEN
    RAISE EXCEPTION 'Custom roles may only receive permissions held by the role administrator.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER enforce_custom_role_permission_ceiling
  BEFORE INSERT OR UPDATE OF permission_id ON public.tenant_role_permissions
  FOR EACH ROW
  EXECUTE FUNCTION app_security.enforce_custom_role_permission_ceiling();

REVOKE ALL ON FUNCTION public.ensure_institution_administrator_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.protect_institution_administrator_assignment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.enforce_custom_role_permission_ceiling() FROM PUBLIC, anon, authenticated;
