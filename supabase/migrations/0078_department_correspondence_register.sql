ALTER TABLE public.department_documents
  ADD CONSTRAINT department_documents_department_version_key
  UNIQUE (tenant_id, department_id, id);

CREATE TABLE public.department_correspondence (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  reference_number VARCHAR(60) NOT NULL,
  direction VARCHAR(12) NOT NULL CHECK (direction IN ('incoming', 'outgoing', 'internal')),
  subject VARCHAR(240) NOT NULL,
  counterparty VARCHAR(180) NOT NULL,
  classification VARCHAR(16) NOT NULL DEFAULT 'internal'
    CHECK (classification IN ('internal', 'restricted')),
  correspondence_date DATE NOT NULL,
  response_due_date DATE,
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'responded', 'closed')),
  summary TEXT NOT NULL CHECK (length(btrim(summary)) BETWEEN 5 AND 4000),
  response_summary TEXT,
  linked_document_id UUID,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, department_id, reference_number),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id, linked_document_id)
    REFERENCES public.department_documents(tenant_id, department_id, id) ON DELETE RESTRICT,
  CHECK (response_due_date IS NULL OR response_due_date >= correspondence_date),
  CHECK (
    status = 'open'
    OR length(btrim(COALESCE(response_summary, ''))) BETWEEN 5 AND 4000
  )
);

CREATE INDEX department_correspondence_register_date
  ON public.department_correspondence (tenant_id, department_id, correspondence_date DESC);

ALTER TABLE public.department_correspondence ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.department_correspondence TO authenticated;
REVOKE DELETE ON public.department_correspondence FROM PUBLIC, anon, authenticated;

CREATE POLICY department_correspondence_read
  ON public.department_correspondence FOR SELECT
  USING (
    (
      app_security.has_department_access(tenant_id, department_id, 'departments.view')
      OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_documents')
    )
    AND (
      classification <> 'restricted'
      OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_documents')
    )
  );
CREATE POLICY department_correspondence_create
  ON public.department_correspondence FOR INSERT
  WITH CHECK (
    created_by = auth.uid()
    AND updated_by = auth.uid()
    AND app_security.has_department_access(tenant_id, department_id, 'departments.manage_documents')
  );
CREATE POLICY department_correspondence_update
  ON public.department_correspondence FOR UPDATE
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.manage_documents'))
  WITH CHECK (
    updated_by = auth.uid()
    AND app_security.has_department_access(tenant_id, department_id, 'departments.manage_documents')
  );

CREATE OR REPLACE FUNCTION app_security.set_department_correspondence_actor()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
  END IF;
  NEW.updated_by := auth.uid();
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER department_correspondence_set_actor
  BEFORE INSERT OR UPDATE ON public.department_correspondence
  FOR EACH ROW
  EXECUTE FUNCTION app_security.set_department_correspondence_actor();

REVOKE ALL ON FUNCTION app_security.set_department_correspondence_actor() FROM PUBLIC, anon, authenticated;
