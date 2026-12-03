CREATE OR REPLACE FUNCTION public.activate_student_account(
  p_slug TEXT,
  p_admission_number TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_student public.students%ROWTYPE;
  v_auth_email TEXT;
  v_email_confirmed_at TIMESTAMPTZ;
  v_profile_active BOOLEAN;
  v_role_id UUID;
  v_existing_role TEXT;
  v_existing_status membership_status;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in before activating a student account.';
  END IF;

  SELECT s.* INTO v_student
  FROM public.students s
  JOIN public.institutions i ON i.id = s.tenant_id
  WHERE i.slug = LOWER(TRIM(p_slug))
    AND i.status = 'active'
    AND s.admission_number = TRIM(p_admission_number)
  FOR UPDATE OF s;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The student account could not be verified. Check the school, admission number and registered email.';
  END IF;
  IF v_student.status NOT IN ('admitted', 'active') THEN
    RAISE EXCEPTION 'This student record is not eligible for portal access.';
  END IF;

  SELECT email, email_confirmed_at INTO v_auth_email, v_email_confirmed_at
  FROM auth.users
  WHERE id = v_user_id;

  IF v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Confirm your email address before activating student access.';
  END IF;
  IF LOWER(COALESCE(v_auth_email, '')) <> LOWER(v_student.email) THEN
    RAISE EXCEPTION 'The signed-in email does not match the email in the student record.';
  END IF;
  IF v_student.user_id IS NOT NULL AND v_student.user_id <> v_user_id THEN
    RAISE EXCEPTION 'This student record is already linked to another account. Contact your institution.';
  END IF;

  SELECT is_active INTO v_profile_active
  FROM public.user_profiles
  WHERE id = v_user_id;
  IF v_profile_active IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'This user account is not active.';
  END IF;

  SELECT id INTO v_role_id
  FROM public.tenant_roles
  WHERE tenant_id = v_student.tenant_id
    AND code = 'student';
  IF v_role_id IS NULL THEN
    RAISE EXCEPTION 'The student role is not configured for this institution.';
  END IF;

  SELECT tr.code, tm.status INTO v_existing_role, v_existing_status
  FROM public.tenant_memberships tm
  JOIN public.tenant_roles tr
    ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  WHERE tm.tenant_id = v_student.tenant_id
    AND tm.user_id = v_user_id;

  IF FOUND AND (v_existing_role <> 'student' OR v_existing_status <> 'active') THEN
    RAISE EXCEPTION 'This account already has a different or inactive school role.';
  END IF;

  UPDATE public.students
  SET user_id = v_user_id, updated_at = now()
  WHERE id = v_student.id AND tenant_id = v_student.tenant_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The student account could not be linked.';
  END IF;

  IF v_existing_role IS NULL THEN
    INSERT INTO public.tenant_memberships (
      tenant_id, user_id, role_id, status, is_default
    ) VALUES (
      v_student.tenant_id, v_user_id, v_role_id, 'active', false
    );
  END IF;

  UPDATE public.user_profiles
  SET active_tenant_id = v_student.tenant_id, updated_at = now()
  WHERE id = v_user_id;

  RETURN jsonb_build_object('success', true);
END;
$$;

REVOKE ALL ON FUNCTION public.activate_student_account(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_student_account(TEXT, TEXT) TO authenticated;
