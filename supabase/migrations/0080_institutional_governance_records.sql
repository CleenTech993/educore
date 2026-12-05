CREATE TABLE public.institutional_reference_sequences (
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  prefix VARCHAR(8) NOT NULL,
  calendar_year INTEGER NOT NULL,
  last_number BIGINT NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  PRIMARY KEY (tenant_id, prefix, calendar_year)
);

CREATE TABLE public.institutional_leadership_activity (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  entity_type VARCHAR(32) NOT NULL,
  entity_id UUID NOT NULL,
  action VARCHAR(48) NOT NULL,
  summary TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.institutional_meetings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  reference_number VARCHAR(40) NOT NULL,
  meeting_type VARCHAR(32) NOT NULL
    CHECK (meeting_type IN ('executive_management', 'academic_board', 'student_affairs', 'finance_procurement', 'committee', 'special', 'emergency', 'other')),
  title VARCHAR(200) NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL,
  venue VARCHAR(250),
  chair_membership_id UUID,
  secretary_membership_id UUID,
  agenda TEXT NOT NULL DEFAULT '',
  minutes TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'minutes_draft', 'submitted', 'approved', 'cancelled')),
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  updated_by UUID NOT NULL REFERENCES public.user_profiles(id),
  minutes_approved_by UUID REFERENCES public.user_profiles(id),
  minutes_approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, reference_number),
  FOREIGN KEY (tenant_id, chair_membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, secretary_membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (status = 'approved' AND minutes_approved_by IS NOT NULL AND minutes_approved_at IS NOT NULL)
    OR (status <> 'approved' AND minutes_approved_by IS NULL AND minutes_approved_at IS NULL)
  ),
  CHECK (status NOT IN ('submitted', 'approved') OR length(btrim(COALESCE(minutes, ''))) >= 20)
);

CREATE TABLE public.institutional_meeting_attendees (
  tenant_id UUID NOT NULL,
  meeting_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  attendance_status VARCHAR(16) NOT NULL DEFAULT 'invited'
    CHECK (attendance_status IN ('invited', 'present', 'absent', 'apology')),
  note TEXT,
  PRIMARY KEY (tenant_id, meeting_id, membership_id),
  FOREIGN KEY (tenant_id, meeting_id)
    REFERENCES public.institutional_meetings(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.institutional_meeting_resolutions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  meeting_id UUID NOT NULL,
  reference_number VARCHAR(40) NOT NULL,
  resolution TEXT NOT NULL CHECK (length(btrim(resolution)) BETWEEN 5 AND 4000),
  assigned_office_id UUID,
  assigned_membership_id UUID,
  due_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'submitted_for_review', 'completed', 'cancelled')),
  progress_summary TEXT NOT NULL DEFAULT '',
  completed_by UUID REFERENCES public.user_profiles(id),
  completed_at TIMESTAMPTZ,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, reference_number),
  FOREIGN KEY (tenant_id, meeting_id)
    REFERENCES public.institutional_meetings(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, assigned_office_id)
    REFERENCES public.institution_offices(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (status = 'completed' AND completed_by IS NOT NULL AND completed_at IS NOT NULL)
    OR (status <> 'completed' AND completed_by IS NULL AND completed_at IS NULL)
  )
);

CREATE TABLE public.institutional_directives (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  reference_number VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  directive TEXT NOT NULL CHECK (length(btrim(directive)) BETWEEN 5 AND 5000),
  priority VARCHAR(12) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assigned_office_id UUID,
  assigned_membership_id UUID,
  due_date DATE,
  status VARCHAR(24) NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued', 'acknowledged', 'in_progress', 'submitted_for_review', 'completed', 'cancelled')),
  progress_summary TEXT NOT NULL DEFAULT '',
  issued_by UUID NOT NULL REFERENCES public.user_profiles(id),
  completed_by UUID REFERENCES public.user_profiles(id),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, reference_number),
  FOREIGN KEY (tenant_id, assigned_office_id)
    REFERENCES public.institution_offices(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (status = 'completed' AND completed_by IS NOT NULL AND completed_at IS NOT NULL)
    OR (status <> 'completed' AND completed_by IS NULL AND completed_at IS NULL)
  )
);

CREATE TABLE public.institutional_decisions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  reference_number VARCHAR(40) NOT NULL,
  meeting_id UUID,
  title VARCHAR(200) NOT NULL,
  recommendation TEXT NOT NULL CHECK (length(btrim(recommendation)) BETWEEN 5 AND 4000),
  financial_implications_kes NUMERIC(14, 2) NOT NULL DEFAULT 0
    CHECK (financial_implications_kes >= 0),
  outcome VARCHAR(20) NOT NULL
    CHECK (outcome IN ('recommendation', 'approved', 'rejected', 'referred', 'noted')),
  outcome_notes TEXT NOT NULL,
  workflow_request_id UUID,
  source_entity_type VARCHAR(64),
  source_entity_id UUID,
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, reference_number),
  FOREIGN KEY (tenant_id, meeting_id)
    REFERENCES public.institutional_meetings(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, workflow_request_id)
    REFERENCES public.institution_workflow_requests(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (outcome IN ('approved', 'rejected') AND workflow_request_id IS NOT NULL)
    OR outcome NOT IN ('approved', 'rejected')
  ),
  CHECK ((source_entity_type IS NULL) = (source_entity_id IS NULL))
);

CREATE TABLE public.institutional_governance_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  entity_type VARCHAR(32) NOT NULL,
  entity_id UUID NOT NULL,
  previous_status VARCHAR(24),
  new_status VARCHAR(24) NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  changed_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX institutional_meetings_schedule
  ON public.institutional_meetings (tenant_id, scheduled_at DESC);
CREATE INDEX institutional_resolutions_assignment_due
  ON public.institutional_meeting_resolutions (tenant_id, assigned_membership_id, due_date, status);
CREATE INDEX institutional_directives_assignment_due
  ON public.institutional_directives (tenant_id, assigned_membership_id, due_date, status);
CREATE INDEX institutional_decisions_recent
  ON public.institutional_decisions (tenant_id, recorded_at DESC);
CREATE INDEX institutional_governance_history_entity
  ON public.institutional_governance_history (tenant_id, entity_type, entity_id, changed_at DESC);

ALTER TABLE public.institutional_leadership_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_meeting_attendees ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_meeting_resolutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_directives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutional_governance_history ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON
  public.institutional_leadership_activity,
  public.institutional_meetings,
  public.institutional_meeting_attendees,
  public.institutional_meeting_resolutions,
  public.institutional_directives,
  public.institutional_decisions,
  public.institutional_governance_history
TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON
  public.institutional_leadership_activity,
  public.institutional_meetings,
  public.institutional_meeting_attendees,
  public.institutional_meeting_resolutions,
  public.institutional_directives,
  public.institutional_decisions,
  public.institutional_governance_history
FROM PUBLIC, anon, authenticated;

CREATE POLICY institutional_meetings_read
  ON public.institutional_meetings FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'leadership.meetings.manage')
    OR app_security.has_permission(tenant_id, 'leadership.meetings.approve')
    OR app_security.has_permission(tenant_id, 'leadership.executive.view')
    OR (
      app_security.has_permission(tenant_id, 'leadership.meetings.secretariat')
      AND (
        created_by = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.tenant_memberships membership
          WHERE membership.tenant_id = institutional_meetings.tenant_id
            AND membership.id = institutional_meetings.secretary_membership_id
            AND membership.user_id = auth.uid()
            AND membership.status = 'active'
        )
      )
    )
    OR (
      meeting_type = 'academic_board'
      AND app_security.has_permission(tenant_id, 'leadership.academics.view')
    )
    OR (
      meeting_type IN ('executive_management', 'finance_procurement')
      AND app_security.has_permission(tenant_id, 'leadership.administration.view')
    )
    OR (
      meeting_type = 'student_affairs'
      AND app_security.has_permission(tenant_id, 'leadership.student_affairs.view')
    )
    OR app_security.has_permission(tenant_id, 'leadership.meetings.view')
  );
CREATE POLICY institutional_meeting_attendees_read
  ON public.institutional_meeting_attendees FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'leadership.meetings.manage')
    OR app_security.has_permission(tenant_id, 'leadership.meetings.approve')
    OR app_security.has_permission(tenant_id, 'leadership.executive.view')
    OR EXISTS (
      SELECT 1
      FROM public.institutional_meetings meeting
      WHERE meeting.tenant_id = institutional_meeting_attendees.tenant_id
        AND meeting.id = institutional_meeting_attendees.meeting_id
        AND (
          (
            meeting.meeting_type = 'academic_board'
            AND app_security.has_permission(meeting.tenant_id, 'leadership.academics.view')
          )
          OR (
            meeting.meeting_type IN ('executive_management', 'finance_procurement')
            AND app_security.has_permission(meeting.tenant_id, 'leadership.administration.view')
          )
          OR (
            meeting.meeting_type = 'student_affairs'
            AND app_security.has_permission(meeting.tenant_id, 'leadership.student_affairs.view')
          )
          OR app_security.has_permission(meeting.tenant_id, 'leadership.meetings.view')
          OR (
            app_security.has_permission(meeting.tenant_id, 'leadership.meetings.secretariat')
            AND (
              meeting.created_by = auth.uid()
              OR EXISTS (
                SELECT 1 FROM public.tenant_memberships membership
                WHERE membership.tenant_id = meeting.tenant_id
                  AND membership.id = meeting.secretary_membership_id
                  AND membership.user_id = auth.uid()
                  AND membership.status = 'active'
              )
            )
          )
        )
    )
  );
CREATE POLICY institutional_meeting_resolutions_read
  ON public.institutional_meeting_resolutions FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'leadership.meetings.manage')
    OR app_security.has_permission(tenant_id, 'leadership.directives.manage')
    OR EXISTS (
      SELECT 1
      FROM public.tenant_memberships membership
      WHERE membership.tenant_id = institutional_meeting_resolutions.tenant_id
        AND membership.id = institutional_meeting_resolutions.assigned_membership_id
        AND membership.user_id = auth.uid()
        AND membership.status = 'active'
    )
    OR EXISTS (
      SELECT 1
      FROM public.tenant_membership_org_assignments assignment
      JOIN public.tenant_memberships membership
        ON membership.tenant_id = assignment.tenant_id
        AND membership.id = assignment.membership_id
      WHERE assignment.tenant_id = institutional_meeting_resolutions.tenant_id
        AND assignment.office_id = institutional_meeting_resolutions.assigned_office_id
        AND membership.user_id = auth.uid()
        AND membership.status = 'active'
    )
  );
CREATE POLICY institutional_directives_read
  ON public.institutional_directives FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'leadership.directives.manage')
    OR EXISTS (
      SELECT 1
      FROM public.tenant_memberships membership
      WHERE membership.tenant_id = institutional_directives.tenant_id
        AND membership.id = institutional_directives.assigned_membership_id
        AND membership.user_id = auth.uid()
        AND membership.status = 'active'
    )
    OR EXISTS (
      SELECT 1
      FROM public.tenant_membership_org_assignments assignment
      JOIN public.tenant_memberships membership
        ON membership.tenant_id = assignment.tenant_id
        AND membership.id = assignment.membership_id
      WHERE assignment.tenant_id = institutional_directives.tenant_id
        AND assignment.office_id = institutional_directives.assigned_office_id
        AND membership.user_id = auth.uid()
        AND membership.status = 'active'
    )
  );
CREATE POLICY institutional_decisions_read
  ON public.institutional_decisions FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'leadership.decisions.manage')
    OR app_security.has_permission(tenant_id, 'leadership.executive.view')
  );
CREATE POLICY institutional_leadership_activity_read
  ON public.institutional_leadership_activity FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'leadership.decisions.manage')
    OR app_security.has_permission(tenant_id, 'leadership.directives.manage')
    OR app_security.has_permission(tenant_id, 'leadership.meetings.manage')
    OR app_security.has_permission(tenant_id, 'leadership.meetings.approve')
  );
CREATE POLICY institutional_governance_history_read
  ON public.institutional_governance_history FOR SELECT
  USING (
    app_security.has_permission(tenant_id, 'leadership.decisions.manage')
    OR app_security.has_permission(tenant_id, 'leadership.directives.manage')
    OR app_security.has_permission(tenant_id, 'leadership.meetings.manage')
    OR app_security.has_permission(tenant_id, 'leadership.meetings.approve')
  );

CREATE OR REPLACE FUNCTION app_security.next_institutional_reference(
  p_tenant_id UUID,
  p_prefix VARCHAR
)
RETURNS VARCHAR
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
  v_number BIGINT;
BEGIN
  INSERT INTO public.institutional_reference_sequences (tenant_id, prefix, calendar_year, last_number)
  VALUES (p_tenant_id, p_prefix, v_year, 1)
  ON CONFLICT (tenant_id, prefix, calendar_year)
  DO UPDATE SET last_number = institutional_reference_sequences.last_number + 1
  RETURNING last_number INTO v_number;

  RETURN p_prefix || '-' || v_year::TEXT || '-' || lpad(v_number::TEXT, 5, '0');
END;
$$;

CREATE OR REPLACE FUNCTION app_security.log_institutional_activity(
  p_tenant_id UUID,
  p_entity_type VARCHAR,
  p_entity_id UUID,
  p_action VARCHAR,
  p_summary TEXT,
  p_details JSONB DEFAULT '{}'::jsonb
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.institutional_leadership_activity (
    tenant_id, entity_type, entity_id, action, summary, details, actor_user_id
  ) VALUES (
    p_tenant_id, p_entity_type, p_entity_id, p_action, p_summary,
    COALESCE(p_details, '{}'::jsonb), auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.get_leadership_dashboard(p_tenant_id UUID)
RETURNS TABLE (
  total_students BIGINT,
  total_staff BIGINT,
  active_programmes BIGINT,
  active_departments BIGINT,
  pending_admissions BIGINT,
  pending_procurement_requisitions BIGINT,
  pending_approvals BIGINT,
  total_billed_kes NUMERIC,
  total_collected_kes NUMERIC,
  cbet_competent_rate_pct NUMERIC,
  open_directives BIGINT,
  overdue_directives BIGINT,
  upcoming_meetings BIGINT,
  open_welfare_cases BIGINT,
  pending_welfare_requests BIGINT,
  active_student_clubs BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'leadership.dashboard.view') THEN
    RAISE EXCEPTION 'Leadership dashboard permission is required.';
  END IF;

  RETURN QUERY
  SELECT
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'students')
      THEN (SELECT count(*) FROM public.students student WHERE student.tenant_id = p_tenant_id)
      ELSE 0 END,
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'hr')
          AND (
            app_security.has_permission(p_tenant_id, 'leadership.executive.view')
            OR app_security.has_permission(p_tenant_id, 'leadership.administration.view')
          )
      THEN (SELECT count(*) FROM public.staff_profiles staff WHERE staff.tenant_id = p_tenant_id)
      ELSE 0 END,
    (SELECT count(*) FROM public.programmes programme
      WHERE programme.tenant_id = p_tenant_id AND programme.is_active),
    (SELECT count(*) FROM public.departments department
      WHERE department.tenant_id = p_tenant_id AND department.is_active),
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'admissions')
          AND (
            app_security.has_permission(p_tenant_id, 'leadership.executive.view')
            OR app_security.has_permission(p_tenant_id, 'leadership.administration.view')
            OR app_security.has_permission(p_tenant_id, 'leadership.academics.view')
          )
      THEN (
        SELECT count(*) FROM public.admission_applications application
        WHERE application.tenant_id = p_tenant_id
          AND application.status::TEXT IN ('submitted', 'under_verification', 'departmental_review')
      )
      ELSE 0 END,
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'inventory')
          AND (
            app_security.has_permission(p_tenant_id, 'leadership.executive.view')
            OR app_security.has_permission(p_tenant_id, 'leadership.administration.view')
          )
      THEN (
        SELECT count(*) FROM public.purchase_requisitions requisition
        WHERE requisition.tenant_id = p_tenant_id AND requisition.status = 'submitted'
      )
      ELSE 0 END,
    (
      SELECT count(*) FROM public.institution_workflow_requests request
      WHERE request.tenant_id = p_tenant_id
        AND request.status = 'pending'
        AND request.current_step_order IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM jsonb_array_elements(request.step_snapshot) step(value)
          WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
            AND app_security.has_permission(
              p_tenant_id, step.value->>'permission_code'
            )
        )
    ),
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'finance')
          AND app_security.has_permission(p_tenant_id, 'leadership.executive.view')
      THEN COALESCE((
        SELECT sum(invoice.total_amount_kes)
        FROM public.student_invoices invoice
        WHERE invoice.tenant_id = p_tenant_id
      ), 0)
      ELSE 0 END,
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'finance')
          AND app_security.has_permission(p_tenant_id, 'leadership.executive.view')
      THEN COALESCE((
        SELECT sum(payment.amount_kes)
        FROM public.student_payments payment
        WHERE payment.tenant_id = p_tenant_id AND NOT payment.is_reversed
      ), 0)
      ELSE 0 END,
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'cbet')
          AND (
            app_security.has_permission(p_tenant_id, 'leadership.executive.view')
            OR app_security.has_permission(p_tenant_id, 'leadership.academics.view')
          )
      THEN COALESCE((
        SELECT round(
          count(*) FILTER (WHERE assessment.outcome = 'competent')::NUMERIC
          * 100 / NULLIF(count(*) FILTER (WHERE assessment.outcome <> 'not_assessed'), 0),
          1
        )
        FROM public.cbet_learner_assessments assessment
        WHERE assessment.tenant_id = p_tenant_id
      ), 0)
      ELSE 0 END,
    (SELECT count(*) FROM public.institutional_directives directive
      WHERE directive.tenant_id = p_tenant_id
        AND directive.status NOT IN ('completed', 'cancelled')),
    (SELECT count(*) FROM public.institutional_directives directive
      WHERE directive.tenant_id = p_tenant_id
        AND directive.status NOT IN ('completed', 'cancelled')
        AND directive.due_date < CURRENT_DATE),
    (SELECT count(*) FROM public.institutional_meetings meeting
      WHERE meeting.tenant_id = p_tenant_id
        AND meeting.status = 'scheduled'
        AND meeting.scheduled_at >= now()
        AND meeting.scheduled_at < now() + interval '30 days'
        AND (
          app_security.has_permission(p_tenant_id, 'leadership.executive.view')
          OR app_security.has_permission(p_tenant_id, 'leadership.meetings.manage')
          OR (
            app_security.has_permission(p_tenant_id, 'leadership.meetings.secretariat')
            AND (
              meeting.created_by = auth.uid()
              OR EXISTS (
                SELECT 1 FROM public.tenant_memberships membership
                WHERE membership.tenant_id = meeting.tenant_id
                  AND membership.id = meeting.secretary_membership_id
                  AND membership.user_id = auth.uid()
                  AND membership.status = 'active'
              )
            )
          )
          OR (meeting.meeting_type = 'academic_board'
            AND app_security.has_permission(p_tenant_id, 'leadership.academics.view'))
          OR (meeting.meeting_type IN ('executive_management', 'finance_procurement')
            AND app_security.has_permission(p_tenant_id, 'leadership.administration.view'))
          OR (meeting.meeting_type = 'student_affairs'
            AND app_security.has_permission(p_tenant_id, 'leadership.student_affairs.view'))
          OR app_security.has_permission(p_tenant_id, 'leadership.meetings.view')
        )),
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'welfare')
          AND (
            app_security.has_permission(p_tenant_id, 'leadership.executive.view')
            OR app_security.has_permission(p_tenant_id, 'leadership.student_affairs.view')
          )
      THEN (
        SELECT count(*) FROM public.welfare_cases welfare_case
        WHERE welfare_case.tenant_id = p_tenant_id
          AND welfare_case.status IN ('open', 'in_progress', 'hearing_scheduled')
      )
      ELSE 0 END,
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'welfare')
          AND (
            app_security.has_permission(p_tenant_id, 'leadership.executive.view')
            OR app_security.has_permission(p_tenant_id, 'leadership.student_affairs.view')
          )
      THEN (
        SELECT count(*) FROM public.student_welfare_requests request
        WHERE request.tenant_id = p_tenant_id
          AND request.status IN ('submitted', 'reviewing', 'referred')
      )
      ELSE 0 END,
    CASE WHEN app_security.is_module_enabled(p_tenant_id, 'welfare')
          AND (
            app_security.has_permission(p_tenant_id, 'leadership.executive.view')
            OR app_security.has_permission(p_tenant_id, 'leadership.student_affairs.view')
          )
      THEN (
        SELECT count(*) FROM public.student_clubs club
        WHERE club.tenant_id = p_tenant_id AND club.is_active
      )
      ELSE 0 END;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_leadership_office_assignments(p_tenant_id UUID)
RETURNS TABLE (
  office_id UUID,
  office_name TEXT,
  membership_id UUID,
  member_name TEXT,
  role_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT (
       app_security.has_permission(p_tenant_id, 'leadership.directives.manage')
       OR app_security.has_permission(p_tenant_id, 'leadership.meetings.manage')
       OR app_security.has_permission(p_tenant_id, 'leadership.meetings.secretariat')
       OR app_security.has_permission(p_tenant_id, 'leadership.secretariat.manage')
       OR app_security.has_permission(p_tenant_id, 'leadership.correspondence.manage')
     ) THEN
    RAISE EXCEPTION 'Leadership assignment access is required.';
  END IF;

  RETURN QUERY
  SELECT office.id, office.name::TEXT, membership.id, profile.full_name::TEXT, role.name::TEXT
  FROM public.institution_offices office
  LEFT JOIN public.tenant_membership_org_assignments assignment
    ON assignment.tenant_id = office.tenant_id AND assignment.office_id = office.id
  LEFT JOIN public.tenant_memberships membership
    ON membership.tenant_id = assignment.tenant_id
      AND membership.id = assignment.membership_id
      AND membership.status = 'active'
  LEFT JOIN public.user_profiles profile ON profile.id = membership.user_id
  LEFT JOIN public.tenant_roles role
    ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
  WHERE office.tenant_id = p_tenant_id
    AND office.is_active
    AND (
      app_security.has_permission(p_tenant_id, 'leadership.executive.view')
      OR app_security.has_permission(p_tenant_id, 'leadership.meetings.manage')
      OR app_security.has_permission(p_tenant_id, 'leadership.directives.manage')
      OR EXISTS (
        SELECT 1
        FROM public.tenant_membership_org_assignments assignment
        JOIN public.tenant_memberships membership
          ON membership.tenant_id = assignment.tenant_id
          AND membership.id = assignment.membership_id
        WHERE assignment.tenant_id = office.tenant_id
          AND assignment.office_id = office.id
          AND membership.user_id = auth.uid()
          AND membership.status = 'active'
      )
      OR EXISTS (
        SELECT 1
        FROM public.institution_acting_appointments appointment
        JOIN public.tenant_memberships membership
          ON membership.tenant_id = appointment.tenant_id
          AND membership.id = appointment.acting_membership_id
        WHERE appointment.tenant_id = office.tenant_id
          AND appointment.office_id = office.id
          AND appointment.status = 'approved'
          AND appointment.starts_on <= CURRENT_DATE
          AND appointment.ends_on >= CURRENT_DATE
          AND membership.user_id = auth.uid()
          AND membership.status = 'active'
      )
    )
  ORDER BY office.name, profile.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institutional_meeting(
  p_tenant_id UUID,
  p_meeting_type VARCHAR,
  p_title VARCHAR,
  p_scheduled_at TIMESTAMPTZ,
  p_venue VARCHAR,
  p_chair_membership_id UUID,
  p_secretary_membership_id UUID,
  p_agenda TEXT,
  p_attendee_membership_ids UUID[] DEFAULT '{}'::UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
  v_actor UUID := auth.uid();
  v_reference VARCHAR;
  v_attendee_count INTEGER;
BEGIN
  IF v_actor IS NULL OR NOT (
    app_security.has_permission(p_tenant_id, 'leadership.meetings.manage')
    OR app_security.has_permission(p_tenant_id, 'leadership.meetings.secretariat')
  ) THEN
    RAISE EXCEPTION 'Institutional meeting management permission is required.';
  END IF;
  IF app_security.has_permission(p_tenant_id, 'leadership.meetings.secretariat')
     AND NOT app_security.has_permission(p_tenant_id, 'leadership.meetings.manage')
     AND (
       p_secretary_membership_id IS NULL
       OR NOT EXISTS (
         SELECT 1 FROM public.tenant_memberships membership
         WHERE membership.tenant_id = p_tenant_id
           AND membership.id = p_secretary_membership_id
           AND membership.user_id = v_actor
           AND membership.status = 'active'
       )
     ) THEN
    RAISE EXCEPTION 'Secretariat staff must be recorded as the secretary of meetings they schedule.';
  END IF;
  IF p_meeting_type NOT IN ('executive_management', 'academic_board', 'student_affairs', 'finance_procurement', 'committee', 'special', 'emergency', 'other')
     OR length(btrim(COALESCE(p_title, ''))) NOT BETWEEN 3 AND 200
     OR p_scheduled_at IS NULL
     OR length(btrim(COALESCE(p_agenda, ''))) > 8000 THEN
    RAISE EXCEPTION 'Enter a valid meeting type, title, date, and agenda.';
  END IF;
  IF p_chair_membership_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = p_chair_membership_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The chair must be an active member of this institution.';
  END IF;
  IF p_secretary_membership_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = p_secretary_membership_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The secretary must be an active member of this institution.';
  END IF;

  SELECT count(DISTINCT attendee.membership_id)
  INTO v_attendee_count
  FROM unnest(COALESCE(p_attendee_membership_ids, '{}'::UUID[])) AS attendee(membership_id);
  IF v_attendee_count > 250 OR EXISTS (
    SELECT 1
    FROM unnest(COALESCE(p_attendee_membership_ids, '{}'::UUID[])) AS attendee(membership_id)
    WHERE NOT EXISTS (
      SELECT 1 FROM public.tenant_memberships membership
      WHERE membership.tenant_id = p_tenant_id
        AND membership.id = attendee.membership_id
        AND membership.status = 'active'
    )
  ) THEN
    RAISE EXCEPTION 'Meeting attendees must be active members of this institution; a meeting may have at most 250 attendees.';
  END IF;

  v_reference := app_security.next_institutional_reference(p_tenant_id, 'MTG');
  INSERT INTO public.institutional_meetings (
    id, tenant_id, reference_number, meeting_type, title, scheduled_at, venue,
    chair_membership_id, secretary_membership_id, agenda, created_by, updated_by
  ) VALUES (
    v_id, p_tenant_id, v_reference, p_meeting_type, btrim(p_title), p_scheduled_at,
    NULLIF(btrim(COALESCE(p_venue, '')), ''), p_chair_membership_id,
    p_secretary_membership_id, btrim(COALESCE(p_agenda, '')), v_actor, v_actor
  );
  INSERT INTO public.institutional_meeting_attendees (tenant_id, meeting_id, membership_id)
  SELECT p_tenant_id, v_id, attendee.membership_id
  FROM unnest(COALESCE(p_attendee_membership_ids, '{}'::UUID[])) AS attendee(membership_id)
  ON CONFLICT DO NOTHING;
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, changed_by
  ) VALUES (p_tenant_id, 'meeting', v_id, NULL, 'scheduled', v_actor);
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'meeting', v_id, 'created', 'Institutional meeting scheduled.',
    jsonb_build_object('reference_number', v_reference, 'meeting_type', p_meeting_type)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_institutional_meeting_minutes(
  p_tenant_id UUID,
  p_meeting_id UUID,
  p_minutes TEXT,
  p_action VARCHAR
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meeting public.institutional_meetings%ROWTYPE;
  v_actor UUID := auth.uid();
  v_new_status VARCHAR(20);
BEGIN
  SELECT * INTO v_meeting
  FROM public.institutional_meetings
  WHERE tenant_id = p_tenant_id AND id = p_meeting_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The institutional meeting does not exist.'; END IF;

  IF p_action IN ('draft', 'submit') THEN
    IF NOT (
      app_security.has_permission(p_tenant_id, 'leadership.meetings.manage')
      OR (
        app_security.has_permission(p_tenant_id, 'leadership.meetings.secretariat')
        AND (
          v_meeting.created_by = v_actor
          OR EXISTS (
            SELECT 1 FROM public.tenant_memberships membership
            WHERE membership.tenant_id = p_tenant_id
              AND membership.id = v_meeting.secretary_membership_id
              AND membership.user_id = v_actor
              AND membership.status = 'active'
          )
        )
      )
    ) THEN
      RAISE EXCEPTION 'Meeting secretary permission is required to edit or submit minutes.';
    END IF;
    IF v_meeting.status IN ('approved', 'cancelled') THEN
      RAISE EXCEPTION 'Approved or cancelled meeting minutes cannot be changed.';
    END IF;
    IF p_action = 'submit' AND length(btrim(COALESCE(p_minutes, ''))) < 20 THEN
      RAISE EXCEPTION 'Submit minutes containing at least 20 characters for review.';
    END IF;
    v_new_status := CASE WHEN p_action = 'submit' THEN 'submitted' ELSE 'minutes_draft' END;
    UPDATE public.institutional_meetings
    SET minutes = btrim(COALESCE(p_minutes, '')),
        status = v_new_status,
        updated_by = v_actor,
        updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_meeting_id;
  ELSIF p_action = 'approve' THEN
    IF NOT app_security.has_permission(p_tenant_id, 'leadership.meetings.approve') THEN
      RAISE EXCEPTION 'Meeting minutes approval permission is required.';
    END IF;
    IF v_meeting.status <> 'submitted'
       OR v_meeting.created_by = v_actor
       OR EXISTS (
         SELECT 1 FROM public.tenant_memberships membership
         WHERE membership.tenant_id = p_tenant_id
           AND membership.user_id = v_actor
           AND membership.id IN (v_meeting.chair_membership_id, v_meeting.secretary_membership_id)
       ) THEN
      RAISE EXCEPTION 'Only a separate authorized reviewer can approve submitted meeting minutes.';
    END IF;
    v_new_status := 'approved';
    UPDATE public.institutional_meetings
    SET status = 'approved',
        minutes_approved_by = v_actor,
        minutes_approved_at = now(),
        updated_by = v_actor,
        updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_meeting_id;
  ELSE
    RAISE EXCEPTION 'Choose draft, submit, or approve.';
  END IF;

  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, note, changed_by
  ) VALUES (p_tenant_id, 'meeting', p_meeting_id, v_meeting.status, v_new_status, p_action, v_actor);
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'meeting', p_meeting_id, 'minutes_' || p_action,
    'Meeting minutes ' || p_action || '.',
    jsonb_build_object('previous_status', v_meeting.status, 'new_status', v_new_status)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_institutional_meeting_attendance(
  p_tenant_id UUID,
  p_meeting_id UUID,
  p_membership_id UUID,
  p_attendance_status VARCHAR,
  p_note TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meeting public.institutional_meetings%ROWTYPE;
  v_actor UUID := auth.uid();
BEGIN
  IF p_attendance_status NOT IN ('invited', 'present', 'absent', 'apology')
     OR length(btrim(COALESCE(p_note, ''))) > 1000 THEN
    RAISE EXCEPTION 'Select a valid attendance status and a note no longer than 1000 characters.';
  END IF;
  SELECT * INTO v_meeting
  FROM public.institutional_meetings
  WHERE tenant_id = p_tenant_id AND id = p_meeting_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The institutional meeting does not exist.'; END IF;
  IF NOT (
    app_security.has_permission(p_tenant_id, 'leadership.meetings.manage')
    OR (
      app_security.has_permission(p_tenant_id, 'leadership.meetings.secretariat')
      AND (
        v_meeting.created_by = v_actor
        OR EXISTS (
          SELECT 1 FROM public.tenant_memberships membership
          WHERE membership.tenant_id = p_tenant_id
            AND membership.id = v_meeting.secretary_membership_id
            AND membership.user_id = v_actor
            AND membership.status = 'active'
        )
      )
    )
  ) THEN
    RAISE EXCEPTION 'Meeting attendance update access is required for this meeting.';
  END IF;
  UPDATE public.institutional_meeting_attendees
  SET attendance_status = p_attendance_status,
      note = NULLIF(btrim(COALESCE(p_note, '')), '')
  WHERE tenant_id = p_tenant_id
    AND meeting_id = p_meeting_id
    AND membership_id = p_membership_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The selected meeting attendee does not exist.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_institutional_meeting(
  p_tenant_id UUID,
  p_meeting_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_status VARCHAR(20);
  v_actor UUID := auth.uid();
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'leadership.meetings.manage') THEN
    RAISE EXCEPTION 'Institutional meeting management permission is required.';
  END IF;
  SELECT status INTO v_old_status
  FROM public.institutional_meetings
  WHERE tenant_id = p_tenant_id AND id = p_meeting_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The institutional meeting does not exist.'; END IF;
  IF v_old_status IN ('approved', 'cancelled')
     OR length(btrim(COALESCE(p_reason, ''))) < 5
     OR length(btrim(p_reason)) > 2000 THEN
    RAISE EXCEPTION 'Only an unapproved meeting can be cancelled; provide a 5-2000 character reason.';
  END IF;
  UPDATE public.institutional_meetings
  SET status = 'cancelled', updated_by = v_actor, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_meeting_id;
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, note, changed_by
  ) VALUES (p_tenant_id, 'meeting', p_meeting_id, v_old_status, 'cancelled', btrim(p_reason), v_actor);
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institutional_directive(
  p_tenant_id UUID,
  p_title VARCHAR,
  p_directive TEXT,
  p_priority VARCHAR,
  p_assigned_office_id UUID,
  p_assigned_membership_id UUID,
  p_due_date DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
  v_actor UUID := auth.uid();
  v_reference VARCHAR;
  v_recipient UUID;
BEGIN
  IF v_actor IS NULL OR NOT app_security.has_permission(p_tenant_id, 'leadership.directives.manage') THEN
    RAISE EXCEPTION 'Institutional directive permission is required.';
  END IF;
  IF length(btrim(COALESCE(p_title, ''))) NOT BETWEEN 3 AND 200
     OR length(btrim(COALESCE(p_directive, ''))) NOT BETWEEN 5 AND 5000
     OR p_priority NOT IN ('low', 'normal', 'high', 'urgent') THEN
    RAISE EXCEPTION 'Enter a valid directive title, instructions, and priority.';
  END IF;
  IF p_assigned_office_id IS NULL AND p_assigned_membership_id IS NULL THEN
    RAISE EXCEPTION 'Assign the directive to an office or an active member.';
  END IF;
  IF p_assigned_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_offices
    WHERE tenant_id = p_tenant_id AND id = p_assigned_office_id AND is_active
  ) THEN
    RAISE EXCEPTION 'The assigned office must be active and belong to this institution.';
  END IF;
  IF p_assigned_membership_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = p_assigned_membership_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The assignee must be an active member of this institution.';
  END IF;
  IF p_assigned_office_id IS NOT NULL AND p_assigned_membership_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.tenant_membership_org_assignments assignment
       WHERE assignment.tenant_id = p_tenant_id
         AND assignment.membership_id = p_assigned_membership_id
         AND assignment.office_id = p_assigned_office_id
     ) THEN
    RAISE EXCEPTION 'The selected assignee is not assigned to the selected office.';
  END IF;

  v_reference := app_security.next_institutional_reference(p_tenant_id, 'DIR');
  INSERT INTO public.institutional_directives (
    id, tenant_id, reference_number, title, directive, priority,
    assigned_office_id, assigned_membership_id, due_date, issued_by
  ) VALUES (
    v_id, p_tenant_id, v_reference, btrim(p_title), btrim(p_directive), p_priority,
    p_assigned_office_id, p_assigned_membership_id, p_due_date, v_actor
  );
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, changed_by
  ) VALUES (p_tenant_id, 'directive', v_id, NULL, 'issued', v_actor);
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'directive', v_id, 'issued', 'Institutional directive issued.',
    jsonb_build_object('reference_number', v_reference, 'priority', p_priority)
  );
  IF p_assigned_membership_id IS NOT NULL THEN
    SELECT user_id INTO v_recipient
    FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = p_assigned_membership_id AND status = 'active';
    IF v_recipient IS NOT NULL THEN
      INSERT INTO public.notifications_queue (tenant_id, recipient_user_id, channel, subject, body)
      VALUES (
        p_tenant_id, v_recipient, 'in_app', 'Institutional directive assigned',
        'You have been assigned directive ' || v_reference || ': ' || btrim(p_title)
          || CASE WHEN p_due_date IS NULL THEN '.' ELSE '. Due date: ' || p_due_date::TEXT || '.' END
      );
    END IF;
  END IF;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_institutional_directive_progress(
  p_tenant_id UUID,
  p_directive_id UUID,
  p_new_status VARCHAR,
  p_progress_summary TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_directive public.institutional_directives%ROWTYPE;
  v_actor UUID := auth.uid();
  v_is_assignee BOOLEAN;
BEGIN
  SELECT * INTO v_directive
  FROM public.institutional_directives
  WHERE tenant_id = p_tenant_id AND id = p_directive_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The institutional directive does not exist.'; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = v_directive.assigned_membership_id
      AND user_id = v_actor AND status = 'active'
    UNION ALL
    SELECT 1
    FROM public.tenant_membership_org_assignments assignment
    JOIN public.tenant_memberships membership
      ON membership.tenant_id = assignment.tenant_id
      AND membership.id = assignment.membership_id
    WHERE assignment.tenant_id = p_tenant_id
      AND assignment.office_id = v_directive.assigned_office_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
  ) INTO v_is_assignee;
  IF NOT v_is_assignee AND NOT app_security.has_permission(p_tenant_id, 'leadership.directives.manage') THEN
    RAISE EXCEPTION 'Only the assigned office member or a directive manager can update progress.';
  END IF;
  IF p_new_status NOT IN ('acknowledged', 'in_progress', 'submitted_for_review')
     OR length(btrim(COALESCE(p_progress_summary, ''))) < 5
     OR length(btrim(p_progress_summary)) > 4000 THEN
    RAISE EXCEPTION 'Submit a valid progress status and a 5-4000 character update.';
  END IF;
  IF v_directive.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'A completed or cancelled directive cannot be updated.';
  END IF;
  IF v_is_assignee AND p_new_status = 'submitted_for_review' AND v_directive.status NOT IN ('in_progress', 'submitted_for_review') THEN
    RAISE EXCEPTION 'Start the directive before submitting it for verification.';
  END IF;

  UPDATE public.institutional_directives
  SET status = p_new_status,
      progress_summary = btrim(p_progress_summary),
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_directive_id;
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, note, changed_by
  ) VALUES (p_tenant_id, 'directive', p_directive_id, v_directive.status, p_new_status, btrim(p_progress_summary), v_actor);
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'directive', p_directive_id, 'progress_updated',
    'Directive progress updated.', jsonb_build_object('status', p_new_status)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_institutional_directive(
  p_tenant_id UUID,
  p_directive_id UUID,
  p_complete BOOLEAN,
  p_review_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_directive public.institutional_directives%ROWTYPE;
  v_actor UUID := auth.uid();
  v_new_status VARCHAR(24);
  v_is_assignee BOOLEAN;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'leadership.directives.manage') THEN
    RAISE EXCEPTION 'Directive verification permission is required.';
  END IF;
  SELECT * INTO v_directive
  FROM public.institutional_directives
  WHERE tenant_id = p_tenant_id AND id = p_directive_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The institutional directive does not exist.'; END IF;
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships membership
    WHERE membership.tenant_id = p_tenant_id
      AND membership.id = v_directive.assigned_membership_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
    UNION ALL
    SELECT 1
    FROM public.tenant_membership_org_assignments assignment
    JOIN public.tenant_memberships membership
      ON membership.tenant_id = assignment.tenant_id
      AND membership.id = assignment.membership_id
    WHERE assignment.tenant_id = p_tenant_id
      AND assignment.office_id = v_directive.assigned_office_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
  ) INTO v_is_assignee;
  IF v_directive.status <> 'submitted_for_review'
     OR v_is_assignee
     OR length(btrim(COALESCE(p_review_note, ''))) < 5
     OR length(btrim(p_review_note)) > 2000 THEN
    RAISE EXCEPTION 'Only an independent reviewer can decide a submitted directive; add a 5-2000 character review note.';
  END IF;
  v_new_status := CASE WHEN p_complete THEN 'completed' ELSE 'in_progress' END;
  UPDATE public.institutional_directives
  SET status = v_new_status,
      completed_by = CASE WHEN p_complete THEN v_actor ELSE NULL END,
      completed_at = CASE WHEN p_complete THEN now() ELSE NULL END,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_directive_id;
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, note, changed_by
  ) VALUES (p_tenant_id, 'directive', p_directive_id, v_directive.status, v_new_status, btrim(p_review_note), v_actor);
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'directive', p_directive_id,
    CASE WHEN p_complete THEN 'verified_complete' ELSE 'returned_for_work' END,
    btrim(p_review_note), jsonb_build_object('status', v_new_status)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institutional_meeting_resolution(
  p_tenant_id UUID,
  p_meeting_id UUID,
  p_resolution TEXT,
  p_assigned_office_id UUID,
  p_assigned_membership_id UUID,
  p_due_date DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
  v_reference VARCHAR;
  v_actor UUID := auth.uid();
  v_recipient UUID;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'leadership.meetings.manage') THEN
    RAISE EXCEPTION 'Institutional meeting management permission is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.institutional_meetings
    WHERE tenant_id = p_tenant_id AND id = p_meeting_id AND status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Record resolutions only for approved meeting minutes.';
  END IF;
  IF length(btrim(COALESCE(p_resolution, ''))) NOT BETWEEN 5 AND 4000
     OR (p_assigned_office_id IS NULL AND p_assigned_membership_id IS NULL) THEN
    RAISE EXCEPTION 'Enter a resolution and assign it to an office or active member.';
  END IF;
  IF p_assigned_office_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_offices
    WHERE tenant_id = p_tenant_id AND id = p_assigned_office_id AND is_active
  ) THEN
    RAISE EXCEPTION 'The assigned office must be active and belong to this institution.';
  END IF;
  IF p_assigned_membership_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = p_assigned_membership_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'The assignee must be an active member of this institution.';
  END IF;
  IF p_assigned_office_id IS NOT NULL AND p_assigned_membership_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.tenant_membership_org_assignments assignment
       WHERE assignment.tenant_id = p_tenant_id
         AND assignment.membership_id = p_assigned_membership_id
         AND assignment.office_id = p_assigned_office_id
     ) THEN
    RAISE EXCEPTION 'The selected assignee is not assigned to the selected office.';
  END IF;

  v_reference := app_security.next_institutional_reference(p_tenant_id, 'RES');
  INSERT INTO public.institutional_meeting_resolutions (
    id, tenant_id, meeting_id, reference_number, resolution,
    assigned_office_id, assigned_membership_id, due_date, created_by
  ) VALUES (
    v_id, p_tenant_id, p_meeting_id, v_reference, btrim(p_resolution),
    p_assigned_office_id, p_assigned_membership_id, p_due_date, v_actor
  );
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, changed_by
  ) VALUES (p_tenant_id, 'resolution', v_id, NULL, 'open', v_actor);
  IF p_assigned_membership_id IS NOT NULL THEN
    SELECT user_id INTO v_recipient
    FROM public.tenant_memberships
    WHERE tenant_id = p_tenant_id AND id = p_assigned_membership_id AND status = 'active';
    IF v_recipient IS NOT NULL THEN
      INSERT INTO public.notifications_queue (tenant_id, recipient_user_id, channel, subject, body)
      VALUES (
        p_tenant_id, v_recipient, 'in_app', 'Institutional resolution assigned',
        'You have been assigned resolution ' || v_reference
          || CASE WHEN p_due_date IS NULL THEN '.' ELSE '. Due date: ' || p_due_date::TEXT || '.' END
      );
    END IF;
  END IF;
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'resolution', v_id, 'assigned', 'Institutional resolution assigned.',
    jsonb_build_object('reference_number', v_reference)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_institutional_resolution_progress(
  p_tenant_id UUID,
  p_resolution_id UUID,
  p_new_status VARCHAR,
  p_progress_summary TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_resolution public.institutional_meeting_resolutions%ROWTYPE;
  v_actor UUID := auth.uid();
  v_is_assignee BOOLEAN;
BEGIN
  SELECT * INTO v_resolution
  FROM public.institutional_meeting_resolutions
  WHERE tenant_id = p_tenant_id AND id = p_resolution_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The institutional resolution does not exist.'; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.tenant_memberships membership
    WHERE membership.tenant_id = p_tenant_id
      AND membership.id = v_resolution.assigned_membership_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
    UNION ALL
    SELECT 1
    FROM public.tenant_membership_org_assignments assignment
    JOIN public.tenant_memberships membership
      ON membership.tenant_id = assignment.tenant_id
      AND membership.id = assignment.membership_id
    WHERE assignment.tenant_id = p_tenant_id
      AND assignment.office_id = v_resolution.assigned_office_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
  ) INTO v_is_assignee;
  IF NOT v_is_assignee AND NOT app_security.has_permission(p_tenant_id, 'leadership.meetings.manage') THEN
    RAISE EXCEPTION 'Only the assigned office member or a meeting manager can update resolution progress.';
  END IF;
  IF p_new_status NOT IN ('in_progress', 'submitted_for_review')
     OR length(btrim(COALESCE(p_progress_summary, ''))) NOT BETWEEN 5 AND 4000
     OR v_resolution.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Submit a valid progress status and 5-4000 character update for an active resolution.';
  END IF;
  IF p_new_status = 'submitted_for_review' AND v_resolution.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Start the resolution before submitting it for verification.';
  END IF;

  UPDATE public.institutional_meeting_resolutions
  SET status = p_new_status, progress_summary = btrim(p_progress_summary), updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_resolution_id;
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, note, changed_by
  ) VALUES (p_tenant_id, 'resolution', p_resolution_id, v_resolution.status, p_new_status, btrim(p_progress_summary), v_actor);
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_institutional_meeting_resolution(
  p_tenant_id UUID,
  p_resolution_id UUID,
  p_complete BOOLEAN,
  p_review_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_resolution public.institutional_meeting_resolutions%ROWTYPE;
  v_actor UUID := auth.uid();
  v_new_status VARCHAR(20);
  v_is_assignee BOOLEAN;
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'leadership.meetings.approve') THEN
    RAISE EXCEPTION 'Meeting resolution verification permission is required.';
  END IF;
  SELECT * INTO v_resolution
  FROM public.institutional_meeting_resolutions
  WHERE tenant_id = p_tenant_id AND id = p_resolution_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The institutional resolution does not exist.'; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.tenant_memberships membership
    WHERE membership.tenant_id = p_tenant_id
      AND membership.id = v_resolution.assigned_membership_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
    UNION ALL
    SELECT 1
    FROM public.tenant_membership_org_assignments assignment
    JOIN public.tenant_memberships membership
      ON membership.tenant_id = assignment.tenant_id
      AND membership.id = assignment.membership_id
    WHERE assignment.tenant_id = p_tenant_id
      AND assignment.office_id = v_resolution.assigned_office_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
  ) INTO v_is_assignee;
  IF v_resolution.status <> 'submitted_for_review'
     OR v_is_assignee
     OR length(btrim(COALESCE(p_review_note, ''))) NOT BETWEEN 5 AND 2000 THEN
    RAISE EXCEPTION 'Only an independent reviewer can decide a submitted resolution; add a 5-2000 character review note.';
  END IF;
  v_new_status := CASE WHEN p_complete THEN 'completed' ELSE 'in_progress' END;
  UPDATE public.institutional_meeting_resolutions
  SET status = v_new_status,
      completed_by = CASE WHEN p_complete THEN v_actor ELSE NULL END,
      completed_at = CASE WHEN p_complete THEN now() ELSE NULL END,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_resolution_id;
  INSERT INTO public.institutional_governance_history (
    tenant_id, entity_type, entity_id, previous_status, new_status, note, changed_by
  ) VALUES (p_tenant_id, 'resolution', p_resolution_id, v_resolution.status, v_new_status, btrim(p_review_note), v_actor);
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'resolution', p_resolution_id,
    CASE WHEN p_complete THEN 'verified_complete' ELSE 'returned_for_work' END,
    btrim(p_review_note), jsonb_build_object('status', v_new_status)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institutional_decision(
  p_tenant_id UUID,
  p_title VARCHAR,
  p_recommendation TEXT,
  p_financial_implications_kes NUMERIC,
  p_outcome VARCHAR,
  p_outcome_notes TEXT,
  p_meeting_id UUID DEFAULT NULL,
  p_workflow_request_id UUID DEFAULT NULL,
  p_source_entity_type VARCHAR DEFAULT NULL,
  p_source_entity_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
  v_reference VARCHAR;
  v_actor UUID := auth.uid();
  v_workflow_status VARCHAR(16);
BEGIN
  IF v_actor IS NULL OR NOT app_security.has_permission(p_tenant_id, 'leadership.decisions.manage') THEN
    RAISE EXCEPTION 'Executive decision register permission is required.';
  END IF;
  IF length(btrim(COALESCE(p_title, ''))) NOT BETWEEN 3 AND 200
     OR length(btrim(COALESCE(p_recommendation, ''))) NOT BETWEEN 5 AND 4000
     OR length(btrim(COALESCE(p_outcome_notes, ''))) NOT BETWEEN 3 AND 2000
     OR p_financial_implications_kes IS NULL OR p_financial_implications_kes < 0
     OR p_outcome NOT IN ('recommendation', 'approved', 'rejected', 'referred', 'noted') THEN
    RAISE EXCEPTION 'Enter valid decision register details.';
  END IF;
  IF p_meeting_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institutional_meetings
    WHERE tenant_id = p_tenant_id AND id = p_meeting_id AND status = 'approved'
  ) THEN
    RAISE EXCEPTION 'Link decisions only to an approved institutional meeting.';
  END IF;
  IF p_outcome IN ('approved', 'rejected') THEN
    SELECT status INTO v_workflow_status
    FROM public.institution_workflow_requests
    WHERE tenant_id = p_tenant_id AND id = p_workflow_request_id;
    IF v_workflow_status IS DISTINCT FROM p_outcome THEN
      RAISE EXCEPTION 'Approvals and rejections must match a completed decision in the central workflow engine.';
    END IF;
  ELSIF p_workflow_request_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.institution_workflow_requests
    WHERE tenant_id = p_tenant_id AND id = p_workflow_request_id
  ) THEN
    RAISE EXCEPTION 'The linked workflow request must belong to this institution.';
  END IF;

  v_reference := app_security.next_institutional_reference(p_tenant_id, 'DEC');
  INSERT INTO public.institutional_decisions (
    id, tenant_id, reference_number, meeting_id, title, recommendation,
    financial_implications_kes, outcome, outcome_notes, workflow_request_id,
    source_entity_type, source_entity_id, recorded_by
  ) VALUES (
    v_id, p_tenant_id, v_reference, p_meeting_id, btrim(p_title),
    btrim(p_recommendation), p_financial_implications_kes, p_outcome,
    btrim(p_outcome_notes), p_workflow_request_id,
    NULLIF(btrim(COALESCE(p_source_entity_type, '')), ''), p_source_entity_id, v_actor
  );
  PERFORM app_security.log_institutional_activity(
    p_tenant_id, 'decision', v_id, p_outcome,
    'Institutional decision recorded as ' || p_outcome || '.',
    jsonb_build_object('reference_number', v_reference, 'workflow_request_id', p_workflow_request_id)
  );
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.next_institutional_reference(UUID, VARCHAR) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.log_institutional_activity(UUID, VARCHAR, UUID, VARCHAR, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_leadership_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_leadership_office_assignments(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institutional_meeting(UUID, VARCHAR, VARCHAR, TIMESTAMPTZ, VARCHAR, UUID, UUID, TEXT, UUID[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.save_institutional_meeting_minutes(UUID, UUID, TEXT, VARCHAR) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_institutional_meeting_attendance(UUID, UUID, UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_institutional_meeting(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institutional_directive(UUID, VARCHAR, TEXT, VARCHAR, UUID, UUID, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_institutional_directive_progress(UUID, UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_institutional_directive(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institutional_meeting_resolution(UUID, UUID, TEXT, UUID, UUID, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_institutional_resolution_progress(UUID, UUID, VARCHAR, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_institutional_meeting_resolution(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institutional_decision(UUID, VARCHAR, TEXT, NUMERIC, VARCHAR, TEXT, UUID, UUID, VARCHAR, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_institutional_meeting(UUID, VARCHAR, VARCHAR, TIMESTAMPTZ, VARCHAR, UUID, UUID, TEXT, UUID[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.save_institutional_meeting_minutes(UUID, UUID, TEXT, VARCHAR) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_institutional_meeting_attendance(UUID, UUID, UUID, VARCHAR, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_institutional_meeting(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_institutional_directive(UUID, VARCHAR, TEXT, VARCHAR, UUID, UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_institutional_directive_progress(UUID, UUID, VARCHAR, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_institutional_directive(UUID, UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_institutional_meeting_resolution(UUID, UUID, TEXT, UUID, UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_institutional_resolution_progress(UUID, UUID, VARCHAR, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_institutional_meeting_resolution(UUID, UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_institutional_decision(UUID, VARCHAR, TEXT, NUMERIC, VARCHAR, TEXT, UUID, UUID, VARCHAR, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_leadership_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_leadership_office_assignments(UUID) TO authenticated;
