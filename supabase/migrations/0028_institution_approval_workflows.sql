INSERT INTO public.permissions (code, module_code, action, description, is_sensitive)
VALUES (
  'institution.workflows.manage',
  'institutions',
  'manage',
  'Configure institution approval workflows',
  true
)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE public.institution_workflow_definitions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(48) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  request_permission_code VARCHAR(100) NOT NULL REFERENCES public.permissions(code),
  steps JSONB NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  CHECK (jsonb_typeof(steps) = 'array'),
  CHECK (version > 0)
);

CREATE TABLE public.institution_workflow_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  workflow_id UUID NOT NULL,
  workflow_version INTEGER NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT NOT NULL,
  entity_type VARCHAR(64) NOT NULL DEFAULT 'general_request',
  entity_id UUID,
  step_snapshot JSONB NOT NULL,
  current_step_order INTEGER,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  submitted_by UUID NOT NULL REFERENCES public.user_profiles(id),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  FOREIGN KEY (tenant_id, workflow_id)
    REFERENCES public.institution_workflow_definitions(tenant_id, id),
  UNIQUE (tenant_id, id),
  CHECK (jsonb_typeof(step_snapshot) = 'array'),
  CHECK (length(trim(title)) BETWEEN 3 AND 180),
  CHECK (length(trim(description)) BETWEEN 3 AND 5000),
  CHECK (current_step_order IS NULL OR current_step_order > 0)
);

CREATE TABLE public.institution_workflow_actions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  request_id UUID NOT NULL,
  step_order INTEGER NOT NULL,
  actor_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  decision VARCHAR(16) NOT NULL CHECK (decision IN ('approved', 'rejected')),
  comment TEXT NOT NULL,
  acted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, request_id)
    REFERENCES public.institution_workflow_requests(tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, request_id, step_order),
  CHECK (step_order > 0),
  CHECK (length(trim(comment)) BETWEEN 3 AND 2000)
);

CREATE INDEX idx_workflow_definitions_active
  ON public.institution_workflow_definitions(tenant_id, is_active);
CREATE INDEX idx_workflow_requests_inbox
  ON public.institution_workflow_requests(tenant_id, status, submitted_at DESC);
CREATE INDEX idx_workflow_requests_submitter
  ON public.institution_workflow_requests(tenant_id, submitted_by, submitted_at DESC);
CREATE UNIQUE INDEX idx_workflow_pending_entity
  ON public.institution_workflow_requests(tenant_id, workflow_id, entity_type, entity_id)
  WHERE status = 'pending' AND entity_id IS NOT NULL;
CREATE INDEX idx_workflow_actions_request
  ON public.institution_workflow_actions(tenant_id, request_id, acted_at);

ALTER TABLE public.institution_workflow_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_workflow_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_workflow_actions ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.institution_workflow_definitions TO authenticated;
GRANT SELECT ON public.institution_workflow_requests TO authenticated;
GRANT SELECT ON public.institution_workflow_actions TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.institution_workflow_definitions FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.institution_workflow_requests FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.institution_workflow_actions FROM anon, authenticated;

CREATE POLICY "workflow_definitions_read_authorized_members"
  ON public.institution_workflow_definitions FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'institution.workflows.manage')
    OR (
      is_active
      AND app_security.has_permission(tenant_id, request_permission_code)
    )
  );

CREATE POLICY "workflow_requests_read_requester_or_manager"
  ON public.institution_workflow_requests FOR SELECT
  USING (
    submitted_by = auth.uid()
    OR app_security.has_permission(tenant_id, 'institution.workflows.manage')
  );

CREATE POLICY "workflow_actions_read_requester_or_manager_or_actor"
  ON public.institution_workflow_actions FOR SELECT
  USING (
    actor_user_id = auth.uid()
    OR app_security.has_permission(tenant_id, 'institution.workflows.manage')
    OR EXISTS (
      SELECT 1
      FROM public.institution_workflow_requests request
      WHERE request.tenant_id = institution_workflow_actions.tenant_id
        AND request.id = institution_workflow_actions.request_id
        AND request.submitted_by = auth.uid()
    )
  );

CREATE OR REPLACE FUNCTION public.list_workflow_permission_catalog(p_tenant_id UUID)
RETURNS TABLE (
  code TEXT,
  module_code TEXT,
  description TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'institution.workflows.manage') THEN
    RAISE EXCEPTION 'Forbidden: institution.workflows.manage permission required.';
  END IF;

  RETURN QUERY
  SELECT permission.code::TEXT, permission.module_code::TEXT, permission.description::TEXT
  FROM public.permissions permission
  WHERE permission.code <> '*'
  ORDER BY permission.module_code, permission.code;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_institution_workflows(p_tenant_id UUID)
RETURNS TABLE (
  workflow_id UUID,
  code TEXT,
  name TEXT,
  description TEXT,
  request_permission_code TEXT,
  steps JSONB,
  version INTEGER,
  is_active BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) THEN
    RAISE EXCEPTION 'An active institution membership is required.';
  END IF;

  RETURN QUERY
  SELECT
    workflow.id,
    workflow.code::TEXT,
    workflow.name::TEXT,
    workflow.description::TEXT,
    workflow.request_permission_code::TEXT,
    workflow.steps,
    workflow.version,
    workflow.is_active
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND (
      app_security.has_permission(p_tenant_id, 'institution.workflows.manage')
      OR (
        workflow.is_active
        AND app_security.has_permission(p_tenant_id, workflow.request_permission_code)
      )
    )
  ORDER BY workflow.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_institution_workflow(
  p_tenant_id UUID,
  p_workflow_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_description TEXT,
  p_request_permission_code TEXT,
  p_steps JSONB,
  p_is_active BOOLEAN
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_workflow_id UUID;
  v_code TEXT := lower(trim(coalesce(p_code, '')));
  v_name TEXT := trim(coalesce(p_name, ''));
  v_request_permission_code TEXT := trim(coalesce(p_request_permission_code, ''));
  v_step JSONB;
  v_step_order BIGINT;
  v_index BIGINT;
  v_step_name TEXT;
  v_permission_code TEXT;
  v_office_text TEXT;
  v_office_id UUID;
  v_normalized_steps JSONB := '[]'::JSONB;
  v_old_values JSONB;
  v_new_values JSONB;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'institution.workflows.manage') THEN
    RAISE EXCEPTION 'Forbidden: institution.workflows.manage permission required.';
  END IF;
  PERFORM 1 FROM public.institutions WHERE id = p_tenant_id FOR UPDATE;
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'An authenticated user is required.';
  END IF;
  IF v_code !~ '^[a-z][a-z0-9_-]{1,47}$' OR length(v_name) < 3 THEN
    RAISE EXCEPTION 'Workflow code and name are required; code must be 2-48 lowercase letters, numbers, underscores, or hyphens.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.permissions permission
    WHERE permission.code = v_request_permission_code AND permission.code <> '*'
  ) THEN
    RAISE EXCEPTION 'Select a valid request permission.';
  END IF;
  IF p_steps IS NULL OR jsonb_typeof(p_steps) <> 'array' THEN
    RAISE EXCEPTION 'A workflow must have a JSON array of approval steps.';
  END IF;
  IF jsonb_array_length(p_steps) < 1 OR jsonb_array_length(p_steps) > 10 THEN
    RAISE EXCEPTION 'A workflow must have between 1 and 10 approval steps.';
  END IF;

  FOR v_step, v_index IN
    SELECT step.value, step.ordinality
    FROM jsonb_array_elements(p_steps) WITH ORDINALITY AS step(value, ordinality)
  LOOP
    IF jsonb_typeof(v_step) <> 'object'
       OR coalesce(v_step->>'step_order', '') !~ '^[0-9]{1,2}$' THEN
      RAISE EXCEPTION 'Each approval step must have a valid sequential order.';
    END IF;

    v_step_order := (v_step->>'step_order')::BIGINT;
    v_step_name := trim(coalesce(v_step->>'step_name', ''));
    v_permission_code := trim(coalesce(v_step->>'permission_code', ''));
    v_office_text := nullif(trim(coalesce(v_step->>'office_id', '')), '');

    IF v_step_order <> v_index OR length(v_step_name) < 2 OR length(v_step_name) > 120 THEN
      RAISE EXCEPTION 'Approval steps must be sequential and have a name between 2 and 120 characters.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.permissions permission
      WHERE permission.code = v_permission_code AND permission.code <> '*'
    ) THEN
      RAISE EXCEPTION 'Every step must use a valid non-wildcard permission.';
    END IF;

    v_office_id := NULL;
    IF v_office_text IS NOT NULL THEN
      IF v_office_text !~ '^[0-9a-fA-F-]{36}$' THEN
        RAISE EXCEPTION 'An approval step contains an invalid office ID.';
      END IF;
      v_office_id := v_office_text::UUID;
      IF NOT EXISTS (
        SELECT 1 FROM public.institution_offices office
        WHERE office.tenant_id = p_tenant_id AND office.id = v_office_id AND office.is_active
      ) THEN
        RAISE EXCEPTION 'An approval step office must be active and belong to this institution.';
      END IF;
    END IF;

    v_normalized_steps := v_normalized_steps || jsonb_build_array(
      jsonb_build_object(
        'step_order', v_step_order,
        'step_name', v_step_name,
        'permission_code', v_permission_code,
        'office_id', v_office_id
      )
    );
  END LOOP;

  IF p_workflow_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'code', workflow.code,
      'name', workflow.name,
      'description', workflow.description,
      'request_permission_code', workflow.request_permission_code,
      'steps', workflow.steps,
      'is_active', workflow.is_active
    )
    INTO v_old_values
    FROM public.institution_workflow_definitions workflow
    WHERE workflow.tenant_id = p_tenant_id AND workflow.id = p_workflow_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The workflow does not belong to this institution.';
    END IF;

    UPDATE public.institution_workflow_definitions
    SET code = v_code,
        name = v_name,
        description = nullif(trim(coalesce(p_description, '')), ''),
        request_permission_code = v_request_permission_code,
        steps = v_normalized_steps,
        version = version + 1,
        is_active = coalesce(p_is_active, true),
        updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_workflow_id
    RETURNING id INTO v_workflow_id;
  ELSE
    INSERT INTO public.institution_workflow_definitions (
      tenant_id, code, name, description, request_permission_code, steps, is_active, created_by
    ) VALUES (
      p_tenant_id, v_code, v_name, nullif(trim(coalesce(p_description, '')), ''),
      v_request_permission_code, v_normalized_steps, coalesce(p_is_active, true), v_actor
    )
    RETURNING id INTO v_workflow_id;
  END IF;

  SELECT role.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.user_id = v_actor
    AND membership.status = 'active'
  LIMIT 1;

  SELECT jsonb_build_object(
    'code', workflow.code,
    'name', workflow.name,
    'description', workflow.description,
    'request_permission_code', workflow.request_permission_code,
    'steps', workflow.steps,
    'is_active', workflow.is_active,
    'version', workflow.version
  )
  INTO v_new_values
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id AND workflow.id = v_workflow_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    coalesce(v_actor_role, 'institution_workflow_manager'),
    CASE WHEN p_workflow_id IS NULL THEN 'workflow.definition_created' ELSE 'workflow.definition_updated' END,
    'institutions',
    'institution_workflow_definition',
    v_workflow_id,
    v_old_values,
    v_new_values,
    true
  );

  RETURN v_workflow_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institution_workflow_request(
  p_tenant_id UUID,
  p_workflow_id UUID,
  p_title TEXT,
  p_description TEXT,
  p_entity_type TEXT DEFAULT 'general_request',
  p_entity_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_request_id UUID;
  v_entity_type TEXT := lower(trim(coalesce(p_entity_type, 'general_request')));
  v_title TEXT := trim(coalesce(p_title, ''));
  v_description TEXT := trim(coalesce(p_description, ''));
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  SELECT * INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id AND workflow.id = p_workflow_id AND workflow.is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The workflow is unavailable or inactive.';
  END IF;
  IF NOT app_security.has_permission(p_tenant_id, v_workflow.request_permission_code) THEN
    RAISE EXCEPTION 'You do not have permission to submit this workflow request.';
  END IF;
  IF length(v_title) < 3 OR length(v_title) > 180
     OR length(v_description) < 3 OR length(v_description) > 5000 THEN
    RAISE EXCEPTION 'Request title must be 3-180 characters and description 3-5000 characters.';
  END IF;
  IF v_entity_type !~ '^[a-z][a-z0-9_]{1,63}$' THEN
    RAISE EXCEPTION 'The request reference type is invalid.';
  END IF;

  INSERT INTO public.institution_workflow_requests (
    tenant_id, workflow_id, workflow_version, title, description,
    entity_type, entity_id, step_snapshot, current_step_order, submitted_by
  ) VALUES (
    p_tenant_id, p_workflow_id, v_workflow.version, v_title, v_description,
    v_entity_type, p_entity_id, v_workflow.steps, 1, v_actor
  )
  RETURNING id INTO v_request_id;

  SELECT role.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.user_id = v_actor
    AND membership.status = 'active'
  LIMIT 1;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    coalesce(v_actor_role, 'workflow_requester'),
    'workflow.request_submitted',
    'institutions',
    'institution_workflow_request',
    v_request_id,
    jsonb_build_object(
      'workflow_id', p_workflow_id,
      'workflow_version', v_workflow.version,
      'title', v_title,
      'entity_type', v_entity_type,
      'entity_id', p_entity_id
    ),
    false
  );

  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_institution_workflow_inbox(p_tenant_id UUID)
RETURNS TABLE (
  request_id UUID,
  workflow_name TEXT,
  title TEXT,
  description TEXT,
  submitted_by UUID,
  submitter_name TEXT,
  submitted_at TIMESTAMPTZ,
  current_step_order INTEGER,
  current_step_name TEXT,
  entity_type TEXT,
  entity_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id) THEN
    RAISE EXCEPTION 'An authenticated active institution member is required.';
  END IF;

  RETURN QUERY
  SELECT
    request.id,
    workflow.name::TEXT,
    request.title::TEXT,
    request.description::TEXT,
    request.submitted_by,
    submitter.full_name::TEXT,
    request.submitted_at,
    request.current_step_order,
    step.value->>'step_name',
    request.entity_type::TEXT,
    request.entity_id
  FROM public.institution_workflow_requests request
  JOIN public.institution_workflow_definitions workflow
    ON workflow.tenant_id = request.tenant_id AND workflow.id = request.workflow_id
  JOIN public.user_profiles submitter ON submitter.id = request.submitted_by
  CROSS JOIN LATERAL jsonb_array_elements(request.step_snapshot) AS step(value)
  WHERE request.tenant_id = p_tenant_id
    AND request.status = 'pending'
    AND request.current_step_order = (step.value->>'step_order')::INTEGER
    AND app_security.has_permission(p_tenant_id, step.value->>'permission_code')
    AND (
      coalesce(step.value->>'office_id', '') = ''
      OR EXISTS (
        SELECT 1
        FROM public.tenant_memberships membership
        JOIN public.tenant_membership_org_assignments assignment
          ON assignment.tenant_id = membership.tenant_id AND assignment.membership_id = membership.id
        WHERE membership.tenant_id = p_tenant_id
          AND membership.user_id = v_actor
          AND membership.status = 'active'
          AND assignment.office_id = (step.value->>'office_id')::UUID
      )
    )
    AND request.submitted_by <> v_actor
    AND NOT EXISTS (
      SELECT 1
      FROM public.institution_workflow_actions prior_action
      WHERE prior_action.tenant_id = request.tenant_id
        AND prior_action.request_id = request.id
        AND prior_action.actor_user_id = v_actor
    )
  ORDER BY request.submitted_at;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_my_institution_workflow_requests(p_tenant_id UUID)
RETURNS TABLE (
  request_id UUID,
  workflow_name TEXT,
  title TEXT,
  description TEXT,
  status TEXT,
  current_step_name TEXT,
  submitted_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  actions JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id) THEN
    RAISE EXCEPTION 'An authenticated active institution member is required.';
  END IF;

  RETURN QUERY
  SELECT
    request.id,
    workflow.name::TEXT,
    request.title::TEXT,
    request.description::TEXT,
    request.status::TEXT,
    current_step.value->>'step_name',
    request.submitted_at,
    request.completed_at,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'step_order', action.step_order,
        'decision', action.decision,
        'comment', action.comment,
        'actor_name', actor.full_name,
        'acted_at', action.acted_at
      ) ORDER BY action.step_order)
      FROM public.institution_workflow_actions action
      JOIN public.user_profiles actor ON actor.id = action.actor_user_id
      WHERE action.tenant_id = request.tenant_id AND action.request_id = request.id
    ), '[]'::JSONB)
  FROM public.institution_workflow_requests request
  JOIN public.institution_workflow_definitions workflow
    ON workflow.tenant_id = request.tenant_id AND workflow.id = request.workflow_id
  LEFT JOIN LATERAL jsonb_array_elements(request.step_snapshot) AS current_step(value)
    ON request.current_step_order = (current_step.value->>'step_order')::INTEGER
  WHERE request.tenant_id = p_tenant_id AND request.submitted_by = v_actor
  ORDER BY request.submitted_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_institution_workflow_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_decision TEXT,
  p_comment TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_request public.institution_workflow_requests%ROWTYPE;
  v_step JSONB;
  v_office_id UUID;
  v_comment TEXT := trim(coalesce(p_comment, ''));
  v_next_step_order INTEGER;
  v_status TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Decision must be approved or rejected.';
  END IF;
  IF length(v_comment) < 3 OR length(v_comment) > 2000 THEN
    RAISE EXCEPTION 'Enter a decision comment between 3 and 2000 characters.';
  END IF;

  SELECT * INTO v_request
  FROM public.institution_workflow_requests request
  WHERE request.tenant_id = p_tenant_id AND request.id = p_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'The pending workflow request was not found.';
  END IF;
  IF v_request.submitted_by = v_actor THEN
    RAISE EXCEPTION 'You cannot approve or reject your own request.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_actions prior_action
    WHERE prior_action.tenant_id = p_tenant_id
      AND prior_action.request_id = p_request_id
      AND prior_action.actor_user_id = v_actor
  ) THEN
    RAISE EXCEPTION 'A staff member can decide only one step in the same request.';
  END IF;

  SELECT step.value INTO v_step
  FROM jsonb_array_elements(v_request.step_snapshot) AS step(value)
  WHERE (step.value->>'step_order')::INTEGER = v_request.current_step_order;
  IF v_step IS NULL THEN
    RAISE EXCEPTION 'The workflow request has an invalid current approval step.';
  END IF;
  IF NOT app_security.has_permission(p_tenant_id, v_step->>'permission_code') THEN
    RAISE EXCEPTION 'You do not have permission to decide the current workflow step.';
  END IF;
  IF nullif(v_step->>'office_id', '') IS NOT NULL THEN
    v_office_id := (v_step->>'office_id')::UUID;
    IF NOT EXISTS (
      SELECT 1
      FROM public.tenant_memberships membership
      JOIN public.tenant_membership_org_assignments assignment
        ON assignment.tenant_id = membership.tenant_id AND assignment.membership_id = membership.id
      WHERE membership.tenant_id = p_tenant_id
        AND membership.user_id = v_actor
        AND membership.status = 'active'
        AND assignment.office_id = v_office_id
    ) THEN
      RAISE EXCEPTION 'This approval step is restricted to members assigned to its office.';
    END IF;
  END IF;

  INSERT INTO public.institution_workflow_actions (
    tenant_id, request_id, step_order, actor_user_id, decision, comment
  ) VALUES (
    p_tenant_id, p_request_id, v_request.current_step_order, v_actor, p_decision, v_comment
  );

  IF p_decision = 'rejected' THEN
    v_status := 'rejected';
    v_next_step_order := NULL;
  ELSE
    SELECT min((step.value->>'step_order')::INTEGER)
    INTO v_next_step_order
    FROM jsonb_array_elements(v_request.step_snapshot) AS step(value)
    WHERE (step.value->>'step_order')::INTEGER > v_request.current_step_order;
    v_status := CASE WHEN v_next_step_order IS NULL THEN 'approved' ELSE 'pending' END;
  END IF;

  UPDATE public.institution_workflow_requests
  SET current_step_order = v_next_step_order,
      status = v_status,
      completed_at = CASE WHEN v_status = 'pending' THEN NULL ELSE now() END
  WHERE tenant_id = p_tenant_id AND id = p_request_id;

  SELECT role.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.user_id = v_actor
    AND membership.status = 'active'
  LIMIT 1;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, new_values, reason, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    coalesce(v_actor_role, 'workflow_approver'),
    'workflow.request_' || p_decision,
    'institutions',
    'institution_workflow_request',
    p_request_id,
    jsonb_build_object(
      'decision', p_decision,
      'step_order', v_request.current_step_order,
      'status', v_status,
      'next_step_order', v_next_step_order
    ),
    v_comment,
    false
  );

  RETURN jsonb_build_object(
    'request_id', p_request_id,
    'decision', p_decision,
    'status', v_status,
    'next_step_order', v_next_step_order
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_institution_workflow_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_role TEXT;
  v_request public.institution_workflow_requests%ROWTYPE;
  v_reason TEXT := trim(coalesce(p_reason, ''));
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id) THEN
    RAISE EXCEPTION 'An active institution membership is required.';
  END IF;
  IF length(v_reason) < 3 OR length(v_reason) > 1000 THEN
    RAISE EXCEPTION 'Enter a cancellation reason between 3 and 1000 characters.';
  END IF;

  SELECT * INTO v_request
  FROM public.institution_workflow_requests request
  WHERE request.tenant_id = p_tenant_id AND request.id = p_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'pending' THEN
    RAISE EXCEPTION 'The pending workflow request was not found.';
  END IF;
  IF v_request.submitted_by <> v_actor
     AND NOT app_security.has_permission(p_tenant_id, 'institution.workflows.manage') THEN
    RAISE EXCEPTION 'Only the requester or a workflow manager can cancel this request.';
  END IF;

  UPDATE public.institution_workflow_requests
  SET status = 'cancelled', current_step_order = NULL, completed_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_request_id;

  SELECT role.code::TEXT INTO v_actor_role
  FROM public.tenant_memberships membership
  JOIN public.tenant_roles role ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE membership.tenant_id = p_tenant_id
    AND membership.user_id = v_actor
    AND membership.status = 'active'
  LIMIT 1;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, new_values, reason
  ) VALUES (
    p_tenant_id,
    v_actor,
    coalesce(v_actor_role, 'workflow_requester'),
    'workflow.request_cancelled',
    'institutions',
    'institution_workflow_request',
    p_request_id,
    jsonb_build_object('status', 'cancelled'),
    v_reason
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_workflow_permission_catalog(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_institution_workflows(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_institution_workflow(UUID, UUID, TEXT, TEXT, TEXT, TEXT, JSONB, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institution_workflow_request(UUID, UUID, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_institution_workflow_inbox(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_my_institution_workflow_requests(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_institution_workflow_request(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_institution_workflow_request(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_workflow_permission_catalog(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_institution_workflows(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_institution_workflow(UUID, UUID, TEXT, TEXT, TEXT, TEXT, JSONB, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_institution_workflow_request(UUID, UUID, TEXT, TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_institution_workflow_inbox(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_institution_workflow_requests(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_institution_workflow_request(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_institution_workflow_request(UUID, UUID, TEXT) TO authenticated;
