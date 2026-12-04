CREATE TABLE public.student_programme_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  from_department_id UUID NOT NULL,
  to_department_id UUID NOT NULL,
  from_programme_id UUID NOT NULL,
  to_programme_id UUID NOT NULL,
  from_curriculum_version_id UUID NOT NULL,
  to_curriculum_version_id UUID NOT NULL,
  reason TEXT NOT NULL,
  effective_date DATE NOT NULL,
  changed_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, from_department_id) REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, to_department_id) REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, from_programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, to_programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, from_curriculum_version_id) REFERENCES public.curriculum_versions(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, to_curriculum_version_id) REFERENCES public.curriculum_versions(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX student_programme_history_student
  ON public.student_programme_history (tenant_id, student_id, effective_date DESC);

ALTER TABLE public.student_programme_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY student_programme_history_read
  ON public.student_programme_history
  FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'students')
    AND (
      app_security.is_student_self(tenant_id, student_id)
      OR (
        app_security.is_tenant_member(tenant_id)
        AND (
          app_security.has_permission(tenant_id, 'students.manage')
          OR (
            app_security.has_permission(tenant_id, 'students.read')
            AND EXISTS (
              SELECT 1 FROM public.students student
              JOIN public.departments department
                ON department.tenant_id = student.tenant_id AND department.id = student.department_id
              WHERE student.tenant_id = student_programme_history.tenant_id
                AND student.id = student_programme_history.student_id
                AND department.hod_user_id = auth.uid()
            )
          )
        )
      )
    )
  );

REVOKE INSERT, UPDATE, DELETE ON public.student_programme_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.student_programme_history TO authenticated;

DROP POLICY IF EXISTS student_lifecycle_requests_scoped_read ON public.student_lifecycle_requests;
CREATE POLICY student_lifecycle_requests_scoped_read
  ON public.student_lifecycle_requests
  FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'students')
    AND (
      app_security.is_student_self(tenant_id, student_id)
      OR (
        app_security.is_tenant_member(tenant_id)
        AND (
          app_security.has_permission(tenant_id, 'students.manage')
          OR (
            app_security.has_permission(tenant_id, 'students.read')
            AND EXISTS (
              SELECT 1 FROM public.students student
              JOIN public.departments department
                ON department.tenant_id = student.tenant_id AND department.id = student.department_id
              WHERE student.tenant_id = student_lifecycle_requests.tenant_id
                AND student.id = student_lifecycle_requests.student_id
                AND department.hod_user_id = auth.uid()
            )
          )
        )
      )
    )
  );

REVOKE INSERT, UPDATE, DELETE ON public.student_lifecycle_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.student_lifecycle_requests TO authenticated;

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
         WHERE own_student.tenant_id = p_tenant_id AND own_student.user_id = auth.uid()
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
      app_security.has_permission(p_tenant_id, 'students.manage')
      OR app_security.is_student_self(p_tenant_id, request.student_id)
      OR (
        app_security.has_permission(p_tenant_id, 'students.read')
        AND EXISTS (
          SELECT 1 FROM public.departments department
          WHERE department.tenant_id = student.tenant_id
            AND department.id = student.department_id
            AND department.hod_user_id = auth.uid()
        )
      )
    )
  ORDER BY request.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_student_lifecycle_request(
  p_tenant_id UUID,
  p_student_id UUID,
  p_request_type VARCHAR,
  p_to_programme_id UUID,
  p_to_campus_id UUID,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student public.students%ROWTYPE;
  v_request_id UUID;
  v_reason TEXT := trim(COALESCE(p_reason, ''));
BEGIN
  IF NOT app_security.is_module_enabled(p_tenant_id, 'students') THEN
    RAISE EXCEPTION 'Active student module membership is required.';
  END IF;

  SELECT student.* INTO v_student
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id AND student.id = p_student_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student record not found in this institution.';
  END IF;

  IF NOT (
    app_security.is_student_self(p_tenant_id, p_student_id)
    OR (
      app_security.is_tenant_member(p_tenant_id)
      AND (
        app_security.has_permission(p_tenant_id, 'students.manage')
        OR (
          app_security.has_permission(p_tenant_id, 'students.read')
          AND EXISTS (
            SELECT 1 FROM public.departments department
            WHERE department.tenant_id = p_tenant_id
              AND department.id = v_student.department_id
              AND department.hod_user_id = auth.uid()
          )
        )
      )
    )
  ) THEN
    RAISE EXCEPTION 'You may only request changes for your own student record or assigned department.';
  END IF;

  IF v_student.status NOT IN ('admitted', 'active', 'deferred')
     OR length(v_reason) < 10 OR length(v_reason) > 1000
     OR p_request_type IS NULL
     OR p_request_type NOT IN ('course_change', 'campus_transfer', 'deferment', 'resumption', 'withdrawal') THEN
    RAISE EXCEPTION 'Select a valid request type, provide a reason of 10 to 1,000 characters, and ensure the student has an eligible status.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.student_lifecycle_requests request
    WHERE request.tenant_id = p_tenant_id
      AND request.student_id = p_student_id
      AND request.status IN ('pending', 'hod_reviewed')
  ) THEN
    RAISE EXCEPTION 'The student already has an unresolved lifecycle request.';
  END IF;

  IF p_request_type = 'course_change' THEN
    IF p_to_programme_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.programmes programme
      JOIN public.curriculum_versions version
        ON version.tenant_id = programme.tenant_id
       AND version.programme_id = programme.id
       AND version.status = 'active'
      WHERE programme.tenant_id = p_tenant_id
        AND programme.id = p_to_programme_id
        AND programme.is_active
        AND programme.id <> v_student.programme_id
    ) THEN
      RAISE EXCEPTION 'Select a different active programme with an active curriculum version.';
    END IF;
  ELSIF p_request_type = 'campus_transfer' THEN
    IF p_to_campus_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.campuses campus
      WHERE campus.tenant_id = p_tenant_id
        AND campus.id = p_to_campus_id
        AND campus.is_active
        AND campus.id <> v_student.campus_id
    ) THEN
      RAISE EXCEPTION 'Select a different active campus.';
    END IF;
  ELSIF p_to_programme_id IS NOT NULL OR p_to_campus_id IS NOT NULL THEN
    RAISE EXCEPTION 'Only course changes and campus transfers accept a target programme or campus.';
  END IF;

  INSERT INTO public.student_lifecycle_requests (
    tenant_id, student_id, request_type,
    from_programme_id, to_programme_id,
    from_campus_id, to_campus_id, reason
  ) VALUES (
    p_tenant_id, p_student_id, p_request_type,
    v_student.programme_id, p_to_programme_id,
    v_student.campus_id, p_to_campus_id, v_reason
  )
  RETURNING id INTO v_request_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'student.lifecycle.requested', 'students',
    'student_lifecycle_request', v_request_id,
    jsonb_build_object('student_id', p_student_id, 'request_type', p_request_type),
    v_reason
  );

  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_student_lifecycle_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_approve BOOLEAN,
  p_decision_reason TEXT,
  p_effective_date DATE DEFAULT CURRENT_DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.student_lifecycle_requests%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_target_programme public.programmes%ROWTYPE;
  v_target_curriculum public.curriculum_versions%ROWTYPE;
  v_reason TEXT := trim(COALESCE(p_decision_reason, ''));
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'students')
     OR NOT app_security.has_permission(p_tenant_id, 'students.manage') THEN
    RAISE EXCEPTION 'Active students.manage access is required to decide lifecycle requests.';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 1000 OR p_effective_date IS NULL THEN
    RAISE EXCEPTION 'Provide an effective date and decision reason between 5 and 1,000 characters.';
  END IF;

  SELECT request.* INTO v_request
  FROM public.student_lifecycle_requests request
  WHERE request.tenant_id = p_tenant_id AND request.id = p_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status NOT IN ('pending', 'hod_reviewed') THEN
    RAISE EXCEPTION 'The lifecycle request is unavailable or already decided.';
  END IF;

  SELECT student.* INTO v_student
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id AND student.id = v_request.student_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student record not found in this institution.';
  END IF;

  IF p_approve THEN
    IF v_student.programme_id IS DISTINCT FROM v_request.from_programme_id
       OR v_student.campus_id IS DISTINCT FROM v_request.from_campus_id THEN
      RAISE EXCEPTION 'The student record changed after this request was submitted; review the request again.';
    END IF;
    IF v_request.request_type IN ('course_change', 'campus_transfer', 'deferment', 'withdrawal')
       AND EXISTS (
         SELECT 1 FROM public.student_class_memberships membership
         WHERE membership.tenant_id = p_tenant_id
           AND membership.student_id = v_student.id
           AND membership.valid_to IS NULL
           AND membership.valid_from > p_effective_date
       ) THEN
      RAISE EXCEPTION 'The effective date cannot precede the current class allocation.';
    END IF;

    CASE v_request.request_type
      WHEN 'course_change' THEN
        SELECT programme.* INTO v_target_programme
        FROM public.programmes programme
        WHERE programme.tenant_id = p_tenant_id
          AND programme.id = v_request.to_programme_id
          AND programme.is_active
        FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'The requested programme is no longer active.';
        END IF;
        SELECT version.* INTO v_target_curriculum
        FROM public.curriculum_versions version
        WHERE version.tenant_id = p_tenant_id
          AND version.programme_id = v_target_programme.id
          AND version.status = 'active'
        ORDER BY version.effective_from DESC, version.created_at DESC
        LIMIT 1
        FOR SHARE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'The requested programme has no active curriculum version.';
        END IF;

        INSERT INTO public.student_programme_history (
          tenant_id, student_id, from_department_id, to_department_id,
          from_programme_id, to_programme_id, from_curriculum_version_id,
          to_curriculum_version_id, reason, effective_date, changed_by
        ) VALUES (
          p_tenant_id, v_student.id, v_student.department_id, v_target_programme.department_id,
          v_student.programme_id, v_target_programme.id, v_student.curriculum_version_id,
          v_target_curriculum.id, v_reason, p_effective_date, auth.uid()
        );
        UPDATE public.student_class_memberships
        SET valid_to = p_effective_date
        WHERE tenant_id = p_tenant_id
          AND student_id = v_student.id
          AND valid_to IS NULL;
        UPDATE public.students
        SET department_id = v_target_programme.department_id,
            programme_id = v_target_programme.id,
            curriculum_version_id = v_target_curriculum.id,
            current_stage_number = 1,
            cohort_id = NULL,
            updated_at = now()
        WHERE tenant_id = p_tenant_id AND id = v_student.id;

      WHEN 'campus_transfer' THEN
        IF NOT EXISTS (
          SELECT 1 FROM public.campuses campus
          WHERE campus.tenant_id = p_tenant_id
            AND campus.id = v_request.to_campus_id
            AND campus.is_active
        ) THEN
          RAISE EXCEPTION 'The requested campus is no longer active.';
        END IF;
        UPDATE public.student_class_memberships
        SET valid_to = p_effective_date
        WHERE tenant_id = p_tenant_id
          AND student_id = v_student.id
          AND valid_to IS NULL;
        UPDATE public.students
        SET campus_id = v_request.to_campus_id,
            cohort_id = NULL,
            updated_at = now()
        WHERE tenant_id = p_tenant_id AND id = v_student.id;

      WHEN 'deferment' THEN
        IF v_student.status <> 'active' THEN
          RAISE EXCEPTION 'Only active students may be deferred.';
        END IF;
        UPDATE public.student_class_memberships
        SET valid_to = p_effective_date
        WHERE tenant_id = p_tenant_id
          AND student_id = v_student.id
          AND valid_to IS NULL;
        UPDATE public.students SET status = 'deferred', updated_at = now()
        WHERE tenant_id = p_tenant_id AND id = v_student.id;
        INSERT INTO public.student_status_history (
          tenant_id, student_id, from_status, to_status, reason, effective_date, changed_by
        ) VALUES (
          p_tenant_id, v_student.id, v_student.status, 'deferred', v_reason, p_effective_date, auth.uid()
        );

      WHEN 'resumption' THEN
        IF v_student.status <> 'deferred' THEN
          RAISE EXCEPTION 'Only deferred students may resume study.';
        END IF;
        UPDATE public.students SET status = 'active', updated_at = now()
        WHERE tenant_id = p_tenant_id AND id = v_student.id;
        INSERT INTO public.student_status_history (
          tenant_id, student_id, from_status, to_status, reason, effective_date, changed_by
        ) VALUES (
          p_tenant_id, v_student.id, v_student.status, 'active', v_reason, p_effective_date, auth.uid()
        );

      WHEN 'withdrawal' THEN
        IF v_student.status NOT IN ('active', 'admitted', 'deferred') THEN
          RAISE EXCEPTION 'This student status does not allow withdrawal.';
        END IF;
        UPDATE public.student_class_memberships
        SET valid_to = p_effective_date
        WHERE tenant_id = p_tenant_id
          AND student_id = v_student.id
          AND valid_to IS NULL;
        UPDATE public.students SET status = 'withdrawn', updated_at = now()
        WHERE tenant_id = p_tenant_id AND id = v_student.id;
        INSERT INTO public.student_status_history (
          tenant_id, student_id, from_status, to_status, reason, effective_date, changed_by
        ) VALUES (
          p_tenant_id, v_student.id, v_student.status, 'withdrawn', v_reason, p_effective_date, auth.uid()
        );

      ELSE
        RAISE EXCEPTION 'Unsupported student lifecycle request type.';
    END CASE;
  END IF;

  UPDATE public.student_lifecycle_requests
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      decision_notes = v_reason,
      decided_by = auth.uid(),
      decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_request_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(),
    CASE WHEN p_approve THEN 'student.lifecycle.approved' ELSE 'student.lifecycle.rejected' END,
    'students', 'student_lifecycle_request', p_request_id,
    jsonb_build_object('status', v_request.status),
    jsonb_build_object('status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END),
    v_reason
  );

  RETURN p_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_student_lifecycle_options(p_tenant_id UUID)
RETURNS TABLE (
  option_type TEXT,
  id UUID,
  code VARCHAR,
  name VARCHAR
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_module_enabled(p_tenant_id, 'students')
     OR NOT app_security.is_tenant_member(p_tenant_id) THEN
    RAISE EXCEPTION 'Active student module membership is required.';
  END IF;

  RETURN QUERY
  SELECT 'programme'::TEXT,
         programme.id,
         programme.code,
         programme.name
  FROM public.programmes programme
  WHERE programme.tenant_id = p_tenant_id
    AND programme.is_active
    AND EXISTS (
      SELECT 1
      FROM public.curriculum_versions version
      WHERE version.tenant_id = p_tenant_id
        AND version.programme_id = programme.id
        AND version.status = 'active'
    )
  UNION ALL
  SELECT 'campus'::TEXT,
         campus.id,
         campus.code,
         campus.name
  FROM public.campuses campus
  WHERE campus.tenant_id = p_tenant_id
    AND campus.is_active
  ORDER BY 1, 3;
END;
$$;

REVOKE ALL ON FUNCTION public.list_student_lifecycle_requests(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_student_lifecycle_request(UUID, UUID, VARCHAR, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_student_lifecycle_request(UUID, UUID, BOOLEAN, TEXT, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_student_lifecycle_options(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_student_lifecycle_requests(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_student_lifecycle_request(UUID, UUID, VARCHAR, UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_student_lifecycle_request(UUID, UUID, BOOLEAN, TEXT, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_student_lifecycle_options(UUID) TO authenticated;
