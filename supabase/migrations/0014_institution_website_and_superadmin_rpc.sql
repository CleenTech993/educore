-- ============================================================================
-- EduCore IMS — Migration 0014: Institution Website Config & Super Admin Self-Heal
-- ============================================================================

-- 1. Customizable Public Institution Website Configuration
ALTER TABLE public.institutions
  ADD COLUMN IF NOT EXISTS website_config JSONB NOT NULL DEFAULT '{
    "theme_preset": "classic_navy",
    "hero_badge": "Accredited TVET & Technical Training",
    "hero_title": "Skills for Industry, Innovation & Career Excellence",
    "hero_subtitle": "Competency-based education and practical technical training accredited for modern industry.",
    "hero_image_url": "",
    "motto": "Skills, Integrity & Excellence",
    "about_text": "We equip learners with hands-on technical competencies, industry attachment experience, and recognized national qualifications.",
    "vision": "To be a premier centre of excellence in competency-based technical and vocational training.",
    "mission": "Deliver market-driven training, applied research, and holistic learner development.",
    "principal_message": "Welcome to our institution. Explore our accredited programmes and apply online.",
    "show_programmes": true,
    "show_admissions_cta": true,
    "show_announcements": true,
    "social_links": {}
  }'::jsonb;

-- 2. Allow public read of non-sensitive institution website data (departments, campuses, public announcements)
CREATE POLICY "campuses_public_website_read" ON public.campuses
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.institutions i WHERE i.id = tenant_id AND i.status = 'active')
  );

CREATE POLICY "departments_public_website_read" ON public.departments
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.institutions i WHERE i.id = tenant_id AND i.status = 'active')
  );

CREATE POLICY "announcements_public_website_read" ON public.announcements
  FOR SELECT USING (
    audience_scope = 'institution'
    AND EXISTS (SELECT 1 FROM public.institutions i WHERE i.id = tenant_id AND i.status = 'active')
  );

-- 3. Ensure ochiengclinton993@gmail.com is allowlisted and backfilled immediately
INSERT INTO public.platform_super_admin_allowlist (email, role_title)
VALUES ('ochiengclinton993@gmail.com', 'platform_super_admin')
ON CONFLICT (email) DO NOTHING;

DO $$
DECLARE
  v_uid UUID;
BEGIN
  SELECT id INTO v_uid
  FROM auth.users
  WHERE LOWER(email) = 'ochiengclinton993@gmail.com'
  LIMIT 1;

  IF v_uid IS NOT NULL THEN
    INSERT INTO public.user_profiles (id, email, full_name)
    VALUES (v_uid, 'ochiengclinton993@gmail.com', 'Clinton Ochieng')
    ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email;

    INSERT INTO public.platform_admins (
      user_id, role_title, can_provision_tenants, can_manage_billing, is_active
    ) VALUES (
      v_uid, 'platform_super_admin', true, true, true
    )
    ON CONFLICT (user_id) DO UPDATE
      SET is_active = true,
          can_provision_tenants = true,
          can_manage_billing = true;
  END IF;
END $$;

-- 4. Self-healing RPC called on session load so allowlisted Super Admins
--    are promoted even if their auth account existed before migration 0013/0014.
CREATE OR REPLACE FUNCTION public.bootstrap_super_admin_session()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_allowlisted RECORD;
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
