CREATE TABLE public.graduation_conferment_details (
  tenant_id UUID NOT NULL,
  workflow_request_id UUID NOT NULL,
  programme_id UUID NOT NULL,
  graduation_year INTEGER NOT NULL CHECK (graduation_year BETWEEN 1900 AND 2200),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, workflow_request_id),
  FOREIGN KEY (tenant_id, workflow_request_id)
    REFERENCES public.institution_workflow_requests(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, programme_id)
    REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT
);

ALTER TABLE public.graduation_conferment_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.graduation_conferment_details FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.validate_graduation_conferment_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_final_step_permission TEXT;
  v_clearance public.student_clearances%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'graduation_clearance' THEN
    RETURN NEW;
  END IF;

  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'A graduation conferment workflow must reference a student clearance.';
  END IF;

  SELECT
    workflow.code,
    workflow.request_permission_code,
    (
      SELECT step.value->>'permission_code'
      FROM jsonb_array_elements(workflow.steps) AS step(value)
      ORDER BY (step.value->>'step_order')::INTEGER DESC
      LIMIT 1
    )
  INTO v_workflow_code, v_request_permission_code, v_final_step_permission
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = NEW.tenant_id
    AND workflow.id = NEW.workflow_id
    AND workflow.is_active;

  IF v_workflow_code IS DISTINCT FROM 'graduation_conferment_approval'
     OR v_request_permission_code IS DISTINCT FROM 'graduation.manage'
     OR v_final_step_permission IS DISTINCT FROM 'graduation.manage' THEN
    RAISE EXCEPTION 'Graduation conferment requires a graduation_conferment_approval workflow with graduation.manage submission and final-step permissions.';
  END IF;

  SELECT clearance.*
  INTO v_clearance
  FROM public.student_clearances clearance
  WHERE clearance.tenant_id = NEW.tenant_id
    AND clearance.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_clearance.academic_status <> 'cleared'
     OR v_clearance.finance_status <> 'cleared'
     OR v_clearance.library_status <> 'cleared'
     OR v_clearance.hostel_status <> 'cleared'
     OR v_clearance.department_status <> 'cleared'
     OR v_clearance.registrar_final_status = 'cleared' THEN
    RAISE EXCEPTION 'Only fully cleared graduation candidates awaiting conferment can be submitted.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'graduation_clearance'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This graduation candidate already has a conferment request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_graduation_conferment_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_graduation_conferment_workflow_link();

CREATE OR REPLACE FUNCTION app_security.apply_graduation_conferment_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decider UUID;
  v_comment TEXT;
  v_clearance public.student_clearances%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_programme_id UUID;
  v_programme_name TEXT;
  v_graduation_year INTEGER;
BEGIN
  IF NEW.entity_type <> 'graduation_clearance'
     OR OLD.status <> 'pending'
     OR NEW.status NOT IN ('approved', 'rejected') THEN
    RETURN NEW;
  END IF;

  SELECT workflow_action.actor_user_id, workflow_action.comment
  INTO v_decider, v_comment
  FROM public.institution_workflow_actions workflow_action
  WHERE workflow_action.tenant_id = NEW.tenant_id
    AND workflow_action.request_id = NEW.id
    AND workflow_action.decision = NEW.status
  ORDER BY workflow_action.step_order DESC, workflow_action.acted_at DESC
  LIMIT 1;

  IF v_decider IS NULL THEN
    RAISE EXCEPTION 'A completed graduation conferment workflow must have a matching final decision.';
  END IF;

  SELECT clearance.*
  INTO v_clearance
  FROM public.student_clearances clearance
  WHERE clearance.tenant_id = NEW.tenant_id
    AND clearance.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_clearance.academic_status <> 'cleared'
     OR v_clearance.finance_status <> 'cleared'
     OR v_clearance.library_status <> 'cleared'
     OR v_clearance.hostel_status <> 'cleared'
     OR v_clearance.department_status <> 'cleared'
     OR v_clearance.registrar_final_status NOT IN ('pending', 'in_review', 'rejected') THEN
    RAISE EXCEPTION 'The linked graduation candidate is no longer eligible for conferment.';
  END IF;

  IF NEW.status = 'rejected' THEN
    UPDATE public.student_clearances
    SET registrar_final_status = 'rejected',
        updated_at = now()
    WHERE tenant_id = NEW.tenant_id
      AND id = NEW.entity_id;

    INSERT INTO public.audit_logs (
      tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
      old_values, new_values, reason, is_sensitive_access
    ) VALUES (
      NEW.tenant_id, v_decider, 'graduation.conferment_rejected', 'graduation',
      'student_clearance', NEW.entity_id,
      jsonb_build_object('registrar_final_status', v_clearance.registrar_final_status),
      jsonb_build_object('registrar_final_status', 'rejected', 'workflow_request_id', NEW.id),
      v_comment, true
    );

    RETURN NEW;
  END IF;

  SELECT details.programme_id, details.graduation_year
  INTO v_programme_id, v_graduation_year
  FROM public.graduation_conferment_details details
  WHERE details.tenant_id = NEW.tenant_id
    AND details.workflow_request_id = NEW.id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Graduation conferment details are missing for this workflow request.';
  END IF;

  SELECT student.*
  INTO v_student
  FROM public.students student
  WHERE student.tenant_id = NEW.tenant_id
    AND student.id = v_clearance.student_id
  FOR UPDATE;

  IF NOT FOUND OR v_student.status = 'graduated' THEN
    RAISE EXCEPTION 'The linked student is unavailable or has already graduated.';
  END IF;
  IF v_student.programme_id <> v_programme_id THEN
    RAISE EXCEPTION 'The student programme changed while conferment was awaiting approval; submit a new request.';
  END IF;

  SELECT programme.name
  INTO v_programme_name
  FROM public.programmes programme
  WHERE programme.tenant_id = NEW.tenant_id
    AND programme.id = v_programme_id;

  IF NOT FOUND OR length(trim(coalesce(v_programme_name, ''))) = 0 THEN
    RAISE EXCEPTION 'The student programme is unavailable for alumni conversion.';
  END IF;

  UPDATE public.student_clearances
  SET registrar_final_status = 'cleared',
      updated_at = now()
  WHERE tenant_id = NEW.tenant_id
    AND id = NEW.entity_id;

  UPDATE public.students
  SET status = 'graduated',
      actual_completion_date = current_date,
      updated_at = now()
  WHERE tenant_id = NEW.tenant_id
    AND id = v_student.id;

  INSERT INTO public.student_status_history (
    tenant_id, student_id, from_status, to_status, reason, changed_by
  ) VALUES (
    NEW.tenant_id,
    v_student.id,
    v_student.status,
    'graduated',
    format('Graduation conferment approved through workflow %s: %s', NEW.id, v_comment),
    v_decider
  );

  INSERT INTO public.alumni_profiles (
    tenant_id, student_id, graduation_year, programme_name, employment_status
  ) VALUES (
    NEW.tenant_id, v_student.id, v_graduation_year, v_programme_name, 'seeking'
  )
  ON CONFLICT (tenant_id, student_id) DO UPDATE
  SET graduation_year = EXCLUDED.graduation_year,
      programme_name = EXCLUDED.programme_name,
      employment_status = EXCLUDED.employment_status;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    NEW.tenant_id, v_decider, 'graduation.conferment_approved', 'graduation',
    'student_clearance', NEW.entity_id,
    jsonb_build_object(
      'registrar_final_status', v_clearance.registrar_final_status,
      'student_status', v_student.status
    ),
    jsonb_build_object(
      'registrar_final_status', 'cleared',
      'student_status', 'graduated',
      'workflow_request_id', NEW.id,
      'graduation_year', v_graduation_year
    ),
    v_comment, true
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_graduation_conferment_workflow_decision
  AFTER UPDATE OF status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_graduation_conferment_workflow_decision();

CREATE OR REPLACE FUNCTION app_security.require_graduation_workflow_for_student_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'graduated'
     AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT EXISTS (
       SELECT 1
       FROM public.student_clearances clearance
       JOIN public.institution_workflow_requests request
         ON request.tenant_id = clearance.tenant_id
         AND request.entity_type = 'graduation_clearance'
         AND request.entity_id = clearance.id
         AND request.status = 'approved'
       JOIN public.institution_workflow_definitions workflow
         ON workflow.tenant_id = request.tenant_id
         AND workflow.id = request.workflow_id
         AND workflow.code = 'graduation_conferment_approval'
       WHERE clearance.tenant_id = NEW.tenant_id
         AND clearance.student_id = NEW.id
         AND clearance.registrar_final_status = 'cleared'
     ) THEN
    RAISE EXCEPTION 'A student can be marked graduated only after an approved graduation conferment workflow.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER require_graduation_workflow_for_student_status
  BEFORE UPDATE OF status ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION app_security.require_graduation_workflow_for_student_status();

CREATE OR REPLACE FUNCTION public.list_graduation_clearances(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  student_id UUID,
  admission_number VARCHAR,
  academic_status public.clearance_status,
  finance_status public.clearance_status,
  library_status public.clearance_status,
  hostel_status public.clearance_status,
  department_status public.clearance_status,
  registrar_final_status public.clearance_status,
  workflow_request_status VARCHAR,
  current_step_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'graduation')
     OR NOT app_security.has_permission(p_tenant_id, 'graduation.manage') THEN
    RAISE EXCEPTION 'Active graduation.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT
    clearance.id,
    clearance.tenant_id,
    clearance.student_id,
    student.admission_number,
    clearance.academic_status,
    clearance.finance_status,
    clearance.library_status,
    clearance.hostel_status,
    clearance.department_status,
    clearance.registrar_final_status,
    workflow_request.status,
    workflow_request.current_step_name
  FROM public.student_clearances clearance
  JOIN public.students student
    ON student.tenant_id = clearance.tenant_id
    AND student.id = clearance.student_id
  LEFT JOIN LATERAL (
    SELECT
      request.status::VARCHAR AS status,
      (
        SELECT step.value->>'step_name'
        FROM jsonb_array_elements(request.step_snapshot) AS step(value)
        WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
      ) AS current_step_name
    FROM public.institution_workflow_requests request
    JOIN public.institution_workflow_definitions workflow
      ON workflow.tenant_id = request.tenant_id
      AND workflow.id = request.workflow_id
      AND workflow.code = 'graduation_conferment_approval'
    WHERE request.tenant_id = clearance.tenant_id
      AND request.entity_type = 'graduation_clearance'
      AND request.entity_id = clearance.id
    ORDER BY request.submitted_at DESC, request.id DESC
    LIMIT 1
  ) workflow_request ON true
  WHERE clearance.tenant_id = p_tenant_id
  ORDER BY clearance.updated_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_graduation_alumni_profiles(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  student_id UUID,
  graduation_year INTEGER,
  programme_name VARCHAR,
  current_employer VARCHAR,
  employment_status VARCHAR
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'graduation')
     OR NOT app_security.has_permission(p_tenant_id, 'graduation.manage') THEN
    RAISE EXCEPTION 'Active graduation.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT
    alumni.id,
    alumni.tenant_id,
    alumni.student_id,
    alumni.graduation_year,
    alumni.programme_name,
    alumni.current_employer,
    alumni.employment_status
  FROM public.alumni_profiles alumni
  WHERE alumni.tenant_id = p_tenant_id
  ORDER BY alumni.graduation_year DESC, alumni.programme_name, alumni.student_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_graduation_conferment(
  p_tenant_id UUID,
  p_clearance_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_clearance public.student_clearances%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_final_step_permission TEXT;
  v_request_id UUID;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'graduation')
     OR NOT app_security.has_permission(p_tenant_id, 'graduation.manage') THEN
    RAISE EXCEPTION 'Active graduation.manage access is required.';
  END IF;

  SELECT clearance.*
  INTO v_clearance
  FROM public.student_clearances clearance
  WHERE clearance.tenant_id = p_tenant_id
    AND clearance.id = p_clearance_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_clearance.academic_status <> 'cleared'
     OR v_clearance.finance_status <> 'cleared'
     OR v_clearance.library_status <> 'cleared'
     OR v_clearance.hostel_status <> 'cleared'
     OR v_clearance.department_status <> 'cleared'
     OR v_clearance.registrar_final_status = 'cleared' THEN
    RAISE EXCEPTION 'Only fully cleared graduation candidates awaiting conferment can be submitted.';
  END IF;

  SELECT student.*
  INTO v_student
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.id = v_clearance.student_id
  FOR UPDATE;

  IF NOT FOUND OR v_student.status = 'graduated' THEN
    RAISE EXCEPTION 'The linked student is unavailable or has already graduated.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'graduation_conferment_approval'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code graduation_conferment_approval before submitting candidates.';
  END IF;
  IF v_workflow.request_permission_code <> 'graduation.manage' THEN
    RAISE EXCEPTION 'The graduation_conferment_approval workflow must use graduation.manage as its submission permission.';
  END IF;

  SELECT step.value->>'permission_code'
  INTO v_final_step_permission
  FROM jsonb_array_elements(v_workflow.steps) AS step(value)
  ORDER BY (step.value->>'step_order')::INTEGER DESC
  LIMIT 1;

  IF v_final_step_permission <> 'graduation.manage' THEN
    RAISE EXCEPTION 'The final graduation conferment step must require graduation.manage.';
  END IF;

  v_request_id := public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('Graduation conferment review - %s', v_student.admission_number),
    'Review a candidate whose five required departmental clearances are complete.',
    'graduation_clearance',
    v_clearance.id
  );

  INSERT INTO public.graduation_conferment_details (
    tenant_id, workflow_request_id, programme_id, graduation_year
  ) VALUES (
    p_tenant_id, v_request_id, v_student.programme_id, extract(year FROM current_date)::INTEGER
  );

  UPDATE public.student_clearances
  SET registrar_final_status = 'in_review',
      updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND id = v_clearance.id;

  RETURN v_request_id;
END;
$$;

REVOKE INSERT, UPDATE, DELETE ON public.student_clearances FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.alumni_profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_graduation_clearances(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_graduation_alumni_profiles(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_graduation_conferment(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_graduation_clearances(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_graduation_alumni_profiles(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_graduation_conferment(UUID, UUID) TO authenticated;
