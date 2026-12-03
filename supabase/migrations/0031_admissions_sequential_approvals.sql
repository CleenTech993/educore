CREATE OR REPLACE FUNCTION app_security.validate_admission_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_final_step_permission TEXT;
  v_application public.admission_applications%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'admission_application' THEN
    RETURN NEW;
  END IF;

  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'An admission workflow must reference an application.';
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
  WHERE workflow.tenant_id = NEW.tenant_id AND workflow.id = NEW.workflow_id;

  IF v_workflow_code IS DISTINCT FROM 'admissions_approval'
     OR v_request_permission_code IS DISTINCT FROM 'admissions.approve'
     OR v_final_step_permission IS DISTINCT FROM 'admissions.approve' THEN
    RAISE EXCEPTION 'Admissions must use the admissions_approval workflow, admissions.approve submission permission, and admissions.approve final step.';
  END IF;

  SELECT application.*
  INTO v_application
  FROM public.admission_applications application
  WHERE application.tenant_id = NEW.tenant_id
    AND application.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_application.status NOT IN ('submitted', 'under_verification', 'departmental_review', 'waitlisted') THEN
    RAISE EXCEPTION 'Only an application awaiting admission review can be submitted for approval.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'admission_application'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This admission application already has an approval request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_admission_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_admission_workflow_link();

CREATE OR REPLACE FUNCTION app_security.require_admission_workflow_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'enrolled' AND OLD.status IS DISTINCT FROM NEW.status
     AND NOT EXISTS (
       SELECT 1
       FROM public.institution_workflow_requests request
       WHERE request.tenant_id = NEW.tenant_id
         AND request.entity_type = 'admission_application'
         AND request.entity_id = NEW.id
         AND request.status = 'approved'
     ) THEN
    RAISE EXCEPTION 'Admission enrollment requires a completed admissions approval workflow.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER require_admission_workflow_approval
  BEFORE UPDATE OF status ON public.admission_applications
  FOR EACH ROW
  EXECUTE FUNCTION app_security.require_admission_workflow_approval();

CREATE OR REPLACE FUNCTION app_security.apply_admission_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decider UUID;
  v_comment TEXT;
  v_application public.admission_applications%ROWTYPE;
  v_campus_id UUID;
  v_enrollment JSONB;
BEGIN
  IF NEW.entity_type <> 'admission_application'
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
    RAISE EXCEPTION 'A completed admissions workflow must have a matching final decision.';
  END IF;

  SELECT application.*
  INTO v_application
  FROM public.admission_applications application
  WHERE application.tenant_id = NEW.tenant_id
    AND application.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_application.status NOT IN ('submitted', 'under_verification', 'departmental_review', 'waitlisted') THEN
    RAISE EXCEPTION 'The linked application is no longer awaiting admission review.';
  END IF;

  IF NEW.status = 'rejected' THEN
    UPDATE public.admission_applications
    SET status = 'rejected',
        decision_reason = v_comment,
        reviewed_by = v_decider,
        decided_at = now(),
        updated_at = now()
    WHERE tenant_id = NEW.tenant_id AND id = NEW.entity_id;
    RETURN NEW;
  END IF;

  SELECT campus.id
  INTO v_campus_id
  FROM public.campuses campus
  WHERE campus.tenant_id = NEW.tenant_id AND campus.is_active
  ORDER BY campus.is_main DESC, campus.created_at, campus.id
  LIMIT 1;

  IF v_campus_id IS NULL THEN
    RAISE EXCEPTION 'Configure an active campus before approving admissions.';
  END IF;

  v_enrollment := public.approve_admission_and_register_student(
    NEW.tenant_id,
    v_application.id,
    v_application.first_choice_programme_id,
    v_campus_id,
    NULL
  );

  INSERT INTO public.notifications_queue (
    tenant_id,
    recipient_user_id,
    recipient_contact,
    channel,
    subject,
    body,
    status,
    provider_name,
    provider_confirmed_at
  ) VALUES (
    NEW.tenant_id,
    v_application.applicant_user_id,
    v_application.email,
    'in_app',
    'Admission Approved — EduCore IMS',
    format(
      'Congratulations %s! Your admission has been approved. Admission Number: %s.',
      v_application.first_name,
      v_enrollment->>'admission_number'
    ),
    'delivered',
    'educore_in_app',
    now()
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_admission_workflow_decision
  AFTER UPDATE OF status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_admission_workflow_decision();

REVOKE UPDATE ON public.admission_applications FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.approve_admission_and_register_student(UUID, UUID, UUID, UUID, UUID)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_admission_applications(p_tenant_id UUID)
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
  status public.application_status,
  departmental_review_status VARCHAR,
  submitted_at TIMESTAMPTZ,
  workflow_request_status VARCHAR,
  current_step_name TEXT,
  student_admission_number VARCHAR
)
LANGUAGE plpgsql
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
  SELECT
    application.id,
    application.tenant_id,
    application.intake_id,
    application.application_number,
    application.first_name,
    application.middle_name,
    application.last_name,
    application.gender,
    application.date_of_birth,
    application.national_id_or_birth_cert,
    application.email,
    application.phone,
    application.county,
    application.guardian_name,
    application.guardian_phone,
    application.guardian_relationship,
    application.previous_school,
    application.kcse_index_number,
    application.kcse_year,
    application.kcse_mean_grade,
    application.first_choice_programme_id,
    application.second_choice_programme_id,
    application.admitted_programme_id,
    application.application_fee_kes,
    application.application_fee_paid,
    application.status,
    application.departmental_review_status,
    application.submitted_at,
    workflow_request.status,
    workflow_request.current_step_name,
    enrolled_student.admission_number
  FROM public.admission_applications application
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
  ORDER BY application.submitted_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_admission_application_for_approval(
  p_tenant_id UUID,
  p_application_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_application public.admission_applications%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_final_step_permission TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions')
     OR NOT app_security.has_permission(p_tenant_id, 'admissions.approve') THEN
    RAISE EXCEPTION 'Active admissions.approve access is required.';
  END IF;

  SELECT application.*
  INTO v_application
  FROM public.admission_applications application
  WHERE application.tenant_id = p_tenant_id
    AND application.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_application.status NOT IN ('submitted', 'under_verification', 'departmental_review', 'waitlisted') THEN
    RAISE EXCEPTION 'Only an application awaiting admission review can be submitted for approval.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'admissions_approval'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code admissions_approval before submitting applications.';
  END IF;
  IF v_workflow.request_permission_code <> 'admissions.approve' THEN
    RAISE EXCEPTION 'The admissions_approval workflow must use admissions.approve as its submission permission.';
  END IF;

  SELECT step.value->>'permission_code'
  INTO v_final_step_permission
  FROM jsonb_array_elements(v_workflow.steps) AS step(value)
  ORDER BY (step.value->>'step_order')::INTEGER DESC
  LIMIT 1;

  IF v_final_step_permission <> 'admissions.approve' THEN
    RAISE EXCEPTION 'The final admissions approval step must require admissions.approve.';
  END IF;

  RETURN public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('Admission application %s', v_application.application_number),
    format(
      'Review application %s in Admissions. Full application details are restricted to admissions.read users.',
      v_application.application_number
    ),
    'admission_application',
    v_application.id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_admission_application_review_status(
  p_tenant_id UUID,
  p_application_id UUID,
  p_status TEXT,
  p_notes TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_application public.admission_applications%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF p_status NOT IN ('under_verification', 'departmental_review', 'waitlisted') THEN
    RAISE EXCEPTION 'Application review status is not allowed.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions')
     OR NOT app_security.has_permission(p_tenant_id, 'admissions.review') THEN
    RAISE EXCEPTION 'Active admissions.review access is required.';
  END IF;

  SELECT application.*
  INTO v_application
  FROM public.admission_applications application
  WHERE application.tenant_id = p_tenant_id
    AND application.id = p_application_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_application.status NOT IN ('submitted', 'under_verification', 'departmental_review', 'waitlisted') THEN
    RAISE EXCEPTION 'The application is not available for review.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = p_tenant_id
      AND request.entity_type = 'admission_application'
      AND request.entity_id = p_application_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Application review stages cannot change while an approval is in progress.';
  END IF;

  UPDATE public.admission_applications
  SET status = p_status::public.application_status,
      verification_notes = coalesce(nullif(trim(p_notes), ''), verification_notes),
      reviewed_by = v_actor,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_application_id;
END;
$$;

REVOKE ALL ON FUNCTION public.list_admission_applications(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_admission_application_for_approval(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_admission_application_review_status(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_admission_applications(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_admission_application_for_approval(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_admission_application_review_status(UUID, UUID, TEXT, TEXT) TO authenticated;
