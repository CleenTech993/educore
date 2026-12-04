CREATE TABLE public.admission_application_number_sequences (
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  application_year INTEGER NOT NULL,
  last_value BIGINT NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  PRIMARY KEY (tenant_id, application_year)
);

CREATE TABLE public.admission_application_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  application_id UUID NOT NULL,
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  event_type VARCHAR(40) NOT NULL,
  from_status application_status,
  to_status application_status,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, application_id)
    REFERENCES public.admission_applications(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_admission_application_events_history
  ON public.admission_application_events (tenant_id, application_id, created_at DESC);

ALTER TABLE public.application_documents
  ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS content_type VARCHAR(120),
  ADD COLUMN IF NOT EXISTS size_bytes BIGINT CHECK (size_bytes IS NULL OR size_bytes BETWEEN 1 AND 10485760),
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS replaced_by_document_id UUID;

CREATE UNIQUE INDEX IF NOT EXISTS application_documents_tenant_id_id_key
  ON public.application_documents (tenant_id, id);

ALTER TABLE public.application_documents
  ADD CONSTRAINT fk_application_documents_replaced_by
  FOREIGN KEY (tenant_id, replaced_by_document_id)
  REFERENCES public.application_documents(tenant_id, id) ON DELETE RESTRICT;

CREATE OR REPLACE FUNCTION app_security.is_admission_applicant(
  p_tenant_id UUID,
  p_application_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admission_applications application
    WHERE application.tenant_id = p_tenant_id
      AND application.id = p_application_id
      AND application.applicant_user_id = auth.uid()
  );
$$;

ALTER TABLE public.admission_application_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY admission_application_events_staff_read
  ON public.admission_application_events
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.read')
  );

CREATE POLICY admission_application_events_staff_insert
  ON public.admission_application_events
  FOR INSERT
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
    AND actor_user_id = auth.uid()
  );

CREATE POLICY application_documents_read
  ON public.application_documents
  FOR SELECT
  USING (
    app_security.is_admission_applicant(tenant_id, application_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'admissions')
      AND app_security.has_permission(tenant_id, 'admissions.read')
    )
  );

CREATE POLICY application_documents_insert
  ON public.application_documents
  FOR INSERT
  WITH CHECK (
    uploaded_by = auth.uid()
    AND (
      app_security.is_admission_applicant(tenant_id, application_id)
      OR (
        app_security.is_tenant_member(tenant_id)
        AND app_security.is_module_enabled(tenant_id, 'admissions')
        AND app_security.has_permission(tenant_id, 'admissions.create')
      )
    )
  );

CREATE POLICY application_documents_review
  ON public.application_documents
  FOR UPDATE
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
  );

DROP POLICY "admissions_read_scoped" ON public.admission_applications;
CREATE POLICY admissions_read_staff_scoped
  ON public.admission_applications
  FOR SELECT
  USING (
    (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'admissions')
      AND app_security.has_permission(tenant_id, 'admissions.read')
    )
    OR app_security.has_support_grant(tenant_id)
  );

DROP POLICY "admissions_insert_public_or_staff" ON public.admission_applications;
CREATE POLICY admissions_insert_staff
  ON public.admission_applications
  FOR INSERT
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.create')
  );

CREATE OR REPLACE FUNCTION app_security.record_admission_status_event()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.admission_application_events (
      tenant_id, application_id, actor_user_id, event_type, to_status
    ) VALUES (
      NEW.tenant_id, NEW.id, auth.uid(), 'application_submitted', NEW.status
    );
    RETURN NEW;
  END IF;

  IF OLD.status IS DISTINCT FROM NEW.status THEN
    INSERT INTO public.admission_application_events (
      tenant_id, application_id, actor_user_id, event_type, from_status, to_status, notes
    ) VALUES (
      NEW.tenant_id,
      NEW.id,
      auth.uid(),
      'status_changed',
      OLD.status,
      NEW.status,
      COALESCE(NEW.decision_reason, NEW.verification_notes, NEW.departmental_review_notes)
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER admission_application_status_history
  AFTER INSERT OR UPDATE OF status ON public.admission_applications
  FOR EACH ROW
  EXECUTE FUNCTION app_security.record_admission_status_event();

CREATE OR REPLACE FUNCTION public.submit_public_admission_application(
  p_tenant_id UUID,
  p_application JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_email TEXT;
  v_email_confirmed_at TIMESTAMPTZ;
  v_inst_code TEXT;
  v_application_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
  v_sequence BIGINT;
  v_application_id UUID := uuid_generate_v4();
  v_application_number TEXT;
  v_intake_id UUID;
  v_programme_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Sign in to an applicant account before submitting an application.';
  END IF;
  IF jsonb_typeof(p_application) <> 'object' THEN
    RAISE EXCEPTION 'Application details must be provided.';
  END IF;

  SELECT email, email_confirmed_at INTO v_email, v_email_confirmed_at
  FROM auth.users
  WHERE id = v_actor;
  IF v_email IS NULL OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Verify the email address on your applicant account before applying.';
  END IF;
  IF lower(COALESCE(p_application->>'email', '')) <> lower(v_email) THEN
    RAISE EXCEPTION 'The application email must match the verified applicant account.';
  END IF;

  SELECT code INTO v_inst_code
  FROM public.institutions
  WHERE id = p_tenant_id AND status = 'active';
  IF v_inst_code IS NULL OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions') THEN
    RAISE EXCEPTION 'The institution admission portal is unavailable.';
  END IF;

  v_intake_id := (p_application->>'intake_id')::UUID;
  v_programme_id := (p_application->>'first_choice_programme_id')::UUID;
  IF NOT EXISTS (
    SELECT 1
    FROM public.intakes intake
    WHERE intake.tenant_id = p_tenant_id
      AND intake.id = v_intake_id
      AND intake.is_open
      AND CURRENT_DATE BETWEEN intake.application_open_date AND intake.application_close_date
  ) THEN
    RAISE EXCEPTION 'The selected intake is closed or unavailable.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.programmes programme
    WHERE programme.tenant_id = p_tenant_id
      AND programme.id = v_programme_id
      AND programme.is_active
  ) THEN
    RAISE EXCEPTION 'The selected programme is unavailable.';
  END IF;
  IF NULLIF(trim(p_application->>'first_name'), '') IS NULL
     OR NULLIF(trim(p_application->>'last_name'), '') IS NULL
     OR NULLIF(trim(p_application->>'national_id_or_birth_cert'), '') IS NULL
     OR NULLIF(trim(p_application->>'phone'), '') IS NULL
     OR NULLIF(trim(p_application->>'guardian_name'), '') IS NULL
     OR NULLIF(trim(p_application->>'guardian_phone'), '') IS NULL
     OR NULLIF(trim(p_application->>'guardian_relationship'), '') IS NULL THEN
    RAISE EXCEPTION 'Complete all required applicant and guardian information.';
  END IF;
  IF p_application->>'gender' NOT IN ('male', 'female', 'other') THEN
    RAISE EXCEPTION 'Select a valid gender value.';
  END IF;
  IF (p_application->>'date_of_birth')::DATE > CURRENT_DATE
     OR (p_application->>'date_of_birth')::DATE < CURRENT_DATE - INTERVAL '120 years' THEN
    RAISE EXCEPTION 'Enter a valid date of birth.';
  END IF;

  INSERT INTO public.admission_application_number_sequences (tenant_id, application_year, last_value)
  VALUES (p_tenant_id, v_application_year, 1)
  ON CONFLICT (tenant_id, application_year)
  DO UPDATE SET last_value = public.admission_application_number_sequences.last_value + 1
  RETURNING last_value INTO v_sequence;

  v_application_number := format('%s/APP/%s/%s', v_inst_code, v_application_year, lpad(v_sequence::TEXT, 6, '0'));

  INSERT INTO public.admission_applications (
    id, tenant_id, intake_id, applicant_user_id, application_number,
    first_name, middle_name, last_name, gender, date_of_birth,
    national_id_or_birth_cert, email, phone, county, sub_county, postal_address,
    guardian_name, guardian_phone, guardian_relationship,
    previous_school, kcse_index_number, kcse_year, kcse_mean_grade,
    first_choice_programme_id, second_choice_programme_id, status,
    application_fee_kes, application_fee_paid
  ) VALUES (
    v_application_id, p_tenant_id, v_intake_id, v_actor, v_application_number,
    NULLIF(trim(p_application->>'first_name'), ''),
    NULLIF(trim(p_application->>'middle_name'), ''),
    NULLIF(trim(p_application->>'last_name'), ''),
    (p_application->>'gender')::VARCHAR,
    (p_application->>'date_of_birth')::DATE,
    NULLIF(trim(p_application->>'national_id_or_birth_cert'), ''),
    lower(v_email),
    NULLIF(trim(p_application->>'phone'), ''),
    NULLIF(trim(p_application->>'county'), ''),
    NULLIF(trim(p_application->>'sub_county'), ''),
    NULLIF(trim(p_application->>'postal_address'), ''),
    NULLIF(trim(p_application->>'guardian_name'), ''),
    NULLIF(trim(p_application->>'guardian_phone'), ''),
    NULLIF(trim(p_application->>'guardian_relationship'), ''),
    NULLIF(trim(p_application->>'previous_school'), ''),
    NULLIF(trim(p_application->>'kcse_index_number'), ''),
    NULLIF(p_application->>'kcse_year', '')::INTEGER,
    NULLIF(trim(p_application->>'kcse_mean_grade'), ''),
    v_programme_id,
    NULLIF(p_application->>'second_choice_programme_id', '')::UUID,
    'submitted',
    0,
    false
  );

  RETURN jsonb_build_object(
    'id', v_application_id,
    'application_number', v_application_number,
    'status', 'submitted'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_my_admission_applications(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  intake_id UUID,
  application_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  first_choice_programme_id UUID,
  status application_status,
  submitted_at TIMESTAMPTZ,
  decision_reason TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT application.id,
         application.tenant_id,
         application.intake_id,
         application.application_number,
         application.first_name,
         application.last_name,
         application.first_choice_programme_id,
         application.status,
         application.submitted_at,
         application.decision_reason
  FROM public.admission_applications application
  WHERE application.applicant_user_id = auth.uid()
    AND application.tenant_id = p_tenant_id
  ORDER BY application.submitted_at DESC;
$$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'admission-documents',
  'admission-documents',
  false,
  10485760,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY admission_document_storage_read
  ON storage.objects
  FOR SELECT
  USING (
    bucket_id = 'admission-documents'
    AND (
      (
        (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND app_security.is_admission_applicant(
          ((storage.foldername(name))[1])::UUID,
          ((storage.foldername(name))[2])::UUID
        )
      )
      OR (
        (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND app_security.is_tenant_member(((storage.foldername(name))[1])::UUID)
        AND app_security.has_permission(((storage.foldername(name))[1])::UUID, 'admissions.read')
      )
    )
  );

CREATE POLICY admission_document_storage_insert
  ON storage.objects
  FOR INSERT
  WITH CHECK (
    bucket_id = 'admission-documents'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND (
      app_security.is_admission_applicant(
        ((storage.foldername(name))[1])::UUID,
        ((storage.foldername(name))[2])::UUID
      )
      OR (
        app_security.is_tenant_member(((storage.foldername(name))[1])::UUID)
        AND app_security.has_permission(((storage.foldername(name))[1])::UUID, 'admissions.create')
      )
    )
  );

CREATE POLICY admission_document_storage_delete
  ON storage.objects
  FOR DELETE
  USING (
    bucket_id = 'admission-documents'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND (
      app_security.is_admission_applicant(
        ((storage.foldername(name))[1])::UUID,
        ((storage.foldername(name))[2])::UUID
      )
      OR (
        app_security.is_tenant_member(((storage.foldername(name))[1])::UUID)
        AND app_security.has_permission(((storage.foldername(name))[1])::UUID, 'admissions.review')
      )
    )
  );

REVOKE ALL ON FUNCTION app_security.is_admission_applicant(UUID, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_security.is_admission_applicant(UUID, UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.submit_public_admission_application(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_public_admission_application(UUID, JSONB) TO authenticated;
REVOKE ALL ON FUNCTION public.list_my_admission_applications(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_my_admission_applications(UUID) TO authenticated;
