DROP FUNCTION IF EXISTS public.list_department_position_permissions(UUID, UUID);

CREATE FUNCTION public.list_department_position_permissions(
  p_tenant_id UUID,
  p_department_id UUID
)
RETURNS TABLE (
  position_id UUID,
  position_name TEXT,
  permission_code TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.view') THEN
    RAISE EXCEPTION 'Department workspace access is required.';
  END IF;

  RETURN QUERY
  SELECT position.id, position.name::TEXT, permission.code::TEXT
  FROM public.department_positions position
  LEFT JOIN public.department_position_permissions grant_row
    ON grant_row.tenant_id = position.tenant_id
   AND grant_row.department_id = p_department_id
   AND grant_row.position_id = position.id
  LEFT JOIN public.permissions permission ON permission.id = grant_row.permission_id
  WHERE position.tenant_id = p_tenant_id
    AND position.is_active
    AND (position.department_id IS NULL OR position.department_id = p_department_id)
  ORDER BY position.name, permission.code;
END;
$$;

REVOKE ALL ON FUNCTION public.list_department_position_permissions(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_department_position_permissions(UUID, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
