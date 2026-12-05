CREATE OR REPLACE FUNCTION app_security.sync_builtin_role_permissions(
  p_tenant_id UUID,
  p_role_id UUID,
  p_role_code TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_permission_codes TEXT[];
  v_permission_code TEXT;
  v_permission_id UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM public.tenant_roles role
    WHERE role.tenant_id = p_tenant_id
      AND role.id = p_role_id
      AND role.code = p_role_code
      AND role.is_system
  ) THEN
    RETURN;
  END IF;

  CASE p_role_code
    WHEN 'institution_administrator' THEN
      v_permission_codes := ARRAY[
        'rbac.members.read',
        'rbac.members.manage',
        'rbac.roles.manage',
        'institution.settings.update',
        'institution.structure.manage',
        'audit.read',
        'audit.export'
      ];
    WHEN 'registrar' THEN
      v_permission_codes := ARRAY['admissions.create', 'graduation.manage'];
    WHEN 'academic_registrar' THEN
      v_permission_codes := ARRAY['cbet.moderate', 'timetable.manage'];
    WHEN 'hod' THEN
      v_permission_codes := ARRAY[
        'admissions.read',
        'admissions.review',
        'academics.curriculum.manage'
      ];
    WHEN 'librarian' THEN
      v_permission_codes := ARRAY['library.metadata.search', 'library.metadata.import'];
    ELSE
      RETURN;
  END CASE;

  FOREACH v_permission_code IN ARRAY v_permission_codes LOOP
    SELECT permission.id
    INTO v_permission_id
    FROM public.permissions permission
    WHERE permission.code = v_permission_code;

    IF v_permission_id IS NULL THEN
      RAISE EXCEPTION 'Missing permission % required by system role %.',
        v_permission_code, p_role_code;
    END IF;

    INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
    VALUES (p_tenant_id, p_role_id, v_permission_id)
    ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.seed_builtin_role_template_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_security
AS $$
BEGIN
  PERFORM app_security.sync_builtin_role_permissions(
    NEW.tenant_id,
    NEW.id,
    NEW.code
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenant_roles_seed_builtin_role_template_permissions
  ON public.tenant_roles;
CREATE TRIGGER tenant_roles_seed_builtin_role_template_permissions
  AFTER INSERT ON public.tenant_roles
  FOR EACH ROW
  EXECUTE FUNCTION app_security.seed_builtin_role_template_permissions();

CREATE OR REPLACE FUNCTION app_security.seed_extended_system_roles(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role_item JSONB;
  v_role_id UUID;
  v_permission_code TEXT;
  v_permission_id UUID;
  v_extended_roles CONSTANT JSONB := '[
    {"code":"kitchen_manager","name":"Kitchen & Catering Manager","hierarchy":50,"perms":["kitchen.view","kitchen.manage","inventory.manage"]},
    {"code":"cleaning_supervisor","name":"Cleaning Supervisor","hierarchy":45,"perms":["cleaning.manage"]},
    {"code":"laundry_manager","name":"Laundry Manager","hierarchy":45,"perms":["laundry.manage"]},
    {"code":"security_officer","name":"Security Operations Officer","hierarchy":45,"perms":["security.operations.manage"]},
    {"code":"health_unit_officer","name":"Health Unit Officer","hierarchy":45,"perms":["health.records.manage"]},
    {"code":"events_coordinator","name":"Events & Conference Coordinator","hierarchy":55,"perms":["events.view","events.proposals.submit","events.venues.manage","events.operations.manage","events.reports.view"]},
    {"code":"utilities_manager","name":"Utilities Manager","hierarchy":55,"perms":["utilities.view","utilities.manage","utilities.readings.record","utilities.reports.view"]},
    {"code":"printing_officer","name":"Printing & Reprographics Officer","hierarchy":50,"perms":["printing.view","printing.jobs.manage","printing.reports.view"]},
    {"code":"sports_coordinator","name":"Sports & Recreation Coordinator","hierarchy":45,"perms":["sports.view","sports.manage"]},
    {"code":"farm_manager","name":"Institutional Farm Manager","hierarchy":45,"perms":["farm.view","farm.manage","inventory.manage"]},
    {"code":"support_services_admin","name":"Support Services Administrator","hierarchy":60,"perms":["support_services.manage"]}
  ]'::JSONB;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.institutions institution WHERE institution.id = p_tenant_id
  ) THEN
    RAISE EXCEPTION 'Cannot seed built-in roles for unknown institution %.', p_tenant_id;
  END IF;

  FOR v_role_item IN
    SELECT role.value
    FROM jsonb_array_elements(v_extended_roles) AS role(value)
  LOOP
    INSERT INTO public.tenant_roles (
      tenant_id, code, name, is_system, hierarchy_level
    )
    VALUES (
      p_tenant_id,
      v_role_item ->> 'code',
      v_role_item ->> 'name',
      true,
      (v_role_item ->> 'hierarchy')::INTEGER
    )
    ON CONFLICT (tenant_id, code) DO NOTHING;

    SELECT role.id
    INTO v_role_id
    FROM public.tenant_roles role
    WHERE role.tenant_id = p_tenant_id
      AND role.code = v_role_item ->> 'code'
      AND role.is_system;

    IF v_role_id IS NULL THEN
      CONTINUE;
    END IF;

    FOR v_permission_code IN
      SELECT jsonb_array_elements_text(v_role_item -> 'perms')
    LOOP
      SELECT permission.id
      INTO v_permission_id
      FROM public.permissions permission
      WHERE permission.code = v_permission_code;

      IF v_permission_id IS NULL THEN
        RAISE EXCEPTION 'Missing permission % required by system role %.',
          v_permission_code, v_role_item ->> 'code';
      END IF;

      INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
      VALUES (p_tenant_id, v_role_id, v_permission_id)
      ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
    END LOOP;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.seed_extended_system_roles_after_principal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, app_security
AS $$
BEGIN
  PERFORM app_security.seed_extended_system_roles(NEW.tenant_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenant_roles_seed_extended_system_roles
  ON public.tenant_roles;
CREATE TRIGGER tenant_roles_seed_extended_system_roles
  AFTER INSERT ON public.tenant_roles
  FOR EACH ROW
  WHEN (NEW.code = 'principal' AND NEW.is_system)
  EXECUTE FUNCTION app_security.seed_extended_system_roles_after_principal();

DO $$
DECLARE
  v_tenant_id UUID;
  v_role RECORD;
BEGIN
  FOR v_tenant_id IN
    SELECT institution.id FROM public.institutions institution
  LOOP
    PERFORM app_security.seed_extended_system_roles(v_tenant_id);
  END LOOP;

  FOR v_role IN
    SELECT role.tenant_id, role.id, role.code
    FROM public.tenant_roles role
    WHERE role.is_system
      AND role.code IN (
        'institution_administrator',
        'registrar',
        'academic_registrar',
        'hod',
        'librarian'
      )
  LOOP
    PERFORM app_security.sync_builtin_role_permissions(
      v_role.tenant_id,
      v_role.id,
      v_role.code
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION app_security.sync_builtin_role_permissions(UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.seed_builtin_role_template_permissions()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.seed_extended_system_roles(UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.seed_extended_system_roles_after_principal()
  FROM PUBLIC, anon, authenticated;
