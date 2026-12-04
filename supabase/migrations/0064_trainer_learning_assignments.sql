ALTER TABLE public.assignment_submissions
  ADD CONSTRAINT uq_assignment_submissions_tenant_id UNIQUE (tenant_id, id);

CREATE TABLE public.assignment_submission_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  submission_id UUID NOT NULL,
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  action VARCHAR(16) NOT NULL CHECK (action IN ('submitted', 'resubmitted', 'graded')),
  score NUMERIC(5, 2),
  feedback TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, submission_id)
    REFERENCES public.assignment_submissions(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX idx_assignment_submission_events_history
  ON public.assignment_submission_events (tenant_id, submission_id, created_at DESC);

ALTER TABLE public.assignment_submission_events ENABLE ROW LEVEL SECURITY;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'learning-materials',
  'learning-materials',
  false,
  20971520,
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 20971520,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY learning_materials_storage_upload
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'learning-materials'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND (storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN EXISTS (
        SELECT 1
        FROM public.trainer_unit_allocations allocation
        WHERE allocation.tenant_id::TEXT = (storage.foldername(name))[1]
          AND allocation.cohort_id::TEXT = (storage.foldername(name))[2]
          AND allocation.unit_id::TEXT = (storage.foldername(name))[3]
          AND allocation.trainer_user_id = auth.uid()
          AND app_security.is_tenant_member(allocation.tenant_id)
          AND app_security.is_module_enabled(allocation.tenant_id, 'trainer-portal')
          AND app_security.has_permission(allocation.tenant_id, 'exams.marks.enter')
      )
      ELSE false
    END
  );

CREATE POLICY learning_materials_storage_read
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'learning-materials'
    AND EXISTS (
      SELECT 1
      FROM public.learning_materials material
      WHERE material.file_path = name
        AND (
          material.trainer_user_id = auth.uid()
          OR EXISTS (
            SELECT 1
            FROM public.students student
            JOIN public.student_class_memberships membership
              ON membership.tenant_id = student.tenant_id
             AND membership.student_id = student.id
            JOIN public.student_unit_registrations registration
              ON registration.tenant_id = student.tenant_id
             AND registration.student_id = student.id
             AND registration.unit_id = material.unit_id
            WHERE student.tenant_id = material.tenant_id
              AND app_security.is_student_self(student.tenant_id, student.id)
              AND membership.valid_to IS NULL
              AND (material.cohort_id IS NULL OR membership.cohort_id = material.cohort_id)
              AND registration.status IN ('registered', 'retake')
          )
        )
    )
  );

CREATE POLICY learning_materials_storage_remove
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'learning-materials'
    AND CASE
      WHEN (storage.foldername(name))[1] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       AND (storage.foldername(name))[3] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      THEN EXISTS (
        SELECT 1
        FROM public.trainer_unit_allocations allocation
        WHERE allocation.tenant_id::TEXT = (storage.foldername(name))[1]
          AND allocation.cohort_id::TEXT = (storage.foldername(name))[2]
          AND allocation.unit_id::TEXT = (storage.foldername(name))[3]
          AND allocation.trainer_user_id = auth.uid()
          AND app_security.is_tenant_member(allocation.tenant_id)
          AND app_security.is_module_enabled(allocation.tenant_id, 'trainer-portal')
          AND app_security.has_permission(allocation.tenant_id, 'exams.marks.enter')
      )
      ELSE false
    END
  );

CREATE POLICY learning_materials_read_scoped
  ON public.learning_materials
  FOR SELECT
  USING (
    (
      app_security.is_module_enabled(tenant_id, 'student-portal')
      OR app_security.is_module_enabled(tenant_id, 'trainer-portal')
    )
    AND (
      trainer_user_id = auth.uid()
      OR EXISTS (
        SELECT 1
        FROM public.students student
        JOIN public.student_class_memberships membership
          ON membership.tenant_id = student.tenant_id
         AND membership.student_id = student.id
        WHERE student.tenant_id = learning_materials.tenant_id
          AND membership.valid_to IS NULL
          AND (learning_materials.cohort_id IS NULL OR membership.cohort_id = learning_materials.cohort_id)
          AND app_security.is_student_self(student.tenant_id, student.id)
          AND EXISTS (
            SELECT 1
            FROM public.student_unit_registrations registration
            WHERE registration.tenant_id = student.tenant_id
              AND registration.student_id = student.id
              AND registration.unit_id = learning_materials.unit_id
              AND registration.status IN ('registered', 'retake')
          )
      )
      OR (
        app_security.is_tenant_member(tenant_id)
        AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
      )
    )
  );

CREATE POLICY assignments_read_scoped
  ON public.assignments
  FOR SELECT
  USING (
    (
      app_security.is_module_enabled(tenant_id, 'student-portal')
      OR app_security.is_module_enabled(tenant_id, 'trainer-portal')
    )
    AND (
      trainer_user_id = auth.uid()
      OR EXISTS (
        SELECT 1
        FROM public.students student
        JOIN public.student_class_memberships membership
          ON membership.tenant_id = student.tenant_id
         AND membership.student_id = student.id
        JOIN public.student_unit_registrations registration
          ON registration.tenant_id = student.tenant_id
         AND registration.student_id = student.id
         AND registration.academic_term_id = assignments.academic_term_id
         AND registration.unit_id = assignments.unit_id
        WHERE student.tenant_id = assignments.tenant_id
          AND membership.cohort_id = assignments.cohort_id
          AND membership.valid_to IS NULL
          AND app_security.is_student_self(student.tenant_id, student.id)
          AND registration.status IN ('registered', 'retake')
      )
      OR (
        app_security.is_tenant_member(tenant_id)
        AND app_security.has_permission(tenant_id, 'academics.curriculum.manage')
      )
    )
  );

CREATE POLICY assignment_submissions_read_scoped
  ON public.assignment_submissions
  FOR SELECT
  USING (
    (
      app_security.is_module_enabled(tenant_id, 'student-portal')
      OR app_security.is_module_enabled(tenant_id, 'trainer-portal')
    )
    AND (
      app_security.is_student_self(tenant_id, student_id)
      OR EXISTS (
        SELECT 1
        FROM public.assignments assignment
        WHERE assignment.tenant_id = assignment_submissions.tenant_id
          AND assignment.id = assignment_submissions.assignment_id
          AND assignment.trainer_user_id = auth.uid()
      )
      OR (
        app_security.is_tenant_member(tenant_id)
        AND app_security.has_permission(tenant_id, 'exams.marks.enter')
        AND EXISTS (
          SELECT 1
          FROM public.assignments assignment
          JOIN public.trainer_unit_allocations allocation
            ON allocation.tenant_id = assignment.tenant_id
           AND allocation.academic_term_id = assignment.academic_term_id
           AND allocation.cohort_id = assignment.cohort_id
           AND allocation.unit_id = assignment.unit_id
           AND allocation.trainer_user_id = auth.uid()
          WHERE assignment.tenant_id = assignment_submissions.tenant_id
            AND assignment.id = assignment_submissions.assignment_id
        )
      )
    )
  );

CREATE POLICY assignment_submission_events_read_scoped
  ON public.assignment_submission_events
  FOR SELECT
  USING (
    (
      app_security.is_module_enabled(tenant_id, 'student-portal')
      OR app_security.is_module_enabled(tenant_id, 'trainer-portal')
    )
    AND (
      app_security.is_student_self(
      tenant_id,
      (SELECT submission.student_id
       FROM public.assignment_submissions submission
       WHERE submission.tenant_id = assignment_submission_events.tenant_id
         AND submission.id = assignment_submission_events.submission_id)
      )
      OR EXISTS (
      SELECT 1
      FROM public.assignment_submissions submission
      JOIN public.assignments assignment
        ON assignment.tenant_id = submission.tenant_id
       AND assignment.id = submission.assignment_id
      WHERE submission.tenant_id = assignment_submission_events.tenant_id
        AND submission.id = assignment_submission_events.submission_id
        AND assignment.trainer_user_id = auth.uid()
      )
    )
  );

REVOKE INSERT, UPDATE, DELETE ON public.learning_materials, public.assignments, public.assignment_submissions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.assignment_submission_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.learning_materials, public.assignments, public.assignment_submissions TO authenticated;
GRANT SELECT ON public.assignment_submission_events TO authenticated;

CREATE OR REPLACE FUNCTION public.create_trainer_assignment(
  p_tenant_id UUID,
  p_academic_term_id UUID,
  p_cohort_id UUID,
  p_unit_id UUID,
  p_title TEXT,
  p_instructions TEXT,
  p_max_score NUMERIC,
  p_due_at TIMESTAMPTZ
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_assignment_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'trainer-portal')
     OR NOT app_security.has_permission(p_tenant_id, 'exams.marks.enter') THEN
    RAISE EXCEPTION 'Active trainer assessment access is required.';
  END IF;
  IF length(trim(COALESCE(p_title, ''))) < 3
     OR length(trim(COALESCE(p_instructions, ''))) < 5
     OR length(p_instructions) > 5000
     OR p_max_score IS NULL
     OR p_max_score <= 0
     OR p_max_score > 1000
     OR p_due_at IS NULL
     OR p_due_at <= now() THEN
    RAISE EXCEPTION 'Enter a title, instructions of 5-5,000 characters, positive maximum score, and future due date.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.trainer_unit_allocations allocation
    WHERE allocation.tenant_id = p_tenant_id
      AND allocation.academic_term_id = p_academic_term_id
      AND allocation.cohort_id = p_cohort_id
      AND allocation.unit_id = p_unit_id
      AND allocation.trainer_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Assignments can only be created for your allocated class and unit.';
  END IF;

  INSERT INTO public.assignments (
    tenant_id, unit_id, cohort_id, academic_term_id, trainer_user_id,
    title, instructions, max_score, due_at
  ) VALUES (
    p_tenant_id, p_unit_id, p_cohort_id, p_academic_term_id, auth.uid(),
    trim(p_title), trim(p_instructions), p_max_score, p_due_at
  )
  RETURNING id INTO v_assignment_id;
  RETURN v_assignment_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.publish_trainer_learning_material(
  p_tenant_id UUID,
  p_unit_id UUID,
  p_cohort_id UUID,
  p_title TEXT,
  p_material_type TEXT,
  p_external_url TEXT DEFAULT NULL,
  p_file_path TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cohort_id UUID := p_cohort_id;
  v_material_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'trainer-portal')
     OR NOT app_security.has_permission(p_tenant_id, 'exams.marks.enter') THEN
    RAISE EXCEPTION 'Active trainer teaching access is required.';
  END IF;
  IF length(trim(COALESCE(p_title, ''))) < 3
     OR p_material_type IS NULL
     OR p_material_type NOT IN ('notes', 'slides', 'manual', 'video_link', 'past_paper') THEN
    RAISE EXCEPTION 'Enter a title and supported learning material type.';
  END IF;
  IF p_external_url IS NOT NULL
     AND p_external_url !~* '^https?://[^[:space:]]+$' THEN
    RAISE EXCEPTION 'Learning material links must use a valid HTTPS or HTTP URL.';
  END IF;
  IF p_external_url IS NOT NULL AND p_file_path IS NOT NULL
     OR p_external_url IS NULL AND p_file_path IS NULL THEN
    RAISE EXCEPTION 'Provide exactly one external link or private uploaded file.';
  END IF;
  IF p_material_type = 'video_link' AND p_external_url IS NULL THEN
    RAISE EXCEPTION 'A video link URL is required for video materials.';
  END IF;

  IF v_cohort_id IS NULL THEN
    SELECT allocation.cohort_id INTO v_cohort_id
    FROM public.trainer_unit_allocations allocation
    WHERE allocation.tenant_id = p_tenant_id
      AND allocation.unit_id = p_unit_id
      AND allocation.trainer_user_id = auth.uid()
    ORDER BY allocation.academic_term_id DESC
    LIMIT 1;
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.trainer_unit_allocations allocation
    WHERE allocation.tenant_id = p_tenant_id
      AND allocation.cohort_id = v_cohort_id
      AND allocation.unit_id = p_unit_id
      AND allocation.trainer_user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Learning materials can only be published to your allocated class and unit.';
  END IF;
  IF p_file_path IS NOT NULL AND (
       p_file_path NOT LIKE p_tenant_id::TEXT || '/' || v_cohort_id::TEXT || '/' || p_unit_id::TEXT || '/%'
       OR NOT EXISTS (
         SELECT 1
         FROM storage.objects object
         WHERE object.bucket_id = 'learning-materials'
           AND object.name = p_file_path
       )
     ) THEN
    RAISE EXCEPTION 'The uploaded file does not belong to this allocated class and unit.';
  END IF;

  INSERT INTO public.learning_materials (
    tenant_id, unit_id, cohort_id, trainer_user_id, title, material_type, external_url, file_path
  ) VALUES (
    p_tenant_id, p_unit_id, v_cohort_id, auth.uid(), trim(p_title),
    p_material_type, NULLIF(trim(COALESCE(p_external_url, '')), ''), p_file_path
  )
  RETURNING id INTO v_material_id;
  RETURN v_material_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_student_assignment(
  p_tenant_id UUID,
  p_assignment_id UUID,
  p_submission_text TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID;
  v_assignment public.assignments%ROWTYPE;
  v_submission public.assignment_submissions%ROWTYPE;
  v_action TEXT;
BEGIN
  IF NOT app_security.is_module_enabled(p_tenant_id, 'student-portal') THEN
    RAISE EXCEPTION 'Student portal access is not enabled.';
  END IF;
  IF length(trim(COALESCE(p_submission_text, ''))) < 1
     OR length(p_submission_text) > 20000 THEN
    RAISE EXCEPTION 'Enter submission content of no more than 20,000 characters.';
  END IF;
  SELECT student.id INTO v_student_id
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.user_id = auth.uid()
    AND student.status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active student profile linked to your account is required.';
  END IF;

  SELECT * INTO v_assignment
  FROM public.assignments assignment
  WHERE assignment.tenant_id = p_tenant_id
    AND assignment.id = p_assignment_id
    AND assignment.due_at >= now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment not found or the submission deadline has passed.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.student_class_memberships membership
    JOIN public.student_unit_registrations registration
      ON registration.tenant_id = membership.tenant_id
     AND registration.student_id = membership.student_id
     AND registration.academic_term_id = v_assignment.academic_term_id
     AND registration.unit_id = v_assignment.unit_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.student_id = v_student_id
      AND membership.cohort_id = v_assignment.cohort_id
      AND membership.valid_to IS NULL
      AND registration.status IN ('registered', 'retake')
  ) THEN
    RAISE EXCEPTION 'You must be enrolled in the assignment class and unit to submit.';
  END IF;

  SELECT * INTO v_submission
  FROM public.assignment_submissions submission
  WHERE submission.tenant_id = p_tenant_id
    AND submission.assignment_id = p_assignment_id
    AND submission.student_id = v_student_id
  FOR UPDATE;
  IF FOUND AND v_submission.score IS NOT NULL THEN
    RAISE EXCEPTION 'This assignment has already been graded and cannot be resubmitted.';
  END IF;
  v_action := CASE WHEN v_submission.id IS NULL THEN 'submitted' ELSE 'resubmitted' END;

  INSERT INTO public.assignment_submissions (
    tenant_id, assignment_id, student_id, submission_text, submitted_at
  ) VALUES (
    p_tenant_id, p_assignment_id, v_student_id, trim(p_submission_text), now()
  )
  ON CONFLICT (tenant_id, assignment_id, student_id)
  DO UPDATE SET submission_text = EXCLUDED.submission_text,
                submitted_at = EXCLUDED.submitted_at
  RETURNING * INTO v_submission;

  INSERT INTO public.assignment_submission_events (
    tenant_id, submission_id, actor_user_id, action
  ) VALUES (p_tenant_id, v_submission.id, auth.uid(), v_action);
  RETURN v_submission.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.grade_student_assignment(
  p_tenant_id UUID,
  p_submission_id UUID,
  p_score NUMERIC,
  p_feedback TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_submission public.assignment_submissions%ROWTYPE;
  v_assignment public.assignments%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'trainer-portal')
     OR NOT app_security.has_permission(p_tenant_id, 'exams.marks.enter') THEN
    RAISE EXCEPTION 'Active trainer assessment access is required.';
  END IF;
  SELECT * INTO v_submission
  FROM public.assignment_submissions submission
  WHERE submission.tenant_id = p_tenant_id AND submission.id = p_submission_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assignment submission not found.';
  END IF;
  SELECT * INTO v_assignment
  FROM public.assignments assignment
  WHERE assignment.tenant_id = p_tenant_id
    AND assignment.id = v_submission.assignment_id;
  IF v_assignment.trainer_user_id <> auth.uid()
     OR NOT EXISTS (
       SELECT 1
       FROM public.trainer_unit_allocations allocation
       WHERE allocation.tenant_id = p_tenant_id
         AND allocation.academic_term_id = v_assignment.academic_term_id
         AND allocation.cohort_id = v_assignment.cohort_id
         AND allocation.unit_id = v_assignment.unit_id
         AND allocation.trainer_user_id = auth.uid()
     ) THEN
    RAISE EXCEPTION 'Only the assigned trainer may grade this class assignment.';
  END IF;
  IF p_score IS NULL OR p_score < 0 OR p_score > v_assignment.max_score THEN
    RAISE EXCEPTION 'Score must be between zero and the assignment maximum.';
  END IF;

  UPDATE public.assignment_submissions
  SET score = p_score,
      feedback = NULLIF(trim(COALESCE(p_feedback, '')), ''),
      graded_by = auth.uid(),
      graded_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_submission_id;

  INSERT INTO public.assignment_submission_events (
    tenant_id, submission_id, actor_user_id, action, score, feedback
  ) VALUES (
    p_tenant_id, p_submission_id, auth.uid(), 'graded', p_score,
    NULLIF(trim(COALESCE(p_feedback, '')), '')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_trainer_assignment(UUID, UUID, UUID, UUID, TEXT, TEXT, NUMERIC, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.publish_trainer_learning_material(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_student_assignment(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.grade_student_assignment(UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_trainer_assignment(UUID, UUID, UUID, UUID, TEXT, TEXT, NUMERIC, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.publish_trainer_learning_material(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_student_assignment(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.grade_student_assignment(UUID, UUID, NUMERIC, TEXT) TO authenticated;
