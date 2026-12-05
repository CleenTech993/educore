INSERT INTO public.permissions (code, module_code, action, description, is_sensitive)
VALUES (
  'departments.meetings.secretariat',
  'departments',
  'meetings_secretariat',
  'Schedule departmental meetings and maintain minutes and action items',
  false
)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN public.permissions permission
  ON permission.code = 'departments.meetings.secretariat'
WHERE role.code = 'departmental_secretary'
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

DELETE FROM public.tenant_role_permissions role_permission
USING public.tenant_roles role, public.permissions permission
WHERE role_permission.tenant_id = role.tenant_id
  AND role_permission.role_id = role.id
  AND role_permission.permission_id = permission.id
  AND role.code = 'departmental_secretary'
  AND permission.code = 'departments.manage_meetings';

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

REVOKE ALL ON FUNCTION public.set_department_position_permissions(UUID, UUID, UUID, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_department_position_permissions(UUID, UUID, UUID, TEXT[]) TO authenticated;

DROP POLICY IF EXISTS department_meetings_manage ON public.department_meetings;
CREATE POLICY department_meetings_manage
  ON public.department_meetings FOR ALL
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.meetings.secretariat')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_meetings')
  )
  WITH CHECK (
    app_security.has_department_access(tenant_id, department_id, 'departments.meetings.secretariat')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_meetings')
  );

DROP POLICY IF EXISTS department_meeting_actions_manage ON public.department_meeting_actions;
CREATE POLICY department_meeting_actions_manage
  ON public.department_meeting_actions FOR ALL
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.meetings.secretariat')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_meetings')
  )
  WITH CHECK (
    app_security.has_department_access(tenant_id, department_id, 'departments.meetings.secretariat')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_meetings')
  );
