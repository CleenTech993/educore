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
    'audit.read',
    'audit.export'
  ])
WHERE role.code = 'institution_administrator'
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
