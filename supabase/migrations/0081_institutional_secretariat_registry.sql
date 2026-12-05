CREATE OR REPLACE FUNCTION app_security.has_leadership_office_access(
  p_tenant_id UUID,
  p_office_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT app_security.is_tenant_member(p_tenant_id)
    AND (
      app_security.has_permission(p_tenant_id, 'leadership.executive.view')
      OR (
        p_office_id IS NOT NULL
        AND (
          EXISTS (
            SELECT 1
            FROM public.tenant_membership_org_assignments assignment
            JOIN public.tenant_memberships membership
              ON membership.tenant_id = assignment.tenant_id
              AND membership.id = assignment.membership_id
            WHERE assignment.tenant_id = p_tenant_id
              AND assignment.office_id = p_office_id
              AND membership.user_id = auth.uid()
              AND membership.status = 'active'
          )
          OR EXISTS (
            SELECT 1
            FROM public.institution_acting_appointments appointment
            JOIN public.tenant_memberships membership
              ON membership.tenant_id = appointment.tenant_id
              AND membership.id = appointment.acting_membership_id
            WHERE appointment.tenant_id = p_tenant_id
              AND appointment.office_id = p_office_id
              AND appointment.status = 'approved'
              AND appointment.starts_on <= CURRENT_DATE
              AND appointment.ends_on >= CURRENT_DATE
              AND membership.user_id = auth.uid()
              AND membership.status = 'active'
          )
        )
      )
    );
$$;

CREATE TABLE public.institutional_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  office_id UUID,
  document_group_id UUID NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  previous_version_id UUID,
  title VARCHAR(200) NOT NULL,
  category VARCHAR(32) NOT NULL
    CHECK (category IN ('correspondence', 'minutes', 'directive', 'decision', 'policy', 'report', 'committee', 'other')),
  description TEXT NOT NULL DEFAULT '',
  classification VARCHAR(16) NOT NULL DEFAULT 'internal'
    CHECK (classification IN ('internal', 'confidential', 'restricted')),
  document_date DATE NOT NULL DEFAULT CURRENT_DATE,
  file_name VARCHAR(180) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes BETWEEN 1 AND 26214400),
  storage_path TEXT NOT NULL,
  upload_status VARCHAR(16) NOT NULL DEFAULT 'pending_upload'
    CHECK (upload_status IN ('pending_upload', 'active')),
  is_current BOOLEAN NOT NULL DEFAULT false,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, document_group_id, version_number),
  UNIQUE (storage_path),
  FOREIGN KEY (tenant_id, office_id)
    REFERENCES public.institution_offices(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, previous_version_id)
    REFERENCES public.institutional_documents(tenant_id, id) ON DELETE RESTRICT,
  CHECK (upload_status = 'active' OR NOT is_current)
);

CREATE UNIQUE INDEX institutional_documents_current_group
  ON public.institutional_documents(tenant_id, document_group_id)
  WHERE is_current;
CREATE INDEX institutional_documents_office_category
  ON public.institutional_documents(tenant_id, office_id, category, document_date DESC);

CREATE TABLE public.institutional_correspondence (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  office_id UUID,
  reference_number VARCHAR(48) NOT NULL,
  direction VARCHAR(12) NOT NULL CHECK (direction IN ('incoming', 'outgoing', 'internal')),
  subject VARCHAR(240) NOT NULL,
  counterparty VARCHAR(180) NOT NULL,
  classification VARCHAR(16) NOT NULL DEFAULT 'internal'
    CHECK (classification IN ('internal', 'confidential', 'restricted')),
  correspondence_date DATE NOT NULL,
  response_due_date DATE,
  assigned_office_id UUID,
  assigned_membership_id UUID,
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'responded', 'closed')),
  summary TEXT NOT NULL CHECK (length(btrim(summary)) BETWEEN 5 AND 4000),
  response_summary TEXT,
  linked_document_id UUID,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  updated_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, reference_number),
  FOREIGN KEY (tenant_id, office_id)
    REFERENCES public.institution_offices(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_office_id)
    REFERENCES public.institution_offices(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, linked_document_id)
    REFERENCES public.institutional_documents(tenant_id, id) ON DELETE RESTRICT,
  CHECK (response_due_date IS NULL OR response_due_date >= correspondence_date),
  CHECK (status = 'open' OR length(btrim(COALESCE(response_summary, ''))) BETWEEN 5 AND 4000)
);

CREATE INDEX institutional_correspondence_register_date
  ON public.institutional_correspondence(tenant_id, office_id, correspondence_date DESC);
CREATE INDEX institutional_correspondence_assignment
  ON public.institutional_correspondence(tenant_id, assigned_membership_id, status, response_due_date);

ALTER TABLE public.institutional_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_correspondence ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.institutional_documents, public.institutional_correspondence TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.institutional_documents, public.institutional_correspondence
  FROM PUBLIC, anon, authenticated;

CREATE POLICY institutional_documents_read
  ON public.institutional_documents FOR SELECT
  USING (
    (
      app_security.has_permission(tenant_id, 'leadership.executive.view')
      OR (
        (
          app_security.has_permission(tenant_id, 'leadership.secretariat.manage')
          OR app_security.has_permission(tenant_id, 'leadership.correspondence.manage')
        )
        AND app_security.has_leadership_office_access(tenant_id, office_id)
      )
    )
    AND (
      classification <> 'restricted'
      OR app_security.has_permission(tenant_id, 'leadership.executive.view')
      OR app_security.has_permission(tenant_id, 'leadership.secretariat.manage')
    )
    AND upload_status = 'active'
  );

CREATE POLICY institutional_documents_pending_owner_read
  ON public.institutional_documents FOR SELECT
  USING (
    upload_status = 'pending_upload'
    AND created_by = auth.uid()
    AND app_security.has_leadership_office_access(tenant_id, office_id)
  );

CREATE POLICY institutional_correspondence_read
  ON public.institutional_correspondence FOR SELECT
  USING (
    (
      app_security.has_permission(tenant_id, 'leadership.executive.view')
      OR (
        (
          app_security.has_permission(tenant_id, 'leadership.secretariat.manage')
          OR app_security.has_permission(tenant_id, 'leadership.correspondence.manage')
        )
        AND app_security.has_leadership_office_access(tenant_id, office_id)
      )
      OR (
        assigned_office_id IS NOT NULL
        AND app_security.has_leadership_office_access(tenant_id, assigned_office_id)
      )
      OR EXISTS (
        SELECT 1 FROM public.tenant_memberships membership
        WHERE membership.tenant_id = institutional_correspondence.tenant_id
          AND membership.id = institutional_correspondence.assigned_membership_id
          AND membership.user_id = auth.uid()
          AND membership.status = 'active'
      )
    )
    AND (
      classification <> 'restricted'
      OR app_security.has_permission(tenant_id, 'leadership.executive.view')
      OR app_security.has_permission(tenant_id, 'leadership.secretariat.manage')
    )
  );

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'institutional-records',
  'institutional-records',
  false,
  26214400,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'text/plain',
    'image/jpeg',
    'image/png'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY institutional_record_files_read
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'institutional-records'
    AND EXISTS (
      SELECT 1
      FROM public.institutional_documents document
      WHERE document.storage_path = name
        AND document.tenant_id::TEXT = (storage.foldername(name))[1]
        AND COALESCE(document.office_id::TEXT, 'central') = (storage.foldername(name))[2]
        AND document.id::TEXT = (storage.foldername(name))[3]
        AND document.upload_status = 'active'
        AND app_security.has_leadership_office_access(document.tenant_id, document.office_id)
        AND (
          document.classification <> 'restricted'
          OR app_security.has_permission(document.tenant_id, 'leadership.executive.view')
          OR app_security.has_permission(document.tenant_id, 'leadership.secretariat.manage')
        )
    )
  );

CREATE POLICY institutional_record_files_insert
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'institutional-records'
    AND EXISTS (
      SELECT 1
      FROM public.institutional_documents document
      WHERE document.storage_path = name
        AND document.tenant_id::TEXT = (storage.foldername(name))[1]
        AND COALESCE(document.office_id::TEXT, 'central') = (storage.foldername(name))[2]
        AND document.id::TEXT = (storage.foldername(name))[3]
        AND document.upload_status = 'pending_upload'
        AND document.created_by = auth.uid()
        AND app_security.has_leadership_office_access(document.tenant_id, document.office_id)
    )
  );

CREATE POLICY institutional_record_files_delete
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'institutional-records'
    AND EXISTS (
      SELECT 1
      FROM public.institutional_documents document
      WHERE document.storage_path = name
        AND document.upload_status = 'pending_upload'
        AND document.created_by = auth.uid()
        AND app_security.has_leadership_office_access(document.tenant_id, document.office_id)
    )
  );

CREATE OR REPLACE FUNCTION public.create_institutional_document_upload(
  p_tenant_id UUID,
  p_office_id UUID,
  p_document_group_id UUID,
  p_title VARCHAR,
  p_category VARCHAR,
  p_description TEXT,
  p_classification VARCHAR,
  p_document_date DATE,
  p_file_name VARCHAR,
  p_mime_type VARCHAR,
  p_file_size_bytes BIGINT
)
RETURNS TABLE (document_id UUID, storage_path TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_document_id UUID := uuid_generate_v4();
  v_group_id UUID := COALESCE(p_document_group_id, uuid_generate_v4());
  v_previous_id UUID;
  v_version INTEGER := 1;
  v_actor UUID := auth.uid();
  v_file_name TEXT;
  v_path TEXT;
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT (
       app_security.has_permission(p_tenant_id, 'leadership.executive.view')
       OR app_security.has_permission(p_tenant_id, 'leadership.secretariat.manage')
       OR app_security.has_permission(p_tenant_id, 'leadership.correspondence.manage')
     )
     OR NOT app_security.has_leadership_office_access(p_tenant_id, p_office_id) THEN
    RAISE EXCEPTION 'Institutional document upload access is required for this office.';
  END IF;
  IF length(btrim(COALESCE(p_title, ''))) NOT BETWEEN 3 AND 200
     OR p_category NOT IN ('correspondence', 'minutes', 'directive', 'decision', 'policy', 'report', 'committee', 'other')
     OR p_classification NOT IN ('internal', 'confidential', 'restricted')
     OR p_document_date IS NULL
     OR p_file_size_bytes NOT BETWEEN 1 AND 26214400
     OR p_mime_type NOT IN (
       'application/pdf', 'application/msword',
       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
       'application/vnd.ms-excel',
       'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
       'text/csv', 'text/plain', 'image/jpeg', 'image/png'
     )
     OR length(btrim(COALESCE(p_file_name, ''))) = 0 THEN
    RAISE EXCEPTION 'Enter valid document details and upload an allowed file no larger than 25 MB.';
  END IF;
  IF p_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_offices
    WHERE tenant_id = p_tenant_id AND id = p_office_id AND is_active
  ) THEN
    RAISE EXCEPTION 'The selected office must be active in this institution.';
  END IF;
  IF p_document_group_id IS NOT NULL THEN
    SELECT document.id, document.version_number + 1
    INTO v_previous_id, v_version
    FROM public.institutional_documents document
    WHERE document.tenant_id = p_tenant_id
      AND document.document_group_id = p_document_group_id
      AND document.office_id IS NOT DISTINCT FROM p_office_id
      AND document.is_current
      AND document.upload_status = 'active'
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'The current document version is unavailable.'; END IF;
  END IF;

  v_file_name := left(regexp_replace(btrim(p_file_name), '[^A-Za-z0-9._-]', '_', 'g'), 180);
  v_path := p_tenant_id::TEXT || '/' || COALESCE(p_office_id::TEXT, 'central')
    || '/' || v_document_id::TEXT || '/' || v_file_name;
  INSERT INTO public.institutional_documents (
    id, tenant_id, office_id, document_group_id, version_number, previous_version_id,
    title, category, description, classification, document_date, file_name, mime_type,
    file_size_bytes, storage_path, created_by
  ) VALUES (
    v_document_id, p_tenant_id, p_office_id, v_group_id, v_version, v_previous_id,
    btrim(p_title), p_category, btrim(COALESCE(p_description, '')), p_classification,
    p_document_date, v_file_name, p_mime_type, p_file_size_bytes, v_path, v_actor
  );
  RETURN QUERY SELECT v_document_id, v_path;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_institutional_document_upload(
  p_tenant_id UUID,
  p_document_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_document public.institutional_documents%ROWTYPE;
BEGIN
  SELECT * INTO v_document
  FROM public.institutional_documents
  WHERE tenant_id = p_tenant_id AND id = p_document_id
  FOR UPDATE;
  IF NOT FOUND
     OR v_document.created_by <> auth.uid()
     OR v_document.upload_status <> 'pending_upload'
     OR NOT (
       app_security.has_permission(p_tenant_id, 'leadership.executive.view')
       OR app_security.has_permission(p_tenant_id, 'leadership.secretariat.manage')
       OR app_security.has_permission(p_tenant_id, 'leadership.correspondence.manage')
     )
     OR NOT app_security.has_leadership_office_access(p_tenant_id, v_document.office_id)
     OR NOT EXISTS (
       SELECT 1 FROM storage.objects object
       WHERE object.bucket_id = 'institutional-records'
         AND object.name = v_document.storage_path
     ) THEN
    RAISE EXCEPTION 'The document upload is incomplete or not available to the current user.';
  END IF;

  UPDATE public.institutional_documents
  SET is_current = false
  WHERE tenant_id = p_tenant_id
    AND document_group_id = v_document.document_group_id
    AND is_current;
  UPDATE public.institutional_documents
  SET upload_status = 'active', is_current = true
  WHERE tenant_id = p_tenant_id AND id = p_document_id;
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'document', p_document_id, 'uploaded', 'Institutional document uploaded.',
    jsonb_build_object('document_group_id', v_document.document_group_id, 'version_number', v_document.version_number)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_institutional_document_upload(
  p_tenant_id UUID,
  p_document_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_path TEXT;
BEGIN
  SELECT storage_path INTO v_path
  FROM public.institutional_documents
  WHERE tenant_id = p_tenant_id
    AND id = p_document_id
    AND created_by = auth.uid()
    AND upload_status = 'pending_upload'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The pending document upload is unavailable.'; END IF;
  IF EXISTS (
    SELECT 1 FROM storage.objects object
    WHERE object.bucket_id = 'institutional-records' AND object.name = v_path
  ) THEN
    RAISE EXCEPTION 'Remove the pending file before cancelling its document record.';
  END IF;
  DELETE FROM public.institutional_documents
  WHERE tenant_id = p_tenant_id AND id = p_document_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institutional_correspondence(
  p_tenant_id UUID,
  p_office_id UUID,
  p_direction VARCHAR,
  p_subject VARCHAR,
  p_counterparty VARCHAR,
  p_classification VARCHAR,
  p_correspondence_date DATE,
  p_response_due_date DATE,
  p_assigned_office_id UUID,
  p_assigned_membership_id UUID,
  p_summary TEXT,
  p_linked_document_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
  v_actor UUID := auth.uid();
  v_reference TEXT;
  v_recipient UUID;
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT (
       app_security.has_permission(p_tenant_id, 'leadership.executive.view')
       OR app_security.has_permission(p_tenant_id, 'leadership.secretariat.manage')
       OR app_security.has_permission(p_tenant_id, 'leadership.correspondence.manage')
     )
     OR NOT app_security.has_leadership_office_access(p_tenant_id, p_office_id) THEN
    RAISE EXCEPTION 'Institutional correspondence access is required for this office.';
  END IF;
  IF p_direction NOT IN ('incoming', 'outgoing', 'internal')
     OR length(btrim(COALESCE(p_subject, ''))) NOT BETWEEN 3 AND 240
     OR length(btrim(COALESCE(p_counterparty, ''))) NOT BETWEEN 2 AND 180
     OR p_classification NOT IN ('internal', 'confidential', 'restricted')
     OR p_correspondence_date IS NULL
     OR (p_response_due_date IS NOT NULL AND p_response_due_date < p_correspondence_date)
     OR length(btrim(COALESCE(p_summary, ''))) NOT BETWEEN 5 AND 4000 THEN
    RAISE EXCEPTION 'Enter valid correspondence details and dates.';
  END IF;
  IF p_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_offices
    WHERE tenant_id = p_tenant_id AND id = p_office_id AND is_active
  ) THEN
    RAISE EXCEPTION 'The correspondence office must be active in this institution.';
  END IF;
  IF p_assigned_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_offices
    WHERE tenant_id = p_tenant_id AND id = p_assigned_office_id AND is_active
  ) THEN
    RAISE EXCEPTION 'The assigned office must be active in this institution.';
  END IF;
  IF p_assigned_membership_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = p_assigned_membership_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The assigned member must be active in this institution.';
  END IF;
  IF p_assigned_membership_id IS NOT NULL AND p_assigned_office_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.tenant_membership_org_assignments assignment
       WHERE assignment.tenant_id = p_tenant_id
         AND assignment.membership_id = p_assigned_membership_id
         AND assignment.office_id = p_assigned_office_id
     )
     AND NOT EXISTS (
       SELECT 1 FROM public.institution_acting_appointments appointment
       WHERE appointment.tenant_id = p_tenant_id
         AND appointment.acting_membership_id = p_assigned_membership_id
         AND appointment.office_id = p_assigned_office_id
         AND appointment.status = 'approved'
         AND appointment.starts_on <= CURRENT_DATE
         AND appointment.ends_on >= CURRENT_DATE
     ) THEN
    RAISE EXCEPTION 'The assigned member does not hold an assignment to the selected office.';
  END IF;
  IF p_linked_document_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institutional_documents document
    WHERE document.tenant_id = p_tenant_id
      AND document.id = p_linked_document_id
      AND document.office_id IS NOT DISTINCT FROM p_office_id
      AND document.upload_status = 'active'
  ) THEN
    RAISE EXCEPTION 'The linked document must be an active document in this office.';
  END IF;

  v_reference := app_security.next_institutional_reference(p_tenant_id, 'COR');
  INSERT INTO public.institutional_correspondence (
    id, tenant_id, office_id, reference_number, direction, subject, counterparty,
    classification, correspondence_date, response_due_date, assigned_office_id,
    assigned_membership_id, summary, linked_document_id, created_by, updated_by
  ) VALUES (
    v_id, p_tenant_id, p_office_id, v_reference, p_direction, btrim(p_subject),
    btrim(p_counterparty), p_classification, p_correspondence_date, p_response_due_date,
    p_assigned_office_id, p_assigned_membership_id, btrim(p_summary), p_linked_document_id,
    v_actor, v_actor
  );
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, changed_by
  ) VALUES (p_tenant_id, 'correspondence', v_id, NULL, 'open', v_actor);
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'correspondence', v_id, 'registered', 'Institutional correspondence registered.',
    jsonb_build_object('reference_number', v_reference, 'direction', p_direction)
  );
  IF p_assigned_membership_id IS NOT NULL THEN
    SELECT user_id INTO v_recipient FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = p_assigned_membership_id AND status = 'active';
    IF v_recipient IS NOT NULL THEN
      INSERT INTO public.notifications_queue (tenant_id, recipient_user_id, channel, subject, body)
      VALUES (
        p_tenant_id, v_recipient, 'in_app', 'Institutional correspondence assigned',
        'Correspondence ' || v_reference || ' requires your attention: ' || btrim(p_subject)
      );
    END IF;
  END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_institutional_correspondence(
  p_tenant_id UUID,
  p_correspondence_id UUID,
  p_new_status VARCHAR,
  p_response_summary TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_record public.institutional_correspondence%ROWTYPE;
  v_actor UUID := auth.uid();
  v_is_assignee BOOLEAN;
  v_record_found BOOLEAN;
BEGIN
  SELECT * INTO v_record
  FROM public.institutional_correspondence
  WHERE tenant_id = p_tenant_id AND id = p_correspondence_id
  FOR UPDATE;
  v_record_found := FOUND;
  SELECT EXISTS (
    SELECT 1 FROM public.tenant_memberships membership
    WHERE membership.tenant_id = p_tenant_id
      AND membership.id = v_record.assigned_membership_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
  ) INTO v_is_assignee;
  IF NOT v_record_found
     OR NOT (
       (
         (
           app_security.has_permission(p_tenant_id, 'leadership.executive.view')
           OR app_security.has_permission(p_tenant_id, 'leadership.secretariat.manage')
           OR app_security.has_permission(p_tenant_id, 'leadership.correspondence.manage')
         )
         AND app_security.has_leadership_office_access(p_tenant_id, v_record.office_id)
       )
       OR (
         v_record.classification <> 'restricted'
         AND (
           v_is_assignee
           OR (
             v_record.assigned_office_id IS NOT NULL
             AND app_security.has_leadership_office_access(p_tenant_id, v_record.assigned_office_id)
           )
         )
       )
     ) THEN
    RAISE EXCEPTION 'The correspondence record is unavailable or you do not have permission to change it.';
  END IF;
  IF v_record.status = 'closed'
     OR p_new_status NOT IN ('open', 'responded', 'closed')
     OR (p_new_status <> 'open' AND length(btrim(COALESCE(p_response_summary, ''))) NOT BETWEEN 5 AND 4000) THEN
    RAISE EXCEPTION 'Provide a valid response and status; a closed correspondence record cannot be reopened.';
  END IF;
  UPDATE public.institutional_correspondence
  SET status = p_new_status,
      response_summary = NULLIF(btrim(COALESCE(p_response_summary, '')), ''),
      updated_by = v_actor,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_correspondence_id;
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, note, changed_by
  ) VALUES (
    p_tenant_id, 'correspondence', p_correspondence_id, v_record.status, p_new_status,
    btrim(COALESCE(p_response_summary, '')), v_actor
  );
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'correspondence', p_correspondence_id, 'updated',
    'Institutional correspondence status updated.',
    jsonb_build_object('previous_status', v_record.status, 'new_status', p_new_status)
  );
END;
$$;

REVOKE ALL ON FUNCTION app_security.has_leadership_office_access(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.create_institutional_document_upload(UUID, UUID, UUID, VARCHAR, VARCHAR, TEXT, VARCHAR, DATE, VARCHAR, VARCHAR, BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_institutional_document_upload(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_institutional_document_upload(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institutional_correspondence(UUID, UUID, VARCHAR, VARCHAR, VARCHAR, VARCHAR, DATE, DATE, UUID, UUID, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_institutional_correspondence(UUID, UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_institutional_document_upload(UUID, UUID, UUID, VARCHAR, VARCHAR, TEXT, VARCHAR, DATE, VARCHAR, VARCHAR, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_institutional_document_upload(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_institutional_document_upload(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_institutional_correspondence(UUID, UUID, VARCHAR, VARCHAR, VARCHAR, VARCHAR, DATE, DATE, UUID, UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_institutional_correspondence(UUID, UUID, VARCHAR, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_leadership_office_access(UUID, UUID) TO authenticated;
