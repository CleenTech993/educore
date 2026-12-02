-- ============================================================================
-- EduCore IMS — Development Seed Data (3 Independent Kenyan TVET Tenants)
-- ============================================================================
-- Safe for development seeding; do NOT run against production databases.

INSERT INTO public.subscription_plans (id, code, name, description, max_students, max_staff, max_campuses, storage_limit_mb, custom_domain_allowed, support_level, price_monthly_kes, price_annual_kes, included_modules)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'starter', 'TVET Starter', 'Core admissions, students, academics and fee collection for VTCs', 500, 40, 1, 5120, false, 'standard', 15000, 150000, ARRAY['institutions','admissions','students','academics','finance','attendance','student-portal','communication']),
  ('10000000-0000-0000-0000-000000000002', 'professional', 'TVET Professional', 'Full CBET, examinations, M-Pesa, HR, library, hostel and portals', 3000, 200, 3, 25600, true, 'priority', 45000, 450000, ARRAY['institutions','admissions','students','academics','cbet','examinations','finance','hr','timetable','attendance','hostel','library','attachment','communication','graduation','reports','student-portal','trainer-portal','guardian-portal']),
  ('10000000-0000-0000-0000-000000000003', 'enterprise', 'National Polytechnic Enterprise', 'Unlimited multi-campus ERP with procurement, welfare, alumni & self-hosted licensing', 25000, 1500, 15, 204800, true, 'dedicated', 120000, 1200000, ARRAY['institutions','admissions','students','academics','cbet','examinations','finance','hr','timetable','attendance','hostel','library','attachment','inventory','procurement','welfare','communication','graduation','alumni','reports','student-portal','trainer-portal','guardian-portal'])
ON CONFLICT (code) DO NOTHING;

-- Granular Permission Catalog
INSERT INTO public.permissions (code, module_code, action, description, is_sensitive) VALUES
  ('*', 'core', 'all', 'Full institutional administrator authority', true),
  ('institution.settings.update', 'institutions', 'update', 'Update institution profile, branding and configuration', false),
  ('institution.structure.manage', 'institutions', 'manage', 'Manage campuses, departments and facilities', false),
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

-- Three Independent Institutions (Tenants A, B, C)
INSERT INTO public.institutions (id, code, slug, name, short_name, education_model, status, primary_color, secondary_color, email, phone, county, subdomain, tvet_cdacc_code)
VALUES
  ('a0000000-0000-0000-0000-000000000001', 'NTTI', 'nairobi-tti', 'Nairobi Technical Training Institute', 'Nairobi TTI', 'tvet', 'active', '#1E3A8A', '#0F172A', 'registrar@nairobitti.ac.ke', '+254711000101', 'Nairobi', 'ntti', 'CDACC-047-001'),
  ('b0000000-0000-0000-0000-000000000002', 'RVNP', 'rift-valley-poly', 'Rift Valley National Polytechnic', 'RVNP Eldoret', 'tvet', 'active', '#0F766E', '#134E4A', 'info@rvnp.ac.ke', '+254722000202', 'Uasin Gishu', 'rvnp', 'CDACC-027-004'),
  ('c0000000-0000-0000-0000-000000000003', 'CVTC', 'coast-vtc', 'Coast Vocational Training Centre', 'Coast VTC', 'tvet', 'active', '#1D4ED8', '#1E293B', 'admin@coastvtc.ac.ke', '+254733000303', 'Mombasa', 'cvtc', 'CDACC-001-012')
ON CONFLICT (code) DO NOTHING;

-- Active Subscriptions for Tenants A, B, C
INSERT INTO public.tenant_subscriptions (tenant_id, plan_id, status, billing_cycle, ends_at)
VALUES
  ('a0000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000002', 'active', 'annual', now() + interval '365 days'),
  ('b0000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000003', 'active', 'annual', now() + interval '365 days'),
  ('c0000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 'trial', 'monthly', now() + interval '30 days');

-- Seed Platform Super Admin (ochiengclinton993@gmail.com)
-- Ensures immediate Super Admin status if auth user exists, plus allowlist auto-promotion on signup.
INSERT INTO public.platform_super_admin_allowlist (email, role_title)
VALUES ('ochiengclinton993@gmail.com', 'platform_super_admin')
ON CONFLICT (email) DO NOTHING;

DO $$
DECLARE
  v_user_id UUID;
BEGIN
  SELECT id INTO v_user_id
  FROM auth.users
  WHERE LOWER(email) = 'ochiengclinton993@gmail.com'
  LIMIT 1;

  IF v_user_id IS NOT NULL THEN
    INSERT INTO public.user_profiles (id, email, full_name)
    VALUES (v_user_id, 'ochiengclinton993@gmail.com', 'Clinton Ochieng')
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.platform_admins (
      user_id, role_title, can_provision_tenants, can_manage_billing, is_active
    ) VALUES (
      v_user_id, 'platform_super_admin', true, true, true
    )
    ON CONFLICT (user_id) DO UPDATE
      SET is_active = true,
          can_provision_tenants = true,
          can_manage_billing = true;
  END IF;
END $$;
