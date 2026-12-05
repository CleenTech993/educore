CREATE TABLE public.department_meetings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  meeting_number VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  meeting_type VARCHAR(32) NOT NULL
    CHECK (meeting_type IN ('departmental', 'quality_review', 'planning', 'committee', 'other')),
  scheduled_at TIMESTAMPTZ NOT NULL,
  venue VARCHAR(250),
  agenda TEXT NOT NULL DEFAULT '',
  minutes TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'completed', 'cancelled')),
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, department_id, id),
  UNIQUE (tenant_id, department_id, meeting_number),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE CASCADE
);

ALTER TABLE public.department_staff_assignments
  ADD CONSTRAINT department_staff_assignment_department_id_unique
  UNIQUE (tenant_id, department_id, id);

CREATE TABLE public.department_meeting_actions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  meeting_id UUID NOT NULL,
  assigned_assignment_id UUID,
  title VARCHAR(200) NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  due_date DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'completed', 'cancelled')),
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id, meeting_id)
    REFERENCES public.department_meetings(tenant_id, department_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, department_id, assigned_assignment_id)
    REFERENCES public.department_staff_assignments(tenant_id, department_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.department_work_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  title VARCHAR(200) NOT NULL,
  objectives TEXT NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'submitted', 'approved', 'in_progress', 'completed', 'cancelled')),
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, department_id, id),
  CHECK (ends_on >= starts_on),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.department_work_plan_tasks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  work_plan_id UUID NOT NULL,
  assigned_assignment_id UUID,
  title VARCHAR(200) NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  priority VARCHAR(12) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  due_date DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'blocked', 'completed', 'cancelled')),
  completion_notes TEXT,
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id, work_plan_id)
    REFERENCES public.department_work_plans(tenant_id, department_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, department_id, assigned_assignment_id)
    REFERENCES public.department_staff_assignments(tenant_id, department_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.department_work_plan_status_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  work_plan_id UUID NOT NULL,
  previous_status VARCHAR(16),
  new_status VARCHAR(16) NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  changed_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, department_id, work_plan_id)
    REFERENCES public.department_work_plans(tenant_id, department_id, id) ON DELETE CASCADE
);

CREATE OR REPLACE FUNCTION app_security.record_department_work_plan_creation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.department_work_plan_status_history (
    tenant_id, department_id, work_plan_id, previous_status, new_status, reason, changed_by
  ) VALUES (
    NEW.tenant_id, NEW.department_id, NEW.id, NULL, NEW.status, 'Work plan created.', NEW.created_by
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER department_work_plan_record_creation
  AFTER INSERT ON public.department_work_plans
  FOR EACH ROW
  EXECUTE FUNCTION app_security.record_department_work_plan_creation();

CREATE TABLE public.department_quality_reviews (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  title VARCHAR(200) NOT NULL,
  review_type VARCHAR(32) NOT NULL
    CHECK (review_type IN ('internal', 'external', 'programme', 'teaching', 'student_support', 'other')),
  review_date DATE NOT NULL,
  standard_reference VARCHAR(120),
  summary TEXT NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'in_progress', 'completed', 'closed')),
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, department_id, id),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.department_quality_findings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  review_id UUID NOT NULL,
  assigned_assignment_id UUID,
  reference_code VARCHAR(40),
  severity VARCHAR(12) NOT NULL
    CHECK (severity IN ('observation', 'minor', 'major', 'critical')),
  finding TEXT NOT NULL,
  corrective_action TEXT NOT NULL DEFAULT '',
  due_date DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'verified', 'closed')),
  verification_notes TEXT,
  verified_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id, review_id)
    REFERENCES public.department_quality_reviews(tenant_id, department_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, department_id, assigned_assignment_id)
    REFERENCES public.department_staff_assignments(tenant_id, department_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.department_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  document_group_id UUID NOT NULL,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  previous_version_id UUID,
  title VARCHAR(200) NOT NULL,
  category VARCHAR(32) NOT NULL
    CHECK (category IN ('policy', 'minutes', 'report', 'procedure', 'curriculum', 'correspondence', 'other')),
  description TEXT NOT NULL DEFAULT '',
  classification VARCHAR(16) NOT NULL DEFAULT 'internal'
    CHECK (classification IN ('internal', 'restricted')),
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes BETWEEN 1 AND 26214400),
  storage_path TEXT NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT true,
  uploaded_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, department_id, document_group_id, version_number),
  UNIQUE (tenant_id, department_id, document_group_id, id),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, department_id, document_group_id, previous_version_id)
    REFERENCES public.department_documents(tenant_id, department_id, document_group_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX department_documents_one_current_version
  ON public.department_documents (tenant_id, department_id, document_group_id)
  WHERE is_current;
CREATE INDEX department_meetings_recent
  ON public.department_meetings (tenant_id, department_id, scheduled_at DESC);
CREATE INDEX department_work_plans_period
  ON public.department_work_plans (tenant_id, department_id, starts_on, ends_on);
CREATE INDEX department_work_plan_status_history_lookup_idx
  ON public.department_work_plan_status_history (tenant_id, department_id, work_plan_id, changed_at DESC);
CREATE INDEX department_quality_findings_due
  ON public.department_quality_findings (tenant_id, department_id, due_date, status);
CREATE INDEX department_documents_group_history
  ON public.department_documents (tenant_id, department_id, document_group_id, version_number DESC);

CREATE OR REPLACE FUNCTION public.set_department_document_current(
  p_tenant_id UUID,
  p_department_id UUID,
  p_document_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_group_id UUID;
BEGIN
  IF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.manage_documents') THEN
    RAISE EXCEPTION 'Department document management permission is required.';
  END IF;

  SELECT document.document_group_id
  INTO v_group_id
  FROM public.department_documents document
  WHERE document.tenant_id = p_tenant_id
    AND document.department_id = p_department_id
    AND document.id = p_document_id;
  IF v_group_id IS NULL THEN
    RAISE EXCEPTION 'The selected departmental document version does not exist.';
  END IF;

  UPDATE public.department_documents
  SET is_current = false
  WHERE tenant_id = p_tenant_id
    AND department_id = p_department_id
    AND document_group_id = v_group_id
    AND is_current;

  UPDATE public.department_documents
  SET is_current = true
  WHERE tenant_id = p_tenant_id
    AND department_id = p_department_id
    AND document_group_id = v_group_id
    AND id = p_document_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_department_work_plan_details(
  p_tenant_id UUID,
  p_department_id UUID,
  p_work_plan_id UUID,
  p_title VARCHAR,
  p_objectives TEXT,
  p_starts_on DATE,
  p_ends_on DATE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.manage_workplans') THEN
    RAISE EXCEPTION 'Department work plan management permission is required.';
  END IF;
  UPDATE public.department_work_plans
  SET title = p_title,
      objectives = p_objectives,
      starts_on = p_starts_on,
      ends_on = p_ends_on,
      updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND department_id = p_department_id
    AND id = p_work_plan_id
    AND status = 'draft';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Only an existing draft work plan can be edited.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_department_work_plan(
  p_tenant_id UUID,
  p_department_id UUID,
  p_work_plan_id UUID,
  p_new_status VARCHAR,
  p_reason TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_status VARCHAR(16);
  v_can_manage BOOLEAN;
  v_can_approve BOOLEAN;
BEGIN
  v_can_manage := app_security.has_department_access(
    p_tenant_id, p_department_id, 'departments.manage_workplans'
  );
  v_can_approve := app_security.has_department_access(
    p_tenant_id, p_department_id, 'departments.approve_workplans'
  );
  IF NOT v_can_manage AND NOT v_can_approve THEN
    RAISE EXCEPTION 'Department work plan management or approval permission is required.';
  END IF;

  SELECT plan.status
  INTO v_old_status
  FROM public.department_work_plans plan
  WHERE plan.tenant_id = p_tenant_id
    AND plan.department_id = p_department_id
    AND plan.id = p_work_plan_id
  FOR UPDATE;
  IF v_old_status IS NULL THEN
    RAISE EXCEPTION 'The selected departmental work plan does not exist.';
  END IF;

  IF p_new_status = 'submitted' THEN
    IF v_old_status <> 'draft' OR NOT v_can_manage THEN
      RAISE EXCEPTION 'Only a draft work plan can be submitted by a department work plan manager.';
    END IF;
  ELSIF p_new_status = 'approved' THEN
    IF v_old_status <> 'submitted' OR NOT v_can_approve THEN
      RAISE EXCEPTION 'Only an authorized approver can approve a submitted work plan.';
    END IF;
  ELSIF p_new_status = 'draft' THEN
    IF v_old_status <> 'submitted' OR NOT v_can_approve THEN
      RAISE EXCEPTION 'Only an authorized approver can return a submitted work plan to draft.';
    END IF;
  ELSIF p_new_status = 'in_progress' THEN
    IF v_old_status <> 'approved' OR NOT v_can_manage THEN
      RAISE EXCEPTION 'Only an approved work plan can be started by a department work plan manager.';
    END IF;
  ELSIF p_new_status = 'completed' THEN
    IF v_old_status <> 'in_progress' OR NOT v_can_manage THEN
      RAISE EXCEPTION 'Only an in-progress work plan can be completed by a department work plan manager.';
    END IF;
  ELSIF p_new_status = 'cancelled' THEN
    IF v_old_status IN ('completed', 'cancelled') OR NOT v_can_manage THEN
      RAISE EXCEPTION 'Only an active work plan can be cancelled by a department work plan manager.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported department work plan status transition.';
  END IF;
  IF p_new_status IN ('approved', 'draft', 'cancelled') AND NULLIF(btrim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'A reason is required for approval, return or cancellation.';
  END IF;

  UPDATE public.department_work_plans
  SET status = p_new_status,
      updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND department_id = p_department_id
    AND id = p_work_plan_id;

  INSERT INTO public.department_work_plan_status_history (
    tenant_id, department_id, work_plan_id, previous_status, new_status, reason, changed_by
  ) VALUES (
    p_tenant_id, p_department_id, p_work_plan_id, v_old_status, p_new_status,
    COALESCE(NULLIF(btrim(p_reason), ''), ''), auth.uid()
  );
END;
$$;

ALTER TABLE public.department_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_meeting_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_work_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_work_plan_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_quality_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_quality_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_work_plan_status_history ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.department_meetings,
  public.department_meeting_actions,
  public.department_work_plans,
  public.department_work_plan_tasks,
  public.department_quality_reviews,
  public.department_quality_findings,
  public.department_documents
TO authenticated;
REVOKE UPDATE, DELETE ON public.department_work_plans FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.department_work_plans TO authenticated;
GRANT SELECT ON public.department_work_plan_status_history TO authenticated;

CREATE POLICY department_meetings_read
  ON public.department_meetings FOR SELECT
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.view'));
CREATE POLICY department_meetings_manage
  ON public.department_meetings FOR ALL
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.meetings.secretariat')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_meetings')
  )
  WITH CHECK (
    app_security.has_department_access(tenant_id, department_id, 'departments.meetings.secretariat')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_meetings')
  );

CREATE POLICY department_meeting_actions_read
  ON public.department_meeting_actions FOR SELECT
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.view'));
CREATE POLICY department_meeting_actions_manage
  ON public.department_meeting_actions FOR ALL
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.meetings.secretariat')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_meetings')
  )
  WITH CHECK (
    app_security.has_department_access(tenant_id, department_id, 'departments.meetings.secretariat')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_meetings')
  );

CREATE POLICY department_work_plans_read
  ON public.department_work_plans FOR SELECT
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.view')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_workplans')
  );
CREATE POLICY department_work_plans_manage
  ON public.department_work_plans FOR ALL
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.manage_workplans'))
  WITH CHECK (app_security.has_department_access(tenant_id, department_id, 'departments.manage_workplans'));

CREATE POLICY department_work_plan_tasks_read
  ON public.department_work_plan_tasks FOR SELECT
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.view')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_workplans')
  );
CREATE POLICY department_work_plan_tasks_manage
  ON public.department_work_plan_tasks FOR ALL
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.manage_workplans'))
  WITH CHECK (app_security.has_department_access(tenant_id, department_id, 'departments.manage_workplans'));
CREATE POLICY department_work_plan_status_history_read
  ON public.department_work_plan_status_history FOR SELECT
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.view')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_workplans')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.approve_workplans')
  );

CREATE POLICY department_quality_reviews_read
  ON public.department_quality_reviews FOR SELECT
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.view_quality')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_quality')
  );
CREATE POLICY department_quality_reviews_manage
  ON public.department_quality_reviews FOR ALL
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.manage_quality'))
  WITH CHECK (app_security.has_department_access(tenant_id, department_id, 'departments.manage_quality'));

CREATE POLICY department_quality_findings_read
  ON public.department_quality_findings FOR SELECT
  USING (
    app_security.has_department_access(tenant_id, department_id, 'departments.view_quality')
    OR app_security.has_department_access(tenant_id, department_id, 'departments.manage_quality')
  );
CREATE POLICY department_quality_findings_manage
  ON public.department_quality_findings FOR ALL
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.manage_quality'))
  WITH CHECK (app_security.has_department_access(tenant_id, department_id, 'departments.manage_quality'));

CREATE POLICY department_documents_read
  ON public.department_documents FOR SELECT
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
CREATE POLICY department_documents_manage
  ON public.department_documents FOR ALL
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.manage_documents'))
  WITH CHECK (app_security.has_department_access(tenant_id, department_id, 'departments.manage_documents'));

INSERT INTO public.permissions (code, module_code, action, description, is_sensitive) VALUES
  ('departments.view_quality', 'departments', 'view_quality', 'View authorized departmental quality reviews and findings', true),
  ('departments.manage_quality', 'departments', 'manage_quality', 'Manage departmental quality reviews and corrective actions', true),
  ('departments.approve_workplans', 'departments', 'approve_workplans', 'Approve or return submitted departmental work plans', true)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN public.permissions permission
  ON permission.code IN ('departments.view_quality', 'departments.manage_quality')
WHERE role.code = 'hod'
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

CREATE OR REPLACE FUNCTION app_security.grant_hod_quality_permissions()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.code = 'hod' THEN
    INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
    SELECT NEW.tenant_id, NEW.id, permission.id
    FROM public.permissions permission
    WHERE permission.code IN ('departments.view_quality', 'departments.manage_quality')
    ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER tenant_roles_grant_hod_quality_permissions
  AFTER INSERT ON public.tenant_roles
  FOR EACH ROW
  EXECUTE FUNCTION app_security.grant_hod_quality_permissions();

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'department-documents',
  'department-documents',
  false,
  26214400,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg',
    'image/png',
    'text/plain'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY department_document_files_read
  ON storage.objects FOR SELECT
  USING (
    bucket_id = 'department-documents'
    AND EXISTS (
      SELECT 1
      FROM public.department_documents document
      WHERE document.tenant_id::TEXT = (storage.foldername(name))[1]
        AND document.department_id::TEXT = (storage.foldername(name))[2]
        AND document.document_group_id::TEXT = (storage.foldername(name))[3]
        AND document.version_number::TEXT = (storage.foldername(name))[4]
        AND document.storage_path = name
        AND (
          app_security.has_department_access(
            document.tenant_id, document.department_id, 'departments.view'
          )
          OR app_security.has_department_access(
            document.tenant_id, document.department_id, 'departments.manage_documents'
          )
        )
        AND (
          document.classification <> 'restricted'
          OR app_security.has_department_access(
            document.tenant_id, document.department_id, 'departments.manage_documents'
          )
        )
    )
  );

CREATE POLICY department_document_files_insert
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'department-documents'
    AND EXISTS (
      SELECT 1
      FROM public.department_documents document
      WHERE document.tenant_id::TEXT = (storage.foldername(name))[1]
        AND document.department_id::TEXT = (storage.foldername(name))[2]
        AND document.document_group_id::TEXT = (storage.foldername(name))[3]
        AND document.version_number::TEXT = (storage.foldername(name))[4]
        AND document.storage_path = name
        AND document.uploaded_by = auth.uid()
        AND app_security.has_department_access(
          document.tenant_id, document.department_id, 'departments.manage_documents'
        )
    )
  );

CREATE POLICY department_document_files_delete
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'department-documents'
    AND EXISTS (
      SELECT 1
      FROM public.department_documents document
      WHERE document.tenant_id::TEXT = (storage.foldername(name))[1]
        AND document.department_id::TEXT = (storage.foldername(name))[2]
        AND document.document_group_id::TEXT = (storage.foldername(name))[3]
        AND document.version_number::TEXT = (storage.foldername(name))[4]
        AND document.storage_path = name
        AND app_security.has_department_access(
          document.tenant_id, document.department_id, 'departments.manage_documents'
        )
    )
  );

REVOKE ALL ON FUNCTION app_security.grant_hod_quality_permissions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.record_department_work_plan_creation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_department_document_current(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_department_work_plan_details(UUID, UUID, UUID, VARCHAR, TEXT, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transition_department_work_plan(UUID, UUID, UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_department_document_current(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_department_work_plan_details(UUID, UUID, UUID, VARCHAR, TEXT, DATE, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transition_department_work_plan(UUID, UUID, UUID, VARCHAR, TEXT) TO authenticated;
