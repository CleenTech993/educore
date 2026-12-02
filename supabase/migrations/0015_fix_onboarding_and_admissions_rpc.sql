-- ============================================================================
-- EduCore IMS — Migration 0015: Safe Public Onboarding & Admissions RPCs
-- ============================================================================

-- Ensure public onboarding insert policy & table grants exist idempotently
DROP POLICY IF EXISTS "institution_applications_public_insert" ON public.institution_applications;
CREATE POLICY "institution_applications_public_insert" ON public.institution_applications
  FOR INSERT TO anon, authenticated
  WITH CHECK (status = 'pending');

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT INSERT ON public.institution_applications TO anon, authenticated;
GRANT INSERT ON public.admission_applications TO anon, authenticated;

-- RPC for institution onboarding (avoids PostgREST INSERT+SELECT RLS conflict)
CREATE OR REPLACE FUNCTION public.submit_institution_onboarding(
  p_institution_name VARCHAR,
  p_proposed_code VARCHAR,
  p_proposed_slug VARCHAR,
  p_education_model education_model_type,
  p_county VARCHAR,
  p_contact_name VARCHAR,
  p_contact_email VARCHAR,
  p_contact_phone VARCHAR,
  p_requested_plan_code VARCHAR DEFAULT 'professional',
  p_tvet_registration_no VARCHAR DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_code VARCHAR := UPPER(TRIM(p_proposed_code));
  v_slug VARCHAR := LOWER(TRIM(p_proposed_slug));
BEGIN
  IF EXISTS (SELECT 1 FROM public.institutions WHERE code = v_code OR slug = v_slug) THEN
    RAISE EXCEPTION 'An active institution with code % or slug % already exists.', v_code, v_slug;
  END IF;

  INSERT INTO public.institution_applications (
    institution_name, proposed_code, proposed_slug, education_model,
    tvet_registration_no, county, contact_name, contact_email,
    contact_phone, requested_plan_code, status
  ) VALUES (
    TRIM(p_institution_name), v_code, v_slug, p_education_model,
    NULLIF(TRIM(COALESCE(p_tvet_registration_no, '')), ''),
    TRIM(p_county), TRIM(p_contact_name), LOWER(TRIM(p_contact_email)),
    TRIM(p_contact_phone), p_requested_plan_code, 'pending'
  )
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'id', v_id,
    'institution_name', TRIM(p_institution_name),
    'proposed_code', v_code
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.submit_institution_onboarding(
  VARCHAR, VARCHAR, VARCHAR, education_model_type, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR, VARCHAR
) TO anon, authenticated;

GRANT EXECUTE ON FUNCTION public.bootstrap_super_admin_session() TO authenticated;
