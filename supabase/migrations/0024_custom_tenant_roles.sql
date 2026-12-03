CREATE OR REPLACE FUNCTION public.list_role_permission_catalog(p_tenant_id UUID)
RETURNS TABLE (
  code TEXT,
  module_code TEXT,
  action TEXT,
  description TEXT,
  is_sensitive BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.roles.manage') THEN
    RAISE EXCEPTION 'Forbidden: rbac.roles.manage permission required.';
  END IF;

  RETURN QUERY
  SELECT p.code::TEXT, p.module_code::TEXT, p.action::TEXT, p.description::TEXT, p.is_sensitive
  FROM public.permissions p
  WHERE p.code <> '*'
  ORDER BY p.module_code, p.action, p.code;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_custom_tenant_roles(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  code TEXT,
  name TEXT,
  description TEXT,
  is_system BOOLEAN,
  hierarchy_level INTEGER,
  permission_codes TEXT[]
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.roles.manage') THEN
    RAISE EXCEPTION 'Forbidden: rbac.roles.manage permission required.';
  END IF;

  RETURN QUERY
  SELECT
    r.id,
    r.code::TEXT,
    r.name::TEXT,
    r.description::TEXT,
    r.is_system,
    r.hierarchy_level,
    COALESCE(
      array_agg(p.code::TEXT ORDER BY p.code) FILTER (WHERE p.code IS NOT NULL AND p.code <> '*'),
      ARRAY[]::TEXT[]
    )
  FROM public.tenant_roles r
  LEFT JOIN public.tenant_role_permissions rp
    ON rp.tenant_id = r.tenant_id AND rp.role_id = r.id
  LEFT JOIN public.permissions p ON p.id = rp.permission_id
  WHERE r.tenant_id = p_tenant_id AND r.is_system = false
  GROUP BY r.id
  ORDER BY r.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_custom_tenant_role(
  p_tenant_id UUID,
  p_role_id UUID,
  p_name TEXT,
  p_description TEXT,
  p_hierarchy_level INTEGER,
  p_permission_codes TEXT[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_level INTEGER;
  v_actor_role TEXT;
  v_role_id UUID;
  v_old_role RECORD;
  v_old_permissions TEXT[];
  v_role_name TEXT := TRIM(COALESCE(p_name, ''));
  v_role_code TEXT;
  v_action TEXT;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.roles.manage') THEN
    RAISE EXCEPTION 'Forbidden: rbac.roles.manage permission required.';
  END IF;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required.';
  END IF;
  PERFORM 1 FROM public.institutions WHERE id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The institution does not exist.';
  END IF;
  IF v_role_name = '' OR LENGTH(v_role_name) > 120 THEN
    RAISE EXCEPTION 'Role name must contain between 1 and 120 characters.';
  END IF;
  IF COALESCE(LENGTH(p_description), 0) > 500 THEN
    RAISE EXCEPTION 'Role description cannot exceed 500 characters.';
  END IF;
  IF p_hierarchy_level IS NULL OR p_hierarchy_level < 1 OR p_hierarchy_level > 99 THEN
    RAISE EXCEPTION 'Custom role hierarchy must be between 1 and 99.';
  END IF;
  IF p_permission_codes IS NULL OR CARDINALITY(p_permission_codes) > 100 THEN
    RAISE EXCEPTION 'Select a valid set of role permissions.';
  END IF;
  IF '*' = ANY(p_permission_codes) THEN
    RAISE EXCEPTION 'The full-access wildcard cannot be assigned to a custom role.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM UNNEST(p_permission_codes) AS requested(code)
    LEFT JOIN public.permissions p ON p.code = requested.code
    WHERE p.code IS NULL
  ) THEN
    RAISE EXCEPTION 'One or more selected permissions are not recognized.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.tenant_roles r
    WHERE r.tenant_id = p_tenant_id
      AND LOWER(r.name) = LOWER(v_role_name)
      AND r.id IS DISTINCT FROM p_role_id
  ) THEN
    RAISE EXCEPTION 'A role with this name already exists in the institution.';
  END IF;

  SELECT tr.hierarchy_level, tr.code
  INTO v_actor_level, v_actor_role
  FROM public.tenant_memberships tm
  JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.user_id = v_actor
    AND tm.status = 'active'
  LIMIT 1;

  IF v_actor_level IS NULL OR p_hierarchy_level >= v_actor_level THEN
    RAISE EXCEPTION 'Custom roles must have lower authority than your own role.';
  END IF;

  IF p_role_id IS NULL THEN
    v_role_id := uuid_generate_v4();
    v_role_code := 'custom_' || SUBSTRING(REPLACE(v_role_id::TEXT, '-', ''), 1, 16);
    INSERT INTO public.tenant_roles (
      id, tenant_id, code, name, description, is_system, hierarchy_level
    ) VALUES (
      v_role_id, p_tenant_id, v_role_code, v_role_name,
      NULLIF(TRIM(COALESCE(p_description, '')), ''), false, p_hierarchy_level
    );
    v_action := 'rbac.custom_role_created';
  ELSE
    SELECT id, code, name, description, hierarchy_level
    INTO v_old_role
    FROM public.tenant_roles
    WHERE tenant_id = p_tenant_id
      AND id = p_role_id
      AND is_system = false
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The selected custom role does not exist.';
    END IF;
    IF v_old_role.hierarchy_level >= v_actor_level THEN
      RAISE EXCEPTION 'You cannot modify a role at or above your own authority level.';
    END IF;

    SELECT COALESCE(array_agg(p.code::TEXT ORDER BY p.code), ARRAY[]::TEXT[])
    INTO v_old_permissions
    FROM public.tenant_role_permissions rp
    JOIN public.permissions p ON p.id = rp.permission_id
    WHERE rp.tenant_id = p_tenant_id AND rp.role_id = p_role_id;

    UPDATE public.tenant_roles
    SET name = v_role_name,
        description = NULLIF(TRIM(COALESCE(p_description, '')), ''),
        hierarchy_level = p_hierarchy_level
    WHERE tenant_id = p_tenant_id AND id = p_role_id;
    v_role_id := p_role_id;
    v_role_code := v_old_role.code;
    v_action := 'rbac.custom_role_updated';

    DELETE FROM public.tenant_role_permissions
    WHERE tenant_id = p_tenant_id AND role_id = p_role_id;
  END IF;

  INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
  SELECT p_tenant_id, v_role_id, p.id
  FROM public.permissions p
  WHERE p.code = ANY(p_permission_codes);

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, v_actor_role, v_action, 'core',
    'tenant_role', v_role_id,
    CASE WHEN p_role_id IS NULL THEN NULL ELSE jsonb_build_object(
      'name', v_old_role.name,
      'description', v_old_role.description,
      'hierarchy_level', v_old_role.hierarchy_level,
      'permission_codes', COALESCE(v_old_permissions, ARRAY[]::TEXT[])
    ) END,
    jsonb_build_object(
      'code', v_role_code,
      'name', v_role_name,
      'description', NULLIF(TRIM(COALESCE(p_description, '')), ''),
      'hierarchy_level', p_hierarchy_level,
      'permission_codes', p_permission_codes
    ),
    true
  );

  RETURN v_role_id;
END;
$$;

REVOKE ALL ON FUNCTION public.list_role_permission_catalog(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_custom_tenant_roles(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_custom_tenant_role(UUID, UUID, TEXT, TEXT, INTEGER, TEXT[]) FROM PUBLIC, anon;
REVOKE INSERT, UPDATE, DELETE ON public.tenant_roles, public.tenant_role_permissions FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_role_permission_catalog(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_custom_tenant_roles(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_custom_tenant_role(UUID, UUID, TEXT, TEXT, INTEGER, TEXT[]) TO authenticated;
