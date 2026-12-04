CREATE OR REPLACE FUNCTION public.record_cbet_outcome_with_evidence(
  p_tenant_id UUID,
  p_record_id UUID,
  p_outcome public.cbet_outcome,
  p_evidence_description TEXT,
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
  v_evidence TEXT := NULLIF(trim(COALESCE(p_evidence_description, '')), '');
  v_remarks TEXT := trim(COALESCE(p_trainer_remarks, ''));
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'cbet')
     OR NOT app_security.has_permission(p_tenant_id, 'cbet.assess') THEN
    RAISE EXCEPTION 'Active cbet.assess access is required.';
  END IF;
  IF p_outcome IS NULL
     OR length(v_remarks) < 3
     OR length(v_remarks) > 5000
     OR length(COALESCE(v_evidence, '')) > 10000 THEN
    RAISE EXCEPTION 'Enter a valid outcome, trainer remarks (3-5,000 characters), and evidence description (up to 10,000 characters).';
  END IF;
  IF p_outcome IN ('competent', 'not_yet_competent')
     AND length(COALESCE(v_evidence, '')) < 3 THEN
    RAISE EXCEPTION 'Competent and not-yet-competent outcomes require documented assessment evidence.';
  END IF;

  SELECT assessment.* INTO v_assessment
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
    RAISE EXCEPTION 'The assessment cannot change while moderation is in progress.';
  END IF;

  v_moderation_status := CASE WHEN p_outcome = 'competent' THEN 'pending' ELSE 'not_required' END;
  UPDATE public.cbet_learner_assessments
  SET outcome = p_outcome,
      evidence_description = v_evidence,
      trainer_remarks = v_remarks,
      assessed_by = v_actor,
      assessed_at = now(),
      moderation_status = v_moderation_status,
      moderated_by = NULL,
      moderated_at = NULL,
      moderation_notes = NULL,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_record_id;

  SELECT role.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role
    ON role.tenant_id = membership.tenant_id
   AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.user_id = v_actor
    AND membership.status = 'active'
  LIMIT 1;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, COALESCE(v_actor_role, 'cbet_assessor'),
    'cbet.outcome_updated', 'cbet', 'cbet_learner_assessment',
    p_record_id,
    jsonb_build_object(
      'outcome', v_assessment.outcome,
      'evidence_description', v_assessment.evidence_description,
      'trainer_remarks', v_assessment.trainer_remarks,
      'moderation_status', v_assessment.moderation_status
    ),
    jsonb_build_object(
      'outcome', p_outcome,
      'evidence_description', v_evidence,
      'trainer_remarks', v_remarks,
      'moderation_status', v_moderation_status
    ),
    v_remarks,
    false
  );
END;
$$;

REVOKE ALL ON FUNCTION public.record_cbet_competency_outcome(UUID, UUID, public.cbet_outcome, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_cbet_outcome_with_evidence(UUID, UUID, public.cbet_outcome, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_cbet_outcome_with_evidence(UUID, UUID, public.cbet_outcome, TEXT, TEXT) TO authenticated;
