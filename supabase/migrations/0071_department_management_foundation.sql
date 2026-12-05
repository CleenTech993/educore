CREATE TABLE public.department_categories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

ALTER TABLE public.departments
  ADD COLUMN category_id UUID,
  ADD COLUMN logo_url TEXT,
  ADD COLUMN location TEXT,
  ADD COLUMN official_email VARCHAR(180),
  ADD COLUMN telephone VARCHAR(40),
  ADD COLUMN established_on DATE,
  ADD COLUMN mission TEXT,
  ADD COLUMN objectives JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN responsibilities TEXT;

ALTER TABLE public.departments
  ADD CONSTRAINT departments_category_fk
  FOREIGN KEY (tenant_id, category_id)
  REFERENCES public.department_categories(tenant_id, id) ON DELETE RESTRICT;

ALTER TABLE public.departments
  ADD CONSTRAINT departments_objectives_array
  CHECK (jsonb_typeof(objectives) = 'array');

CREATE INDEX departments_category_idx
  ON public.departments (tenant_id, category_id, is_active);

CREATE TABLE public.department_positions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX department_positions_tenant_global_code
  ON public.department_positions (tenant_id, code)
  WHERE department_id IS NULL;
CREATE UNIQUE INDEX department_positions_tenant_department_code
  ON public.department_positions (tenant_id, department_id, code)
  WHERE department_id IS NOT NULL;

CREATE TABLE public.department_staff_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  position_id UUID NOT NULL,
  reports_to_assignment_id UUID,
  responsibilities TEXT,
  starts_on DATE NOT NULL DEFAULT CURRENT_DATE,
  ends_on DATE,
  is_acting BOOLEAN NOT NULL DEFAULT false,
  assigned_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, position_id)
    REFERENCES public.department_positions(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, reports_to_assignment_id)
    REFERENCES public.department_staff_assignments(tenant_id, id) ON DELETE RESTRICT,
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE UNIQUE INDEX department_staff_active_assignment
  ON public.department_staff_assignments (tenant_id, department_id, staff_id, position_id)
  WHERE ends_on IS NULL;
CREATE INDEX department_staff_department_history
  ON public.department_staff_assignments (tenant_id, department_id, starts_on DESC);

CREATE TABLE public.department_head_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  previous_head_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  new_head_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  effective_date DATE NOT NULL,
  reason TEXT NOT NULL,
  changed_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX department_head_history_lookup
  ON public.department_head_history (tenant_id, department_id, effective_date DESC);

INSERT INTO public.permissions (code, module_code, action, description, is_sensitive) VALUES
  ('departments.view', 'departments', 'view', 'View authorized department workspaces', false),
  ('departments.create', 'departments', 'create', 'Create institutional departments', true),
  ('departments.update', 'departments', 'update', 'Update authorized department profiles', true),
  ('departments.archive', 'departments', 'archive', 'Archive institutional departments', true),
  ('departments.assign_staff', 'departments', 'assign_staff', 'Assign staff to departmental positions', true),
  ('departments.assign_head', 'departments', 'assign_head', 'Appoint department heads and deputies', true),
  ('departments.manage_programmes', 'departments', 'manage_programmes', 'Coordinate assigned departmental programmes', false),
  ('departments.view_students', 'departments', 'view_students', 'View students in authorized departments', true),
  ('departments.manage_classes', 'departments', 'manage_classes', 'Manage authorized departmental class activities', true),
  ('departments.assign_trainers', 'departments', 'assign_trainers', 'Request or manage departmental trainer assignments', true),
  ('departments.view_attendance', 'departments', 'view_attendance', 'View authorized departmental attendance', true),
  ('departments.view_results', 'departments', 'view_results', 'View authorized departmental academic results', true),
  ('departments.review_results', 'departments', 'review_results', 'Review and recommend departmental results without publishing', true),
  ('departments.manage_workplans', 'departments', 'manage_workplans', 'Manage departmental work plans and tasks', false),
  ('departments.meetings.secretariat', 'departments', 'meetings_secretariat', 'Schedule departmental meetings and maintain minutes and action items', false),
  ('departments.manage_meetings', 'departments', 'manage_meetings', 'Manage departmental meetings and action items', false),
  ('departments.manage_documents', 'departments', 'manage_documents', 'Manage authorized departmental documents', true),
  ('departments.submit_budget', 'departments', 'submit_budget', 'Prepare and submit departmental budget requests', true),
  ('departments.view_budget', 'departments', 'view_budget', 'View authorized departmental budget data', true),
  ('departments.submit_requisitions', 'departments', 'submit_requisitions', 'Submit departmental procurement and stores requests', true),
  ('departments.approve_requisitions', 'departments', 'approve_requisitions', 'Approve departmental requests within delegated authority', true),
  ('departments.view_assets', 'departments', 'view_assets', 'View authorized departmental asset records', true),
  ('departments.request_asset_transfer', 'departments', 'request_asset_transfer', 'Request departmental asset transfers and maintenance', true),
  ('departments.manage_reports', 'departments', 'manage_reports', 'Generate authorized departmental reports', true)
ON CONFLICT (code) DO NOTHING;

CREATE OR REPLACE FUNCTION app_security.grant_hod_department_permissions()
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
    WHERE permission.code = ANY(ARRAY[
      'departments.view',
      'departments.assign_staff',
      'departments.manage_programmes',
      'departments.view_students',
      'departments.manage_classes',
      'departments.assign_trainers',
      'departments.view_attendance',
      'departments.view_results',
      'departments.review_results',
      'departments.manage_workplans',
      'departments.manage_meetings',
      'departments.manage_documents',
      'departments.submit_budget',
      'departments.view_budget',
      'departments.submit_requisitions',
      'departments.view_assets',
      'departments.request_asset_transfer',
      'departments.manage_reports'
    ])
    ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS tenant_roles_grant_hod_department_permissions ON public.tenant_roles;
CREATE TRIGGER tenant_roles_grant_hod_department_permissions
  AFTER INSERT ON public.tenant_roles
  FOR EACH ROW
  EXECUTE FUNCTION app_security.grant_hod_department_permissions();

INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN public.permissions permission
  ON permission.code = ANY(ARRAY[
    'departments.view',
    'departments.assign_staff',
    'departments.manage_programmes',
    'departments.view_students',
    'departments.manage_classes',
    'departments.assign_trainers',
    'departments.view_attendance',
    'departments.view_results',
    'departments.review_results',
    'departments.manage_workplans',
    'departments.manage_meetings',
    'departments.manage_documents',
    'departments.submit_budget',
    'departments.view_budget',
    'departments.submit_requisitions',
    'departments.view_assets',
    'departments.request_asset_transfer',
    'departments.manage_reports'
  ])
WHERE role.code = 'hod'
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

CREATE OR REPLACE FUNCTION app_security.is_hod_for_department(
  p_tenant_id UUID,
  p_department_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.departments department
    WHERE department.tenant_id = p_tenant_id
      AND department.id = p_department_id
      AND department.hod_user_id = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_hod_role_member(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships membership
    JOIN public.tenant_roles primary_role
      ON primary_role.tenant_id = membership.tenant_id
     AND primary_role.id = membership.role_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.user_id = auth.uid()
      AND membership.status = 'active'
      AND (
        primary_role.code = 'hod'
        OR EXISTS (
          SELECT 1
          FROM public.tenant_membership_roles additional_role
          JOIN public.tenant_roles role
            ON role.tenant_id = additional_role.tenant_id
           AND role.id = additional_role.role_id
          WHERE additional_role.tenant_id = membership.tenant_id
            AND additional_role.membership_id = membership.id
            AND role.code = 'hod'
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_department_scope(
  p_tenant_id UUID,
  p_department_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT app_security.is_hod_role_member(p_tenant_id)
    OR app_security.is_hod_for_department(p_tenant_id, p_department_id);
$$;

CREATE OR REPLACE FUNCTION app_security.has_student_department_scope(
  p_tenant_id UUID,
  p_student_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students student
    WHERE student.tenant_id = p_tenant_id
      AND student.id = p_student_id
      AND app_security.has_department_scope(p_tenant_id, student.department_id)
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_cohort_department_scope(
  p_tenant_id UUID,
  p_cohort_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.class_cohorts cohort
    JOIN public.programmes programme
      ON programme.tenant_id = cohort.tenant_id
     AND programme.id = cohort.programme_id
    WHERE cohort.tenant_id = p_tenant_id
      AND cohort.id = p_cohort_id
      AND app_security.has_department_scope(p_tenant_id, programme.department_id)
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_unit_department_scope(
  p_tenant_id UUID,
  p_unit_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.units unit
    WHERE unit.tenant_id = p_tenant_id
      AND unit.id = p_unit_id
      AND app_security.has_department_scope(p_tenant_id, unit.department_id)
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_curriculum_department_scope(
  p_tenant_id UUID,
  p_curriculum_version_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.curriculum_versions version
    JOIN public.programmes programme
      ON programme.tenant_id = version.tenant_id
     AND programme.id = version.programme_id
    WHERE version.tenant_id = p_tenant_id
      AND version.id = p_curriculum_version_id
      AND app_security.has_department_scope(p_tenant_id, programme.department_id)
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_admission_department_scope(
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
    JOIN public.programmes programme
      ON programme.tenant_id = application.tenant_id
     AND programme.id = COALESCE(application.admitted_programme_id, application.first_choice_programme_id)
    WHERE application.tenant_id = p_tenant_id
      AND application.id = p_application_id
      AND app_security.has_department_scope(p_tenant_id, programme.department_id)
  );
$$;

CREATE OR REPLACE FUNCTION app_security.has_department_access(
  p_tenant_id UUID,
  p_department_id UUID,
  p_permission_code TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT app_security.is_tenant_member(p_tenant_id)
    AND app_security.is_module_enabled(p_tenant_id, 'institutions')
    AND app_security.has_department_scope(p_tenant_id, p_department_id)
    AND (
      app_security.has_permission(p_tenant_id, 'institution.structure.manage')
      OR app_security.has_permission(p_tenant_id, p_permission_code)
    );
$$;

CREATE OR REPLACE FUNCTION app_security.record_department_head_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.hod_user_id IS DISTINCT FROM NEW.hod_user_id THEN
    INSERT INTO public.department_head_history (
      tenant_id, department_id, previous_head_user_id, new_head_user_id,
      effective_date, reason, changed_by
    ) VALUES (
      NEW.tenant_id, NEW.id, OLD.hod_user_id, NEW.hod_user_id,
      COALESCE(
        NULLIF(current_setting('app.department_head_effective_date', true), '')::DATE,
        CURRENT_DATE
      ),
      COALESCE(
        NULLIF(current_setting('app.department_head_change_reason', true), ''),
        'Department head assignment updated'
      ),
      auth.uid()
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS departments_record_head_history ON public.departments;
CREATE TRIGGER departments_record_head_history
  AFTER UPDATE OF hod_user_id ON public.departments
  FOR EACH ROW
  EXECUTE FUNCTION app_security.record_department_head_history();

CREATE OR REPLACE FUNCTION public.set_department_head(
  p_tenant_id UUID,
  p_department_id UUID,
  p_head_user_id UUID,
  p_effective_date DATE,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reason TEXT := trim(COALESCE(p_reason, ''));
  v_current_head UUID;
BEGIN
  IF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.assign_head') THEN
    RAISE EXCEPTION 'Department head assignment permission is required.';
  END IF;
  IF p_effective_date IS NULL OR length(v_reason) < 5 OR length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'Provide an effective date and a reason between 5 and 1,000 characters.';
  END IF;
  SELECT department.hod_user_id INTO v_current_head
  FROM public.departments department
  WHERE department.tenant_id = p_tenant_id AND department.id = p_department_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department not found in this institution.';
  END IF;
  IF v_current_head IS NOT DISTINCT FROM p_head_user_id THEN
    RAISE EXCEPTION 'The selected user is already the department head.';
  END IF;
  IF p_head_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles staff
    WHERE staff.tenant_id = p_tenant_id
      AND staff.user_id = p_head_user_id
      AND staff.status = 'active'
      AND (
        staff.department_id = p_department_id
        OR EXISTS (
          SELECT 1
          FROM public.department_staff_assignments assignment
          WHERE assignment.tenant_id = p_tenant_id
            AND assignment.department_id = p_department_id
            AND assignment.staff_id = staff.id
            AND assignment.ends_on IS NULL
        )
      )
  ) THEN
    RAISE EXCEPTION 'The department head must be an active staff member assigned to this department.';
  END IF;

  PERFORM set_config('app.department_head_change_reason', v_reason, true);
  PERFORM set_config('app.department_head_effective_date', p_effective_date::TEXT, true);
  UPDATE public.departments
  SET hod_user_id = p_head_user_id
  WHERE tenant_id = p_tenant_id AND id = p_department_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_department_staff(
  p_tenant_id UUID,
  p_department_id UUID,
  p_staff_id UUID,
  p_position_id UUID,
  p_reports_to_assignment_id UUID,
  p_responsibilities TEXT,
  p_starts_on DATE,
  p_is_acting BOOLEAN
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_assignment_id UUID;
BEGIN
  IF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.assign_staff') THEN
    RAISE EXCEPTION 'Department staff assignment permission is required.';
  END IF;
  IF p_starts_on IS NULL
     OR length(trim(COALESCE(p_responsibilities, ''))) > 2000
     OR NOT EXISTS (
       SELECT 1 FROM public.staff_profiles staff
       WHERE staff.tenant_id = p_tenant_id AND staff.id = p_staff_id AND staff.status = 'active'
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.department_positions position
       WHERE position.tenant_id = p_tenant_id
         AND position.id = p_position_id
         AND position.is_active
         AND (position.department_id IS NULL OR position.department_id = p_department_id)
     ) THEN
    RAISE EXCEPTION 'Choose an active staff member, valid position and start date.';
  END IF;
  IF p_reports_to_assignment_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.department_staff_assignments supervisor
    WHERE supervisor.tenant_id = p_tenant_id
      AND supervisor.id = p_reports_to_assignment_id
      AND supervisor.department_id = p_department_id
      AND supervisor.ends_on IS NULL
  ) THEN
    RAISE EXCEPTION 'The reporting assignment must be active in the same department.';
  END IF;

  INSERT INTO public.department_staff_assignments (
    tenant_id, department_id, staff_id, position_id, reports_to_assignment_id,
    responsibilities, starts_on, is_acting, assigned_by
  ) VALUES (
    p_tenant_id, p_department_id, p_staff_id, p_position_id, p_reports_to_assignment_id,
    NULLIF(trim(p_responsibilities), ''), p_starts_on, COALESCE(p_is_acting, false), auth.uid()
  )
  RETURNING id INTO v_assignment_id;
  RETURN v_assignment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.end_department_staff_assignment(
  p_tenant_id UUID,
  p_assignment_id UUID,
  p_ends_on DATE,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_assignment public.department_staff_assignments%ROWTYPE;
BEGIN
  SELECT * INTO v_assignment
  FROM public.department_staff_assignments assignment
  WHERE assignment.tenant_id = p_tenant_id AND assignment.id = p_assignment_id
  FOR UPDATE;
  IF NOT FOUND OR NOT app_security.has_department_access(
    p_tenant_id, v_assignment.department_id, 'departments.assign_staff'
  ) THEN
    RAISE EXCEPTION 'Department staff assignment access is required.';
  END IF;
  IF p_ends_on IS NULL OR p_ends_on < v_assignment.starts_on
     OR length(trim(COALESCE(p_reason, ''))) < 5
     OR length(trim(p_reason)) > 1000 THEN
    RAISE EXCEPTION 'Provide a valid end date and reason between 5 and 1,000 characters.';
  END IF;
  UPDATE public.department_staff_assignments
  SET ends_on = p_ends_on
  WHERE tenant_id = p_tenant_id AND id = p_assignment_id AND ends_on IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The assignment has already ended.';
  END IF;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'department.staff.assignment.ended', 'departments',
    'department_staff_assignment', p_assignment_id,
    jsonb_build_object('ends_on', p_ends_on), trim(p_reason)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_department_workspaces(p_tenant_id UUID)
RETURNS TABLE (
  department_id UUID,
  tenant_id UUID,
  code VARCHAR,
  name VARCHAR,
  description TEXT,
  logo_url TEXT,
  location TEXT,
  official_email VARCHAR,
  telephone VARCHAR,
  established_on DATE,
  mission TEXT,
  objectives JSONB,
  responsibilities TEXT,
  is_active BOOLEAN,
  category_id UUID,
  category_name VARCHAR,
  campus_id UUID,
  campus_name VARCHAR,
  hod_user_id UUID,
  total_students BIGINT,
  active_students BIGINT,
  new_students_30_days BIGINT,
  total_programmes BIGINT,
  active_classes BIGINT,
  staff_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions') THEN
    RAISE EXCEPTION 'Active institution membership is required.';
  END IF;

  RETURN QUERY
  SELECT department.id,
         department.tenant_id,
         department.code,
         department.name,
         department.description,
         department.logo_url,
         department.location,
         department.official_email,
         department.telephone,
         department.established_on,
         department.mission,
         department.objectives,
         department.responsibilities,
         department.is_active,
         department.category_id,
         category.name,
         department.campus_id,
         campus.name,
         department.hod_user_id,
         (SELECT count(*) FROM public.students student
          WHERE student.tenant_id = department.tenant_id
            AND student.department_id = department.id),
         (SELECT count(*) FROM public.students student
          WHERE student.tenant_id = department.tenant_id
            AND student.department_id = department.id
            AND student.status = 'active'),
         (SELECT count(*) FROM public.students student
          WHERE student.tenant_id = department.tenant_id
            AND student.department_id = department.id
            AND student.admission_date >= CURRENT_DATE - 30),
         (SELECT count(*) FROM public.programmes programme
          WHERE programme.tenant_id = department.tenant_id
            AND programme.department_id = department.id
            AND programme.is_active),
         (SELECT count(*) FROM public.class_cohorts cohort
          JOIN public.programmes programme
            ON programme.tenant_id = cohort.tenant_id AND programme.id = cohort.programme_id
          WHERE cohort.tenant_id = department.tenant_id
            AND programme.department_id = department.id
            AND cohort.is_active),
         (SELECT count(DISTINCT staff.id)
          FROM public.staff_profiles staff
          LEFT JOIN public.department_staff_assignments assignment
            ON assignment.tenant_id = staff.tenant_id
           AND assignment.staff_id = staff.id
           AND assignment.department_id = department.id
           AND assignment.ends_on IS NULL
          WHERE staff.tenant_id = department.tenant_id
            AND staff.status = 'active'
            AND (staff.department_id = department.id OR assignment.id IS NOT NULL))
  FROM public.departments department
  LEFT JOIN public.department_categories category
    ON category.tenant_id = department.tenant_id AND category.id = department.category_id
  LEFT JOIN public.campuses campus
    ON campus.tenant_id = department.tenant_id AND campus.id = department.campus_id
  WHERE department.tenant_id = p_tenant_id
    AND (
      app_security.has_department_access(p_tenant_id, department.id, 'departments.view')
      OR app_security.is_hod_for_department(p_tenant_id, department.id)
    )
  ORDER BY department.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_department(
  p_tenant_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_description TEXT,
  p_campus_id UUID,
  p_category_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_department_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR app_security.is_hod_role_member(p_tenant_id)
     OR NOT (
       app_security.has_permission(p_tenant_id, 'departments.create')
       OR app_security.has_permission(p_tenant_id, 'institution.structure.manage')
     ) THEN
    RAISE EXCEPTION 'Department creation permission is required.';
  END IF;
  IF length(trim(COALESCE(p_code, ''))) NOT BETWEEN 2 AND 24
     OR length(trim(COALESCE(p_name, ''))) NOT BETWEEN 2 AND 150
     OR length(trim(COALESCE(p_description, ''))) > 2000 THEN
    RAISE EXCEPTION 'Enter a valid department code, name and description.';
  END IF;
  IF p_campus_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.campuses campus
    WHERE campus.tenant_id = p_tenant_id AND campus.id = p_campus_id AND campus.is_active
  ) THEN
    RAISE EXCEPTION 'Select an active campus in this institution.';
  END IF;
  IF p_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.department_categories category
    WHERE category.tenant_id = p_tenant_id AND category.id = p_category_id AND category.is_active
  ) THEN
    RAISE EXCEPTION 'Select an active department category in this institution.';
  END IF;

  INSERT INTO public.departments (tenant_id, code, name, description, campus_id, category_id)
  VALUES (
    p_tenant_id, upper(trim(p_code)), trim(p_name), NULLIF(trim(p_description), ''),
    p_campus_id, p_category_id
  )
  RETURNING id INTO v_department_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'department.created', 'departments',
    'department', v_department_id,
    jsonb_build_object('code', upper(trim(p_code)), 'name', trim(p_name))
  );
  RETURN v_department_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_department_profile(
  p_tenant_id UUID,
  p_department_id UUID,
  p_name TEXT,
  p_description TEXT,
  p_category_id UUID,
  p_campus_id UUID,
  p_location TEXT,
  p_official_email TEXT,
  p_telephone TEXT,
  p_established_on DATE,
  p_logo_url TEXT,
  p_mission TEXT,
  p_objectives JSONB,
  p_responsibilities TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.update') THEN
    RAISE EXCEPTION 'Department profile update permission is required.';
  END IF;
  IF length(trim(COALESCE(p_name, ''))) NOT BETWEEN 2 AND 150
     OR length(trim(COALESCE(p_description, ''))) > 2000
     OR length(trim(COALESCE(p_location, ''))) > 300
     OR length(trim(COALESCE(p_official_email, ''))) > 180
     OR length(trim(COALESCE(p_telephone, ''))) > 40
     OR length(trim(COALESCE(p_logo_url, ''))) > 2000
     OR length(trim(COALESCE(p_mission, ''))) > 2000
     OR length(trim(COALESCE(p_responsibilities, ''))) > 4000
     OR p_objectives IS NULL
     OR jsonb_typeof(p_objectives) <> 'array' THEN
    RAISE EXCEPTION 'One or more department profile fields are invalid.';
  END IF;
  IF p_category_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.department_categories category
    WHERE category.tenant_id = p_tenant_id AND category.id = p_category_id AND category.is_active
  ) THEN
    RAISE EXCEPTION 'Select an active department category in this institution.';
  END IF;
  IF p_campus_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.campuses campus
    WHERE campus.tenant_id = p_tenant_id AND campus.id = p_campus_id AND campus.is_active
  ) THEN
    RAISE EXCEPTION 'Select an active campus in this institution.';
  END IF;

  UPDATE public.departments
  SET name = trim(p_name),
      description = NULLIF(trim(p_description), ''),
      category_id = p_category_id,
      campus_id = p_campus_id,
      location = NULLIF(trim(p_location), ''),
      official_email = NULLIF(trim(p_official_email), ''),
      telephone = NULLIF(trim(p_telephone), ''),
      established_on = p_established_on,
      logo_url = NULLIF(trim(p_logo_url), ''),
      mission = NULLIF(trim(p_mission), ''),
      objectives = p_objectives,
      responsibilities = NULLIF(trim(p_responsibilities), '')
  WHERE tenant_id = p_tenant_id AND id = p_department_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Department not found in this institution.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_department_category(
  p_tenant_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_description TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_category_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'departments.create')
       OR app_security.has_permission(p_tenant_id, 'departments.update')
       OR app_security.has_permission(p_tenant_id, 'institution.structure.manage')
     ) THEN
    RAISE EXCEPTION 'Department category management permission is required.';
  END IF;
  IF length(trim(COALESCE(p_code, ''))) NOT BETWEEN 2 AND 40
     OR length(trim(COALESCE(p_name, ''))) NOT BETWEEN 2 AND 120
     OR length(trim(COALESCE(p_description, ''))) > 1000 THEN
    RAISE EXCEPTION 'Enter a valid category code, name and description.';
  END IF;
  INSERT INTO public.department_categories (tenant_id, code, name, description, created_by)
  VALUES (p_tenant_id, upper(trim(p_code)), trim(p_name), NULLIF(trim(p_description), ''), auth.uid())
  RETURNING id INTO v_category_id;
  RETURN v_category_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_department_position(
  p_tenant_id UUID,
  p_department_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_description TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_position_id UUID;
BEGIN
  IF p_department_id IS NULL THEN
    IF NOT app_security.has_permission(p_tenant_id, 'institution.structure.manage') THEN
      RAISE EXCEPTION 'Institution structure management permission is required for shared positions.';
    END IF;
  ELSIF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.assign_staff') THEN
    RAISE EXCEPTION 'Department staff assignment permission is required.';
  END IF;
  IF length(trim(COALESCE(p_code, ''))) NOT BETWEEN 2 AND 40
     OR length(trim(COALESCE(p_name, ''))) NOT BETWEEN 2 AND 120
     OR length(trim(COALESCE(p_description, ''))) > 1000 THEN
    RAISE EXCEPTION 'Enter a valid position code, name and description.';
  END IF;
  INSERT INTO public.department_positions (
    tenant_id, department_id, code, name, description, created_by
  ) VALUES (
    p_tenant_id, p_department_id, upper(trim(p_code)), trim(p_name),
    NULLIF(trim(p_description), ''), auth.uid()
  )
  RETURNING id INTO v_position_id;
  RETURN v_position_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_department_staff_options(
  p_tenant_id UUID,
  p_department_id UUID
)
RETURNS TABLE (
  staff_id UUID,
  user_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  job_title VARCHAR,
  email VARCHAR,
  department_id UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.view')
     AND NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.assign_staff') THEN
    RAISE EXCEPTION 'Department staff directory access is required.';
  END IF;

  RETURN QUERY
  SELECT staff.id, staff.user_id, staff.staff_number, staff.first_name,
         staff.last_name, staff.job_title, staff.email, staff.department_id
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
    AND staff.status = 'active'
    AND (
      staff.department_id = p_department_id
      OR EXISTS (
        SELECT 1
        FROM public.department_staff_assignments assignment
        WHERE assignment.tenant_id = p_tenant_id
          AND assignment.department_id = p_department_id
          AND assignment.staff_id = staff.id
          AND assignment.ends_on IS NULL
      )
      OR (
        (
          app_security.has_permission(p_tenant_id, 'hr.staff.read')
          OR app_security.has_permission(p_tenant_id, 'institution.structure.manage')
        )
        AND app_security.has_department_scope(p_tenant_id, staff.department_id)
      )
    )
  ORDER BY staff.first_name, staff.last_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_department_staff_assignments(
  p_tenant_id UUID,
  p_department_id UUID
)
RETURNS TABLE (
  assignment_id UUID,
  staff_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  job_title VARCHAR,
  email VARCHAR,
  position_id UUID,
  position_name VARCHAR,
  reports_to_assignment_id UUID,
  responsibilities TEXT,
  starts_on DATE,
  ends_on DATE,
  is_acting BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.view') THEN
    RAISE EXCEPTION 'Department workspace access is required.';
  END IF;

  RETURN QUERY
  SELECT assignment.id, staff.id, staff.staff_number, staff.first_name,
         staff.last_name, staff.job_title, staff.email, position.id,
         position.name, assignment.reports_to_assignment_id,
         assignment.responsibilities, assignment.starts_on, assignment.ends_on,
         assignment.is_acting
  FROM public.department_staff_assignments assignment
  JOIN public.staff_profiles staff
    ON staff.tenant_id = assignment.tenant_id AND staff.id = assignment.staff_id
  JOIN public.department_positions position
    ON position.tenant_id = assignment.tenant_id AND position.id = assignment.position_id
  WHERE assignment.tenant_id = p_tenant_id
    AND assignment.department_id = p_department_id
  ORDER BY assignment.ends_on NULLS FIRST, assignment.starts_on DESC, staff.last_name;
END;
$$;

ALTER TABLE public.department_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.department_head_history ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.department_categories, public.department_positions,
  public.department_staff_assignments, public.department_head_history TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.department_categories, public.department_positions,
  public.department_staff_assignments, public.department_head_history FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS department_categories_read ON public.department_categories;
CREATE POLICY department_categories_read
  ON public.department_categories FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'institutions')
  );

DROP POLICY IF EXISTS department_categories_manage ON public.department_categories;
CREATE POLICY department_categories_manage
  ON public.department_categories FOR ALL
  USING (
    app_security.has_permission(tenant_id, 'departments.create')
    OR app_security.has_permission(tenant_id, 'departments.update')
    OR app_security.has_permission(tenant_id, 'institution.structure.manage')
  )
  WITH CHECK (
    app_security.has_permission(tenant_id, 'departments.create')
    OR app_security.has_permission(tenant_id, 'departments.update')
    OR app_security.has_permission(tenant_id, 'institution.structure.manage')
  );

DROP POLICY IF EXISTS department_positions_read ON public.department_positions;
CREATE POLICY department_positions_read
  ON public.department_positions FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'institutions')
    AND (
      department_id IS NULL
      OR app_security.has_department_access(tenant_id, department_id, 'departments.view')
    )
  );

DROP POLICY IF EXISTS department_positions_manage ON public.department_positions;
CREATE POLICY department_positions_manage
  ON public.department_positions FOR ALL
  USING (
    department_id IS NOT NULL
    AND app_security.has_department_access(tenant_id, department_id, 'departments.assign_staff')
    OR department_id IS NULL
      AND app_security.has_permission(tenant_id, 'institution.structure.manage')
  )
  WITH CHECK (
    department_id IS NOT NULL
    AND app_security.has_department_access(tenant_id, department_id, 'departments.assign_staff')
    OR department_id IS NULL
      AND app_security.has_permission(tenant_id, 'institution.structure.manage')
  );

DROP POLICY IF EXISTS department_staff_assignments_read ON public.department_staff_assignments;
CREATE POLICY department_staff_assignments_read
  ON public.department_staff_assignments FOR SELECT
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.view'));

DROP POLICY IF EXISTS department_staff_assignments_manage ON public.department_staff_assignments;
CREATE POLICY department_staff_assignments_manage
  ON public.department_staff_assignments FOR ALL
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.assign_staff'))
  WITH CHECK (app_security.has_department_access(tenant_id, department_id, 'departments.assign_staff'));

DROP POLICY IF EXISTS department_head_history_read ON public.department_head_history;
CREATE POLICY department_head_history_read
  ON public.department_head_history FOR SELECT
  USING (app_security.has_department_access(tenant_id, department_id, 'departments.view'));

REVOKE ALL ON FUNCTION app_security.is_hod_for_department(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.has_department_access(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.grant_hod_department_permissions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.record_department_head_history() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_department_head(UUID, UUID, UUID, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.assign_department_staff(UUID, UUID, UUID, UUID, UUID, TEXT, DATE, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.end_department_staff_assignment(UUID, UUID, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_department_workspaces(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_department(UUID, TEXT, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_department_profile(UUID, UUID, TEXT, TEXT, UUID, UUID, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_department_category(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_department_position(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_department_staff_options(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_department_staff_assignments(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_security.is_hod_for_department(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_department_access(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.set_department_head(UUID, UUID, UUID, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_department_staff(UUID, UUID, UUID, UUID, UUID, TEXT, DATE, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.end_department_staff_assignment(UUID, UUID, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_department_workspaces(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_department(UUID, TEXT, TEXT, TEXT, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_department_profile(UUID, UUID, TEXT, TEXT, UUID, UUID, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, JSONB, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_department_category(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_department_position(UUID, UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_department_staff_options(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_department_staff_assignments(UUID, UUID) TO authenticated;

DROP POLICY IF EXISTS students_read_strict ON public.students;
CREATE POLICY students_read_strict
  ON public.students FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, id)
    OR app_security.is_linked_guardian(tenant_id, id)
    OR app_security.has_support_grant(tenant_id)
    OR (
      app_security.is_module_enabled(tenant_id, 'students')
      AND app_security.has_permission(tenant_id, 'students.read')
      AND app_security.has_department_scope(tenant_id, department_id)
    )
  );

DROP POLICY IF EXISTS students_write_staff ON public.students;
CREATE POLICY students_write_staff
  ON public.students FOR ALL
  USING (
    app_security.is_module_enabled(tenant_id, 'students')
    AND app_security.has_permission(tenant_id, 'students.manage')
    AND app_security.has_department_scope(tenant_id, department_id)
  )
  WITH CHECK (
    app_security.is_module_enabled(tenant_id, 'students')
    AND app_security.has_permission(tenant_id, 'students.manage')
    AND app_security.has_department_scope(tenant_id, department_id)
  );

DROP POLICY IF EXISTS student_class_memberships_manage ON public.student_class_memberships;
CREATE POLICY student_class_memberships_manage
  ON public.student_class_memberships FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.cohorts.manage')
    AND app_security.has_student_department_scope(tenant_id, student_id)
    AND app_security.has_cohort_department_scope(tenant_id, cohort_id)
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.cohorts.manage')
    AND app_security.has_student_department_scope(tenant_id, student_id)
    AND app_security.has_cohort_department_scope(tenant_id, cohort_id)
  );

DROP POLICY IF EXISTS admissions_read_scoped ON public.admission_applications;
DROP POLICY IF EXISTS admissions_read_staff_scoped ON public.admission_applications;
CREATE POLICY admissions_read_staff_scoped
  ON public.admission_applications FOR SELECT
  USING (
    applicant_user_id = auth.uid()
    OR app_security.has_support_grant(tenant_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'admissions')
      AND app_security.has_permission(tenant_id, 'admissions.read')
      AND app_security.has_admission_department_scope(tenant_id, id)
    )
  );

DROP POLICY IF EXISTS admissions_update_staff ON public.admission_applications;
CREATE POLICY admissions_update_staff
  ON public.admission_applications FOR UPDATE
  USING (
    app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
    AND app_security.has_admission_department_scope(tenant_id, id)
  )
  WITH CHECK (
    app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
    AND app_security.has_admission_department_scope(tenant_id, id)
  );

DROP POLICY IF EXISTS tenant_units_read ON public.units;
CREATE POLICY tenant_units_read
  ON public.units FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_department_scope(tenant_id, department_id)
  );

DROP POLICY IF EXISTS tenant_units_write ON public.units;
CREATE POLICY tenant_units_write
  ON public.units FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
    AND app_security.has_department_scope(tenant_id, department_id)
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
    AND app_security.has_department_scope(tenant_id, department_id)
  );

DROP POLICY IF EXISTS tenant_cohorts_read ON public.class_cohorts;
CREATE POLICY tenant_cohorts_read
  ON public.class_cohorts FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.has_cohort_department_scope(tenant_id, id)
  );

DROP POLICY IF EXISTS tenant_cohorts_write ON public.class_cohorts;
CREATE POLICY tenant_cohorts_write
  ON public.class_cohorts FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.cohorts.manage')
    AND app_security.has_cohort_department_scope(tenant_id, id)
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.cohorts.manage')
    AND EXISTS (
      SELECT 1
      FROM public.programmes programme
      WHERE programme.tenant_id = class_cohorts.tenant_id
        AND programme.id = class_cohorts.programme_id
        AND app_security.has_department_scope(tenant_id, programme.department_id)
    )
  );

DROP POLICY IF EXISTS student_term_registrations_read ON public.student_term_registrations;
CREATE POLICY student_term_registrations_read
  ON public.student_term_registrations FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'academics')
      AND (
        app_security.has_permission(tenant_id, 'students.read')
        OR app_security.has_permission(tenant_id, 'academics.curriculum.manage')
      )
      AND app_security.has_student_department_scope(tenant_id, student_id)
      AND (cohort_id IS NULL OR app_security.has_cohort_department_scope(tenant_id, cohort_id))
    )
  );

DROP POLICY IF EXISTS student_unit_registrations_read ON public.student_unit_registrations;
CREATE POLICY student_unit_registrations_read
  ON public.student_unit_registrations FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'academics')
      AND (
        app_security.has_permission(tenant_id, 'students.read')
        OR app_security.has_permission(tenant_id, 'academics.curriculum.manage')
      )
      AND app_security.has_student_department_scope(tenant_id, student_id)
      AND app_security.has_unit_department_scope(tenant_id, unit_id)
    )
  );

DROP POLICY IF EXISTS student_unit_registration_events_read ON public.student_unit_registration_events;
CREATE POLICY student_unit_registration_events_read
  ON public.student_unit_registration_events FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'academics')
      AND (
        app_security.has_permission(tenant_id, 'students.read')
        OR app_security.has_permission(tenant_id, 'academics.curriculum.manage')
      )
      AND app_security.has_student_department_scope(tenant_id, student_id)
      AND app_security.has_unit_department_scope(tenant_id, unit_id)
    )
  );

DROP POLICY IF EXISTS student_class_memberships_read ON public.student_class_memberships;
CREATE POLICY student_class_memberships_read
  ON public.student_class_memberships FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'academics')
      AND (
        app_security.has_permission(tenant_id, 'academics.cohorts.manage')
        OR app_security.has_permission(tenant_id, 'students.read')
      )
      AND app_security.has_student_department_scope(tenant_id, student_id)
      AND app_security.has_cohort_department_scope(tenant_id, cohort_id)
  )
  );

DROP POLICY IF EXISTS student_status_history_read ON public.student_status_history;
CREATE POLICY student_status_history_read
  ON public.student_status_history FOR SELECT
  USING (
    app_security.is_student_self(tenant_id, student_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'students')
      AND app_security.has_permission(tenant_id, 'students.read')
      AND app_security.has_student_department_scope(tenant_id, student_id)
    )
  );

DROP POLICY IF EXISTS student_academic_progression_read ON public.student_academic_progression_records;
CREATE POLICY student_academic_progression_read
  ON public.student_academic_progression_records FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND (
      app_security.has_permission(tenant_id, 'academics.cohorts.manage')
      OR app_security.has_permission(tenant_id, 'students.read')
    )
    AND app_security.has_student_department_scope(tenant_id, student_id)
    AND (from_cohort_id IS NULL OR app_security.has_cohort_department_scope(tenant_id, from_cohort_id))
    AND (to_cohort_id IS NULL OR app_security.has_cohort_department_scope(tenant_id, to_cohort_id))
  );

DROP POLICY IF EXISTS curriculum_units_read ON public.curriculum_units;
CREATE POLICY curriculum_units_read
  ON public.curriculum_units FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_curriculum_department_scope(tenant_id, curriculum_version_id)
  );

DROP POLICY IF EXISTS curriculum_units_manage ON public.curriculum_units;
CREATE POLICY curriculum_units_manage
  ON public.curriculum_units FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
    AND app_security.has_curriculum_department_scope(tenant_id, curriculum_version_id)
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
    AND app_security.has_curriculum_department_scope(tenant_id, curriculum_version_id)
  );

DROP POLICY IF EXISTS unit_prerequisites_read ON public.unit_prerequisites;
CREATE POLICY unit_prerequisites_read
  ON public.unit_prerequisites FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_unit_department_scope(tenant_id, unit_id)
    AND app_security.has_unit_department_scope(tenant_id, prerequisite_unit_id)
  );

DROP POLICY IF EXISTS unit_prerequisites_manage ON public.unit_prerequisites;
CREATE POLICY unit_prerequisites_manage
  ON public.unit_prerequisites FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
    AND app_security.has_unit_department_scope(tenant_id, unit_id)
    AND app_security.has_unit_department_scope(tenant_id, prerequisite_unit_id)
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
    AND app_security.has_unit_department_scope(tenant_id, unit_id)
    AND app_security.has_unit_department_scope(tenant_id, prerequisite_unit_id)
  );

DROP POLICY IF EXISTS cbet_learner_read ON public.cbet_learner_assessments;
CREATE POLICY cbet_learner_read
  ON public.cbet_learner_assessments FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'cbet')
    AND (
      app_security.is_student_self(tenant_id, student_id)
      OR app_security.is_linked_guardian(tenant_id, student_id)
      OR app_security.has_support_grant(tenant_id)
      OR (
        (
          app_security.has_permission(tenant_id, 'cbet.assess')
          OR app_security.has_permission(tenant_id, 'cbet.moderate')
        )
        AND app_security.has_student_department_scope(tenant_id, student_id)
      )
    )
  );

DROP POLICY IF EXISTS cbet_learner_write_trainer ON public.cbet_learner_assessments;
CREATE POLICY cbet_learner_write_trainer
  ON public.cbet_learner_assessments FOR ALL
  USING (
    app_security.is_module_enabled(tenant_id, 'cbet')
    AND app_security.has_permission(tenant_id, 'cbet.assess')
    AND app_security.has_student_department_scope(tenant_id, student_id)
  )
  WITH CHECK (
    app_security.is_module_enabled(tenant_id, 'cbet')
    AND app_security.has_permission(tenant_id, 'cbet.assess')
    AND app_security.has_student_department_scope(tenant_id, student_id)
  );

DROP POLICY IF EXISTS exam_results_read_strict ON public.exam_results;
CREATE POLICY exam_results_read_strict
  ON public.exam_results FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      (app_security.is_student_self(tenant_id, student_id) AND status = 'published')
      OR (app_security.is_linked_guardian(tenant_id, student_id) AND status = 'published')
      OR (
        app_security.is_assigned_trainer_for_unit(tenant_id, unit_id)
        AND app_security.has_student_department_scope(tenant_id, student_id)
        AND app_security.has_unit_department_scope(tenant_id, unit_id)
      )
      OR (
        app_security.has_permission(tenant_id, 'exams.results.read')
        AND app_security.has_student_department_scope(tenant_id, student_id)
        AND app_security.has_unit_department_scope(tenant_id, unit_id)
      )
      OR app_security.has_support_grant(tenant_id)
    )
  );

DROP POLICY IF EXISTS exam_results_write_authorized ON public.exam_results;
CREATE POLICY exam_results_write_authorized
  ON public.exam_results FOR ALL
  USING (
    app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      app_security.has_permission(tenant_id, 'exams.marks.enter')
      OR app_security.has_permission(tenant_id, 'exams.results.approve')
    )
    AND app_security.has_student_department_scope(tenant_id, student_id)
    AND app_security.has_unit_department_scope(tenant_id, unit_id)
  )
  WITH CHECK (
    app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      app_security.has_permission(tenant_id, 'exams.marks.enter')
      OR app_security.has_permission(tenant_id, 'exams.results.approve')
    )
    AND app_security.has_student_department_scope(tenant_id, student_id)
    AND app_security.has_unit_department_scope(tenant_id, unit_id)
  );

DROP POLICY IF EXISTS attendance_sessions_read_scoped ON public.attendance_sessions;
CREATE POLICY attendance_sessions_read_scoped
  ON public.attendance_sessions FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'attendance')
    AND (
      (
        app_security.is_tenant_member(tenant_id)
        AND app_security.has_permission(tenant_id, 'timetable.manage')
        AND app_security.has_cohort_department_scope(tenant_id, cohort_id)
      )
      OR (
        app_security.is_tenant_member(tenant_id)
        AND trainer_user_id = auth.uid()
        AND app_security.has_cohort_department_scope(tenant_id, cohort_id)
      )
    )
  );

DROP POLICY IF EXISTS attendance_records_read_scoped ON public.attendance_records;
CREATE POLICY attendance_records_read_scoped
  ON public.attendance_records FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'attendance')
    AND (
      app_security.is_student_self(tenant_id, student_id)
      OR (
        app_security.is_tenant_member(tenant_id)
        AND app_security.has_student_department_scope(tenant_id, student_id)
        AND EXISTS (
          SELECT 1
          FROM public.attendance_sessions session
          WHERE session.tenant_id = attendance_records.tenant_id
            AND session.id = attendance_records.attendance_session_id
            AND (
              (
                session.trainer_user_id = auth.uid()
                AND app_security.has_cohort_department_scope(session.tenant_id, session.cohort_id)
              )
              OR (
                app_security.has_permission(session.tenant_id, 'timetable.manage')
                AND app_security.has_cohort_department_scope(session.tenant_id, session.cohort_id)
              )
            )
        )
      )
    )
  );

DROP POLICY IF EXISTS trainer_unit_allocations_read ON public.trainer_unit_allocations;
CREATE POLICY trainer_unit_allocations_read
  ON public.trainer_unit_allocations FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'timetable')
    AND (
      (
        trainer_user_id = auth.uid()
        AND app_security.has_cohort_department_scope(tenant_id, cohort_id)
      )
      OR (
        app_security.has_permission(tenant_id, 'timetable.manage')
        AND app_security.has_cohort_department_scope(tenant_id, cohort_id)
      )
    )
  );

DROP POLICY IF EXISTS timetable_slots_read ON public.timetable_slots;
CREATE POLICY timetable_slots_read
  ON public.timetable_slots FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'timetable')
    AND (
      (
        app_security.is_tenant_member(tenant_id)
        AND app_security.has_permission(tenant_id, 'timetable.manage')
        AND app_security.has_cohort_department_scope(tenant_id, cohort_id)
      )
      OR EXISTS (
        SELECT 1
        FROM public.trainer_unit_allocations allocation
        WHERE allocation.tenant_id = timetable_slots.tenant_id
          AND allocation.academic_term_id = timetable_slots.academic_term_id
          AND allocation.cohort_id = timetable_slots.cohort_id
          AND allocation.unit_id = timetable_slots.unit_id
          AND allocation.staff_id = timetable_slots.trainer_staff_id
          AND allocation.trainer_user_id = auth.uid()
          AND app_security.has_cohort_department_scope(tenant_id, timetable_slots.cohort_id)
      )
      OR (
        timetable_slots.is_published
        AND EXISTS (
          SELECT 1
          FROM public.students student
          WHERE student.tenant_id = timetable_slots.tenant_id
            AND student.cohort_id = timetable_slots.cohort_id
            AND app_security.is_student_self(student.tenant_id, student.id)
        )
      )
    )
  );

DROP POLICY IF EXISTS trainer_unit_allocation_events_read ON public.trainer_unit_allocation_events;
CREATE POLICY trainer_unit_allocation_events_read
  ON public.trainer_unit_allocation_events FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'timetable')
    AND app_security.has_permission(tenant_id, 'timetable.manage')
    AND EXISTS (
      SELECT 1 FROM public.trainer_unit_allocations allocation
      WHERE allocation.tenant_id = trainer_unit_allocation_events.tenant_id
        AND allocation.id = trainer_unit_allocation_events.allocation_id
        AND app_security.has_cohort_department_scope(allocation.tenant_id, allocation.cohort_id)
    )
  );

DROP POLICY IF EXISTS timetable_slot_events_read ON public.timetable_slot_events;
CREATE POLICY timetable_slot_events_read
  ON public.timetable_slot_events FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'timetable')
    AND app_security.has_permission(tenant_id, 'timetable.manage')
    AND EXISTS (
      SELECT 1 FROM public.timetable_slots slot
      WHERE slot.tenant_id = timetable_slot_events.tenant_id
        AND slot.id = timetable_slot_events.timetable_slot_id
        AND app_security.has_cohort_department_scope(slot.tenant_id, slot.cohort_id)
    )
  );

DROP POLICY IF EXISTS attendance_record_events_read_scoped ON public.attendance_record_events;
CREATE POLICY attendance_record_events_read_scoped
  ON public.attendance_record_events FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'attendance')
    AND app_security.has_permission(tenant_id, 'timetable.manage')
    AND EXISTS (
      SELECT 1 FROM public.attendance_records record
      WHERE record.tenant_id = attendance_record_events.tenant_id
        AND record.id = attendance_record_events.attendance_record_id
        AND app_security.has_student_department_scope(record.tenant_id, record.student_id)
      AND EXISTS (
        SELECT 1
        FROM public.attendance_sessions session
        WHERE session.tenant_id = record.tenant_id
          AND session.id = record.attendance_session_id
          AND app_security.has_cohort_department_scope(session.tenant_id, session.cohort_id)
      )
    )
  );

DROP POLICY IF EXISTS admission_application_events_staff_read ON public.admission_application_events;
CREATE POLICY admission_application_events_staff_read
  ON public.admission_application_events FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.read')
    AND app_security.has_admission_department_scope(tenant_id, application_id)
  );

DROP POLICY IF EXISTS admission_application_events_staff_insert ON public.admission_application_events;
CREATE POLICY admission_application_events_staff_insert
  ON public.admission_application_events FOR INSERT
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
    AND actor_user_id = auth.uid()
    AND app_security.has_admission_department_scope(tenant_id, application_id)
  );

DROP POLICY IF EXISTS application_documents_read ON public.application_documents;
CREATE POLICY application_documents_read
  ON public.application_documents FOR SELECT
  USING (
    app_security.is_admission_applicant(tenant_id, application_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'admissions')
      AND app_security.has_permission(tenant_id, 'admissions.read')
      AND app_security.has_admission_department_scope(tenant_id, application_id)
    )
  );

DROP POLICY IF EXISTS application_documents_insert ON public.application_documents;
CREATE POLICY application_documents_insert
  ON public.application_documents FOR INSERT
  WITH CHECK (
    uploaded_by = auth.uid()
    AND (
      app_security.is_admission_applicant(tenant_id, application_id)
      OR (
        app_security.is_tenant_member(tenant_id)
        AND app_security.is_module_enabled(tenant_id, 'admissions')
        AND app_security.has_permission(tenant_id, 'admissions.create')
        AND app_security.has_admission_department_scope(tenant_id, application_id)
      )
    )
  );

DROP POLICY IF EXISTS application_documents_review ON public.application_documents;
CREATE POLICY application_documents_review
  ON public.application_documents FOR UPDATE
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
    AND app_security.has_admission_department_scope(tenant_id, application_id)
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
    AND app_security.has_admission_department_scope(tenant_id, application_id)
  );

DROP POLICY IF EXISTS admission_document_storage_read ON storage.objects;
CREATE POLICY admission_document_storage_read
  ON storage.objects FOR SELECT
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
        AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        AND app_security.has_permission(((storage.foldername(name))[1])::UUID, 'admissions.read')
        AND app_security.has_admission_department_scope(
          ((storage.foldername(name))[1])::UUID,
          ((storage.foldername(name))[2])::UUID
        )
      )
    )
  );

DROP POLICY IF EXISTS admission_document_storage_insert ON storage.objects;
CREATE POLICY admission_document_storage_insert
  ON storage.objects FOR INSERT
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
        AND app_security.has_admission_department_scope(
          ((storage.foldername(name))[1])::UUID,
          ((storage.foldername(name))[2])::UUID
        )
      )
    )
  );

DROP POLICY IF EXISTS admission_document_storage_delete ON storage.objects;
CREATE POLICY admission_document_storage_delete
  ON storage.objects FOR DELETE
  USING (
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
        AND app_security.has_permission(((storage.foldername(name))[1])::UUID, 'admissions.review')
        AND app_security.has_admission_department_scope(
          ((storage.foldername(name))[1])::UUID,
          ((storage.foldername(name))[2])::UUID
        )
      )
    )
  );

DROP POLICY IF EXISTS exam_timetables_read_staff ON public.exam_timetables;
CREATE POLICY exam_timetables_read_staff
  ON public.exam_timetables FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      app_security.has_permission(tenant_id, 'exams.results.read')
      OR app_security.has_permission(tenant_id, 'academics.configure')
    )
    AND app_security.has_unit_department_scope(tenant_id, unit_id)
  );

DROP POLICY IF EXISTS exam_registrations_read_scoped ON public.exam_registrations;
CREATE POLICY exam_registrations_read_scoped
  ON public.exam_registrations FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'examinations')
    AND (
      app_security.is_student_self(tenant_id, student_id)
      OR (
        app_security.is_tenant_member(tenant_id)
        AND (
          app_security.has_permission(tenant_id, 'exams.results.read')
          OR app_security.has_permission(tenant_id, 'academics.configure')
        )
        AND app_security.has_student_department_scope(tenant_id, student_id)
      )
    )
  );

DROP FUNCTION public.list_admission_applications(UUID);

CREATE FUNCTION public.list_admission_applications(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  intake_id UUID,
  application_number VARCHAR,
  first_name VARCHAR,
  middle_name VARCHAR,
  last_name VARCHAR,
  gender VARCHAR,
  date_of_birth DATE,
  national_id_or_birth_cert VARCHAR,
  email VARCHAR,
  phone VARCHAR,
  county VARCHAR,
  guardian_name VARCHAR,
  guardian_phone VARCHAR,
  guardian_relationship VARCHAR,
  previous_school VARCHAR,
  kcse_index_number VARCHAR,
  kcse_year INTEGER,
  kcse_mean_grade VARCHAR,
  first_choice_programme_id UUID,
  second_choice_programme_id UUID,
  admitted_programme_id UUID,
  application_fee_kes NUMERIC,
  application_fee_paid BOOLEAN,
  admission_fee_required BOOLEAN,
  admission_fee_amount_kes NUMERIC,
  admission_fee_paid BOOLEAN,
  admission_fee_payment_method VARCHAR,
  admission_fee_paid_at TIMESTAMPTZ,
  status public.application_status,
  departmental_review_status VARCHAR,
  submitted_at TIMESTAMPTZ,
  workflow_request_status VARCHAR,
  current_step_name TEXT,
  student_admission_number VARCHAR
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions')
     OR NOT app_security.has_permission(p_tenant_id, 'admissions.read') THEN
    RAISE EXCEPTION 'Active admissions.read access is required.';
  END IF;

  RETURN QUERY
  SELECT application.id, application.tenant_id, application.intake_id,
         application.application_number, application.first_name, application.middle_name,
         application.last_name, application.gender, application.date_of_birth,
         application.national_id_or_birth_cert, application.email, application.phone,
         application.county, application.guardian_name, application.guardian_phone,
         application.guardian_relationship, application.previous_school,
         application.kcse_index_number, application.kcse_year, application.kcse_mean_grade,
         application.first_choice_programme_id, application.second_choice_programme_id,
         application.admitted_programme_id, application.application_fee_kes,
         application.application_fee_paid, application.admission_fee_required,
         application.admission_fee_amount_kes, application.admission_fee_paid,
         application.admission_fee_payment_method, application.admission_fee_paid_at,
         application.status,
         application.departmental_review_status, application.submitted_at,
         workflow_request.status, workflow_request.current_step_name,
         enrolled_student.admission_number
  FROM public.admission_applications application
  LEFT JOIN LATERAL (
    SELECT request.status::VARCHAR AS status,
           (
             SELECT step.value->>'step_name'
             FROM jsonb_array_elements(request.step_snapshot) AS step(value)
             WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
           ) AS current_step_name
    FROM public.institution_workflow_requests request
    JOIN public.institution_workflow_definitions workflow
      ON workflow.tenant_id = request.tenant_id
     AND workflow.id = request.workflow_id
     AND workflow.code = 'admissions_approval'
    WHERE request.tenant_id = application.tenant_id
      AND request.entity_type = 'admission_application'
      AND request.entity_id = application.id
    ORDER BY request.submitted_at DESC
    LIMIT 1
  ) workflow_request ON true
  LEFT JOIN LATERAL (
    SELECT student.admission_number
    FROM public.students student
    WHERE student.tenant_id = application.tenant_id
      AND student.admission_application_id = application.id
    ORDER BY student.created_at DESC
    LIMIT 1
  ) enrolled_student ON true
  WHERE application.tenant_id = p_tenant_id
    AND app_security.has_admission_department_scope(p_tenant_id, application.id)
  ORDER BY application.submitted_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_exam_results(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  exam_session_id UUID,
  student_id UUID,
  unit_id UUID,
  theory_score NUMERIC,
  practical_score NUMERIC,
  total_score NUMERIC,
  grade VARCHAR,
  points NUMERIC,
  status public.result_approval_status,
  workflow_request_status VARCHAR,
  current_step_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_module_enabled(p_tenant_id, 'examinations') THEN
    RAISE EXCEPTION 'Active examinations access is required.';
  END IF;

  RETURN QUERY
  SELECT result.id, result.tenant_id, result.exam_session_id, result.student_id,
         result.unit_id, result.theory_score, result.practical_score, result.total_score,
         result.grade, result.points, result.status, workflow_request.status,
         workflow_request.current_step_name
  FROM public.exam_results result
  LEFT JOIN LATERAL (
    SELECT request.status::VARCHAR AS status,
           (
             SELECT step.value->>'step_name'
             FROM jsonb_array_elements(request.step_snapshot) AS step(value)
             WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
           ) AS current_step_name
    FROM public.institution_workflow_requests request
    JOIN public.institution_workflow_definitions workflow
      ON workflow.tenant_id = request.tenant_id
     AND workflow.id = request.workflow_id
     AND workflow.code = 'exam_results_approval'
    WHERE request.tenant_id = result.tenant_id
      AND request.entity_type = 'exam_result'
      AND request.entity_id = result.id
    ORDER BY request.submitted_at DESC, request.id DESC
    LIMIT 1
  ) workflow_request ON true
  WHERE result.tenant_id = p_tenant_id
    AND (
      (
        app_security.has_permission(p_tenant_id, 'exams.results.read')
        AND app_security.has_student_department_scope(p_tenant_id, result.student_id)
        AND app_security.has_unit_department_scope(p_tenant_id, result.unit_id)
      )
      OR (
        app_security.is_assigned_trainer_for_unit(p_tenant_id, result.unit_id)
        AND app_security.has_student_department_scope(p_tenant_id, result.student_id)
        AND app_security.has_unit_department_scope(p_tenant_id, result.unit_id)
      )
      OR (
        result.status = 'published'
        AND (
          app_security.is_student_self(p_tenant_id, result.student_id)
          OR app_security.is_linked_guardian(p_tenant_id, result.student_id)
        )
      )
      OR app_security.has_support_grant(p_tenant_id)
    )
  ORDER BY result.updated_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_attendance_sessions(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  timetable_slot_id UUID,
  cohort_id UUID,
  unit_id UUID,
  trainer_user_id UUID,
  session_date DATE,
  session_type VARCHAR,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attendance')
     OR NOT app_security.has_permission(p_tenant_id, 'attendance.mark') THEN
    RAISE EXCEPTION 'Active attendance.mark access is required.';
  END IF;

  RETURN QUERY
  SELECT session.id, session.tenant_id, session.timetable_slot_id,
         session.cohort_id, session.unit_id, session.trainer_user_id,
         session.session_date, session.session_type, session.created_at
  FROM public.attendance_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND (
      (
        session.trainer_user_id = auth.uid()
        AND app_security.has_cohort_department_scope(p_tenant_id, session.cohort_id)
      )
      OR (
        app_security.has_permission(p_tenant_id, 'timetable.manage')
        AND app_security.has_cohort_department_scope(p_tenant_id, session.cohort_id)
      )
    )
  ORDER BY session.session_date DESC, session.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_attendance_roster(
  p_tenant_id UUID,
  p_session_id UUID
)
RETURNS TABLE (
  record_id UUID,
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  status VARCHAR,
  marked_at TIMESTAMPTZ,
  correction_state VARCHAR,
  correction_requested_status VARCHAR,
  correction_reason TEXT,
  correction_requested_by UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.attendance_sessions%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'attendance')
     OR NOT app_security.has_permission(p_tenant_id, 'attendance.mark') THEN
    RAISE EXCEPTION 'Active attendance.mark access is required.';
  END IF;

  SELECT * INTO v_session
  FROM public.attendance_sessions session
  WHERE session.tenant_id = p_tenant_id AND session.id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attendance session not found.';
  END IF;
  IF NOT app_security.has_cohort_department_scope(p_tenant_id, v_session.cohort_id) THEN
    RAISE EXCEPTION 'You can only view attendance in your assigned department.';
  END IF;
  IF v_session.trainer_user_id <> auth.uid()
     AND (
       NOT app_security.has_permission(p_tenant_id, 'timetable.manage')
       OR NOT app_security.has_cohort_department_scope(p_tenant_id, v_session.cohort_id)
     ) THEN
    RAISE EXCEPTION 'You can only view the register for your assigned teaching sessions or assigned department.';
  END IF;

  RETURN QUERY
  SELECT record.id, student.id, student.admission_number, student.first_name,
         student.last_name, record.status, record.marked_at,
         COALESCE(record.correction_state, 'none'),
         record.correction_requested_status, record.correction_reason,
         record.correction_requested_by
  FROM public.student_class_memberships membership
  JOIN public.students student
    ON student.tenant_id = membership.tenant_id
   AND student.id = membership.student_id
  LEFT JOIN public.attendance_records record
    ON record.tenant_id = membership.tenant_id
   AND record.attendance_session_id = p_session_id
   AND record.student_id = student.id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.cohort_id = v_session.cohort_id
    AND membership.valid_from <= v_session.session_date
    AND (membership.valid_to IS NULL OR membership.valid_to >= v_session.session_date)
    AND student.status IN ('admitted', 'active')
    AND app_security.has_student_department_scope(p_tenant_id, student.id)
  ORDER BY student.admission_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_trainer_unit_allocations(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  academic_term_id UUID,
  staff_id UUID,
  trainer_user_id UUID,
  cohort_id UUID,
  unit_id UUID,
  weekly_hours INTEGER,
  trainer_name TEXT,
  staff_number VARCHAR
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'timetable')
     OR NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'Active timetable.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT allocation.id, allocation.tenant_id, allocation.academic_term_id,
         allocation.staff_id, allocation.trainer_user_id, allocation.cohort_id,
         allocation.unit_id, allocation.weekly_hours,
         staff.first_name || ' ' || staff.last_name, staff.staff_number
  FROM public.trainer_unit_allocations allocation
  JOIN public.staff_profiles staff
    ON staff.tenant_id = allocation.tenant_id AND staff.id = allocation.staff_id
  WHERE allocation.tenant_id = p_tenant_id
    AND app_security.has_cohort_department_scope(p_tenant_id, allocation.cohort_id)
  ORDER BY allocation.academic_term_id, staff.first_name, staff.last_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_timetable_trainers(p_tenant_id UUID)
RETURNS TABLE (
  staff_id UUID,
  user_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  department_id UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'timetable')
     OR NOT app_security.has_permission(p_tenant_id, 'timetable.manage') THEN
    RAISE EXCEPTION 'Active timetable.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT staff.id, staff.user_id, staff.staff_number, staff.first_name,
         staff.last_name, staff.department_id
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
    AND staff.is_trainer
    AND staff.status = 'active'
    AND staff.user_id IS NOT NULL
    AND app_security.has_department_scope(p_tenant_id, staff.department_id)
  ORDER BY staff.first_name, staff.last_name, staff.staff_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_exam_registrations(
  p_tenant_id UUID,
  p_exam_session_id UUID
)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  exam_session_id UUID,
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  unit_id UUID,
  is_eligible BOOLEAN,
  eligibility_notes TEXT,
  seat_number VARCHAR,
  attendance_status VARCHAR,
  is_retake BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'exams.results.read')
       OR app_security.has_permission(p_tenant_id, 'academics.configure')
     ) THEN
    RAISE EXCEPTION 'Examination results access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.exam_sessions session
    WHERE session.tenant_id = p_tenant_id AND session.id = p_exam_session_id
  ) THEN
    RAISE EXCEPTION 'The selected exam session was not found in this institution.';
  END IF;

  RETURN QUERY
  SELECT registration.id, registration.tenant_id, registration.exam_session_id,
         registration.student_id, student.admission_number, student.first_name,
         student.last_name, registration.unit_id, registration.is_eligible,
         registration.eligibility_notes, registration.seat_number,
         registration.attendance_status, registration.is_retake
  FROM public.exam_registrations registration
  JOIN public.students student
    ON student.tenant_id = registration.tenant_id
   AND student.id = registration.student_id
  WHERE registration.tenant_id = p_tenant_id
    AND registration.exam_session_id = p_exam_session_id
    AND app_security.has_student_department_scope(p_tenant_id, registration.student_id)
    AND app_security.has_unit_department_scope(p_tenant_id, registration.unit_id)
  ORDER BY student.admission_number, registration.unit_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_exam_timetable(
  p_tenant_id UUID,
  p_exam_session_id UUID
)
RETURNS TABLE (
  id UUID,
  exam_session_id UUID,
  unit_id UUID,
  unit_code VARCHAR,
  unit_name VARCHAR,
  facility_id UUID,
  facility_name VARCHAR,
  facility_capacity INTEGER,
  exam_date DATE,
  start_time TIME,
  end_time TIME,
  paper_type VARCHAR,
  invigilator_user_id UUID,
  invigilator_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'exams.results.read')
       OR app_security.has_permission(p_tenant_id, 'academics.configure')
     ) THEN
    RAISE EXCEPTION 'Examination results access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.exam_sessions session
    WHERE session.tenant_id = p_tenant_id AND session.id = p_exam_session_id
  ) THEN
    RAISE EXCEPTION 'The selected exam session was not found in this institution.';
  END IF;

  RETURN QUERY
  SELECT timetable.id, timetable.exam_session_id, timetable.unit_id,
         unit.code, unit.name, timetable.facility_id, facility.name,
         facility.capacity, timetable.exam_date, timetable.start_time,
         timetable.end_time, timetable.paper_type,
         timetable.invigilator_user_id,
         concat_ws(' ', staff.first_name, staff.last_name)
  FROM public.exam_timetables timetable
  JOIN public.units unit
    ON unit.tenant_id = timetable.tenant_id AND unit.id = timetable.unit_id
  JOIN public.facilities facility
    ON facility.tenant_id = timetable.tenant_id AND facility.id = timetable.facility_id
  JOIN public.staff_profiles staff
    ON staff.tenant_id = timetable.tenant_id
   AND staff.user_id = timetable.invigilator_user_id
  WHERE timetable.tenant_id = p_tenant_id
    AND timetable.exam_session_id = p_exam_session_id
    AND app_security.has_unit_department_scope(p_tenant_id, timetable.unit_id)
  ORDER BY timetable.exam_date, timetable.start_time, unit.code;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_cbet_learner_competencies(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  assessment_id UUID,
  student_id UUID,
  element_id UUID,
  attempt_number INTEGER,
  evidence_description TEXT,
  outcome public.cbet_outcome,
  trainer_remarks TEXT,
  moderation_status VARCHAR,
  assessed_at TIMESTAMPTZ,
  moderated_by UUID,
  moderated_at TIMESTAMPTZ,
  moderation_notes TEXT,
  workflow_request_status VARCHAR,
  current_step_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_module_enabled(p_tenant_id, 'cbet') THEN
    RAISE EXCEPTION 'Active CBET access is required.';
  END IF;

  RETURN QUERY
  SELECT assessment.id, assessment.tenant_id, assessment.assessment_id,
         assessment.student_id, assessment.element_id, assessment.attempt_number,
         assessment.evidence_description, assessment.outcome, assessment.trainer_remarks,
         assessment.moderation_status, assessment.assessed_at, assessment.moderated_by,
         assessment.moderated_at, assessment.moderation_notes,
         workflow_request.status, workflow_request.current_step_name
  FROM public.cbet_learner_assessments assessment
  LEFT JOIN LATERAL (
    SELECT request.status::VARCHAR AS status,
           (
             SELECT step.value->>'step_name'
             FROM jsonb_array_elements(request.step_snapshot) AS step(value)
             WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
           ) AS current_step_name
    FROM public.institution_workflow_requests request
    JOIN public.institution_workflow_definitions workflow
      ON workflow.tenant_id = request.tenant_id
     AND workflow.id = request.workflow_id
     AND workflow.code = 'cbet_moderation_approval'
    WHERE request.tenant_id = assessment.tenant_id
      AND request.entity_type = 'cbet_assessment'
      AND request.entity_id = assessment.id
    ORDER BY request.submitted_at DESC, request.id DESC
    LIMIT 1
  ) workflow_request ON true
  WHERE assessment.tenant_id = p_tenant_id
    AND (
      app_security.is_student_self(p_tenant_id, assessment.student_id)
      OR app_security.is_linked_guardian(p_tenant_id, assessment.student_id)
      OR app_security.has_support_grant(p_tenant_id)
      OR (
        (
          app_security.has_permission(p_tenant_id, 'cbet.assess')
          OR app_security.has_permission(p_tenant_id, 'cbet.moderate')
        )
        AND app_security.has_student_department_scope(p_tenant_id, assessment.student_id)
      )
    )
  ORDER BY assessment.updated_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_admission_offers(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  application_id UUID,
  programme_id UUID,
  offer_number VARCHAR,
  status VARCHAR,
  issued_at TIMESTAMPTZ,
  expires_at DATE,
  responded_at TIMESTAMPTZ,
  response_reason TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions')
     OR NOT app_security.has_permission(p_tenant_id, 'admissions.read') THEN
    RAISE EXCEPTION 'Active admissions.read access is required.';
  END IF;

  RETURN QUERY
  SELECT offer.id, offer.tenant_id, offer.application_id, offer.programme_id,
         offer.offer_number, offer.status, offer.issued_at, offer.expires_at,
         offer.responded_at, offer.response_reason
  FROM public.admission_offers offer
  WHERE offer.tenant_id = p_tenant_id
    AND app_security.has_admission_department_scope(p_tenant_id, offer.application_id)
  ORDER BY offer.issued_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_exam_invigilators(p_tenant_id UUID)
RETURNS TABLE (
  user_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.configure') THEN
    RAISE EXCEPTION 'Active academics.configure access is required.';
  END IF;

  RETURN QUERY
  SELECT staff.user_id, staff.staff_number, staff.first_name, staff.last_name
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
    AND staff.status = 'active'
    AND staff.user_id IS NOT NULL
    AND app_security.has_department_scope(p_tenant_id, staff.department_id)
  ORDER BY staff.first_name, staff.last_name, staff.staff_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_student_progression_candidates(p_tenant_id UUID)
RETURNS TABLE (
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  current_stage_number SMALLINT,
  max_stage_number SMALLINT,
  current_cohort_id UUID,
  required_mandatory_units INTEGER,
  completed_mandatory_units INTEGER,
  can_advance BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'academics')
     OR NOT app_security.has_permission(p_tenant_id, 'academics.cohorts.manage') THEN
    RAISE EXCEPTION 'Active academics.cohorts.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT student.id, student.admission_number, student.first_name, student.last_name,
         student.current_stage_number, curriculum.max_stage_number, student.cohort_id,
         progress.required_units, progress.completed_units,
         progress.required_units > 0 AND progress.required_units = progress.completed_units
  FROM public.students student
  JOIN public.curriculum_versions version
    ON version.tenant_id = student.tenant_id
   AND version.id = student.curriculum_version_id
   AND version.programme_id = student.programme_id
  CROSS JOIN LATERAL (
    SELECT max(curriculum_unit.stage_number)::SMALLINT AS max_stage_number
    FROM public.curriculum_units curriculum_unit
    WHERE curriculum_unit.tenant_id = student.tenant_id
      AND curriculum_unit.curriculum_version_id = student.curriculum_version_id
  ) curriculum
  CROSS JOIN LATERAL (
    SELECT count(*) FILTER (WHERE curriculum_unit.is_mandatory)::INTEGER AS required_units,
           count(*) FILTER (
             WHERE curriculum_unit.is_mandatory
               AND EXISTS (
                 SELECT 1
                 FROM public.student_unit_registrations registration
                 WHERE registration.tenant_id = student.tenant_id
                   AND registration.student_id = student.id
                   AND registration.unit_id = curriculum_unit.unit_id
                   AND registration.status = 'completed'
               )
           )::INTEGER AS completed_units
    FROM public.curriculum_units curriculum_unit
    WHERE curriculum_unit.tenant_id = student.tenant_id
      AND curriculum_unit.curriculum_version_id = student.curriculum_version_id
      AND curriculum_unit.stage_number <= student.current_stage_number
  ) progress
  WHERE student.tenant_id = p_tenant_id
    AND student.status = 'active'
    AND curriculum.max_stage_number IS NOT NULL
    AND app_security.has_student_department_scope(p_tenant_id, student.id)
  ORDER BY student.current_stage_number, student.admission_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_student_lifecycle_requests(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  request_type VARCHAR,
  from_programme_id UUID,
  to_programme_id UUID,
  from_campus_id UUID,
  to_campus_id UUID,
  reason TEXT,
  status VARCHAR,
  decision_notes TEXT,
  created_at TIMESTAMPTZ,
  decided_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_module_enabled(p_tenant_id, 'students')
     OR NOT (
       (
         app_security.is_tenant_member(p_tenant_id)
         AND (
           app_security.has_permission(p_tenant_id, 'students.read')
           OR app_security.has_permission(p_tenant_id, 'students.manage')
         )
       )
       OR EXISTS (
         SELECT 1 FROM public.students own_student
         WHERE own_student.tenant_id = p_tenant_id
           AND own_student.user_id = auth.uid()
       )
     ) THEN
    RAISE EXCEPTION 'Student lifecycle request access is required.';
  END IF;

  RETURN QUERY
  SELECT request.id, request.student_id, student.admission_number,
         student.first_name, student.last_name, request.request_type,
         request.from_programme_id, request.to_programme_id,
         request.from_campus_id, request.to_campus_id, request.reason,
         request.status, request.decision_notes, request.created_at, request.decided_at
  FROM public.student_lifecycle_requests request
  JOIN public.students student
    ON student.tenant_id = request.tenant_id AND student.id = request.student_id
  WHERE request.tenant_id = p_tenant_id
    AND (
      (
        app_security.has_permission(p_tenant_id, 'students.manage')
        AND app_security.has_student_department_scope(p_tenant_id, request.student_id)
      )
      OR app_security.is_student_self(p_tenant_id, request.student_id)
      OR (
        app_security.has_permission(p_tenant_id, 'students.read')
        AND app_security.has_student_department_scope(p_tenant_id, request.student_id)
      )
    )
  ORDER BY request.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.enforce_hod_department_scope()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_department_id UUID;
  v_student_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  IF NOT app_security.is_hod_role_member(NEW.tenant_id) THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'students' OR TG_TABLE_NAME = 'units' THEN
    v_department_id := NEW.department_id;
  ELSIF TG_TABLE_NAME = 'admission_applications' THEN
    IF NEW.applicant_user_id = auth.uid() THEN
      RETURN NEW;
    END IF;
    SELECT programme.department_id INTO v_department_id
    FROM public.programmes programme
    WHERE programme.tenant_id = NEW.tenant_id
      AND programme.id = COALESCE(NEW.admitted_programme_id, NEW.first_choice_programme_id);
  ELSIF TG_TABLE_NAME = 'class_cohorts' THEN
    SELECT programme.department_id INTO v_department_id
    FROM public.programmes programme
    WHERE programme.tenant_id = NEW.tenant_id AND programme.id = NEW.programme_id;
  ELSIF TG_TABLE_NAME = 'curriculum_units' THEN
    SELECT programme.department_id INTO v_department_id
    FROM public.curriculum_versions version
    JOIN public.programmes programme
      ON programme.tenant_id = version.tenant_id
     AND programme.id = version.programme_id
    WHERE version.tenant_id = NEW.tenant_id
      AND version.id = NEW.curriculum_version_id;
  ELSIF TG_TABLE_NAME = 'application_documents'
     OR TG_TABLE_NAME = 'admission_application_events'
     OR TG_TABLE_NAME = 'admission_offers' THEN
    IF TG_TABLE_NAME <> 'admission_application_events'
       AND app_security.is_admission_applicant(NEW.tenant_id, NEW.application_id) THEN
      RETURN NEW;
    END IF;
    SELECT programme.department_id INTO v_department_id
    FROM public.admission_applications application
    JOIN public.programmes programme
      ON programme.tenant_id = application.tenant_id
     AND programme.id = COALESCE(application.admitted_programme_id, application.first_choice_programme_id)
    WHERE application.tenant_id = NEW.tenant_id
      AND application.id = NEW.application_id;
  ELSIF TG_TABLE_NAME = 'unit_prerequisites' THEN
    IF NOT app_security.has_unit_department_scope(NEW.tenant_id, NEW.unit_id)
       OR NOT app_security.has_unit_department_scope(NEW.tenant_id, NEW.prerequisite_unit_id) THEN
      RAISE EXCEPTION 'HOD access is restricted to units in the assigned department.';
    END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME = 'student_lifecycle_requests' THEN
    IF NOT app_security.has_student_department_scope(NEW.tenant_id, NEW.student_id)
       OR (
         NEW.to_programme_id IS NOT NULL
         AND NOT EXISTS (
           SELECT 1
           FROM public.programmes programme
           WHERE programme.tenant_id = NEW.tenant_id
             AND programme.id = NEW.to_programme_id
             AND app_security.has_department_scope(NEW.tenant_id, programme.department_id)
         )
       ) THEN
      RAISE EXCEPTION 'HOD access is restricted to students and programmes in the assigned department.';
    END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME = 'student_class_memberships' THEN
    IF NOT app_security.has_student_department_scope(NEW.tenant_id, NEW.student_id)
       OR NOT app_security.has_cohort_department_scope(NEW.tenant_id, NEW.cohort_id) THEN
      RAISE EXCEPTION 'HOD access is restricted to students and classes in the assigned department.';
    END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME IN (
    'student_status_history',
    'student_term_registrations',
    'student_unit_registrations',
    'student_unit_registration_events',
    'student_lifecycle_requests',
    'student_clearances',
    'student_academic_progression_records',
    'cbet_learner_assessments',
    'attendance_records',
    'exam_registrations',
    'exam_results'
  ) THEN
    v_student_id := NEW.student_id;
    IF NOT app_security.has_student_department_scope(NEW.tenant_id, v_student_id) THEN
      RAISE EXCEPTION 'HOD access is restricted to students in the assigned department.';
    END IF;
    IF TG_TABLE_NAME = 'student_term_registrations'
       AND NEW.cohort_id IS NOT NULL
       AND NOT app_security.has_cohort_department_scope(NEW.tenant_id, NEW.cohort_id) THEN
      RAISE EXCEPTION 'HOD access is restricted to classes in the assigned department.';
    END IF;
    IF TG_TABLE_NAME IN ('student_unit_registrations', 'student_unit_registration_events', 'exam_registrations', 'exam_results')
       AND NOT app_security.has_unit_department_scope(NEW.tenant_id, NEW.unit_id) THEN
      RAISE EXCEPTION 'HOD access is restricted to units in the assigned department.';
    END IF;
    IF TG_TABLE_NAME = 'student_academic_progression_records'
       AND (
         NEW.from_cohort_id IS NOT NULL
         AND NOT app_security.has_cohort_department_scope(NEW.tenant_id, NEW.from_cohort_id)
         OR NEW.to_cohort_id IS NOT NULL
         AND NOT app_security.has_cohort_department_scope(NEW.tenant_id, NEW.to_cohort_id)
       ) THEN
      RAISE EXCEPTION 'HOD access is restricted to classes in the assigned department.';
    END IF;
    IF TG_TABLE_NAME = 'attendance_records'
       AND NOT EXISTS (
         SELECT 1
         FROM public.attendance_sessions session
         WHERE session.tenant_id = NEW.tenant_id
           AND session.id = NEW.attendance_session_id
           AND app_security.has_cohort_department_scope(NEW.tenant_id, session.cohort_id)
       ) THEN
      RAISE EXCEPTION 'HOD access is restricted to attendance sessions in the assigned department.';
    END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME IN (
    'trainer_unit_allocations',
    'timetable_slots',
    'attendance_sessions'
  ) THEN
    IF NOT app_security.has_cohort_department_scope(NEW.tenant_id, NEW.cohort_id)
       OR NOT app_security.has_unit_department_scope(NEW.tenant_id, NEW.unit_id) THEN
      RAISE EXCEPTION 'HOD access is restricted to classes and units in the assigned department.';
    END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME = 'exam_timetables' THEN
    IF NOT app_security.has_unit_department_scope(NEW.tenant_id, NEW.unit_id) THEN
      RAISE EXCEPTION 'HOD access is restricted to units in the assigned department.';
    END IF;
    RETURN NEW;
  ELSIF TG_TABLE_NAME = 'attendance_record_events' THEN
    SELECT record.student_id INTO v_student_id
    FROM public.attendance_records record
    WHERE record.tenant_id = NEW.tenant_id AND record.id = NEW.attendance_record_id;
    IF NOT app_security.has_student_department_scope(NEW.tenant_id, v_student_id) THEN
      RAISE EXCEPTION 'HOD access is restricted to students in the assigned department.';
    END IF;
    RETURN NEW;
  END IF;

  IF NOT app_security.has_department_scope(NEW.tenant_id, v_department_id) THEN
    RAISE EXCEPTION 'HOD access is restricted to the assigned department.';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'students',
    'units',
    'admission_applications',
    'class_cohorts',
    'curriculum_units',
    'application_documents',
    'admission_application_events',
    'admission_offers',
    'unit_prerequisites',
    'student_class_memberships',
    'student_status_history',
    'student_term_registrations',
    'student_unit_registrations',
    'student_unit_registration_events',
    'student_lifecycle_requests',
    'student_clearances',
    'student_academic_progression_records',
    'cbet_learner_assessments',
    'attendance_records',
    'exam_registrations',
    'exam_results',
    'trainer_unit_allocations',
    'timetable_slots',
    'attendance_sessions',
    'exam_timetables',
    'attendance_record_events'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS enforce_hod_department_scope ON public.%I', v_table);
    EXECUTE format(
      'CREATE TRIGGER enforce_hod_department_scope BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION app_security.enforce_hod_department_scope()',
      v_table
    );
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION app_security.is_hod_role_member(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.has_department_scope(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.has_student_department_scope(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.has_cohort_department_scope(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.has_unit_department_scope(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.has_curriculum_department_scope(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.has_admission_department_scope(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_security.is_hod_role_member(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_department_scope(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_student_department_scope(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_cohort_department_scope(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_unit_department_scope(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_curriculum_department_scope(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.has_admission_department_scope(UUID, UUID) TO authenticated;
REVOKE ALL ON FUNCTION app_security.enforce_hod_department_scope() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_admission_applications(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_exam_results(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_attendance_sessions(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_attendance_roster(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_trainer_unit_allocations(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_timetable_trainers(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_exam_registrations(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_exam_timetable(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_cbet_learner_competencies(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_admission_offers(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_exam_invigilators(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_student_progression_candidates(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_admission_applications(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_exam_results(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_attendance_sessions(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_attendance_roster(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_trainer_unit_allocations(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_timetable_trainers(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_exam_registrations(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_exam_timetable(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_cbet_learner_competencies(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_admission_offers(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_exam_invigilators(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_student_progression_candidates(UUID) TO authenticated;
