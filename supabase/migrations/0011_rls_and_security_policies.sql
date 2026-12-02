-- ============================================================================
-- EduCore IMS — Migration 0011: PostgreSQL Row Level Security & Isolation
-- ============================================================================

-- 1. Security Helper Functions (SECURITY DEFINER with fixed search_path)
CREATE OR REPLACE FUNCTION app_security.current_user_id()
RETURNS UUID
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT auth.uid();
$$;

CREATE OR REPLACE FUNCTION app_security.is_platform_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_admins
    WHERE user_id = auth.uid() AND is_active = true
  );
$$;

-- Platform Super Admin only gets tenant data access via an active, unexpired, unrevoked support grant
CREATE OR REPLACE FUNCTION app_security.has_support_grant(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.platform_support_access_grants
    WHERE platform_admin_user_id = auth.uid()
      AND tenant_id = p_tenant_id
      AND revoked_at IS NULL
      AND expires_at > now()
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_tenant_member(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tenant_memberships tm
    JOIN public.institutions i ON i.id = tm.tenant_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.status = 'active'
      AND i.status IN ('onboarding', 'active')
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_module_enabled(p_tenant_id UUID, p_module_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tenant_module_entitlements
    WHERE tenant_id = p_tenant_id
      AND module_code = p_module_code
      AND is_enabled = true
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_permission(p_tenant_id UUID, p_permission_code TEXT)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenant_role_permissions trp
      ON trp.tenant_id = tm.tenant_id AND trp.role_id = tm.role_id
    JOIN public.permissions p ON p.id = trp.permission_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = auth.uid()
      AND tm.status = 'active'
      AND (p.code = p_permission_code OR p.code = '*')
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_student_self(p_tenant_id UUID, p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students
    WHERE tenant_id = p_tenant_id AND id = p_student_id AND user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_linked_guardian(p_tenant_id UUID, p_student_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.guardian_student_links
    WHERE tenant_id = p_tenant_id
      AND student_id = p_student_id
      AND guardian_user_id = auth.uid()
      AND is_verified = true
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_assigned_trainer_for_unit(p_tenant_id UUID, p_unit_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.trainer_unit_allocations
    WHERE tenant_id = p_tenant_id
      AND unit_id = p_unit_id
      AND trainer_user_id = auth.uid()
  );
$$;

-- 2. Enable RLS on all core tables
ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_support_access_grants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_module_entitlements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscription_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.platform_announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenant_usage_metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.self_hosted_licenses ENABLE ROW LEVEL SECURITY;

-- Institutional & Operational Tables
ALTER TABLE public.campuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_years ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.intakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_bodies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.programmes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curriculum_units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.class_cohorts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admission_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.application_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_status_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_lifecycle_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_term_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_unit_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cbet_occupational_standards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cbet_units_of_competency ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cbet_elements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cbet_training_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cbet_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cbet_learner_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_timetables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_result_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fee_structure_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_provider_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chart_of_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trainer_unit_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.timetable_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_materials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignment_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostel_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostel_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostel_beds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostel_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_copies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.industry_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachment_placements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachment_logbooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_requisitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welfare_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_clubs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guardian_student_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generated_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.graduation_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_clearances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.graduation_candidates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alumni_profiles ENABLE ROW LEVEL SECURITY;

-- 3. Core Identity, Platform & Tenancy Policies
CREATE POLICY "user_profiles_self_or_tenant_admin" ON public.user_profiles
  FOR SELECT USING (id = auth.uid() OR app_security.is_platform_admin());

CREATE POLICY "user_profiles_update_self" ON public.user_profiles
  FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

CREATE POLICY "institutions_read_member_or_platform" ON public.institutions
  FOR SELECT USING (
    app_security.is_tenant_member(id)
    OR app_security.is_platform_admin()
    OR status = 'active' -- public portal metadata lookup by slug
  );

CREATE POLICY "institutions_manage_platform" ON public.institutions
  FOR ALL USING (app_security.is_platform_admin()) WITH CHECK (app_security.is_platform_admin());

CREATE POLICY "institutions_update_admin" ON public.institutions
  FOR UPDATE USING (app_security.has_permission(id, 'institution.settings.update'))
  WITH CHECK (app_security.has_permission(id, 'institution.settings.update'));

CREATE POLICY "memberships_read_own_or_admin" ON public.tenant_memberships
  FOR SELECT USING (
    user_id = auth.uid()
    OR app_security.has_permission(tenant_id, 'rbac.members.read')
    OR app_security.has_support_grant(tenant_id)
  );

CREATE POLICY "memberships_write_admin" ON public.tenant_memberships
  FOR ALL USING (app_security.has_permission(tenant_id, 'rbac.members.manage'))
  WITH CHECK (app_security.has_permission(tenant_id, 'rbac.members.manage'));

CREATE POLICY "roles_read_member" ON public.tenant_roles
  FOR SELECT USING (app_security.is_tenant_member(tenant_id));

CREATE POLICY "roles_manage_admin" ON public.tenant_roles
  FOR ALL USING (app_security.has_permission(tenant_id, 'rbac.roles.manage'))
  WITH CHECK (app_security.has_permission(tenant_id, 'rbac.roles.manage'));

CREATE POLICY "role_perms_read_member" ON public.tenant_role_permissions
  FOR SELECT USING (app_security.is_tenant_member(tenant_id));

CREATE POLICY "role_perms_manage_admin" ON public.tenant_role_permissions
  FOR ALL USING (app_security.has_permission(tenant_id, 'rbac.roles.manage'))
  WITH CHECK (app_security.has_permission(tenant_id, 'rbac.roles.manage'));

CREATE POLICY "audit_logs_read_scoped" ON public.audit_logs
  FOR SELECT USING (
    (tenant_id IS NULL AND app_security.is_platform_admin())
    OR (tenant_id IS NOT NULL AND (app_security.has_permission(tenant_id, 'audit.read') OR app_security.has_support_grant(tenant_id)))
  );

CREATE POLICY "audit_logs_insert_authenticated" ON public.audit_logs
  FOR INSERT WITH CHECK (
    auth.uid() IS NOT NULL AND (
      tenant_id IS NULL AND app_security.is_platform_admin()
      OR tenant_id IS NOT NULL AND app_security.is_tenant_member(tenant_id)
    )
  );

-- 4. Platform & Subscription Policies
CREATE POLICY "plans_public_read" ON public.subscription_plans FOR SELECT USING (true);
CREATE POLICY "plans_platform_manage" ON public.subscription_plans FOR ALL USING (app_security.is_platform_admin());

CREATE POLICY "subscriptions_read" ON public.tenant_subscriptions
  FOR SELECT USING (app_security.is_tenant_member(tenant_id) OR app_security.is_platform_admin());
CREATE POLICY "subscriptions_platform_manage" ON public.tenant_subscriptions
  FOR ALL USING (app_security.is_platform_admin());

CREATE POLICY "entitlements_read" ON public.tenant_module_entitlements
  FOR SELECT USING (app_security.is_tenant_member(tenant_id) OR app_security.is_platform_admin());
CREATE POLICY "entitlements_platform_manage" ON public.tenant_module_entitlements
  FOR ALL USING (app_security.is_platform_admin());

-- 5. Generic Macro-style Tenant Isolation for Standard Operational Tables
-- Note: Sensitive tables (students, finance, payroll, welfare, results) have explicit tighter rules below.

CREATE POLICY "tenant_campuses_read" ON public.campuses FOR SELECT USING (app_security.is_tenant_member(tenant_id));
CREATE POLICY "tenant_campuses_write" ON public.campuses FOR ALL USING (app_security.has_permission(tenant_id, 'institution.structure.manage'));

CREATE POLICY "tenant_departments_read" ON public.departments FOR SELECT USING (app_security.is_tenant_member(tenant_id));
CREATE POLICY "tenant_departments_write" ON public.departments FOR ALL USING (app_security.has_permission(tenant_id, 'institution.structure.manage'));

CREATE POLICY "tenant_facilities_read" ON public.facilities FOR SELECT USING (app_security.is_tenant_member(tenant_id));
CREATE POLICY "tenant_facilities_write" ON public.facilities FOR ALL USING (app_security.has_permission(tenant_id, 'institution.structure.manage'));

CREATE POLICY "tenant_academic_years_read" ON public.academic_years FOR SELECT USING (app_security.is_tenant_member(tenant_id));
CREATE POLICY "tenant_academic_years_write" ON public.academic_years FOR ALL USING (app_security.has_permission(tenant_id, 'academics.configure'));

CREATE POLICY "tenant_academic_terms_read" ON public.academic_terms FOR SELECT USING (app_security.is_tenant_member(tenant_id));
CREATE POLICY "tenant_academic_terms_write" ON public.academic_terms FOR ALL USING (app_security.has_permission(tenant_id, 'academics.configure'));

CREATE POLICY "tenant_intakes_read" ON public.intakes FOR SELECT USING (true); -- Public admission portal needs open intakes
CREATE POLICY "tenant_intakes_write" ON public.intakes FOR ALL USING (app_security.has_permission(tenant_id, 'admissions.configure'));

CREATE POLICY "tenant_programmes_read" ON public.programmes FOR SELECT USING (true); -- Public admission portal needs active programmes
CREATE POLICY "tenant_programmes_write" ON public.programmes FOR ALL USING (app_security.has_permission(tenant_id, 'academics.programmes.manage'));

CREATE POLICY "tenant_units_read" ON public.units FOR SELECT USING (app_security.is_tenant_member(tenant_id));
CREATE POLICY "tenant_units_write" ON public.units FOR ALL USING (app_security.has_permission(tenant_id, 'academics.curriculum.manage'));

CREATE POLICY "tenant_cohorts_read" ON public.class_cohorts FOR SELECT USING (app_security.is_tenant_member(tenant_id));
CREATE POLICY "tenant_cohorts_write" ON public.class_cohorts FOR ALL USING (app_security.has_permission(tenant_id, 'academics.cohorts.manage'));

-- 6. Admissions Policies (Public submission allowed for active intakes; review restricted to tenant staff)
CREATE POLICY "admissions_read_scoped" ON public.admission_applications
  FOR SELECT USING (
    applicant_user_id = auth.uid()
    OR (app_security.is_module_enabled(tenant_id, 'admissions') AND app_security.has_permission(tenant_id, 'admissions.read'))
    OR app_security.has_support_grant(tenant_id)
  );

CREATE POLICY "admissions_insert_public_or_staff" ON public.admission_applications
  FOR INSERT WITH CHECK (
    app_security.is_module_enabled(tenant_id, 'admissions')
    AND (applicant_user_id = auth.uid() OR app_security.has_permission(tenant_id, 'admissions.create'))
  );

CREATE POLICY "admissions_update_staff" ON public.admission_applications
  FOR UPDATE USING (
    app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
  );

-- 7. Student Records Policies (No cross-student snooping, guardian restricted to verified link)
CREATE POLICY "students_read_strict" ON public.students
  FOR SELECT USING (
    app_security.is_student_self(tenant_id, id)
    OR app_security.is_linked_guardian(tenant_id, id)
    OR (app_security.is_module_enabled(tenant_id, 'students') AND app_security.has_permission(tenant_id, 'students.read'))
    OR app_security.has_support_grant(tenant_id)
  );

CREATE POLICY "students_write_staff" ON public.students
  FOR ALL USING (
    app_security.is_module_enabled(tenant_id, 'students')
    AND app_security.has_permission(tenant_id, 'students.manage')
  );

-- 8. CBET & Examinations (Trainers limited to assigned units; students see own published results)
CREATE POLICY "cbet_standards_read" ON public.cbet_occupational_standards
  FOR SELECT USING (app_security.is_tenant_member(tenant_id) AND app_security.is_module_enabled(tenant_id, 'cbet'));

CREATE POLICY "cbet_learner_read" ON public.cbet_learner_assessments
  FOR SELECT USING (
    app_security.is_module_enabled(tenant_id, 'cbet') AND (
      app_security.is_student_self(tenant_id, student_id)
      OR app_security.is_linked_guardian(tenant_id, student_id)
      OR app_security.has_permission(tenant_id, 'cbet.assess')
      OR app_security.has_permission(tenant_id, 'cbet.moderate')
    )
  );

CREATE POLICY "cbet_learner_write_trainer" ON public.cbet_learner_assessments
  FOR ALL USING (
    app_security.is_module_enabled(tenant_id, 'cbet')
    AND app_security.has_permission(tenant_id, 'cbet.assess')
  );

CREATE POLICY "exam_results_read_strict" ON public.exam_results
  FOR SELECT USING (
    app_security.is_module_enabled(tenant_id, 'examinations') AND (
      (app_security.is_student_self(tenant_id, student_id) AND status = 'published')
      OR (app_security.is_linked_guardian(tenant_id, student_id) AND status = 'published')
      OR app_security.is_assigned_trainer_for_unit(tenant_id, unit_id)
      OR app_security.has_permission(tenant_id, 'exams.results.read')
      OR app_security.has_support_grant(tenant_id)
    )
  );

CREATE POLICY "exam_results_write_authorized" ON public.exam_results
  FOR ALL USING (
    app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      app_security.has_permission(tenant_id, 'exams.marks.enter')
      OR app_security.has_permission(tenant_id, 'exams.results.approve')
    )
  );

-- 9. Finance & Accounting Policies (Protected financial isolation)
CREATE POLICY "invoices_read_strict" ON public.student_invoices
  FOR SELECT USING (
    app_security.is_module_enabled(tenant_id, 'finance') AND (
      app_security.is_student_self(tenant_id, student_id)
      OR app_security.is_linked_guardian(tenant_id, student_id)
      OR app_security.has_permission(tenant_id, 'finance.read')
      OR app_security.has_support_grant(tenant_id)
    )
  );

CREATE POLICY "invoices_write_finance" ON public.student_invoices
  FOR ALL USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND app_security.has_permission(tenant_id, 'finance.invoices.manage')
  );

CREATE POLICY "payments_read_strict" ON public.student_payments
  FOR SELECT USING (
    app_security.is_module_enabled(tenant_id, 'finance') AND (
      app_security.is_student_self(tenant_id, student_id)
      OR app_security.is_linked_guardian(tenant_id, student_id)
      OR app_security.has_permission(tenant_id, 'finance.read')
    )
  );

CREATE POLICY "accounting_gl_strict" ON public.journal_entries
  FOR ALL USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND app_security.has_permission(tenant_id, 'finance.accounting.manage')
  );

-- 10. HR & Payroll Policies (Sensitive payroll restricted to HR/Principal/Self payslip)
CREATE POLICY "staff_read_scoped" ON public.staff_profiles
  FOR SELECT USING (
    user_id = auth.uid()
    OR app_security.has_permission(tenant_id, 'hr.staff.read')
  );

CREATE POLICY "payslips_read_strict" ON public.payslips
  FOR SELECT USING (
    app_security.is_module_enabled(tenant_id, 'hr') AND (
      EXISTS (SELECT 1 FROM public.staff_profiles sp WHERE sp.id = staff_id AND sp.user_id = auth.uid())
      OR app_security.has_permission(tenant_id, 'hr.payroll.manage')
    )
  );

-- 11. Welfare & Discipline (Strictly confidential: NO guardian access, NO general trainer access)
CREATE POLICY "welfare_cases_strict_confidential" ON public.welfare_cases
  FOR ALL USING (
    app_security.is_module_enabled(tenant_id, 'welfare') AND (
      app_security.has_permission(tenant_id, 'welfare.confidential.manage')
      OR assigned_officer_id = auth.uid()
    )
  );

-- 12. Document Downloads Verification Policy
CREATE POLICY "generated_documents_read_authorized" ON public.generated_documents
  FOR SELECT USING (
    app_security.has_permission(tenant_id, 'documents.read')
    OR (entity_type = 'student' AND app_security.is_student_self(tenant_id, entity_id))
    OR app_security.has_support_grant(tenant_id)
  );

-- 13. Notifications & Announcements
CREATE POLICY "announcements_read_member" ON public.announcements
  FOR SELECT USING (app_security.is_tenant_member(tenant_id));

CREATE POLICY "notifications_read_recipient" ON public.notifications_queue
  FOR SELECT USING (
    recipient_user_id = auth.uid()
    OR app_security.has_permission(tenant_id, 'communication.manage')
  );
