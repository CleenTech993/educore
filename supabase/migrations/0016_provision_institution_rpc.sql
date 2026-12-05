-- ============================================================================
-- EduCore IMS — Migration 0016: Atomic Institution Approval & Provisioning RPC
-- ============================================================================

-- 1. Ensure default subscription plans & core permissions exist even if seed.sql was not run
INSERT INTO public.subscription_plans (id, code, name, description, max_students, max_staff, max_campuses, storage_limit_mb, custom_domain_allowed, support_level, price_monthly_kes, price_annual_kes, included_modules)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'starter', 'TVET Starter', 'Core admissions, students, academics and fee collection for VTCs', 500, 40, 1, 5120, false, 'standard', 15000, 150000, ARRAY['institutions','admissions','students','academics','finance','attendance','student-portal','communication']),
  ('10000000-0000-0000-0000-000000000002', 'professional', 'TVET Professional', 'Full CBET, examinations, M-Pesa, HR, library, hostel and portals', 3000, 200, 3, 25600, true, 'priority', 45000, 450000, ARRAY['institutions','admissions','students','academics','cbet','examinations','finance','hr','timetable','attendance','hostel','library','attachment','communication','graduation','reports','student-portal','trainer-portal','guardian-portal']),
  ('10000000-0000-0000-0000-000000000003', 'enterprise', 'National Polytechnic Enterprise', 'Unlimited multi-campus ERP with procurement, welfare, alumni & self-hosted licensing', 25000, 1500, 15, 204800, true, 'dedicated', 120000, 1200000, ARRAY['institutions','admissions','students','academics','cbet','examinations','finance','hr','timetable','attendance','hostel','library','attachment','inventory','procurement','welfare','communication','graduation','alumni','reports','student-portal','trainer-portal','guardian-portal'])
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.permissions (code, module_code, action, description, is_sensitive) VALUES
  ('legacy.all_permissions.disabled', 'core', 'disabled', 'Disabled legacy wildcard; assign explicit permissions instead', true),
  ('institution.settings.update', 'institutions', 'update', 'Update institution profile, branding and configuration', false),
  ('institution.structure.manage', 'institutions', 'manage', 'Manage campuses, departments and facilities', false),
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
  ('leadership.reports.view', 'leadership', 'view_reports', 'Generate authorized leadership reports', false),
  ('rbac.members.read', 'core', 'read', 'View institution members', false),
  ('rbac.members.manage', 'core', 'manage', 'Invite, assign roles and revoke members', true),
  ('rbac.roles.manage', 'core', 'manage', 'Create and edit custom institutional roles', true),
  ('audit.read', 'core', 'read', 'Inspect institutional audit trail', true),
  ('admissions.configure', 'admissions', 'configure', 'Configure intakes and admission rules', false),
  ('admissions.read', 'admissions', 'read', 'View submitted admission applications', false),
  ('admissions.create', 'admissions', 'create', 'Create admission applications', false),
  ('admissions.review', 'admissions', 'review', 'Verify and review applications', false),
  ('admissions.approve', 'admissions', 'approve', 'Approve admissions and enroll students', true),
  ('students.read', 'students', 'read', 'View consolidated student profiles', false),
  ('students.manage', 'students', 'manage', 'Register and update student records and statuses', true),
  ('academics.configure', 'academics', 'configure', 'Configure academic years and terms', false),
  ('academics.programmes.manage', 'academics', 'manage', 'Manage programmes and cohorts', false),
  ('academics.curriculum.manage', 'academics', 'manage', 'Manage curriculum versions and units', false),
  ('academics.cohorts.manage', 'academics', 'manage', 'Manage class cohorts', false),
  ('cbet.assess', 'cbet', 'assess', 'Conduct CBET competency assessments and upload evidence', false),
  ('cbet.moderate', 'cbet', 'moderate', 'Moderate and verify competency outcomes', true),
  ('exams.results.read', 'examinations', 'read', 'View examination results', false),
  ('exams.marks.enter', 'examinations', 'enter', 'Enter theory and practical marks', false),
  ('exams.results.approve', 'examinations', 'approve', 'Approve and publish examination results', true),
  ('finance.read', 'finance', 'read', 'View student invoices, payments and fee reports', false),
  ('finance.invoices.manage', 'finance', 'manage', 'Generate student invoices and fee structures', true),
  ('finance.mpesa.reconcile', 'finance', 'reconcile', 'Reconcile M-Pesa and bank transactions', true),
  ('finance.accounting.manage', 'finance', 'accounting', 'Post general ledger journals and approve expenses', true),
  ('hr.staff.read', 'hr', 'read', 'View staff directory', false),
  ('hr.payroll.manage', 'hr', 'payroll', 'Run payroll and view sensitive HR records', true),
  ('timetable.manage', 'timetable', 'manage', 'Manage academic timetables and conflict overrides', false),
  ('attendance.mark', 'attendance', 'mark', 'Mark class and workshop attendance', false),
  ('hostel.manage', 'hostel', 'manage', 'Manage hostels, rooms and bed allocations', false),
  ('library.manage', 'library', 'manage', 'Manage library catalogue and loans', false),
  ('attachment.manage', 'attachment', 'manage', 'Coordinate industrial attachment placements', false),
  ('inventory.manage', 'inventory', 'manage', 'Manage stores, inventory and procurement', false),
  ('welfare.confidential.manage', 'welfare', 'manage', 'Access confidential welfare and disciplinary cases', true),
  ('communication.manage', 'communication', 'manage', 'Send institutional announcements and SMS/email', false),
  ('graduation.manage', 'graduation', 'manage', 'Manage clearance, graduation and alumni', true),
  ('documents.read', 'core', 'read', 'Access and verify generated institutional documents', false),
  ('reports.read', 'reports', 'read', 'View and export institutional analytics', false)
ON CONFLICT (code) DO NOTHING;

-- 2. Pending Principal Assignments (auto-links principal on first signup/login)
CREATE TABLE IF NOT EXISTS public.pending_institution_principals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  email VARCHAR(180) NOT NULL,
  role_id UUID NOT NULL,
  assigned_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email)
);

ALTER TABLE public.pending_institution_principals ENABLE ROW LEVEL SECURITY;
CREATE POLICY "pending_principals_platform_only" ON public.pending_institution_principals
  FOR ALL USING (app_security.is_platform_admin());

-- Update bootstrap_super_admin_session to also auto-link pending institution principals on sign-in
CREATE OR REPLACE FUNCTION public.bootstrap_super_admin_session()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_allowlisted RECORD;
  v_pending RECORD;
  v_is_admin BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('is_platform_super_admin', false);
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  IF v_email IS NOT NULL THEN
    INSERT INTO public.user_profiles (id, email, full_name)
    VALUES (v_uid, LOWER(v_email), SPLIT_PART(v_email, '@', 1))
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO v_allowlisted
    FROM public.platform_super_admin_allowlist
    WHERE LOWER(email) = LOWER(v_email);

    IF FOUND THEN
      INSERT INTO public.platform_admins (
        user_id, role_title, can_provision_tenants, can_manage_billing, is_active
      ) VALUES (
        v_uid, v_allowlisted.role_title, true, true, true
      )
      ON CONFLICT (user_id) DO UPDATE
        SET is_active = true,
            can_provision_tenants = true,
            can_manage_billing = true;
    END IF;

    -- Auto-link newly approved institution principal if email matches
    FOR v_pending IN
      SELECT * FROM public.pending_institution_principals
      WHERE LOWER(email) = LOWER(v_email) AND assigned_at IS NULL
    LOOP
      INSERT INTO public.tenant_memberships (tenant_id, user_id, role_id, status, is_default)
      VALUES (v_pending.tenant_id, v_uid, v_pending.role_id, 'active', true)
      ON CONFLICT (tenant_id, user_id) DO NOTHING;

      UPDATE public.pending_institution_principals
      SET assigned_at = now()
      WHERE id = v_pending.id;
    END LOOP;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.platform_admins
    WHERE user_id = v_uid AND is_active = true
  ) INTO v_is_admin;

  RETURN jsonb_build_object(
    'is_platform_super_admin', v_is_admin,
    'email', v_email
  );
END;
$$;

-- 3. Atomic RPC to approve an institution application and provision full tenant environment
CREATE OR REPLACE FUNCTION public.approve_and_provision_institution(p_application_id UUID)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_app RECORD;
  v_plan RECORD;
  v_inst RECORD;
  v_mod TEXT;
  v_role_id UUID;
  v_principal_role_id UUID;
  v_contact_uid UUID;
  v_perm_id UUID;
  v_roles CONSTANT JSONB := '[
    {"code":"principal","name":"Principal","hierarchy":100,"perms":["leadership.dashboard.view","leadership.executive.view","leadership.decisions.manage","leadership.directives.manage","leadership.meetings.manage","leadership.meetings.approve","leadership.correspondence.manage","leadership.reports.view"]},
    {"code":"deputy_principal","name":"Deputy Principal","hierarchy":90,"perms":["leadership.dashboard.view","leadership.reports.view"]},
    {"code":"deputy_principal_administration","name":"Deputy Principal – Administration","hierarchy":85,"perms":["leadership.dashboard.view","leadership.administration.view","leadership.reports.view"]},
    {"code":"deputy_principal_academics","name":"Deputy Principal – Academics","hierarchy":85,"perms":["leadership.dashboard.view","leadership.academics.view","leadership.reports.view"]},
    {"code":"dean_of_students","name":"Dean of Students","hierarchy":80,"perms":["leadership.dashboard.view","leadership.student_affairs.view","leadership.reports.view"]},
    {"code":"principal_secretary","name":"Principal's Secretary","hierarchy":60,"perms":["leadership.secretariat.manage","leadership.meetings.secretariat","leadership.correspondence.manage"]},
    {"code":"administrative_secretary","name":"Administrative Secretary","hierarchy":55,"perms":["leadership.secretariat.manage","leadership.meetings.secretariat","leadership.correspondence.manage"]},
    {"code":"academic_secretary","name":"Academic Secretary","hierarchy":55,"perms":["leadership.secretariat.manage","leadership.meetings.secretariat","leadership.correspondence.manage","leadership.academics.view"]},
    {"code":"departmental_secretary","name":"Departmental Secretary","hierarchy":50,"perms":["departments.view","departments.meetings.secretariat","departments.manage_documents"]},
    {"code":"registrar","name":"Registrar","hierarchy":80,"perms":["admissions.configure","admissions.read","admissions.review","admissions.approve","students.read","students.manage","documents.read","reports.read"]},
    {"code":"academic_registrar","name":"Academic Registrar","hierarchy":80,"perms":["academics.configure","academics.programmes.manage","academics.curriculum.manage","academics.cohorts.manage","exams.results.read","exams.results.approve","graduation.manage","reports.read"]},
    {"code":"hod","name":"Head of Department","hierarchy":70,"perms":["students.read","cbet.assess","cbet.moderate","exams.results.read","timetable.manage","attendance.mark","reports.read"]},
    {"code":"trainer","name":"Trainer / Lecturer","hierarchy":50,"perms":["students.read","cbet.assess","exams.marks.enter","attendance.mark"]},
    {"code":"finance_officer","name":"Finance Officer","hierarchy":75,"perms":["students.read","finance.read","finance.invoices.manage","finance.mpesa.reconcile","finance.accounting.manage","documents.read","reports.read"]},
    {"code":"accountant","name":"Accountant","hierarchy":65,"perms":["students.read","finance.read","finance.accounting.manage","reports.read"]},
    {"code":"hr_officer","name":"HR Officer","hierarchy":70,"perms":["hr.staff.read","hr.payroll.manage","reports.read"]},
    {"code":"librarian","name":"Librarian","hierarchy":50,"perms":["students.read","library.manage"]},
    {"code":"hostel_manager","name":"Hostel Manager","hierarchy":50,"perms":["students.read","hostel.manage"]},
    {"code":"attachment_coordinator","name":"Attachment Coordinator","hierarchy":55,"perms":["students.read","attachment.manage","reports.read"]},
    {"code":"storekeeper","name":"Storekeeper / Procurement","hierarchy":50,"perms":["inventory.manage"]},
    {"code":"welfare_officer","name":"Welfare & Counselling Officer","hierarchy":60,"perms":["students.read","welfare.confidential.manage"]},
    {"code":"student","name":"Student","hierarchy":10,"perms":[]},
    {"code":"guardian","name":"Parent / Guardian","hierarchy":10,"perms":[]}
  ]'::jsonb;
  v_role_item JSONB;
  v_perm_code TEXT;
BEGIN
  IF NOT app_security.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Active Platform Super Admin privilege required to provision institutions.';
  END IF;

  SELECT * INTO v_app
  FROM public.institution_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Institution application not found.';
  END IF;

  IF v_app.status = 'approved' AND v_app.provisioned_institution_id IS NOT NULL THEN
    RETURN jsonb_build_object('already_provisioned', true, 'institution_id', v_app.provisioned_institution_id);
  END IF;

  SELECT * INTO v_plan
  FROM public.subscription_plans
  WHERE code = v_app.requested_plan_code
  LIMIT 1;

  IF NOT FOUND THEN
    SELECT * INTO v_plan FROM public.subscription_plans ORDER BY price_annual_kes ASC LIMIT 1;
  END IF;

  -- Create institution tenant
  INSERT INTO public.institutions (
    code, slug, name, short_name, registration_number, education_model, status,
    email, phone, county, subdomain, approved_at, approved_by
  ) VALUES (
    UPPER(TRIM(v_app.proposed_code)),
    LOWER(TRIM(v_app.proposed_slug)),
    TRIM(v_app.institution_name),
    UPPER(TRIM(v_app.proposed_code)),
    v_app.tvet_registration_no,
    v_app.education_model,
    'active',
    LOWER(TRIM(v_app.contact_email)),
    TRIM(v_app.contact_phone),
    TRIM(v_app.county),
    LOWER(TRIM(v_app.proposed_slug)),
    now(),
    v_actor
  )
  RETURNING * INTO v_inst;

  -- Create active subscription & module entitlements
  INSERT INTO public.tenant_subscriptions (tenant_id, plan_id, status, billing_cycle, ends_at)
  VALUES (v_inst.id, v_plan.id, 'active', 'annual', now() + interval '365 days');

  FOREACH v_mod IN ARRAY v_plan.included_modules
  LOOP
    INSERT INTO public.tenant_module_entitlements (tenant_id, module_code, is_enabled, updated_by)
    VALUES (v_inst.id, v_mod, true, v_actor)
    ON CONFLICT (tenant_id, module_code) DO NOTHING;
  END LOOP;

  -- Seed default Main Campus, Assessment Bodies, and Chart of Accounts
  INSERT INTO public.campuses (tenant_id, code, name, county, is_main)
  VALUES (v_inst.id, 'MAIN', v_inst.name || ' - Main Campus', v_inst.county, true);

  INSERT INTO public.assessment_bodies (tenant_id, code, name, framework_type)
  VALUES
    (v_inst.id, 'TVET_CDACC', 'TVET Curriculum Development, Assessment and Certification Council', 'CBET'),
    (v_inst.id, 'KNEC', 'Kenya National Examinations Council', 'SUMMATIVE');

  INSERT INTO public.chart_of_accounts (tenant_id, account_code, account_name, account_type, is_system)
  VALUES
    (v_inst.id, '1010', 'Cash & M-Pesa Clearing', 'asset', true),
    (v_inst.id, '1200', 'Student Fee Receivables', 'asset', true),
    (v_inst.id, '4000', 'Tuition & Training Fees Income', 'income', true),
    (v_inst.id, '5010', 'Workshop & Training Consumables', 'expense', true);

  -- Create default institutional RBAC roles & attach permissions
  FOR v_role_item IN SELECT * FROM jsonb_array_elements(v_roles)
  LOOP
    INSERT INTO public.tenant_roles (tenant_id, code, name, is_system, hierarchy_level)
    VALUES (
      v_inst.id,
      v_role_item ->> 'code',
      v_role_item ->> 'name',
      true,
      (v_role_item ->> 'hierarchy')::INTEGER
    )
    RETURNING id INTO v_role_id;

    IF (v_role_item ->> 'code') = 'principal' THEN
      v_principal_role_id := v_role_id;
    END IF;

    FOR v_perm_code IN SELECT jsonb_array_elements_text(v_role_item -> 'perms')
    LOOP
      SELECT id INTO v_perm_id FROM public.permissions WHERE code = v_perm_code LIMIT 1;
      IF v_perm_id IS NOT NULL THEN
        INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
        VALUES (v_inst.id, v_role_id, v_perm_id)
        ON CONFLICT DO NOTHING;
      END IF;
    END LOOP;
  END LOOP;

  -- Link principal contact if account already exists; otherwise queue for auto-link on signup
  IF v_principal_role_id IS NOT NULL THEN
    SELECT id INTO v_contact_uid FROM public.user_profiles WHERE LOWER(email) = LOWER(v_app.contact_email) LIMIT 1;
    IF v_contact_uid IS NOT NULL THEN
      INSERT INTO public.tenant_memberships (tenant_id, user_id, role_id, status, is_default, invited_by)
      VALUES (v_inst.id, v_contact_uid, v_principal_role_id, 'active', true, v_actor)
      ON CONFLICT (tenant_id, user_id) DO NOTHING;
    ELSE
      INSERT INTO public.pending_institution_principals (tenant_id, email, role_id)
      VALUES (v_inst.id, LOWER(TRIM(v_app.contact_email)), v_principal_role_id)
      ON CONFLICT (tenant_id, email) DO NOTHING;
    END IF;
  END IF;

  -- Mark application approved
  UPDATE public.institution_applications
  SET status = 'approved',
      provisioned_institution_id = v_inst.id,
      reviewed_by = v_actor,
      reviewed_at = now()
  WHERE id = v_app.id;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, actor_role, action, module_code, entity_type, entity_id, new_values)
  VALUES (
    NULL, v_actor, 'platform_super_admin', 'platform.tenant_provisioned', 'platform', 'institution', v_inst.id,
    jsonb_build_object('code', v_inst.code, 'slug', v_inst.slug, 'plan', v_plan.code)
  );

  RETURN jsonb_build_object(
    'already_provisioned', false,
    'institution_id', v_inst.id,
    'code', v_inst.code,
    'slug', v_inst.slug
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.approve_and_provision_institution(UUID) TO authenticated;
