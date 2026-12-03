CREATE OR REPLACE FUNCTION app_security.prevent_reserved_institution_slug()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, app_security
AS $$
DECLARE
  v_slug TEXT;
BEGIN
  IF TG_TABLE_NAME = 'institutions' THEN
    v_slug := LOWER(TRIM(NEW.slug));
  ELSE
    v_slug := LOWER(TRIM(NEW.proposed_slug));
  END IF;

  IF v_slug = ANY (ARRAY[
    'admin-login',
    'app',
    'apply',
    'i',
    'login',
    'platform',
    'student-login',
    'super-admin'
  ]) THEN
    RAISE EXCEPTION 'This institution slug is reserved by EduCore.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER institutions_reject_reserved_slug
  BEFORE INSERT OR UPDATE OF slug ON public.institutions
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_reserved_institution_slug();

CREATE TRIGGER institution_applications_reject_reserved_slug
  BEFORE INSERT OR UPDATE OF proposed_slug ON public.institution_applications
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_reserved_institution_slug();
