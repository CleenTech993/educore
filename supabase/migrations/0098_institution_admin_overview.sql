CREATE OR REPLACE FUNCTION public.get_institution_admin_overview(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.members.read') THEN
    RAISE EXCEPTION 'Forbidden: rbac.members.read permission required.';
  END IF;

  SELECT jsonb_build_object(
    'institution', jsonb_build_object(
      'id', institution.id,
      'name', institution.name,
      'code', institution.code,
      'logo_url', institution.logo_url,
      'education_model', institution.education_model
    ),
    'academic_year', (
      SELECT jsonb_build_object('name', year.name, 'code', year.code)
      FROM public.academic_years year
      WHERE year.tenant_id = institution.id AND year.is_current
      ORDER BY year.start_date DESC
      LIMIT 1
    ),
    'academic_term', (
      SELECT jsonb_build_object('name', term.name, 'code', term.code)
      FROM public.academic_terms term
      WHERE term.tenant_id = institution.id AND term.is_current
      ORDER BY term.start_date DESC
      LIMIT 1
    ),
    'counts', jsonb_build_object(
      'registered_users', (
        SELECT COUNT(*)
        FROM public.tenant_memberships membership
        WHERE membership.tenant_id = institution.id
          AND membership.status <> 'revoked'
      ),
      'active_staff_accounts', (
        SELECT COUNT(*)
        FROM public.tenant_memberships membership
        JOIN public.tenant_roles role
          ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
        WHERE membership.tenant_id = institution.id
          AND membership.status = 'active'
          AND role.code NOT IN ('student', 'guardian')
      ),
      'active_student_accounts', (
        SELECT COUNT(*)
        FROM public.tenant_memberships membership
        JOIN public.tenant_roles role
          ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
        WHERE membership.tenant_id = institution.id
          AND membership.status = 'active'
          AND role.code = 'student'
      ),
      'suspended_accounts', (
        SELECT COUNT(*)
        FROM public.tenant_memberships membership
        WHERE membership.tenant_id = institution.id
          AND membership.status = 'suspended'
      ),
      'pending_staff_invitations', (
        SELECT COUNT(*)
        FROM public.staff_account_invitations invitation
        WHERE invitation.tenant_id = institution.id
          AND invitation.status IN ('pending', 'sent')
          AND invitation.expires_at > now()
      ),
      'users_awaiting_role_assignment', NULL,
      'departments', (
        SELECT COUNT(*)
        FROM public.departments department
        WHERE department.tenant_id = institution.id
          AND department.is_active
      ),
      'active_programmes', (
        SELECT COUNT(*)
        FROM public.programmes programme
        WHERE programme.tenant_id = institution.id
          AND programme.is_active
      ),
      'active_campuses', (
        SELECT COUNT(*)
        FROM public.campuses campus
        WHERE campus.tenant_id = institution.id
          AND campus.is_active
      )
    ),
    'enabled_modules', COALESCE((
      SELECT jsonb_agg(entitlement.module_code ORDER BY entitlement.module_code)
      FROM public.tenant_module_entitlements entitlement
      WHERE entitlement.tenant_id = institution.id
        AND entitlement.is_enabled
    ), '[]'::JSONB),
    'recent_administrative_activity', COALESCE((
      SELECT jsonb_agg(activity ORDER BY activity.created_at DESC)
      FROM (
        SELECT
          log.action,
          log.module_code,
          log.entity_type,
          log.entity_id,
          log.reason,
          log.is_sensitive_access,
          log.created_at,
          profile.full_name AS actor_name
        FROM public.audit_logs log
        LEFT JOIN public.user_profiles profile ON profile.id = log.actor_user_id
        WHERE log.tenant_id = institution.id
        ORDER BY log.created_at DESC
        LIMIT 10
      ) activity
    ), '[]'::JSONB),
    'service_health', jsonb_build_object(
      'database', 'connected',
      'authentication', 'authenticated',
      'file_storage', 'not_exposed',
      'notifications', 'not_exposed',
      'integrations', 'not_monitored',
      'background_jobs', 'not_monitored',
      'last_successful_backup', NULL,
      'storage_usage', NULL
    )
  )
  INTO v_result
  FROM public.institutions institution
  WHERE institution.id = p_tenant_id;

  IF v_result IS NULL THEN
    RAISE EXCEPTION 'Institution not found.';
  END IF;
  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_institution_admin_overview(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_institution_admin_overview(UUID) TO authenticated;
