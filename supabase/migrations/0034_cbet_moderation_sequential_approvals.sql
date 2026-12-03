CREATE OR REPLACE FUNCTION app_security.validate_cbet_moderation_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_final_step_permission TEXT;
  v_assessment public.cbet_learner_assessments%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'cbet_assessment' THEN
    RETURN NEW;
  END IF;

  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'A CBET moderation workflow must reference an assessment.';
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

  IF v_workflow_code IS DISTINCT FROM 'cbet_moderation_approval'
     OR v_request_permission_code IS DISTINCT FROM 'cbet.assess'
     OR v_final_step_permission IS DISTINCT FROM 'cbet.moderate' THEN
    RAISE EXCEPTION 'CBET moderation must use cbet_moderation_approval with cbet.assess submission and cbet.moderate final-step permissions.';
  END IF;

  SELECT assessment.*
  INTO v_assessment
  FROM public.cbet_learner_assessments assessment
  WHERE assessment.tenant_id = NEW.tenant_id
    AND assessment.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_assessment.outcome <> 'competent'
     OR v_assessment.moderation_status NOT IN ('pending', 'returned') THEN
    RAISE EXCEPTION 'Only competent outcomes awaiting moderation can be submitted.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'cbet_assessment'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This CBET assessment already has a moderation request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_cbet_moderation_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_cbet_moderation_workflow_link();

CREATE OR REPLACE FUNCTION app_security.validate_cbet_assessment_initial_moderation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.moderation_status IN ('verified', 'returned')
     OR NEW.moderated_by IS NOT NULL
     OR NEW.moderated_at IS NOT NULL
     OR NEW.moderation_notes IS NOT NULL
     OR (NEW.outcome = 'competent' AND NEW.moderation_status <> 'pending') THEN
    RAISE EXCEPTION 'New CBET assessments cannot contain a completed moderation decision.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_cbet_assessment_initial_moderation
  BEFORE INSERT ON public.cbet_learner_assessments
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_cbet_assessment_initial_moderation();

CREATE OR REPLACE FUNCTION app_security.apply_cbet_moderation_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decider UUID;
  v_comment TEXT;
  v_assessment public.cbet_learner_assessments%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'cbet_assessment'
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
    RAISE EXCEPTION 'A completed CBET moderation workflow must have a matching final decision.';
  END IF;

  SELECT assessment.*
  INTO v_assessment
  FROM public.cbet_learner_assessments assessment
  WHERE assessment.tenant_id = NEW.tenant_id
    AND assessment.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_assessment.outcome <> 'competent'
     OR v_assessment.moderation_status NOT IN ('pending', 'returned') THEN
    RAISE EXCEPTION 'The linked CBET outcome is no longer awaiting moderation.';
  END IF;

  UPDATE public.cbet_learner_assessments
  SET moderation_status = CASE WHEN NEW.status = 'approved' THEN 'verified' ELSE 'returned' END,
      moderated_by = v_decider,
      moderated_at = now(),
      moderation_notes = v_comment,
      updated_at = now()
  WHERE tenant_id = NEW.tenant_id AND id = NEW.entity_id;

  INSERT INTO public.audit_logs (
    tenant_id,
    actor_user_id,
    action,
    module_code,
    entity_type,
    entity_id,
    old_values,
    new_values,
    reason,
    is_sensitive_access
  ) VALUES (
    NEW.tenant_id,
    v_decider,
    CASE WHEN NEW.status = 'approved' THEN 'cbet.moderation_verified' ELSE 'cbet.moderation_returned' END,
    'cbet',
    'cbet_learner_assessment',
    NEW.entity_id,
    jsonb_build_object('moderation_status', v_assessment.moderation_status),
    jsonb_build_object(
      'moderation_status', CASE WHEN NEW.status = 'approved' THEN 'verified' ELSE 'returned' END,
      'workflow_request_id', NEW.id
    ),
    v_comment,
    true
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_cbet_moderation_workflow_decision
  AFTER UPDATE OF status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_cbet_moderation_workflow_decision();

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
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_module_enabled(p_tenant_id, 'cbet') THEN
    RAISE EXCEPTION 'Active CBET access is required.';
  END IF;

  RETURN QUERY
  SELECT
    assessment.id,
    assessment.tenant_id,
    assessment.assessment_id,
    assessment.student_id,
    assessment.element_id,
    assessment.attempt_number,
    assessment.evidence_description,
    assessment.outcome,
    assessment.trainer_remarks,
    assessment.moderation_status,
    assessment.assessed_at,
    assessment.moderated_by,
    assessment.moderated_at,
    assessment.moderation_notes,
    workflow_request.status,
    workflow_request.current_step_name
  FROM public.cbet_learner_assessments assessment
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
      OR app_security.has_permission(p_tenant_id, 'cbet.assess')
      OR app_security.has_permission(p_tenant_id, 'cbet.moderate')
    )
  ORDER BY assessment.updated_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_cbet_competency_outcome(
  p_tenant_id UUID,
  p_record_id UUID,
  p_outcome public.cbet_outcome,
  p_trainer_remarks TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_assessment public.cbet_learner_assessments%ROWTYPE;
  v_moderation_status VARCHAR(24);
  v_remarks TEXT := trim(coalesce(p_trainer_remarks, ''));
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'cbet')
     OR NOT app_security.has_permission(p_tenant_id, 'cbet.assess') THEN
    RAISE EXCEPTION 'Active cbet.assess access is required.';
  END IF;
  IF p_outcome IS NULL OR length(v_remarks) < 3 OR length(v_remarks) > 5000 THEN
    RAISE EXCEPTION 'Enter an assessment outcome and trainer remarks between 3 and 5000 characters.';
  END IF;

  SELECT assessment.*
  INTO v_assessment
  FROM public.cbet_learner_assessments assessment
  WHERE assessment.tenant_id = p_tenant_id
    AND assessment.id = p_record_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The CBET assessment was not found in this institution.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = p_tenant_id
      AND request.entity_type = 'cbet_assessment'
      AND request.entity_id = p_record_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'The assessment outcome cannot change while moderation is in progress.';
  END IF;

  v_moderation_status := CASE WHEN p_outcome = 'competent' THEN 'pending' ELSE 'not_required' END;

  UPDATE public.cbet_learner_assessments
  SET outcome = p_outcome,
      trainer_remarks = v_remarks,
      assessed_by = v_actor,
      assessed_at = now(),
      moderation_status = v_moderation_status,
      moderated_by = NULL,
      moderated_at = NULL,
      moderation_notes = NULL,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_record_id;

  SELECT role.code::TEXT
  INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role
    ON role.tenant_id = membership.tenant_id
    AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.user_id = v_actor
    AND membership.status = 'active'
  LIMIT 1;

  INSERT INTO public.audit_logs (
    tenant_id,
    actor_user_id,
    actor_role,
    action,
    module_code,
    entity_type,
    entity_id,
    old_values,
    new_values,
    reason,
    is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    coalesce(v_actor_role, 'cbet_assessor'),
    'cbet.outcome_updated',
    'cbet',
    'cbet_learner_assessment',
    p_record_id,
    jsonb_build_object(
      'outcome', v_assessment.outcome,
      'moderation_status', v_assessment.moderation_status
    ),
    jsonb_build_object(
      'outcome', p_outcome,
      'moderation_status', v_moderation_status
    ),
    v_remarks,
    true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_cbet_assessment_for_moderation(
  p_tenant_id UUID,
  p_record_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_assessment public.cbet_learner_assessments%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_final_step_permission TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'cbet')
     OR NOT app_security.has_permission(p_tenant_id, 'cbet.assess') THEN
    RAISE EXCEPTION 'Active cbet.assess access is required.';
  END IF;

  SELECT assessment.*
  INTO v_assessment
  FROM public.cbet_learner_assessments assessment
  WHERE assessment.tenant_id = p_tenant_id
    AND assessment.id = p_record_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_assessment.outcome <> 'competent'
     OR v_assessment.moderation_status NOT IN ('pending', 'returned') THEN
    RAISE EXCEPTION 'Only competent outcomes awaiting moderation can be submitted.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'cbet_moderation_approval'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code cbet_moderation_approval before submitting assessments.';
  END IF;
  IF v_workflow.request_permission_code <> 'cbet.assess' THEN
    RAISE EXCEPTION 'The cbet_moderation_approval workflow must use cbet.assess as its submission permission.';
  END IF;

  SELECT step.value->>'permission_code'
  INTO v_final_step_permission
  FROM jsonb_array_elements(v_workflow.steps) AS step(value)
  ORDER BY (step.value->>'step_order')::INTEGER DESC
  LIMIT 1;

  IF v_final_step_permission <> 'cbet.moderate' THEN
    RAISE EXCEPTION 'The final CBET moderation step must require cbet.moderate.';
  END IF;

  RETURN public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('CBET competency moderation %s', p_record_id),
    'Review a competent learner outcome in the CBET module.',
    'cbet_assessment',
    v_assessment.id
  );
END;
$$;

REVOKE UPDATE ON public.cbet_learner_assessments FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_cbet_learner_competencies(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_cbet_competency_outcome(UUID, UUID, public.cbet_outcome, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_cbet_assessment_for_moderation(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_cbet_learner_competencies(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_cbet_competency_outcome(UUID, UUID, public.cbet_outcome, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_cbet_assessment_for_moderation(UUID, UUID) TO authenticated;
