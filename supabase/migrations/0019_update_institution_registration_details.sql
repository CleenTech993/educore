CREATE OR REPLACE FUNCTION public.update_institution_registration_details(
  p_application_id UUID,
  p_institution_name TEXT,
  p_proposed_code TEXT,
  p_proposed_slug TEXT,
  p_education_model education_model_type,
  p_tvet_registration_no TEXT,
  p_county TEXT,
  p_contact_name TEXT,
  p_contact_email TEXT,
  p_contact_phone TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_application public.institution_applications%ROWTYPE;
  v_institution_id UUID;
  v_principal_role_id UUID;
  v_old_email TEXT;
  v_new_email TEXT := LOWER(TRIM(p_contact_email));
  v_old_user_id UUID;
  v_pending_approval_id UUID;
  v_has_approved_admin BOOLEAN := false;
  v_name TEXT := TRIM(p_institution_name);
  v_code TEXT := UPPER(TRIM(p_proposed_code));
  v_slug TEXT := LOWER(TRIM(p_proposed_slug));
  v_county TEXT := TRIM(p_county);
  v_contact_name TEXT := TRIM(p_contact_name);
  v_phone TEXT := TRIM(p_contact_phone);
BEGIN
  IF NOT app_security.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Active Platform Super Admin privilege required.';
  END IF;

  SELECT * INTO v_application
  FROM public.institution_applications
  WHERE id = p_application_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Institution application not found.';
  END IF;

  IF v_name = '' OR v_code = '' OR v_slug = '' OR v_county = ''
    OR v_contact_name = '' OR v_new_email = '' OR v_phone = '' THEN
    RAISE EXCEPTION 'Institution name, code, website address, county, and contact details are required.';
  END IF;

  IF v_code !~ '^[A-Z0-9]{2,12}$' THEN
    RAISE EXCEPTION 'Institution code must be 2 to 12 letters or numbers.';
  END IF;

  IF v_slug !~ '^[a-z0-9-]{3,48}$' THEN
    RAISE EXCEPTION 'Website address must be 3 to 48 lowercase letters, numbers, or hyphens.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.institution_applications other
    WHERE other.id <> p_application_id
      AND other.status <> 'rejected'
      AND (UPPER(other.proposed_code) = v_code OR LOWER(other.proposed_slug) = v_slug)
  ) THEN
    RAISE EXCEPTION 'Another institution application already uses this code or website address.';
  END IF;

  v_institution_id := v_application.provisioned_institution_id;
  IF EXISTS (
    SELECT 1
    FROM public.institutions other
    WHERE other.id IS DISTINCT FROM v_institution_id
      AND (
        UPPER(other.code) = v_code
        OR LOWER(other.slug) = v_slug
        OR LOWER(COALESCE(other.subdomain, '')) = v_slug
      )
  ) THEN
    RAISE EXCEPTION 'Another institution already uses this code or website address.';
  END IF;

  v_old_email := LOWER(TRIM(v_application.contact_email));

  UPDATE public.institution_applications
  SET institution_name = v_name,
      proposed_code = v_code,
      proposed_slug = v_slug,
      education_model = p_education_model,
      tvet_registration_no = NULLIF(TRIM(p_tvet_registration_no), ''),
      county = v_county,
      contact_name = v_contact_name,
      contact_email = v_new_email,
      contact_phone = v_phone
  WHERE id = p_application_id;

  IF v_institution_id IS NOT NULL THEN
    UPDATE public.institutions
    SET name = v_name,
        code = v_code,
        short_name = CASE
          WHEN short_name = UPPER(TRIM(v_application.proposed_code)) THEN v_code
          ELSE short_name
        END,
        slug = v_slug,
        subdomain = CASE
          WHEN LOWER(COALESCE(subdomain, '')) = LOWER(TRIM(v_application.proposed_slug)) THEN v_slug
          ELSE subdomain
        END,
        education_model = p_education_model,
        registration_number = NULLIF(TRIM(p_tvet_registration_no), ''),
        county = v_county,
        email = v_new_email,
        phone = v_phone,
        updated_at = now()
    WHERE id = v_institution_id;

    IF v_new_email <> v_old_email THEN
      SELECT id INTO v_principal_role_id
      FROM public.tenant_roles
      WHERE tenant_id = v_institution_id AND code = 'principal'
      LIMIT 1;

      SELECT up.id INTO v_old_user_id
      FROM public.user_profiles up
      WHERE LOWER(TRIM(up.email)) = v_old_email
      LIMIT 1;

      IF v_old_user_id IS NOT NULL THEN
        SELECT id INTO v_pending_approval_id
        FROM public.initial_institution_admin_approvals
        WHERE tenant_id = v_institution_id
          AND user_id = v_old_user_id
          AND status = 'pending'
        FOR UPDATE;

        IF v_pending_approval_id IS NOT NULL THEN
          UPDATE public.initial_institution_admin_approvals
          SET status = 'rejected',
              reviewed_by = v_actor,
              reviewed_at = now(),
              rejection_reason = 'Application contact email changed by Platform Super Admin.'
          WHERE id = v_pending_approval_id;
        END IF;

        UPDATE public.tenant_memberships tm
        SET status = 'revoked',
            is_default = false,
            updated_at = now()
        FROM public.tenant_roles tr
        WHERE tm.tenant_id = v_institution_id
          AND tm.user_id = v_old_user_id
          AND tr.tenant_id = tm.tenant_id
          AND tr.id = tm.role_id
          AND tr.code = 'principal'
          AND tm.status IN ('active', 'invited')
          AND NOT EXISTS (
            SELECT 1
            FROM public.initial_institution_admin_approvals approved
            WHERE approved.tenant_id = v_institution_id
              AND approved.user_id = v_old_user_id
              AND approved.status = 'approved'
          );
      END IF;

      DELETE FROM public.pending_institution_principals
      WHERE tenant_id = v_institution_id
        AND LOWER(TRIM(email)) = v_old_email
        AND assigned_at IS NULL;

      SELECT EXISTS (
        SELECT 1
        FROM public.initial_institution_admin_approvals
        WHERE tenant_id = v_institution_id AND status = 'approved'
      ) INTO v_has_approved_admin;

      IF NOT v_has_approved_admin THEN
        IF v_principal_role_id IS NULL THEN
          RAISE EXCEPTION 'Institution Principal role is missing; the contact email could not be reassigned.';
        END IF;

        INSERT INTO public.pending_institution_principals (tenant_id, email, role_id, assigned_at)
        VALUES (v_institution_id, v_new_email, v_principal_role_id, NULL)
        ON CONFLICT (tenant_id, email) DO UPDATE
          SET role_id = EXCLUDED.role_id,
              assigned_at = NULL;
      END IF;
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    NULL, v_actor, 'platform_super_admin', 'platform.institution_registration_updated',
    'platform', 'institution_application', p_application_id,
    jsonb_build_object(
      'institution_name', v_name,
      'proposed_code', v_code,
      'proposed_slug', v_slug,
      'education_model', p_education_model,
      'county', v_county,
      'contact_name', v_contact_name,
      'contact_email', v_new_email,
      'contact_phone', v_phone,
      'provisioned_institution_id', v_institution_id
    )
  );

  RETURN jsonb_build_object(
    'updated', true,
    'provisioned_institution_id', v_institution_id,
    'contact_email_changed', v_new_email <> v_old_email
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.update_institution_registration_details(
  UUID, TEXT, TEXT, TEXT, education_model_type, TEXT, TEXT, TEXT, TEXT, TEXT
) TO authenticated;
