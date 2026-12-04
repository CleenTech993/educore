CREATE TABLE public.admission_selection_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  application_id UUID NOT NULL,
  recommended_programme_id UUID NOT NULL,
  recommendation VARCHAR(16) NOT NULL CHECK (recommendation IN ('offer', 'waitlist', 'reject')),
  merit_score NUMERIC(6, 2) CHECK (merit_score IS NULL OR merit_score BETWEEN 0 AND 100),
  rationale TEXT NOT NULL,
  committee_members JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(committee_members) = 'array'),
  conflict_declarations JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(conflict_declarations) = 'array'),
  recorded_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, application_id)
    REFERENCES public.admission_applications(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, recommended_programme_id)
    REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_admission_selection_history
  ON public.admission_selection_records (tenant_id, application_id, created_at DESC);

CREATE TABLE public.admission_offers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  application_id UUID NOT NULL,
  programme_id UUID NOT NULL,
  offer_number VARCHAR(100) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'accepted', 'declined', 'expired', 'cancelled')),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at DATE NOT NULL,
  issued_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  responded_at TIMESTAMPTZ,
  response_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, offer_number),
  UNIQUE (tenant_id, application_id),
  FOREIGN KEY (tenant_id, application_id)
    REFERENCES public.admission_applications(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, programme_id)
    REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (status = 'pending' AND responded_at IS NULL)
    OR (status <> 'pending' AND responded_at IS NOT NULL)
  )
);

ALTER TABLE public.admission_selection_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admission_offers ENABLE ROW LEVEL SECURITY;

CREATE POLICY admission_selection_records_read
  ON public.admission_selection_records
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.read')
  );
CREATE POLICY admission_selection_records_insert
  ON public.admission_selection_records
  FOR INSERT
  WITH CHECK (
    recorded_by = auth.uid()
    AND app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'admissions')
    AND app_security.has_permission(tenant_id, 'admissions.review')
  );
CREATE POLICY admission_offers_read
  ON public.admission_offers
  FOR SELECT
  USING (
    app_security.is_admission_applicant(tenant_id, application_id)
    OR (
      app_security.is_tenant_member(tenant_id)
      AND app_security.is_module_enabled(tenant_id, 'admissions')
      AND app_security.has_permission(tenant_id, 'admissions.read')
    )
  );

REVOKE ALL ON public.admission_selection_records, public.admission_offers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.admission_selection_records, public.admission_offers TO authenticated;

ALTER TABLE public.admission_applications
  ADD COLUMN IF NOT EXISTS selection_status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (selection_status IN ('pending', 'offer', 'waitlist', 'reject'));

CREATE OR REPLACE FUNCTION public.record_admission_selection(
  p_tenant_id UUID,
  p_application_id UUID,
  p_programme_id UUID,
  p_recommendation TEXT,
  p_merit_score NUMERIC,
  p_rationale TEXT,
  p_committee_members TEXT[],
  p_conflict_declarations TEXT[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_record_id UUID;
  v_application public.admission_applications%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions')
     OR NOT app_security.has_permission(p_tenant_id, 'admissions.review') THEN
    RAISE EXCEPTION 'Active admissions.review access is required.';
  END IF;
  IF p_recommendation IS NULL OR p_recommendation NOT IN ('offer', 'waitlist', 'reject')
     OR length(trim(COALESCE(p_rationale, ''))) < 5
     OR (p_merit_score IS NOT NULL AND p_merit_score NOT BETWEEN 0 AND 100)
     OR cardinality(COALESCE(p_committee_members, ARRAY[]::TEXT[])) = 0
     OR EXISTS (
       SELECT 1
       FROM unnest(COALESCE(p_committee_members, ARRAY[]::TEXT[])) AS members(member_name)
       WHERE length(trim(members.member_name)) < 3
     ) THEN
    RAISE EXCEPTION 'Provide a valid recommendation, rationale, merit score, and committee members.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM unnest(COALESCE(p_conflict_declarations, ARRAY[]::TEXT[])) AS declarations(declaration)
    WHERE length(trim(declarations.declaration)) < 3
  ) THEN
    RAISE EXCEPTION 'Conflict declarations must contain a member name and declaration.';
  END IF;
  SELECT * INTO v_application
  FROM public.admission_applications
  WHERE tenant_id = p_tenant_id AND id = p_application_id
  FOR UPDATE;
  IF NOT FOUND OR v_application.status IN ('enrolled', 'rejected', 'withdrawn') THEN
    RAISE EXCEPTION 'The application or recommended programme is unavailable.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.programmes programme
    WHERE programme.tenant_id = p_tenant_id
      AND programme.id = p_programme_id
      AND programme.is_active
  ) THEN
    RAISE EXCEPTION 'The application or recommended programme is unavailable.';
  END IF;

  INSERT INTO public.admission_selection_records (
    tenant_id, application_id, recommended_programme_id, recommendation,
    merit_score, rationale, committee_members, conflict_declarations, recorded_by
  ) VALUES (
    p_tenant_id, p_application_id, p_programme_id, p_recommendation,
    p_merit_score, trim(p_rationale), to_jsonb(p_committee_members),
    to_jsonb(COALESCE(p_conflict_declarations, ARRAY[]::TEXT[])), auth.uid()
  )
  RETURNING id INTO v_record_id;

  UPDATE public.admission_applications
  SET admitted_programme_id = CASE WHEN p_recommendation = 'offer' THEN p_programme_id ELSE admitted_programme_id END,
      selection_status = p_recommendation,
      departmental_review_status = p_recommendation,
      departmental_review_notes = trim(p_rationale),
      reviewed_by = auth.uid(),
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_application_id;

  RETURN v_record_id;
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
  ORDER BY offer.issued_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_my_admission_offers(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  application_id UUID,
  application_number VARCHAR,
  programme_id UUID,
  programme_name VARCHAR,
  offer_number VARCHAR,
  status VARCHAR,
  issued_at TIMESTAMPTZ,
  expires_at DATE,
  responded_at TIMESTAMPTZ,
  response_reason TEXT,
  admission_number VARCHAR
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_module_enabled(p_tenant_id, 'admissions') THEN
    RAISE EXCEPTION 'Sign in to an eligible applicant account.';
  END IF;

  RETURN QUERY
  SELECT offer.id, offer.tenant_id, offer.application_id,
         application.application_number, offer.programme_id, programme.name,
         offer.offer_number, offer.status, offer.issued_at, offer.expires_at,
         offer.responded_at, offer.response_reason, student.admission_number
  FROM public.admission_offers offer
  JOIN public.admission_applications application
    ON application.tenant_id = offer.tenant_id AND application.id = offer.application_id
  JOIN public.programmes programme
    ON programme.tenant_id = offer.tenant_id AND programme.id = offer.programme_id
  LEFT JOIN public.students student
    ON student.tenant_id = offer.tenant_id AND student.admission_application_id = offer.application_id
  WHERE offer.tenant_id = p_tenant_id
    AND application.applicant_user_id = auth.uid()
  ORDER BY offer.issued_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_admission_offer(
  p_tenant_id UUID,
  p_offer_id UUID,
  p_accept BOOLEAN,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_offer public.admission_offers%ROWTYPE;
  v_application public.admission_applications%ROWTYPE;
  v_campus_id UUID;
  v_enrollment JSONB;
BEGIN
  SELECT offer.* INTO v_offer
  FROM public.admission_offers offer
  JOIN public.admission_applications application
    ON application.tenant_id = offer.tenant_id AND application.id = offer.application_id
  WHERE offer.tenant_id = p_tenant_id
    AND offer.id = p_offer_id
    AND application.applicant_user_id = auth.uid()
  FOR UPDATE OF offer;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Admission offer not found for the signed-in applicant.';
  END IF;
  IF v_offer.status <> 'pending' THEN
    RAISE EXCEPTION 'This admission offer has already been answered or closed.';
  END IF;

  SELECT application.* INTO v_application
  FROM public.admission_applications application
  WHERE application.tenant_id = p_tenant_id AND application.id = v_offer.application_id
  FOR UPDATE;
  IF v_offer.expires_at < CURRENT_DATE THEN
    UPDATE public.admission_offers
    SET status = 'expired', responded_at = now(), updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = p_offer_id;
    RETURN jsonb_build_object('status', 'expired', 'admission_number', NULL);
  END IF;
  IF v_application.status <> 'approved' THEN
    RAISE EXCEPTION 'The application is no longer eligible to respond to this offer.';
  END IF;

  UPDATE public.admission_offers
  SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END,
      responded_at = now(),
      response_reason = NULLIF(trim(COALESCE(p_reason, '')), ''),
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_offer_id;

  IF NOT p_accept THEN
    UPDATE public.admission_applications
    SET status = 'withdrawn',
        decision_reason = COALESCE(NULLIF(trim(p_reason), ''), 'Applicant declined the admission offer.'),
        updated_at = now()
    WHERE tenant_id = p_tenant_id AND id = v_application.id;
    RETURN jsonb_build_object('status', 'declined', 'admission_number', NULL);
  END IF;

  IF NOT v_application.admission_fee_required OR v_application.admission_fee_paid THEN
    SELECT campus.id INTO v_campus_id
    FROM public.campuses campus
    WHERE campus.tenant_id = p_tenant_id AND campus.is_active
    ORDER BY campus.is_main DESC, campus.created_at, campus.id
    LIMIT 1;
    IF v_campus_id IS NULL THEN
      RAISE EXCEPTION 'Configure an active campus before completing admission.';
    END IF;

    v_enrollment := app_security.enroll_approved_admission(
      p_tenant_id, v_application.id, v_offer.programme_id, v_campus_id, NULL, v_application.approved_by
    );
    RETURN jsonb_build_object(
      'status', 'accepted',
      'admission_number', v_enrollment->>'admission_number'
    );
  END IF;

  RETURN jsonb_build_object('status', 'accepted', 'admission_number', NULL);
END;
$$;

ALTER FUNCTION app_security.enroll_approved_admission(UUID, UUID, UUID, UUID, UUID, UUID)
  RENAME TO enroll_approved_admission_without_offer;

CREATE OR REPLACE FUNCTION app_security.enroll_approved_admission(
  p_tenant_id UUID,
  p_application_id UUID,
  p_admitted_programme_id UUID,
  p_campus_id UUID,
  p_cohort_id UUID,
  p_actor_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.admission_offers offer
    WHERE offer.tenant_id = p_tenant_id
      AND offer.application_id = p_application_id
      AND offer.programme_id = p_admitted_programme_id
      AND offer.status = 'accepted'
  ) THEN
    RETURN NULL;
  END IF;

  RETURN app_security.enroll_approved_admission_without_offer(
    p_tenant_id, p_application_id, p_admitted_programme_id, p_campus_id, p_cohort_id, p_actor_user_id
  );
END;
$$;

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
  v_programme_id UUID;
  v_offer_id UUID;
BEGIN
  IF NEW.entity_type <> 'admission_application'
     OR OLD.status <> 'pending'
     OR NEW.status NOT IN ('approved', 'rejected') THEN
    RETURN NEW;
  END IF;

  SELECT action.actor_user_id, action.comment
  INTO v_decider, v_comment
  FROM public.institution_workflow_actions action
  WHERE action.tenant_id = NEW.tenant_id
    AND action.request_id = NEW.id
    AND action.decision = NEW.status
  ORDER BY action.step_order DESC, action.acted_at DESC
  LIMIT 1;
  IF v_decider IS NULL THEN
    RAISE EXCEPTION 'A completed admissions workflow must have a matching final decision.';
  END IF;

  SELECT application.* INTO v_application
  FROM public.admission_applications application
  WHERE application.tenant_id = NEW.tenant_id AND application.id = NEW.entity_id
  FOR UPDATE;
  IF NOT FOUND OR v_application.status NOT IN ('submitted', 'under_verification', 'departmental_review', 'waitlisted') THEN
    RAISE EXCEPTION 'The linked application is no longer awaiting admission review.';
  END IF;

  IF NEW.status = 'rejected' THEN
    UPDATE public.admission_applications
    SET status = 'rejected', decision_reason = v_comment, reviewed_by = v_decider,
        decided_at = now(), updated_at = now()
    WHERE tenant_id = NEW.tenant_id AND id = NEW.entity_id;
    RETURN NEW;
  END IF;

  v_programme_id := COALESCE(v_application.admitted_programme_id, v_application.first_choice_programme_id);
  IF NOT EXISTS (
    SELECT 1 FROM public.programmes programme
    WHERE programme.tenant_id = NEW.tenant_id
      AND programme.id = v_programme_id
      AND programme.is_active
  ) THEN
    RAISE EXCEPTION 'Select an active programme before approving the admission offer.';
  END IF;

  UPDATE public.admission_applications
  SET status = 'approved', admitted_programme_id = v_programme_id,
      approved_by = v_decider, decision_reason = v_comment,
      decided_at = now(), updated_at = now()
  WHERE tenant_id = NEW.tenant_id AND id = NEW.entity_id;

  INSERT INTO public.admission_offers (
    tenant_id, application_id, programme_id, offer_number, expires_at, issued_by
  ) VALUES (
    NEW.tenant_id, NEW.entity_id, v_programme_id,
    v_application.application_number || '/OFFER',
    CURRENT_DATE + 30, v_decider
  )
  RETURNING id INTO v_offer_id;

  INSERT INTO public.notifications_queue (
    tenant_id, recipient_user_id, recipient_contact, channel, subject, body,
    status, provider_name, provider_confirmed_at
  ) VALUES (
    NEW.tenant_id, v_application.applicant_user_id, v_application.email, 'in_app',
    'Admission Offer — Action Required',
    format(
      'An admission offer is available for application %s. Sign in to review and accept or decline it by %s.',
      v_application.application_number, to_char(CURRENT_DATE + 30, 'DD Mon YYYY')
    ),
    'delivered', 'educore_in_app', now()
  );

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.record_admission_selection(UUID, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT[], TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_admission_offers(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_my_admission_offers(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_to_admission_offer(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_security.enroll_approved_admission(UUID, UUID, UUID, UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.enroll_approved_admission_without_offer(UUID, UUID, UUID, UUID, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_admission_selection(UUID, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT[], TEXT[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_admission_offers(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_my_admission_offers(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_admission_offer(UUID, UUID, BOOLEAN, TEXT) TO authenticated;
