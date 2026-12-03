-- ============================================================================
-- EduCore IMS - Migration 0044: Student Welfare & Student Affairs
-- ============================================================================

ALTER TABLE public.welfare_cases
  ADD CONSTRAINT welfare_cases_tenant_id_id_key UNIQUE (tenant_id, id),
  ADD COLUMN hearing_scheduled_at TIMESTAMPTZ,
  ADD COLUMN resolution_summary TEXT;

ALTER TABLE public.student_clubs
  ADD CONSTRAINT student_clubs_tenant_id_id_key UNIQUE (tenant_id, id);
ALTER TABLE public.student_clubs
  ADD COLUMN club_code VARCHAR(40) NOT NULL DEFAULT '',
  ADD COLUMN meeting_details TEXT NOT NULL DEFAULT '',
  ADD COLUMN created_by UUID REFERENCES public.user_profiles(id),
  ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE public.student_welfare_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  request_number VARCHAR(32) NOT NULL,
  category VARCHAR(32) NOT NULL
    CHECK (category IN ('counselling', 'financial_support', 'accommodation', 'medical_referral', 'safety', 'other')),
  subject VARCHAR(180) NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'reviewing', 'referred', 'resolved', 'closed', 'withdrawn')),
  assigned_officer_id UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, request_number),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(trim(request_number)) BETWEEN 5 AND 32),
  CHECK (length(trim(subject)) BETWEEN 3 AND 180),
  CHECK (length(trim(description)) BETWEEN 3 AND 5000)
);

CREATE TABLE public.welfare_request_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  request_id UUID NOT NULL,
  old_status VARCHAR(16)
    CHECK (old_status IS NULL OR old_status IN ('submitted', 'reviewing', 'referred', 'resolved', 'closed', 'withdrawn')),
  new_status VARCHAR(16) NOT NULL
    CHECK (new_status IN ('submitted', 'reviewing', 'referred', 'resolved', 'closed', 'withdrawn')),
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 3 AND 2000),
  actor_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, request_id)
    REFERENCES public.student_welfare_requests(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.welfare_case_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  case_id UUID NOT NULL,
  old_status VARCHAR(24)
    CHECK (old_status IS NULL OR old_status IN ('open', 'in_progress', 'hearing_scheduled', 'resolved', 'closed')),
  new_status VARCHAR(24) NOT NULL
    CHECK (new_status IN ('open', 'in_progress', 'hearing_scheduled', 'resolved', 'closed')),
  old_assigned_officer_id UUID REFERENCES public.user_profiles(id),
  new_assigned_officer_id UUID REFERENCES public.user_profiles(id),
  old_hearing_scheduled_at TIMESTAMPTZ,
  new_hearing_scheduled_at TIMESTAMPTZ,
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 3 AND 3000),
  actor_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, case_id)
    REFERENCES public.welfare_cases(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.welfare_referrals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  source_case_id UUID,
  source_request_id UUID,
  referral_type VARCHAR(24) NOT NULL
    CHECK (referral_type IN ('counselling', 'medical', 'financial_aid', 'accommodation', 'safeguarding', 'external_support', 'other')),
  service_provider VARCHAR(180) NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'referred'
    CHECK (status IN ('referred', 'accepted', 'completed', 'cancelled')),
  follow_up_on DATE,
  confidential_notes TEXT NOT NULL DEFAULT '',
  referred_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, source_case_id) REFERENCES public.welfare_cases(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, source_request_id) REFERENCES public.student_welfare_requests(tenant_id, id) ON DELETE RESTRICT,
  CHECK (source_case_id IS NOT NULL OR source_request_id IS NOT NULL),
  CHECK (length(trim(service_provider)) <= 180),
  CHECK (length(trim(reason)) BETWEEN 3 AND 2000),
  CHECK (length(trim(confidential_notes)) <= 3000)
);

CREATE TABLE public.welfare_referral_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  referral_id UUID NOT NULL,
  old_status VARCHAR(16)
    CHECK (old_status IS NULL OR old_status IN ('referred', 'accepted', 'completed', 'cancelled')),
  new_status VARCHAR(16) NOT NULL
    CHECK (new_status IN ('referred', 'accepted', 'completed', 'cancelled')),
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 3 AND 2000),
  actor_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, referral_id)
    REFERENCES public.welfare_referrals(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.student_club_memberships (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  club_id UUID NOT NULL,
  student_id UUID NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'active', 'rejected', 'left')),
  leadership_position VARCHAR(80),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  joined_at TIMESTAMPTZ,
  appointed_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, club_id, student_id),
  FOREIGN KEY (tenant_id, club_id) REFERENCES public.student_clubs(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  CHECK (leadership_position IS NULL OR length(trim(leadership_position)) BETWEEN 2 AND 80),
  CHECK ((status = 'active' AND joined_at IS NOT NULL) OR status <> 'active'),
  CHECK (status = 'active' OR leadership_position IS NULL)
);

CREATE TABLE public.student_club_membership_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  membership_id UUID NOT NULL,
  old_status VARCHAR(16)
    CHECK (old_status IS NULL OR old_status IN ('pending', 'active', 'rejected', 'left')),
  new_status VARCHAR(16) NOT NULL
    CHECK (new_status IN ('pending', 'active', 'rejected', 'left')),
  old_leadership_position VARCHAR(80),
  new_leadership_position VARCHAR(80),
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 3 AND 1000),
  actor_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.student_club_memberships(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_welfare_requests_student ON public.student_welfare_requests(tenant_id, student_id, created_at DESC);
CREATE INDEX idx_welfare_requests_queue ON public.student_welfare_requests(tenant_id, status, created_at DESC);
CREATE INDEX idx_welfare_cases_assigned ON public.welfare_cases(tenant_id, assigned_officer_id, status);
CREATE INDEX idx_welfare_referrals_student ON public.welfare_referrals(tenant_id, student_id, created_at DESC);
CREATE INDEX idx_student_club_membership_student ON public.student_club_memberships(tenant_id, student_id, status);
CREATE UNIQUE INDEX idx_student_club_code
  ON public.student_clubs(tenant_id, upper(club_code)) WHERE club_code <> '';
CREATE UNIQUE INDEX idx_student_club_leadership_position
  ON public.student_club_memberships(tenant_id, club_id, lower(leadership_position))
  WHERE status = 'active' AND leadership_position IS NOT NULL;

CREATE OR REPLACE FUNCTION app_security.is_welfare_assignee(p_tenant_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tenant_memberships membership
    JOIN public.user_profiles profile ON profile.id = membership.user_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.user_id = p_user_id
      AND membership.status = 'active'
      AND profile.is_active
      AND (
        EXISTS (
          SELECT 1 FROM public.staff_profiles staff
          WHERE staff.tenant_id = membership.tenant_id
            AND staff.user_id = membership.user_id
            AND staff.status = 'active'
        )
        OR EXISTS (
          SELECT 1 FROM public.tenant_role_permissions role_permission
          JOIN public.permissions permission ON permission.id = role_permission.permission_id
          WHERE role_permission.tenant_id = membership.tenant_id
            AND role_permission.role_id = membership.role_id
            AND permission.code IN ('welfare.confidential.manage', '*')
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION app_security.is_current_welfare_assignee(p_tenant_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT auth.uid() IS NOT NULL
    AND app_security.is_welfare_assignee(p_tenant_id, auth.uid());
$$;

ALTER TABLE public.student_welfare_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welfare_request_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welfare_case_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welfare_referrals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.welfare_referral_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_club_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_club_membership_history ENABLE ROW LEVEL SECURITY;

DROP POLICY "welfare_cases_strict_confidential" ON public.welfare_cases;
CREATE POLICY welfare_cases_confidential_read ON public.welfare_cases
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND (
      app_security.has_permission(tenant_id, 'welfare.confidential.manage')
      OR (assigned_officer_id = auth.uid()
        AND app_security.is_current_welfare_assignee(tenant_id))
    )
  );
CREATE POLICY student_clubs_welfare_read ON public.student_clubs
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND (is_active OR app_security.has_permission(tenant_id, 'welfare.confidential.manage'))
  );
CREATE POLICY student_welfare_requests_read ON public.student_welfare_requests
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND (
      app_security.has_permission(tenant_id, 'welfare.confidential.manage')
      OR app_security.is_student_self(tenant_id, student_id)
      OR (assigned_officer_id = auth.uid()
        AND app_security.is_current_welfare_assignee(tenant_id))
    )
  );
CREATE POLICY welfare_request_history_read ON public.welfare_request_history
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND EXISTS (
      SELECT 1 FROM public.student_welfare_requests request
      WHERE request.tenant_id = welfare_request_history.tenant_id
        AND request.id = welfare_request_history.request_id
        AND (
          app_security.has_permission(tenant_id, 'welfare.confidential.manage')
          OR app_security.is_student_self(tenant_id, request.student_id)
          OR (request.assigned_officer_id = auth.uid()
            AND app_security.is_current_welfare_assignee(welfare_request_history.tenant_id))
        )
    )
  );
CREATE POLICY welfare_case_history_confidential_read ON public.welfare_case_history
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND EXISTS (
      SELECT 1 FROM public.welfare_cases welfare_case
      WHERE welfare_case.tenant_id = welfare_case_history.tenant_id
        AND welfare_case.id = welfare_case_history.case_id
        AND (
          app_security.has_permission(tenant_id, 'welfare.confidential.manage')
          OR (welfare_case.assigned_officer_id = auth.uid()
            AND app_security.is_current_welfare_assignee(welfare_case_history.tenant_id))
        )
    )
  );
CREATE POLICY welfare_referrals_confidential_read ON public.welfare_referrals
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND app_security.has_permission(tenant_id, 'welfare.confidential.manage')
  );
CREATE POLICY welfare_referral_history_confidential_read ON public.welfare_referral_history
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND app_security.has_permission(tenant_id, 'welfare.confidential.manage')
  );
CREATE POLICY student_club_memberships_read ON public.student_club_memberships
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND (
      app_security.has_permission(tenant_id, 'welfare.confidential.manage')
      OR app_security.is_student_self(tenant_id, student_id)
    )
  );
CREATE POLICY student_club_membership_history_read ON public.student_club_membership_history
  FOR SELECT USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'welfare')
    AND EXISTS (
      SELECT 1 FROM public.student_club_memberships membership
      WHERE membership.tenant_id = student_club_membership_history.tenant_id
        AND membership.id = student_club_membership_history.membership_id
        AND (
          app_security.has_permission(tenant_id, 'welfare.confidential.manage')
          OR app_security.is_student_self(tenant_id, membership.student_id)
        )
    )
  );

REVOKE ALL ON TABLE public.welfare_cases, public.student_clubs,
  public.student_welfare_requests, public.welfare_request_history,
  public.welfare_case_history, public.welfare_referrals, public.welfare_referral_history,
  public.student_club_memberships, public.student_club_membership_history
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_welfare_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
  v_can_manage BOOLEAN;
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare') THEN
    RAISE EXCEPTION 'Active institution membership and Welfare entitlement are required.';
  END IF;
  v_can_manage := app_security.has_permission(p_tenant_id, 'welfare.confidential.manage');

  SELECT jsonb_build_object(
    'can_manage', v_can_manage,
    'officers', CASE WHEN v_can_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', profile.id, 'full_name', profile.full_name
      ) ORDER BY profile.full_name)
      FROM public.tenant_memberships membership
      JOIN public.user_profiles profile ON profile.id = membership.user_id
      WHERE membership.tenant_id = p_tenant_id
        AND app_security.is_welfare_assignee(p_tenant_id, membership.user_id)
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'staff', CASE WHEN v_can_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', staff.id, 'staff_number', staff.staff_number,
        'first_name', staff.first_name, 'last_name', staff.last_name, 'job_title', staff.job_title
      ) ORDER BY staff.first_name, staff.last_name)
      FROM public.staff_profiles staff
      WHERE staff.tenant_id = p_tenant_id AND staff.status = 'active'
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'students', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', student.id, 'admission_number', student.admission_number,
        'first_name', student.first_name, 'last_name', student.last_name,
        'status', student.status
      ) ORDER BY student.admission_number)
      FROM public.students student
      WHERE student.tenant_id = p_tenant_id
        AND (
          (v_can_manage AND student.status IN ('admitted', 'active', 'deferred', 'suspended'))
          OR (NOT v_can_manage AND student.user_id = auth.uid() AND student.status = 'active')
        )
    ), '[]'::JSONB),
    'requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', request.id, 'student_id', request.student_id,
        'student_name', concat(student.first_name, ' ', student.last_name),
        'admission_number', student.admission_number, 'request_number', request.request_number,
        'category', request.category, 'subject', request.subject, 'description', request.description,
        'status', request.status, 'assigned_officer_id', request.assigned_officer_id,
        'created_at', request.created_at, 'updated_at', request.updated_at
      ) ORDER BY request.created_at DESC)
      FROM public.student_welfare_requests request
      JOIN public.students student
        ON student.tenant_id = request.tenant_id AND student.id = request.student_id
      WHERE request.tenant_id = p_tenant_id
        AND (v_can_manage OR student.user_id = auth.uid()
          OR (request.assigned_officer_id = auth.uid()
            AND app_security.is_welfare_assignee(p_tenant_id, auth.uid())))
    ), '[]'::JSONB),
    'request_history', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', history.id, 'request_id', history.request_id,
        'request_number', request.request_number, 'old_status', history.old_status,
        'new_status', history.new_status, 'note', history.note,
        'actor_user_id', history.actor_user_id, 'created_at', history.created_at
      ) ORDER BY history.created_at DESC)
      FROM public.welfare_request_history history
      JOIN public.student_welfare_requests request
        ON request.tenant_id = history.tenant_id AND request.id = history.request_id
      JOIN public.students student
        ON student.tenant_id = request.tenant_id AND student.id = request.student_id
      WHERE history.tenant_id = p_tenant_id
        AND (v_can_manage OR student.user_id = auth.uid()
          OR (request.assigned_officer_id = auth.uid()
            AND app_security.is_welfare_assignee(p_tenant_id, auth.uid())))
    ), '[]'::JSONB),
    'cases', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', welfare_case.id, 'student_id', welfare_case.student_id,
        'student_name', concat(student.first_name, ' ', student.last_name),
        'admission_number', student.admission_number, 'case_number', welfare_case.case_number,
        'case_category', welfare_case.case_category, 'severity', welfare_case.severity,
        'summary', welfare_case.summary, 'confidential_notes', welfare_case.confidential_notes,
        'assigned_officer_id', welfare_case.assigned_officer_id,
        'status', welfare_case.status, 'hearing_scheduled_at', welfare_case.hearing_scheduled_at,
        'resolution_summary', welfare_case.resolution_summary, 'created_at', welfare_case.created_at
      ) ORDER BY welfare_case.created_at DESC)
      FROM public.welfare_cases welfare_case
      JOIN public.students student
        ON student.tenant_id = welfare_case.tenant_id AND student.id = welfare_case.student_id
      WHERE welfare_case.tenant_id = p_tenant_id
        AND (v_can_manage OR (welfare_case.assigned_officer_id = auth.uid()
          AND app_security.is_welfare_assignee(p_tenant_id, auth.uid())))
    ), '[]'::JSONB),
    'case_history', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', history.id, 'case_id', history.case_id, 'case_number', welfare_case.case_number,
        'old_status', history.old_status, 'new_status', history.new_status,
        'old_assigned_officer_id', history.old_assigned_officer_id,
        'new_assigned_officer_id', history.new_assigned_officer_id,
        'old_hearing_scheduled_at', history.old_hearing_scheduled_at,
        'new_hearing_scheduled_at', history.new_hearing_scheduled_at,
        'note', history.note, 'actor_user_id', history.actor_user_id, 'created_at', history.created_at
      ) ORDER BY history.created_at DESC)
      FROM public.welfare_case_history history
      JOIN public.welfare_cases welfare_case
        ON welfare_case.tenant_id = history.tenant_id AND welfare_case.id = history.case_id
      WHERE history.tenant_id = p_tenant_id
        AND (v_can_manage OR (welfare_case.assigned_officer_id = auth.uid()
          AND app_security.is_welfare_assignee(p_tenant_id, auth.uid())))
    ), '[]'::JSONB),
    'referrals', CASE WHEN v_can_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', referral.id, 'student_id', referral.student_id,
        'student_name', concat(student.first_name, ' ', student.last_name),
        'admission_number', student.admission_number, 'source_case_id', referral.source_case_id,
        'source_request_id', referral.source_request_id, 'referral_type', referral.referral_type,
        'service_provider', referral.service_provider, 'reason', referral.reason,
        'status', referral.status, 'follow_up_on', referral.follow_up_on,
        'confidential_notes', referral.confidential_notes, 'created_at', referral.created_at
      ) ORDER BY referral.created_at DESC)
      FROM public.welfare_referrals referral
      JOIN public.students student
        ON student.tenant_id = referral.tenant_id AND student.id = referral.student_id
      WHERE referral.tenant_id = p_tenant_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'referral_history', CASE WHEN v_can_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', history.id, 'referral_id', history.referral_id,
        'student_name', concat(student.first_name, ' ', student.last_name),
        'referral_type', referral.referral_type, 'old_status', history.old_status,
        'new_status', history.new_status, 'note', history.note,
        'actor_user_id', history.actor_user_id, 'created_at', history.created_at
      ) ORDER BY history.created_at DESC)
      FROM public.welfare_referral_history history
      JOIN public.welfare_referrals referral
        ON referral.tenant_id = history.tenant_id AND referral.id = history.referral_id
      JOIN public.students student
        ON student.tenant_id = referral.tenant_id AND student.id = referral.student_id
      WHERE history.tenant_id = p_tenant_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'clubs', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', club.id, 'club_code', club.club_code, 'name', club.name,
        'category', club.category, 'patron_staff_id', club.patron_staff_id,
        'patron_name', CASE WHEN patron.id IS NULL THEN NULL
          ELSE concat(patron.first_name, ' ', patron.last_name) END,
        'description', club.description, 'meeting_details', club.meeting_details,
        'is_active', club.is_active
      ) ORDER BY club.name)
      FROM public.student_clubs club
      LEFT JOIN public.staff_profiles patron
        ON patron.tenant_id = club.tenant_id AND patron.id = club.patron_staff_id
      WHERE club.tenant_id = p_tenant_id AND (v_can_manage OR club.is_active)
    ), '[]'::JSONB),
    'memberships', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', membership.id, 'club_id', membership.club_id, 'club_name', club.name,
        'student_id', membership.student_id, 'student_name', concat(student.first_name, ' ', student.last_name),
        'admission_number', student.admission_number, 'status', membership.status,
        'leadership_position', membership.leadership_position, 'requested_at', membership.requested_at,
        'joined_at', membership.joined_at
      ) ORDER BY membership.requested_at DESC)
      FROM public.student_club_memberships membership
      JOIN public.student_clubs club
        ON club.tenant_id = membership.tenant_id AND club.id = membership.club_id
      JOIN public.students student
        ON student.tenant_id = membership.tenant_id AND student.id = membership.student_id
      WHERE membership.tenant_id = p_tenant_id
        AND (v_can_manage OR student.user_id = auth.uid())
    ), '[]'::JSONB),
    'membership_history', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', history.id, 'membership_id', history.membership_id, 'club_name', club.name,
        'admission_number', student.admission_number, 'old_status', history.old_status,
        'new_status', history.new_status, 'old_leadership_position', history.old_leadership_position,
        'new_leadership_position', history.new_leadership_position,
        'note', history.note, 'created_at', history.created_at
      ) ORDER BY history.created_at DESC)
      FROM public.student_club_membership_history history
      JOIN public.student_club_memberships membership
        ON membership.tenant_id = history.tenant_id AND membership.id = history.membership_id
      JOIN public.student_clubs club
        ON club.tenant_id = membership.tenant_id AND club.id = membership.club_id
      JOIN public.students student
        ON student.tenant_id = membership.tenant_id AND student.id = membership.student_id
      WHERE history.tenant_id = p_tenant_id
        AND (v_can_manage OR student.user_id = auth.uid())
    ), '[]'::JSONB),
    'metrics', (
      SELECT jsonb_build_object(
        'open_cases', count(*) FILTER (WHERE welfare_case.status IN ('open', 'in_progress', 'hearing_scheduled')),
        'open_requests', (SELECT count(*) FROM public.student_welfare_requests request
          JOIN public.students student ON student.tenant_id = request.tenant_id AND student.id = request.student_id
          WHERE request.tenant_id = p_tenant_id
            AND request.status IN ('submitted', 'reviewing', 'referred')
            AND (v_can_manage OR student.user_id = auth.uid()
              OR (request.assigned_officer_id = auth.uid()
                AND app_security.is_welfare_assignee(p_tenant_id, auth.uid())))),
        'active_clubs', (SELECT count(*) FROM public.student_clubs club
          WHERE club.tenant_id = p_tenant_id AND club.is_active)
      )
      FROM public.welfare_cases welfare_case
      WHERE welfare_case.tenant_id = p_tenant_id
        AND (v_can_manage OR (welfare_case.assigned_officer_id = auth.uid()
          AND app_security.is_welfare_assignee(p_tenant_id, auth.uid())))
    )
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_student_welfare_request(
  p_tenant_id UUID,
  p_student_id UUID,
  p_category TEXT,
  p_subject TEXT,
  p_description TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
  v_number TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.is_student_self(p_tenant_id, p_student_id)
     OR NOT EXISTS (
       SELECT 1 FROM public.students
       WHERE tenant_id = p_tenant_id AND id = p_student_id AND status = 'active'
     ) THEN
    RAISE EXCEPTION 'Only an active linked student may submit a welfare request.';
  END IF;
  IF p_category IS NULL
     OR p_category NOT IN ('counselling', 'financial_support', 'accommodation', 'medical_referral', 'safety', 'other')
     OR length(trim(coalesce(p_subject, ''))) NOT BETWEEN 3 AND 180
     OR length(trim(coalesce(p_description, ''))) NOT BETWEEN 3 AND 5000 THEN
    RAISE EXCEPTION 'Enter a valid request category, subject, and description.';
  END IF;
  v_number := 'WR-' || upper(substr(replace(v_id::TEXT, '-', ''), 1, 12));
  INSERT INTO public.student_welfare_requests (
    id, tenant_id, student_id, request_number, category, subject, description
  ) VALUES (
    v_id, p_tenant_id, p_student_id, v_number, p_category, trim(p_subject), trim(p_description)
  );
  INSERT INTO public.welfare_request_history (
    tenant_id, request_id, old_status, new_status, note, actor_user_id
  ) VALUES (p_tenant_id, v_id, NULL, 'submitted', 'Student submitted a welfare request.', auth.uid());
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.student_request_submitted', 'welfare',
    'student_welfare_request', v_id,
    jsonb_build_object('request_number', v_number, 'category', p_category)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.withdraw_student_welfare_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.student_welfare_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Active membership and a withdrawal reason are required.';
  END IF;
  SELECT request.* INTO v_request
  FROM public.student_welfare_requests request
  JOIN public.students student
    ON student.tenant_id = request.tenant_id AND student.id = request.student_id
  WHERE request.tenant_id = p_tenant_id AND request.id = p_request_id
    AND student.user_id = auth.uid()
  FOR UPDATE OF request;
  IF NOT FOUND OR v_request.status <> 'submitted' THEN
    RAISE EXCEPTION 'Only your submitted welfare requests may be withdrawn.';
  END IF;
  UPDATE public.student_welfare_requests SET status = 'withdrawn', updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_request_id;
  INSERT INTO public.welfare_request_history (
    tenant_id, request_id, old_status, new_status, note, actor_user_id
  ) VALUES (p_tenant_id, p_request_id, 'submitted', 'withdrawn', trim(p_note), auth.uid());
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.student_request_withdrawn', 'welfare',
    'student_welfare_request', p_request_id, trim(p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_student_welfare_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_status TEXT,
  p_assigned_officer_id UUID,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.student_welfare_requests%ROWTYPE;
  v_can_manage BOOLEAN;
  v_officer_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare') THEN
    RAISE EXCEPTION 'Active Welfare membership is required.';
  END IF;
  v_can_manage := app_security.has_permission(p_tenant_id, 'welfare.confidential.manage');
  SELECT * INTO v_request FROM public.student_welfare_requests
  WHERE tenant_id = p_tenant_id AND id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Welfare request not found.'; END IF;
  IF NOT v_can_manage AND (
       v_request.assigned_officer_id IS DISTINCT FROM auth.uid()
       OR NOT app_security.is_welfare_assignee(p_tenant_id, auth.uid())
     ) THEN
    RAISE EXCEPTION 'Only the assigned Welfare Officer may update this request.';
  END IF;
  IF p_status IS NULL OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 2000
     OR NOT (
       p_status = v_request.status
       OR (v_request.status = 'submitted' AND p_status IN ('reviewing', 'referred', 'resolved', 'closed'))
       OR (v_request.status = 'reviewing' AND p_status IN ('referred', 'resolved', 'closed'))
       OR (v_request.status = 'referred' AND p_status IN ('reviewing', 'resolved', 'closed'))
       OR (v_request.status = 'resolved' AND p_status = 'closed')
     ) THEN
    RAISE EXCEPTION 'Enter a valid request update and allowed status transition.';
  END IF;
  IF NOT v_can_manage AND p_assigned_officer_id IS NOT NULL
     AND p_assigned_officer_id <> v_request.assigned_officer_id THEN
    RAISE EXCEPTION 'Assigned officers cannot reassign student requests.';
  END IF;
  IF p_assigned_officer_id IS NOT NULL
     AND NOT app_security.is_welfare_assignee(p_tenant_id, p_assigned_officer_id) THEN
    RAISE EXCEPTION 'Assigned welfare officer must be active staff or an authorized Welfare Officer.';
  END IF;
  v_officer_id := coalesce(p_assigned_officer_id, v_request.assigned_officer_id);
  UPDATE public.student_welfare_requests SET status = p_status,
    assigned_officer_id = v_officer_id, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_request_id;
  INSERT INTO public.welfare_request_history (
    tenant_id, request_id, old_status, new_status, note, actor_user_id
  ) VALUES (p_tenant_id, p_request_id, v_request.status, p_status, trim(p_note), auth.uid());
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.student_request_updated', 'welfare',
    'student_welfare_request', p_request_id,
    jsonb_build_object('status', v_request.status, 'assigned_officer_id', v_request.assigned_officer_id),
    jsonb_build_object('status', p_status, 'assigned_officer_id', v_officer_id), trim(p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_welfare_case(
  p_tenant_id UUID,
  p_student_id UUID,
  p_case_category TEXT,
  p_severity TEXT,
  p_summary TEXT,
  p_confidential_notes TEXT,
  p_assigned_officer_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
  v_number TEXT;
  v_officer_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.has_permission(p_tenant_id, 'welfare.confidential.manage') THEN
    RAISE EXCEPTION 'Welfare case-management permission is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.students WHERE tenant_id = p_tenant_id AND id = p_student_id
  ) OR p_case_category IS NULL
     OR p_case_category NOT IN ('counselling', 'welfare_support', 'disciplinary', 'complaint', 'medical_referral')
     OR p_severity IS NULL
     OR p_severity NOT IN ('low', 'normal', 'high', 'critical')
     OR length(trim(coalesce(p_summary, ''))) NOT BETWEEN 3 AND 200
     OR length(trim(coalesce(p_confidential_notes, ''))) NOT BETWEEN 3 AND 5000 THEN
    RAISE EXCEPTION 'Enter a valid student, category, severity, summary, and confidential case note.';
  END IF;
  v_officer_id := coalesce(p_assigned_officer_id, auth.uid());
  IF NOT app_security.is_welfare_assignee(p_tenant_id, v_officer_id) THEN
    RAISE EXCEPTION 'Assigned welfare officer must be active staff or an authorized Welfare Officer.';
  END IF;
  v_number := 'WEL-' || to_char(now(), 'YYYYMM') || '-' || upper(substr(replace(v_id::TEXT, '-', ''), 1, 12));
  INSERT INTO public.welfare_cases (
    id, tenant_id, student_id, case_number, case_category, severity, summary,
    confidential_notes, assigned_officer_id, status, is_confidential
  ) VALUES (
    v_id, p_tenant_id, p_student_id, v_number, p_case_category, p_severity,
    trim(p_summary), trim(p_confidential_notes), v_officer_id, 'open', true
  );
  INSERT INTO public.welfare_case_history (
    tenant_id, case_id, old_status, new_status, old_assigned_officer_id,
    new_assigned_officer_id, note, actor_user_id
  ) VALUES (
    p_tenant_id, v_id, NULL, 'open', NULL, v_officer_id,
    'Confidential welfare case opened.', auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.confidential_case_created', 'welfare',
    'welfare_case', v_id, jsonb_build_object(
      'case_number', v_number, 'student_id', p_student_id,
      'case_category', p_case_category, 'severity', p_severity, 'assigned_officer_id', v_officer_id
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_welfare_case(
  p_tenant_id UUID,
  p_case_id UUID,
  p_status TEXT,
  p_assigned_officer_id UUID,
  p_hearing_scheduled_at TIMESTAMPTZ,
  p_resolution_summary TEXT,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_case public.welfare_cases%ROWTYPE;
  v_can_manage BOOLEAN;
  v_officer_id UUID;
  v_hearing_at TIMESTAMPTZ;
  v_resolution_summary TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare') THEN
    RAISE EXCEPTION 'Active Welfare membership is required.';
  END IF;
  v_can_manage := app_security.has_permission(p_tenant_id, 'welfare.confidential.manage');
  SELECT * INTO v_case FROM public.welfare_cases
  WHERE tenant_id = p_tenant_id AND id = p_case_id FOR UPDATE;
  IF NOT FOUND OR (NOT v_can_manage AND (
       v_case.assigned_officer_id IS DISTINCT FROM auth.uid()
       OR NOT app_security.is_welfare_assignee(p_tenant_id, auth.uid())
     )) THEN
    RAISE EXCEPTION 'Confidential welfare case not found or assigned to this officer.';
  END IF;
  IF p_status IS NULL OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 3000
     OR NOT (
       p_status = v_case.status
       OR (v_case.status = 'open' AND p_status IN ('in_progress', 'hearing_scheduled', 'resolved', 'closed'))
       OR (v_case.status = 'in_progress' AND p_status IN ('hearing_scheduled', 'resolved', 'closed'))
       OR (v_case.status = 'hearing_scheduled' AND p_status IN ('in_progress', 'resolved', 'closed'))
       OR (v_case.status = 'resolved' AND p_status = 'closed')
     ) THEN
    RAISE EXCEPTION 'Enter a valid case update and allowed status transition.';
  END IF;
  IF NOT v_can_manage AND p_assigned_officer_id IS NOT NULL
     AND p_assigned_officer_id <> v_case.assigned_officer_id THEN
    RAISE EXCEPTION 'Assigned officers cannot reassign confidential cases.';
  END IF;
  IF p_status = 'hearing_scheduled'
     AND (p_hearing_scheduled_at IS NULL OR p_hearing_scheduled_at <= now()) THEN
    RAISE EXCEPTION 'Schedule the hearing for a future date and time.';
  END IF;
  IF p_status = 'resolved'
     AND length(trim(coalesce(p_resolution_summary, ''))) NOT BETWEEN 3 AND 3000 THEN
    RAISE EXCEPTION 'Record a resolution summary before resolving the case.';
  END IF;
  IF p_assigned_officer_id IS NOT NULL
     AND NOT app_security.is_welfare_assignee(p_tenant_id, p_assigned_officer_id) THEN
    RAISE EXCEPTION 'Assigned welfare officer must be active staff or an authorized Welfare Officer.';
  END IF;
  v_officer_id := coalesce(p_assigned_officer_id, v_case.assigned_officer_id);
  v_hearing_at := CASE WHEN p_status = 'hearing_scheduled'
    THEN p_hearing_scheduled_at ELSE v_case.hearing_scheduled_at END;
  v_resolution_summary := CASE
    WHEN p_status = 'resolved' THEN trim(p_resolution_summary)
    WHEN p_status = 'closed' THEN v_case.resolution_summary
    ELSE NULL
  END;
  UPDATE public.welfare_cases SET status = p_status, assigned_officer_id = v_officer_id,
    hearing_scheduled_at = v_hearing_at, resolution_summary = v_resolution_summary
  WHERE tenant_id = p_tenant_id AND id = p_case_id;
  INSERT INTO public.welfare_case_history (
    tenant_id, case_id, old_status, new_status, old_assigned_officer_id,
    new_assigned_officer_id, old_hearing_scheduled_at, new_hearing_scheduled_at,
    note, actor_user_id
  ) VALUES (
    p_tenant_id, p_case_id, v_case.status, p_status, v_case.assigned_officer_id,
    v_officer_id, v_case.hearing_scheduled_at, v_hearing_at, trim(p_note), auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.confidential_case_updated', 'welfare',
    'welfare_case', p_case_id,
    jsonb_build_object('status', v_case.status, 'assigned_officer_id', v_case.assigned_officer_id,
      'hearing_scheduled_at', v_case.hearing_scheduled_at),
    jsonb_build_object('status', p_status, 'assigned_officer_id', v_officer_id,
      'hearing_scheduled_at', v_hearing_at,
      'has_resolution_summary', v_resolution_summary IS NOT NULL), trim(p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_welfare_referral(
  p_tenant_id UUID,
  p_student_id UUID,
  p_case_id UUID,
  p_request_id UUID,
  p_referral_type TEXT,
  p_service_provider TEXT,
  p_reason TEXT,
  p_follow_up_on DATE,
  p_confidential_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.has_permission(p_tenant_id, 'welfare.confidential.manage') THEN
    RAISE EXCEPTION 'Welfare case-management permission is required.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.students WHERE tenant_id = p_tenant_id AND id = p_student_id)
     OR (p_case_id IS NULL AND p_request_id IS NULL)
     OR p_referral_type IS NULL
     OR p_referral_type NOT IN ('counselling', 'medical', 'financial_aid', 'accommodation', 'safeguarding', 'external_support', 'other')
     OR length(trim(coalesce(p_service_provider, ''))) > 180
     OR length(trim(coalesce(p_reason, ''))) NOT BETWEEN 3 AND 2000
     OR length(trim(coalesce(p_confidential_notes, ''))) > 3000 THEN
    RAISE EXCEPTION 'Enter valid student referral details and link a case or request.';
  END IF;
  IF p_case_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.welfare_cases
    WHERE tenant_id = p_tenant_id AND id = p_case_id AND student_id = p_student_id
  ) THEN
    RAISE EXCEPTION 'Referral case must belong to the selected student.';
  END IF;
  IF p_request_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.student_welfare_requests
    WHERE tenant_id = p_tenant_id AND id = p_request_id AND student_id = p_student_id
  ) THEN
    RAISE EXCEPTION 'Referral request must belong to the selected student.';
  END IF;
  INSERT INTO public.welfare_referrals (
    id, tenant_id, student_id, source_case_id, source_request_id, referral_type,
    service_provider, reason, follow_up_on, confidential_notes, referred_by
  ) VALUES (
    v_id, p_tenant_id, p_student_id, p_case_id, p_request_id, p_referral_type,
    trim(coalesce(p_service_provider, '')), trim(p_reason), p_follow_up_on,
    trim(coalesce(p_confidential_notes, '')), auth.uid()
  );
  INSERT INTO public.welfare_referral_history (
    tenant_id, referral_id, old_status, new_status, note, actor_user_id
  ) VALUES (p_tenant_id, v_id, NULL, 'referred', 'Referral recorded.', auth.uid());
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.referral_created', 'welfare',
    'welfare_referral', v_id, jsonb_build_object(
      'student_id', p_student_id, 'source_case_id', p_case_id,
      'source_request_id', p_request_id, 'referral_type', p_referral_type
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_welfare_referral(
  p_tenant_id UUID,
  p_referral_id UUID,
  p_status TEXT,
  p_follow_up_on DATE,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_referral public.welfare_referrals%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.has_permission(p_tenant_id, 'welfare.confidential.manage') THEN
    RAISE EXCEPTION 'Welfare case-management permission is required.';
  END IF;
  SELECT * INTO v_referral FROM public.welfare_referrals
  WHERE tenant_id = p_tenant_id AND id = p_referral_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Welfare referral not found.'; END IF;
  IF p_status IS NULL OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 2000
     OR NOT (
       p_status = v_referral.status
       OR (v_referral.status = 'referred' AND p_status IN ('accepted', 'completed', 'cancelled'))
       OR (v_referral.status = 'accepted' AND p_status IN ('completed', 'cancelled'))
     ) THEN
    RAISE EXCEPTION 'Enter a valid referral update and allowed status transition.';
  END IF;
  UPDATE public.welfare_referrals SET status = p_status, follow_up_on = p_follow_up_on, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_referral_id;
  INSERT INTO public.welfare_referral_history (
    tenant_id, referral_id, old_status, new_status, note, actor_user_id
  ) VALUES (p_tenant_id, p_referral_id, v_referral.status, p_status, trim(p_note), auth.uid());
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.referral_updated', 'welfare',
    'welfare_referral', p_referral_id,
    jsonb_build_object('status', v_referral.status, 'follow_up_on', v_referral.follow_up_on),
    jsonb_build_object('status', p_status, 'follow_up_on', p_follow_up_on), trim(p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_student_club(
  p_tenant_id UUID,
  p_club_code TEXT,
  p_name TEXT,
  p_category TEXT,
  p_description TEXT,
  p_meeting_details TEXT,
  p_patron_staff_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.has_permission(p_tenant_id, 'welfare.confidential.manage') THEN
    RAISE EXCEPTION 'Welfare and student-affairs management permission is required.';
  END IF;
  IF length(trim(coalesce(p_club_code, ''))) NOT BETWEEN 2 AND 40
     OR length(trim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 150
     OR length(trim(coalesce(p_category, ''))) NOT BETWEEN 2 AND 60
     OR length(trim(coalesce(p_description, ''))) > 2000
     OR length(trim(coalesce(p_meeting_details, ''))) > 500 THEN
    RAISE EXCEPTION 'Enter a valid club code, name, category, and description.';
  END IF;
  IF p_patron_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_patron_staff_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Club patron must be active staff in this institution.';
  END IF;
  INSERT INTO public.student_clubs (
    tenant_id, club_code, name, category, description, meeting_details,
    patron_staff_id, created_by, is_active
  ) VALUES (
    p_tenant_id, upper(trim(p_club_code)), trim(p_name), trim(p_category),
    trim(coalesce(p_description, '')), trim(coalesce(p_meeting_details, '')),
    p_patron_staff_id, auth.uid(), true
  ) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.student_club_created', 'welfare',
    'student_club', v_id, jsonb_build_object('club_code', upper(trim(p_club_code)), 'name', trim(p_name))
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_student_club(
  p_tenant_id UUID,
  p_club_id UUID,
  p_name TEXT,
  p_category TEXT,
  p_description TEXT,
  p_meeting_details TEXT,
  p_patron_staff_id UUID,
  p_is_active BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_club public.student_clubs%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.has_permission(p_tenant_id, 'welfare.confidential.manage') THEN
    RAISE EXCEPTION 'Welfare and student-affairs management permission is required.';
  END IF;
  SELECT * INTO v_club FROM public.student_clubs
  WHERE tenant_id = p_tenant_id AND id = p_club_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Student club not found.'; END IF;
  IF length(trim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 150
     OR length(trim(coalesce(p_category, ''))) NOT BETWEEN 2 AND 60
     OR length(trim(coalesce(p_description, ''))) > 2000
     OR length(trim(coalesce(p_meeting_details, ''))) > 500
     OR p_is_active IS NULL THEN
    RAISE EXCEPTION 'Enter valid club details and active status.';
  END IF;
  IF p_patron_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_patron_staff_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Club patron must be active staff in this institution.';
  END IF;
  UPDATE public.student_clubs SET name = trim(p_name), category = trim(p_category),
    description = trim(coalesce(p_description, '')), meeting_details = trim(coalesce(p_meeting_details, '')),
    patron_staff_id = p_patron_staff_id, is_active = p_is_active, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_club_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.student_club_updated', 'welfare',
    'student_club', p_club_id,
    jsonb_build_object('name', v_club.name, 'is_active', v_club.is_active),
    jsonb_build_object('name', trim(p_name), 'is_active', p_is_active)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.request_student_club_membership(
  p_tenant_id UUID,
  p_club_id UUID,
  p_student_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.is_student_self(p_tenant_id, p_student_id)
     OR NOT EXISTS (
       SELECT 1 FROM public.students
       WHERE tenant_id = p_tenant_id AND id = p_student_id AND status = 'active'
     )
     OR NOT EXISTS (
       SELECT 1 FROM public.student_clubs
       WHERE tenant_id = p_tenant_id AND id = p_club_id AND is_active
     ) THEN
    RAISE EXCEPTION 'An active linked student may request membership in an active club.';
  END IF;
  INSERT INTO public.student_club_memberships (tenant_id, club_id, student_id)
  VALUES (p_tenant_id, p_club_id, p_student_id)
  ON CONFLICT (tenant_id, club_id, student_id) DO UPDATE
    SET status = 'pending', leadership_position = NULL, appointed_by = NULL,
      requested_at = now(), joined_at = NULL, updated_at = now()
    WHERE student_club_memberships.status IN ('left', 'rejected')
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'A membership request is already pending or the student is already a member.';
  END IF;
  INSERT INTO public.student_club_membership_history (
    tenant_id, membership_id, old_status, new_status, note, actor_user_id
  ) VALUES (p_tenant_id, v_id, NULL, 'pending', 'Student requested club membership.', auth.uid());
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.club_membership_requested', 'welfare',
    'student_club_membership', v_id, jsonb_build_object('club_id', p_club_id, 'student_id', p_student_id)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.leave_student_club(
  p_tenant_id UUID,
  p_membership_id UUID,
  p_student_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_membership public.student_club_memberships%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.is_student_self(p_tenant_id, p_student_id) THEN
    RAISE EXCEPTION 'Only the linked student may leave their club membership.';
  END IF;
  SELECT * INTO v_membership FROM public.student_club_memberships
  WHERE tenant_id = p_tenant_id AND id = p_membership_id AND student_id = p_student_id
  FOR UPDATE;
  IF NOT FOUND OR v_membership.status NOT IN ('pending', 'active') THEN
    RAISE EXCEPTION 'Pending or active club membership not found.';
  END IF;
  UPDATE public.student_club_memberships SET status = 'left',
    leadership_position = NULL, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_membership_id;
  INSERT INTO public.student_club_membership_history (
    tenant_id, membership_id, old_status, new_status, old_leadership_position,
    note, actor_user_id
  ) VALUES (
    p_tenant_id, p_membership_id, v_membership.status, 'left',
    v_membership.leadership_position, 'Student left the club.', auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.club_membership_left', 'welfare',
    'student_club_membership', p_membership_id, 'Student left the club.'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.manage_student_club_membership(
  p_tenant_id UUID,
  p_membership_id UUID,
  p_status TEXT,
  p_leadership_position TEXT,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_membership public.student_club_memberships%ROWTYPE;
  v_position TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'welfare')
     OR NOT app_security.has_permission(p_tenant_id, 'welfare.confidential.manage') THEN
    RAISE EXCEPTION 'Welfare and student-affairs management permission is required.';
  END IF;
  SELECT * INTO v_membership FROM public.student_club_memberships
  WHERE tenant_id = p_tenant_id AND id = p_membership_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Student club membership not found.'; END IF;
  v_position := nullif(trim(coalesce(p_leadership_position, '')), '');
  IF p_status IS NULL OR p_status NOT IN ('pending', 'active', 'rejected', 'left')
     OR (p_status = 'active' AND v_position IS NOT NULL AND length(v_position) NOT BETWEEN 2 AND 80)
     OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Enter valid membership status, leadership position, and reason.';
  END IF;
  IF p_status <> 'active' THEN v_position := NULL; END IF;
  UPDATE public.student_club_memberships SET status = p_status,
    leadership_position = CASE WHEN p_status = 'active' THEN v_position ELSE NULL END,
    joined_at = CASE
      WHEN p_status = 'active' AND v_membership.status <> 'active' THEN now()
      ELSE joined_at
    END,
    appointed_by = CASE WHEN p_status = 'active' AND v_position IS NOT NULL THEN auth.uid() ELSE NULL END,
    updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_membership_id;
  INSERT INTO public.student_club_membership_history (
    tenant_id, membership_id, old_status, new_status, old_leadership_position,
    new_leadership_position, note, actor_user_id
  ) VALUES (
    p_tenant_id, p_membership_id, v_membership.status, p_status,
    v_membership.leadership_position, v_position, trim(p_note), auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'welfare.club_membership_managed', 'welfare',
    'student_club_membership', p_membership_id,
    jsonb_build_object('status', v_membership.status, 'leadership_position', v_membership.leadership_position),
    jsonb_build_object('status', p_status, 'leadership_position', v_position), trim(p_note)
  );
END;
$$;

REVOKE ALL ON FUNCTION app_security.is_welfare_assignee(UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.is_current_welfare_assignee(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_security.is_current_welfare_assignee(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.get_welfare_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_student_welfare_request(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.withdraw_student_welfare_request(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_student_welfare_request(UUID, UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_welfare_case(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_welfare_case(UUID, UUID, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_welfare_referral(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_welfare_referral(UUID, UUID, TEXT, DATE, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_student_club(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_student_club(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_student_club_membership(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leave_student_club(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.manage_student_club_membership(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_welfare_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_student_welfare_request(UUID, UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.withdraw_student_welfare_request(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_student_welfare_request(UUID, UUID, TEXT, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_welfare_case(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_welfare_case(UUID, UUID, TEXT, UUID, TIMESTAMPTZ, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_welfare_referral(UUID, UUID, UUID, UUID, TEXT, TEXT, TEXT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_welfare_referral(UUID, UUID, TEXT, DATE, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_student_club(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_student_club(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_student_club_membership(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_student_club(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.manage_student_club_membership(UUID, UUID, TEXT, TEXT, TEXT) TO authenticated;
