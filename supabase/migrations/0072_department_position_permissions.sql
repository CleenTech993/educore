CREATE TABLE public.department_position_permissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  position_id UUID NOT NULL,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  granted_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, department_id, position_id, permission_id),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, position_id)
    REFERENCES public.department_positions(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX department_position_permissions_lookup
  ON public.department_position_permissions (tenant_id, department_id, position_id);

ALTER TABLE public.department_position_permissions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.department_position_permissions TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.department_position_permissions FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.has_active_department_assignment(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.department_staff_assignments assignment
    JOIN public.staff_profiles staff
      ON staff.tenant_id = assignment.tenant_id
     AND staff.id = assignment.staff_id
    WHERE assignment.tenant_id = p_tenant_id
      AND staff.user_id = auth.uid()
      AND staff.status = 'active'
      AND assignment.starts_on <= CURRENT_DATE
      AND (assignment.ends_on IS NULL OR assignment.ends_on >= CURRENT_DATE)
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_department_permission(
  p_tenant_id UUID,
  p_department_id UUID,
  p_permission_code TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.department_staff_assignments assignment
    JOIN public.staff_profiles staff
      ON staff.tenant_id = assignment.tenant_id
     AND staff.id = assignment.staff_id
    JOIN public.department_position_permissions grant_row
      ON grant_row.tenant_id = assignment.tenant_id
     AND grant_row.department_id = assignment.department_id
     AND grant_row.position_id = assignment.position_id
    JOIN public.permissions permission
      ON permission.id = grant_row.permission_id
    WHERE assignment.tenant_id = p_tenant_id
      AND assignment.department_id = p_department_id
      AND staff.user_id = auth.uid()
      AND staff.status = 'active'
      AND assignment.starts_on <= CURRENT_DATE
      AND (assignment.ends_on IS NULL OR assignment.ends_on >= CURRENT_DATE)
      AND permission.code = p_permission_code
  );
$$;

CREATE OR REPLACE FUNCTION public.list_my_department_permissions()
RETURNS TABLE (
  tenant_id UUID,
  permission_code TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT assignment.tenant_id, permission.code
  FROM public.department_staff_assignments assignment
  JOIN public.staff_profiles staff
    ON staff.tenant_id = assignment.tenant_id
   AND staff.id = assignment.staff_id
  JOIN public.tenant_memberships membership
    ON membership.tenant_id = assignment.tenant_id
   AND membership.user_id = staff.user_id
   AND membership.status = 'active'
  JOIN public.department_position_permissions grant_row
    ON grant_row.tenant_id = assignment.tenant_id
   AND grant_row.department_id = assignment.department_id
   AND grant_row.position_id = assignment.position_id
  JOIN public.permissions permission ON permission.id = grant_row.permission_id
  WHERE staff.user_id = auth.uid()
    AND staff.status = 'active'
    AND assignment.starts_on <= CURRENT_DATE
    AND (assignment.ends_on IS NULL OR assignment.ends_on >= CURRENT_DATE);
$$;

CREATE OR REPLACE FUNCTION app_security.has_department_scope(
  p_tenant_id UUID,
  p_department_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
      NOT app_security.is_hod_role_member(p_tenant_id)
      AND NOT app_security.has_active_department_assignment(p_tenant_id)
    )
    OR app_security.is_hod_for_department(p_tenant_id, p_department_id)
    OR EXISTS (
      SELECT 1
      FROM public.department_staff_assignments assignment
      JOIN public.staff_profiles staff
        ON staff.tenant_id = assignment.tenant_id
       AND staff.id = assignment.staff_id
      WHERE assignment.tenant_id = p_tenant_id
        AND assignment.department_id = p_department_id
        AND staff.user_id = auth.uid()
        AND staff.status = 'active'
        AND assignment.starts_on <= CURRENT_DATE
        AND (assignment.ends_on IS NULL OR assignment.ends_on >= CURRENT_DATE)
    );
$$;

CREATE OR REPLACE FUNCTION app_security.has_department_access(
  p_tenant_id UUID,
  p_department_id UUID,
  p_permission_code TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT app_security.is_tenant_member(p_tenant_id)
    AND app_security.is_module_enabled(p_tenant_id, 'institutions')
    AND app_security.has_department_scope(p_tenant_id, p_department_id)
    AND (
      app_security.has_permission(p_tenant_id, 'institution.structure.manage')
      OR app_security.has_permission(p_tenant_id, p_permission_code)
      OR app_security.has_department_permission(p_tenant_id, p_department_id, p_permission_code)
    );
$$;

DROP POLICY IF EXISTS department_position_permissions_read ON public.department_position_permissions;
CREATE POLICY department_position_permissions_read
  ON public.department_position_permissions FOR SELECT
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.view')
    OR app_security.has_permission(tenant_id, 'institution.structure.manage')
  );

CREATE OR REPLACE FUNCTION public.list_department_position_permissions(
  p_tenant_id UUID,
  p_department_id UUID
)
RETURNS TABLE (
  position_id UUID,
  position_name VARCHAR,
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
  SELECT position.id, position.name, permission.code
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

CREATE OR REPLACE FUNCTION public.set_department_position_permissions(
  p_tenant_id UUID,
  p_department_id UUID,
  p_position_id UUID,
  p_permission_codes TEXT[]
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allowed_codes CONSTANT TEXT[] := ARRAY[
    'departments.view',
    'departments.manage_programmes',
    'departments.view_students',
    'departments.manage_classes',
    'departments.assign_trainers',
    'departments.view_attendance',
    'departments.view_results',
    'departments.review_results',
    'departments.manage_workplans',
    'departments.approve_workplans',
    'departments.meetings.secretariat',
    'departments.manage_meetings',
    'departments.manage_documents',
    'departments.view_quality',
    'departments.manage_quality',
    'departments.submit_budget',
    'departments.view_budget',
    'departments.submit_requisitions',
    'departments.approve_requisitions',
    'departments.view_assets',
    'departments.request_asset_transfer',
    'departments.manage_reports'
  ];
  v_codes TEXT[] := COALESCE(p_permission_codes, ARRAY[]::TEXT[]);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.has_department_scope(p_tenant_id, p_department_id)
     OR NOT app_security.has_permission(p_tenant_id, 'institution.structure.manage') THEN
    RAISE EXCEPTION 'Institution structure management permission is required to configure departmental permission profiles.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.department_positions position
    WHERE position.tenant_id = p_tenant_id
      AND position.id = p_position_id
      AND position.is_active
      AND (position.department_id IS NULL OR position.department_id = p_department_id)
  ) THEN
    RAISE EXCEPTION 'Select an active departmental or shared position.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_codes) code
    WHERE code IS NULL OR NOT (code = ANY(v_allowed_codes))
  ) THEN
    RAISE EXCEPTION 'The permission profile includes a permission that cannot be assigned to a departmental position.';
  END IF;
  IF cardinality(v_codes) > 0 AND NOT ('departments.view' = ANY(v_codes)) THEN
    v_codes := array_append(v_codes, 'departments.view');
  END IF;

  DELETE FROM public.department_position_permissions grant_row
  WHERE grant_row.tenant_id = p_tenant_id
    AND grant_row.department_id = p_department_id
    AND grant_row.position_id = p_position_id;

  INSERT INTO public.department_position_permissions (
    tenant_id, department_id, position_id, permission_id, granted_by
  )
  SELECT DISTINCT p_tenant_id, p_department_id, p_position_id, permission.id, auth.uid()
  FROM public.permissions permission
  WHERE permission.code = ANY(v_codes)
    AND permission.code = ANY(v_allowed_codes);
END;
$$;

REVOKE ALL ON FUNCTION app_security.has_active_department_assignment(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.has_department_permission(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_security.has_active_department_assignment(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_department_permission(UUID, UUID, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.list_department_position_permissions(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_department_position_permissions(UUID, UUID, UUID, TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_my_department_permissions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_department_position_permissions(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_department_position_permissions(UUID, UUID, UUID, TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_department_permissions() TO authenticated;
