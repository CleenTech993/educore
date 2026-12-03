CREATE OR REPLACE FUNCTION app_security.validate_exam_result_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_final_step_permission TEXT;
  v_step_count INTEGER;
  v_result public.exam_results%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'exam_result' THEN
    RETURN NEW;
  END IF;

  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'An exam result workflow must reference a result.';
  END IF;

  SELECT
    workflow.code,
    workflow.request_permission_code,
    jsonb_array_length(workflow.steps),
    (
      SELECT step.value->>'permission_code'
      FROM jsonb_array_elements(workflow.steps) AS step(value)
      ORDER BY (step.value->>'step_order')::INTEGER DESC
      LIMIT 1
    )
  INTO v_workflow_code, v_request_permission_code, v_step_count, v_final_step_permission
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = NEW.tenant_id AND workflow.id = NEW.workflow_id;

  IF v_workflow_code IS DISTINCT FROM 'exam_results_approval'
     OR v_request_permission_code IS DISTINCT FROM 'exams.results.approve'
     OR v_final_step_permission IS DISTINCT FROM 'exams.results.approve'
     OR v_step_count < 3 THEN
    RAISE EXCEPTION 'Exam results require an exam_results_approval workflow with exams.results.approve submission and final-step permissions and at least three approval steps.';
  END IF;

  SELECT result.*
  INTO v_result
  FROM public.exam_results result
  WHERE result.tenant_id = NEW.tenant_id
    AND result.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND OR v_result.status NOT IN ('submitted', 'moderated', 'approved') THEN
    RAISE EXCEPTION 'Only submitted or previously reviewed exam results can be sent for approval.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'exam_result'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This exam result already has an approval request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_exam_result_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_exam_result_workflow_link();

CREATE OR REPLACE FUNCTION app_security.validate_exam_result_initial_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status NOT IN ('draft', 'submitted')
     OR NEW.moderated_by IS NOT NULL
     OR NEW.approved_by IS NOT NULL
     OR NEW.published_at IS NOT NULL THEN
    RAISE EXCEPTION 'New exam results must begin as draft or submitted without approval metadata.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_exam_result_initial_status
  BEFORE INSERT ON public.exam_results
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_exam_result_initial_status();

CREATE OR REPLACE FUNCTION app_security.audit_exam_result_initial_entry()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.exam_result_history (
    tenant_id,
    exam_result_id,
    new_total,
    new_status,
    change_reason,
    changed_by
  ) VALUES (
    NEW.tenant_id,
    NEW.id,
    NEW.total_score,
    NEW.status,
    'Initial examination result entry',
    coalesce(auth.uid(), NEW.entered_by)
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER audit_exam_result_initial_entry
  AFTER INSERT ON public.exam_results
  FOR EACH ROW
  EXECUTE FUNCTION app_security.audit_exam_result_initial_entry();

CREATE OR REPLACE FUNCTION app_security.apply_exam_result_workflow_progress()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decision TEXT;
  v_decider UUID;
  v_comment TEXT;
  v_step_order INTEGER;
  v_step_name TEXT;
  v_result public.exam_results%ROWTYPE;
  v_result_status public.result_approval_status;
BEGIN
  IF NEW.entity_type <> 'exam_result'
     OR OLD.status <> 'pending'
     OR NEW.status NOT IN ('pending', 'approved', 'rejected')
     OR (
       NEW.status = OLD.status
       AND NEW.current_step_order IS NOT DISTINCT FROM OLD.current_step_order
     ) THEN
    RETURN NEW;
  END IF;

  v_decision := CASE WHEN NEW.status = 'rejected' THEN 'rejected' ELSE 'approved' END;

  SELECT
    workflow_action.actor_user_id,
    workflow_action.comment,
    workflow_action.step_order,
    step.value->>'step_name'
  INTO v_decider, v_comment, v_step_order, v_step_name
  FROM public.institution_workflow_actions workflow_action
  LEFT JOIN LATERAL jsonb_array_elements(NEW.step_snapshot) AS step(value)
    ON (step.value->>'step_order')::INTEGER = workflow_action.step_order
  WHERE workflow_action.tenant_id = NEW.tenant_id
    AND workflow_action.request_id = NEW.id
    AND workflow_action.step_order = OLD.current_step_order
    AND workflow_action.decision = v_decision
  ORDER BY workflow_action.acted_at DESC
  LIMIT 1;

  IF v_decider IS NULL THEN
    RAISE EXCEPTION 'An exam result workflow step must have a matching approval decision.';
  END IF;

  SELECT result.*
  INTO v_result
  FROM public.exam_results result
  WHERE result.tenant_id = NEW.tenant_id
    AND result.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND OR v_result.status NOT IN ('submitted', 'moderated', 'approved') THEN
    RAISE EXCEPTION 'The linked exam result is no longer awaiting approval.';
  END IF;

  IF v_decision = 'rejected' THEN
    v_result_status := 'submitted';
  ELSIF NEW.status = 'approved' THEN
    v_result_status := 'published';
  ELSIF v_step_order = 1 THEN
    v_result_status := 'moderated';
  ELSE
    v_result_status := 'approved';
  END IF;

  UPDATE public.exam_results
  SET status = v_result_status,
      moderated_by = CASE
        WHEN v_decision = 'rejected' THEN NULL
        WHEN v_result_status = 'moderated' THEN v_decider
        ELSE v_result.moderated_by
      END,
      approved_by = CASE
        WHEN v_decision = 'rejected' THEN NULL
        WHEN v_step_order = 1 THEN NULL
        WHEN v_step_order = 2 THEN v_decider
        ELSE v_result.approved_by
      END,
      published_at = CASE
        WHEN v_result_status = 'published' THEN now()
        WHEN v_decision = 'rejected' THEN NULL
        WHEN v_step_order = 1 THEN NULL
        ELSE v_result.published_at
      END,
      updated_at = now()
  WHERE tenant_id = NEW.tenant_id AND id = NEW.entity_id;

  INSERT INTO public.exam_result_history (
    tenant_id,
    exam_result_id,
    previous_total,
    new_total,
    previous_status,
    new_status,
    change_reason,
    changed_by
  ) VALUES (
    NEW.tenant_id,
    NEW.entity_id,
    v_result.total_score,
    v_result.total_score,
    v_result.status,
    v_result_status,
    CASE
      WHEN v_decision = 'rejected'
        THEN format('Workflow step %s (%s) rejected and returned to submitted: %s', v_step_order, coalesce(v_step_name, 'Approval'), v_comment)
      ELSE format('Workflow step %s (%s) approved: %s', v_step_order, coalesce(v_step_name, 'Approval'), v_comment)
    END,
    v_decider
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_exam_result_workflow_progress
  AFTER UPDATE OF current_step_order, status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_exam_result_workflow_progress();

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
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_module_enabled(p_tenant_id, 'examinations') THEN
    RAISE EXCEPTION 'Active examinations access is required.';
  END IF;

  RETURN QUERY
  SELECT
    result.id,
    result.tenant_id,
    result.exam_session_id,
    result.student_id,
    result.unit_id,
    result.theory_score,
    result.practical_score,
    result.total_score,
    result.grade,
    result.points,
    result.status,
    workflow_request.status,
    workflow_request.current_step_name
  FROM public.exam_results result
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
      AND workflow.code = 'exam_results_approval'
    WHERE request.tenant_id = result.tenant_id
      AND request.entity_type = 'exam_result'
      AND request.entity_id = result.id
    ORDER BY request.submitted_at DESC, request.id DESC
    LIMIT 1
  ) workflow_request ON true
  WHERE result.tenant_id = p_tenant_id
    AND (
      app_security.has_permission(p_tenant_id, 'exams.results.read')
      OR app_security.is_assigned_trainer_for_unit(p_tenant_id, result.unit_id)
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

CREATE OR REPLACE FUNCTION public.update_exam_result_scores(
  p_tenant_id UUID,
  p_result_id UUID,
  p_theory_score NUMERIC,
  p_practical_score NUMERIC,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_result public.exam_results%ROWTYPE;
  v_model public.education_model_type;
  v_theory_score NUMERIC(5, 2);
  v_practical_score NUMERIC(5, 2);
  v_total NUMERIC(5, 2);
  v_grade VARCHAR(10);
  v_points NUMERIC(4, 2);
  v_reason TEXT := trim(coalesce(p_reason, ''));
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR (
       NOT app_security.has_permission(p_tenant_id, 'exams.marks.enter')
       AND NOT app_security.has_permission(p_tenant_id, 'exams.results.approve')
     ) THEN
    RAISE EXCEPTION 'Active examination marks entry or results approval access is required.';
  END IF;
  IF length(v_reason) < 3 OR length(v_reason) > 2000 THEN
    RAISE EXCEPTION 'Enter a result change reason between 3 and 2000 characters.';
  END IF;
  IF p_theory_score IS NOT NULL AND (p_theory_score < 0 OR p_theory_score > 100)
     OR p_practical_score IS NOT NULL AND (p_practical_score < 0 OR p_practical_score > 100) THEN
    RAISE EXCEPTION 'Examination scores must be between 0 and 100.';
  END IF;
  v_theory_score := p_theory_score;
  v_practical_score := p_practical_score;

  SELECT result.*
  INTO v_result
  FROM public.exam_results result
  WHERE result.tenant_id = p_tenant_id
    AND result.id = p_result_id
  FOR UPDATE;

  IF NOT FOUND OR v_result.status = 'archived' THEN
    RAISE EXCEPTION 'The exam result is unavailable for editing.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = p_tenant_id
      AND request.entity_type = 'exam_result'
      AND request.entity_id = p_result_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Scores cannot change while the result is in approval.';
  END IF;

  SELECT institution.education_model
  INTO v_model
  FROM public.institutions institution
  WHERE institution.id = p_tenant_id;

  v_total := CASE
    WHEN v_theory_score IS NOT NULL AND v_practical_score IS NOT NULL
      THEN round((v_theory_score * 0.4 + v_practical_score * 0.6)::NUMERIC, 2)
    ELSE coalesce(v_theory_score, v_practical_score, 0)::NUMERIC
  END;

  IF v_model IN ('secondary', 'primary') THEN
    IF v_total >= 80 THEN
      v_grade := 'EE'; v_points := 4.0;
    ELSIF v_total >= 60 THEN
      v_grade := 'ME'; v_points := 3.0;
    ELSIF v_total >= 40 THEN
      v_grade := 'AE'; v_points := 2.0;
    ELSE
      v_grade := 'BE'; v_points := 1.0;
    END IF;
  ELSIF v_total >= 70 THEN
    v_grade := 'A'; v_points := 4.0;
  ELSIF v_total >= 60 THEN
    v_grade := 'B'; v_points := 3.0;
  ELSIF v_total >= 50 THEN
    v_grade := 'C'; v_points := 2.0;
  ELSIF v_model = 'university' AND v_total >= 40 THEN
    v_grade := 'D'; v_points := 1.0;
  ELSIF v_model = 'university' THEN
    v_grade := 'E'; v_points := 0.0;
  ELSE
    v_grade := 'F'; v_points := 0.0;
  END IF;

  UPDATE public.exam_results
  SET theory_score = v_theory_score,
      practical_score = v_practical_score,
      total_score = v_total,
      grade = v_grade,
      points = v_points,
      status = 'submitted',
      entered_by = v_actor,
      moderated_by = NULL,
      approved_by = NULL,
      published_at = NULL,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_result_id;

  INSERT INTO public.exam_result_history (
    tenant_id,
    exam_result_id,
    previous_total,
    new_total,
    previous_status,
    new_status,
    change_reason,
    changed_by
  ) VALUES (
    p_tenant_id,
    p_result_id,
    v_result.total_score,
    v_total,
    v_result.status,
    'submitted',
    v_reason,
    v_actor
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_exam_result_for_approval(
  p_tenant_id UUID,
  p_result_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_result public.exam_results%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_final_step_permission TEXT;
  v_step_count INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'examinations')
     OR NOT app_security.has_permission(p_tenant_id, 'exams.results.approve') THEN
    RAISE EXCEPTION 'Active exams.results.approve access is required.';
  END IF;

  SELECT result.*
  INTO v_result
  FROM public.exam_results result
  WHERE result.tenant_id = p_tenant_id
    AND result.id = p_result_id
  FOR UPDATE;

  IF NOT FOUND OR v_result.status NOT IN ('submitted', 'moderated', 'approved') THEN
    RAISE EXCEPTION 'Only submitted or previously reviewed examination results can be sent for approval.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'exam_results_approval'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code exam_results_approval before submitting results.';
  END IF;
  v_step_count := jsonb_array_length(v_workflow.steps);
  IF v_step_count < 3 THEN
    RAISE EXCEPTION 'The exam_results_approval workflow must have at least three ordered approval steps.';
  END IF;
  IF v_workflow.request_permission_code <> 'exams.results.approve' THEN
    RAISE EXCEPTION 'The exam_results_approval workflow must use exams.results.approve as its submission permission.';
  END IF;

  SELECT step.value->>'permission_code'
  INTO v_final_step_permission
  FROM jsonb_array_elements(v_workflow.steps) AS step(value)
  ORDER BY (step.value->>'step_order')::INTEGER DESC
  LIMIT 1;

  IF v_final_step_permission <> 'exams.results.approve' THEN
    RAISE EXCEPTION 'The final examination approval step must require exams.results.approve.';
  END IF;

  RETURN public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('Examination result approval %s', p_result_id),
    'Review a submitted examination result in the Examinations module.',
    'exam_result',
    v_result.id
  );
END;
$$;

REVOKE UPDATE ON public.exam_results FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_exam_results(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_exam_result_scores(UUID, UUID, NUMERIC, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_exam_result_for_approval(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_exam_results(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_exam_result_scores(UUID, UUID, NUMERIC, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_exam_result_for_approval(UUID, UUID) TO authenticated;
