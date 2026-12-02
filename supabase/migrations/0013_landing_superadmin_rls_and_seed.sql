-- ============================================================================
-- EduCore IMS — Migration 0013: Landing Registration RLS & Super Admin Bootstrap
-- ============================================================================

-- 1. Allow prospective institutions to submit onboarding applications publicly
--    while restricting review/approval to Platform Super Admins.
CREATE POLICY "institution_applications_public_insert" ON public.institution_applications
  FOR INSERT WITH CHECK (status = 'pending');

CREATE POLICY "institution_applications_platform_read" ON public.institution_applications
  FOR SELECT USING (app_security.is_platform_admin());

CREATE POLICY "institution_applications_platform_update" ON public.institution_applications
  FOR UPDATE USING (app_security.is_platform_admin())
  WITH CHECK (app_security.is_platform_admin());

-- 2. Allow authenticated users to check their own platform_admins status
CREATE POLICY "platform_admins_read_self_or_admin" ON public.platform_admins
  FOR SELECT USING (user_id = auth.uid() OR app_security.is_platform_admin());

CREATE POLICY "platform_admins_manage" ON public.platform_admins
  FOR ALL USING (app_security.is_platform_admin())
  WITH CHECK (app_security.is_platform_admin());

CREATE POLICY "support_grants_platform_or_tenant_admin" ON public.platform_support_access_grants
  FOR ALL USING (
    app_security.is_platform_admin()
    OR app_security.has_permission(tenant_id, 'audit.read')
  );

-- 3. Platform operations tables policies
CREATE POLICY "subscription_invoices_scoped" ON public.subscription_invoices
  FOR SELECT USING (app_security.is_platform_admin() OR app_security.is_tenant_member(tenant_id));
CREATE POLICY "subscription_invoices_platform_manage" ON public.subscription_invoices
  FOR ALL USING (app_security.is_platform_admin());

CREATE POLICY "platform_announcements_read" ON public.platform_announcements
  FOR SELECT USING (auth.uid() IS NOT NULL);
CREATE POLICY "platform_announcements_manage" ON public.platform_announcements
  FOR ALL USING (app_security.is_platform_admin());

CREATE POLICY "support_tickets_scoped" ON public.support_tickets
  FOR ALL USING (app_security.is_platform_admin() OR app_security.is_tenant_member(tenant_id));

CREATE POLICY "tenant_usage_metrics_scoped" ON public.tenant_usage_metrics
  FOR SELECT USING (app_security.is_platform_admin() OR app_security.is_tenant_member(tenant_id));

CREATE POLICY "self_hosted_licenses_scoped" ON public.self_hosted_licenses
  FOR ALL USING (app_security.is_platform_admin());

-- 4. Bootstrap registry for pre-seeded Platform Super Admins (before or after auth signup)
CREATE TABLE IF NOT EXISTS public.platform_super_admin_allowlist (
  email VARCHAR(180) PRIMARY KEY,
  role_title VARCHAR(80) NOT NULL DEFAULT 'platform_super_admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.platform_super_admin_allowlist ENABLE ROW LEVEL SECURITY;
CREATE POLICY "allowlist_platform_only" ON public.platform_super_admin_allowlist
  FOR ALL USING (app_security.is_platform_admin());

INSERT INTO public.platform_super_admin_allowlist (email, role_title)
VALUES ('ochiengclinton993@gmail.com', 'platform_super_admin')
ON CONFLICT (email) DO NOTHING;

-- 5. Automatic User Profile & Super Admin Promotion Trigger on auth.users creation
CREATE OR REPLACE FUNCTION app_security.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_allowlisted RECORD;
  v_full_name TEXT;
BEGIN
  v_full_name := COALESCE(
    NEW.raw_user_meta_data ->> 'full_name',
    SPLIT_PART(NEW.email, '@', 1)
  );

  INSERT INTO public.user_profiles (id, email, full_name)
  VALUES (NEW.id, LOWER(NEW.email), v_full_name)
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        updated_at = now();

  SELECT * INTO v_allowlisted
  FROM public.platform_super_admin_allowlist
  WHERE LOWER(email) = LOWER(NEW.email);

  IF FOUND THEN
    INSERT INTO public.platform_admins (
      user_id, role_title, can_provision_tenants, can_manage_billing, is_active
    ) VALUES (
      NEW.id, v_allowlisted.role_title, true, true, true
    )
    ON CONFLICT (user_id) DO UPDATE
      SET is_active = true,
          can_provision_tenants = true,
          can_manage_billing = true;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION app_security.handle_new_auth_user();
