UPDATE public.permissions
SET code = 'legacy.all_permissions.disabled',
    module_code = 'core',
    action = 'disabled',
    description = 'Disabled legacy wildcard; assign explicit permissions instead'
WHERE code = '*';

CREATE OR REPLACE FUNCTION app_security.has_permission(p_tenant_id UUID, p_permission_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships membership
    JOIN public.tenant_role_permissions role_permission
      ON role_permission.tenant_id = membership.tenant_id
      AND (
        role_permission.role_id = membership.role_id
        OR EXISTS (
          SELECT 1
          FROM public.tenant_membership_roles additional_role
          WHERE additional_role.tenant_id = membership.tenant_id
            AND additional_role.membership_id = membership.id
            AND additional_role.role_id = role_permission.role_id
        )
      )
    JOIN public.permissions permission
      ON permission.id = role_permission.permission_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.user_id = auth.uid()
      AND membership.status = 'active'
      AND permission.code = p_permission_code
  );
$$;

CREATE OR REPLACE FUNCTION public.has_permission_check(
  p_tenant_id UUID,
  p_user_id UUID,
  p_permission TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships membership
    JOIN public.tenant_role_permissions role_permission
      ON role_permission.tenant_id = membership.tenant_id
      AND (
        role_permission.role_id = membership.role_id
        OR EXISTS (
          SELECT 1
          FROM public.tenant_membership_roles additional_role
          WHERE additional_role.tenant_id = membership.tenant_id
            AND additional_role.membership_id = membership.id
            AND additional_role.role_id = role_permission.role_id
        )
      )
    JOIN public.permissions permission
      ON permission.id = role_permission.permission_id
    JOIN public.institutions institution
      ON institution.id = membership.tenant_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.user_id = p_user_id
      AND membership.status = 'active'
      AND institution.status IN ('onboarding', 'active')
      AND permission.code = p_permission
  );
$$;

INSERT INTO public.permissions (code, module_code, action, description, is_sensitive) VALUES
  ('leadership.dashboard.view', 'leadership', 'view_dashboard', 'View authorized leadership dashboard aggregates', false),
  ('leadership.executive.view', 'leadership', 'view_executive', 'View executive oversight summaries', false),
  ('leadership.administration.view', 'leadership', 'view_administration', 'View administrative oversight summaries', false),
  ('leadership.academics.view', 'leadership', 'view_academics', 'View academic leadership summaries', false),
  ('leadership.student_affairs.view', 'leadership', 'view_student_affairs', 'View student affairs summaries', false),
  ('leadership.decisions.manage', 'leadership', 'manage_decisions', 'Record and track authorized executive decisions', true),
  ('leadership.directives.manage', 'leadership', 'manage_directives', 'Issue and review institutional directives', true),
  ('leadership.meetings.view', 'leadership', 'view_meetings', 'View authorized institutional meeting records', false),
  ('leadership.meetings.manage', 'leadership', 'manage_meetings', 'Manage authorized institutional meetings and resolutions', true),
  ('leadership.meetings.secretariat', 'leadership', 'manage_office_meetings', 'Schedule and maintain meetings scoped to an assigned office', true),
  ('leadership.meetings.approve', 'leadership', 'approve_meetings', 'Approve institutional meeting minutes and resolutions', true),
  ('leadership.correspondence.manage', 'leadership', 'manage_correspondence', 'Manage authorized institutional correspondence', true),
  ('leadership.secretariat.manage', 'leadership', 'manage_secretariat', 'Manage assigned office registry and secretarial records', true),
  ('leadership.reports.view', 'leadership', 'view_reports', 'Generate authorized leadership reports', false)
ON CONFLICT (code) DO UPDATE
SET module_code = EXCLUDED.module_code,
    action = EXCLUDED.action,
    description = EXCLUDED.description,
    is_sensitive = EXCLUDED.is_sensitive;

INSERT INTO public.tenant_roles (tenant_id, code, name, is_system, hierarchy_level)
SELECT institution.id, role.code, role.name, true, role.hierarchy_level
FROM public.institutions institution
CROSS JOIN (VALUES
  ('deputy_principal_administration', 'Deputy Principal – Administration', 85),
  ('deputy_principal_academics', 'Deputy Principal – Academics', 85),
  ('dean_of_students', 'Dean of Students', 80),
  ('principal_secretary', 'Principal''s Secretary', 60),
  ('administrative_secretary', 'Administrative Secretary', 55),
  ('academic_secretary', 'Academic Secretary', 55),
  ('departmental_secretary', 'Departmental Secretary', 50)
) AS role(code, name, hierarchy_level)
ON CONFLICT (tenant_id, code) DO NOTHING;

WITH role_permission_map(role_code, permission_code) AS (
  VALUES
    ('principal', 'leadership.dashboard.view'),
    ('principal', 'leadership.executive.view'),
    ('principal', 'leadership.decisions.manage'),
    ('principal', 'leadership.directives.manage'),
    ('principal', 'leadership.meetings.manage'),
    ('principal', 'leadership.meetings.approve'),
    ('principal', 'leadership.correspondence.manage'),
    ('principal', 'leadership.reports.view'),
    ('deputy_principal', 'leadership.dashboard.view'),
    ('deputy_principal', 'leadership.reports.view'),
    ('deputy_principal_administration', 'leadership.dashboard.view'),
    ('deputy_principal_administration', 'leadership.administration.view'),
    ('deputy_principal_administration', 'leadership.reports.view'),
    ('deputy_principal_academics', 'leadership.dashboard.view'),
    ('deputy_principal_academics', 'leadership.academics.view'),
    ('deputy_principal_academics', 'leadership.reports.view'),
    ('dean_of_students', 'leadership.dashboard.view'),
    ('dean_of_students', 'leadership.student_affairs.view'),
    ('dean_of_students', 'leadership.reports.view'),
    ('principal_secretary', 'leadership.secretariat.manage'),
    ('principal_secretary', 'leadership.meetings.secretariat'),
    ('principal_secretary', 'leadership.correspondence.manage'),
    ('administrative_secretary', 'leadership.secretariat.manage'),
    ('administrative_secretary', 'leadership.meetings.secretariat'),
    ('administrative_secretary', 'leadership.correspondence.manage'),
    ('academic_secretary', 'leadership.secretariat.manage'),
    ('academic_secretary', 'leadership.meetings.secretariat'),
    ('academic_secretary', 'leadership.correspondence.manage'),
    ('academic_secretary', 'leadership.academics.view'),
    ('departmental_secretary', 'departments.view'),
    ('departmental_secretary', 'departments.meetings.secretariat'),
    ('departmental_secretary', 'departments.manage_documents')
)
INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN role_permission_map mapped ON mapped.role_code = role.code
JOIN public.permissions permission ON permission.code = mapped.permission_code
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

DELETE FROM public.tenant_role_permissions role_permission
USING public.tenant_roles role, public.permissions permission
WHERE role_permission.tenant_id = role.tenant_id
  AND role_permission.role_id = role.id
  AND role_permission.permission_id = permission.id
  AND role.code IN ('principal', 'deputy_principal')
  AND permission.code = 'legacy.all_permissions.disabled';

REVOKE ALL ON FUNCTION public.has_permission_check(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission_check(UUID, UUID, TEXT) TO service_role;
