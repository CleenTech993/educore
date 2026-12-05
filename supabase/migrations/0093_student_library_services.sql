ALTER TABLE public.library_loans
  ADD COLUMN IF NOT EXISTS renewal_count INTEGER NOT NULL DEFAULT 0
    CHECK (renewal_count BETWEEN 0 AND 20);

ALTER TABLE public.library_settings
  ADD COLUMN IF NOT EXISTS renewal_limit INTEGER NOT NULL DEFAULT 1
    CHECK (renewal_limit BETWEEN 0 AND 20);

CREATE UNIQUE INDEX IF NOT EXISTS library_loans_tenant_id_unique
  ON public.library_loans(tenant_id, id);

CREATE TABLE IF NOT EXISTS public.library_loan_renewal_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  loan_id UUID NOT NULL,
  student_id UUID NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'approved', 'rejected', 'cancelled')),
  request_note TEXT NOT NULL DEFAULT '',
  decision_note TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  decided_by UUID REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, loan_id)
    REFERENCES public.library_loans(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id)
    REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(request_note) <= 2000),
  CHECK (decision_note IS NULL OR length(decision_note) <= 2000),
  CHECK ((status IN ('approved', 'rejected')) = (decided_at IS NOT NULL AND decided_by IS NOT NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS library_loan_renewal_one_pending
  ON public.library_loan_renewal_requests(tenant_id, loan_id)
  WHERE status = 'requested';
CREATE INDEX IF NOT EXISTS library_loan_renewal_requests_recent
  ON public.library_loan_renewal_requests(tenant_id, requested_at DESC);

ALTER TABLE public.library_loan_renewal_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.library_loan_renewal_requests FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_student_library_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID;
  v_fine_rate NUMERIC;
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'student-portal')
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library') THEN
    RAISE EXCEPTION 'Active student and library portal access is required.';
  END IF;
  SELECT student.id INTO v_student_id
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.user_id = auth.uid()
    AND student.status = 'active';
  IF v_student_id IS NULL THEN
    RAISE EXCEPTION 'No active student profile is linked to this account.';
  END IF;
  SELECT COALESCE(settings.fine_per_day_kes, 10) INTO v_fine_rate
  FROM public.library_settings settings
  WHERE settings.tenant_id = p_tenant_id;
  v_fine_rate := COALESCE(v_fine_rate, 10);

  RETURN jsonb_build_object(
    'books', COALESCE((
      SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.title)
      FROM (
        SELECT book.id, book.title, book.author, book.publisher, book.category,
          book.isbn, book.edition_label, book.external_cover_url, book.description,
          book.publication_year, book.language_codes, book.subjects,
          count(copy.id) FILTER (WHERE copy.status = 'available') AS available_copies,
          count(copy.id) FILTER (WHERE copy.status NOT IN ('withdrawn', 'archived')) AS total_copies
        FROM public.library_books book
        LEFT JOIN public.library_copies copy
          ON copy.tenant_id = book.tenant_id AND copy.book_id = book.id
        WHERE book.tenant_id = p_tenant_id
        GROUP BY book.id
      ) row_data
    ), '[]'::JSONB),
    'loans', COALESCE((
      SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.borrowed_at DESC)
      FROM (
        SELECT loan.id, loan.due_date, loan.borrowed_at, loan.returned_at,
          loan.fine_amount_kes, loan.fine_paid, loan.renewal_count,
          copy.barcode, copy.accession_number, book.id AS book_id, book.title,
          GREATEST(CURRENT_DATE - loan.due_date, 0) AS overdue_days,
          round(GREATEST(CURRENT_DATE - loan.due_date, 0) * v_fine_rate, 2) AS fine_due_kes,
          COALESCE(renewal.status, '') AS renewal_request_status
        FROM public.library_loans loan
        JOIN public.library_copies copy
          ON copy.tenant_id = loan.tenant_id AND copy.id = loan.copy_id
        JOIN public.library_books book
          ON book.tenant_id = copy.tenant_id AND book.id = copy.book_id
        LEFT JOIN LATERAL (
          SELECT request.status
          FROM public.library_loan_renewal_requests request
          WHERE request.tenant_id = loan.tenant_id
            AND request.loan_id = loan.id
            AND request.status = 'requested'
          ORDER BY request.requested_at DESC
          LIMIT 1
        ) renewal ON true
        WHERE loan.tenant_id = p_tenant_id AND loan.student_id = v_student_id
        ORDER BY loan.borrowed_at DESC
        LIMIT 100
      ) row_data
    ), '[]'::JSONB),
    'reservations', COALESCE((
      SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.created_at DESC)
      FROM (
        SELECT reservation.id, reservation.book_id, book.title,
          reservation.status, reservation.created_at, reservation.ready_at,
          copy.accession_number, copy.barcode
        FROM public.library_reservations reservation
        JOIN public.library_books book
          ON book.tenant_id = reservation.tenant_id AND book.id = reservation.book_id
        LEFT JOIN public.library_copies copy
          ON copy.tenant_id = reservation.tenant_id AND copy.id = reservation.reserved_copy_id
        WHERE reservation.tenant_id = p_tenant_id
          AND reservation.student_id = v_student_id
          AND reservation.status IN ('waiting', 'ready')
      ) row_data
    ), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_library_book_self(
  p_tenant_id UUID,
  p_book_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID;
  v_reservation_id UUID;
  v_copy_id UUID;
  v_status TEXT;
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'student-portal')
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library') THEN
    RAISE EXCEPTION 'Active student and library portal access is required.';
  END IF;
  SELECT student.id INTO v_student_id
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.user_id = auth.uid()
    AND student.status = 'active';
  IF v_student_id IS NULL THEN RAISE EXCEPTION 'No active student profile is linked to this account.'; END IF;

  PERFORM 1 FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id AND book.id = p_book_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Catalogue title not found in this institution.'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.library_loans loan
    JOIN public.library_copies copy ON copy.tenant_id = loan.tenant_id AND copy.id = loan.copy_id
    WHERE loan.tenant_id = p_tenant_id AND loan.student_id = v_student_id
      AND copy.book_id = p_book_id AND loan.returned_at IS NULL
  ) OR EXISTS (
    SELECT 1 FROM public.library_reservations reservation
    WHERE reservation.tenant_id = p_tenant_id
      AND reservation.book_id = p_book_id
      AND reservation.student_id = v_student_id
      AND reservation.status IN ('waiting', 'ready')
  ) THEN
    RAISE EXCEPTION 'You already have an active loan or reservation for this title.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.library_copies copy
    WHERE copy.tenant_id = p_tenant_id AND copy.book_id = p_book_id
      AND copy.status NOT IN ('withdrawn', 'archived')
  ) THEN
    RAISE EXCEPTION 'This title has no physical copies to reserve.';
  END IF;

  INSERT INTO public.library_reservations(tenant_id, book_id, student_id)
  VALUES (p_tenant_id, p_book_id, v_student_id)
  RETURNING id INTO v_reservation_id;

  SELECT copy.id INTO v_copy_id
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id
    AND copy.book_id = p_book_id
    AND copy.status = 'available'
  ORDER BY copy.barcode, copy.id
  LIMIT 1
  FOR UPDATE SKIP LOCKED;
  IF v_copy_id IS NOT NULL THEN
    PERFORM app_security.promote_library_reservation(p_tenant_id, p_book_id, v_copy_id);
  END IF;

  SELECT reservation.status INTO STRICT v_status
  FROM public.library_reservations reservation
  WHERE reservation.tenant_id = p_tenant_id AND reservation.id = v_reservation_id;
  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'library.student_reserved', 'library', 'library_reservation', v_reservation_id,
    jsonb_build_object('book_id', p_book_id, 'status', v_status));
  RETURN v_reservation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_library_reservation_self(
  p_tenant_id UUID,
  p_reservation_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID;
  v_reservation public.library_reservations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'student-portal')
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library') THEN
    RAISE EXCEPTION 'Active student and library portal access is required.';
  END IF;
  SELECT student.id INTO v_student_id
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.user_id = auth.uid()
    AND student.status = 'active';
  IF v_student_id IS NULL THEN RAISE EXCEPTION 'No active student profile is linked to this account.'; END IF;

  SELECT reservation.* INTO v_reservation
  FROM public.library_reservations reservation
  WHERE reservation.tenant_id = p_tenant_id
    AND reservation.id = p_reservation_id
    AND reservation.student_id = v_student_id
    AND reservation.status IN ('waiting', 'ready')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active reservation not found for this student.'; END IF;
  UPDATE public.library_reservations
  SET status = 'cancelled', reserved_copy_id = NULL, cancelled_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_reservation_id;
  IF v_reservation.reserved_copy_id IS NOT NULL THEN
    PERFORM app_security.promote_library_reservation(
      p_tenant_id, v_reservation.book_id, v_reservation.reserved_copy_id
    );
  END IF;
  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id)
  VALUES (p_tenant_id, auth.uid(), 'library.student_reservation_cancelled', 'library',
    'library_reservation', p_reservation_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.request_library_loan_renewal(
  p_tenant_id UUID,
  p_loan_id UUID,
  p_request_note TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_student_id UUID;
  v_request_id UUID;
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'student-portal')
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library') THEN
    RAISE EXCEPTION 'Active student and library portal access is required.';
  END IF;
  IF length(COALESCE(p_request_note, '')) > 2000 THEN
    RAISE EXCEPTION 'Renewal request note cannot exceed 2,000 characters.';
  END IF;
  SELECT student.id INTO v_student_id
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.user_id = auth.uid()
    AND student.status = 'active';
  IF v_student_id IS NULL THEN RAISE EXCEPTION 'No active student profile is linked to this account.'; END IF;
  PERFORM 1 FROM public.library_loans loan
    WHERE loan.tenant_id = p_tenant_id
      AND loan.id = p_loan_id
      AND loan.student_id = v_student_id
      AND loan.returned_at IS NULL
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Active loan not found for this student.';
  END IF;
  INSERT INTO public.library_loan_renewal_requests(
    tenant_id, loan_id, student_id, request_note
  ) VALUES (p_tenant_id, p_loan_id, v_student_id, btrim(COALESCE(p_request_note, '')))
  RETURNING id INTO v_request_id;
  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'library.renewal_requested', 'library', 'library_renewal_request',
    v_request_id, jsonb_build_object('loan_id', p_loan_id));
  RETURN v_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_renewal_requests(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  loan_id UUID,
  copy_id UUID,
  book_title VARCHAR,
  barcode VARCHAR,
  admission_number VARCHAR,
  student_name TEXT,
  request_note TEXT,
  status VARCHAR,
  requested_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  RETURN QUERY
  SELECT request.id, loan.id, copy.id, book.title, copy.barcode,
    student.admission_number,
    concat_ws(' ', student.first_name, student.last_name),
    request.request_note, request.status, request.requested_at
  FROM public.library_loan_renewal_requests request
  JOIN public.library_loans loan ON loan.tenant_id = request.tenant_id AND loan.id = request.loan_id
  JOIN public.library_copies copy ON copy.tenant_id = loan.tenant_id AND copy.id = loan.copy_id
  JOIN public.library_books book ON book.tenant_id = copy.tenant_id AND book.id = copy.book_id
  JOIN public.students student ON student.tenant_id = request.tenant_id AND student.id = request.student_id
  WHERE request.tenant_id = p_tenant_id
    AND request.status = 'requested'
  ORDER BY request.requested_at, request.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_library_loan_renewal(
  p_tenant_id UUID,
  p_request_id UUID,
  p_decision TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_request public.library_loan_renewal_requests%ROWTYPE;
  v_loan public.library_loans%ROWTYPE;
  v_loan_days INTEGER;
  v_renewal_limit INTEGER;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected')
     OR length(COALESCE(p_note, '')) > 2000 THEN
    RAISE EXCEPTION 'Choose an approval decision and a note no longer than 2,000 characters.';
  END IF;
  SELECT request.* INTO v_request
  FROM public.library_loan_renewal_requests request
  WHERE request.tenant_id = p_tenant_id
    AND request.id = p_request_id
    AND request.status = 'requested'
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pending renewal request not found.'; END IF;

  SELECT loan.* INTO v_loan
  FROM public.library_loans loan
  WHERE loan.tenant_id = p_tenant_id
    AND loan.id = v_request.loan_id
    AND loan.returned_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The loan has already been returned.'; END IF;

  IF p_decision = 'approved' THEN
    INSERT INTO public.library_settings(tenant_id)
    VALUES (p_tenant_id)
    ON CONFLICT (tenant_id) DO NOTHING;
    SELECT settings.standard_loan_days, settings.renewal_limit
    INTO v_loan_days, v_renewal_limit
    FROM public.library_settings settings
    WHERE settings.tenant_id = p_tenant_id;
    IF v_loan.renewal_count >= v_renewal_limit THEN
      RAISE EXCEPTION 'The maximum number of renewals has been reached.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.library_reservations reservation
      JOIN public.library_copies copy ON copy.tenant_id = reservation.tenant_id AND copy.id = v_loan.copy_id
      WHERE reservation.tenant_id = p_tenant_id
        AND reservation.book_id = copy.book_id
        AND reservation.status IN ('waiting', 'ready')
        AND reservation.student_id <> v_loan.student_id
    ) THEN
      RAISE EXCEPTION 'This title has another borrower waiting in the reservation queue.';
    END IF;
    UPDATE public.library_loans
    SET due_date = GREATEST(v_loan.due_date, CURRENT_DATE) + v_loan_days,
        renewal_count = renewal_count + 1
    WHERE tenant_id = p_tenant_id AND id = v_loan.id;
  END IF;

  UPDATE public.library_loan_renewal_requests
  SET status = p_decision, decision_note = NULLIF(btrim(COALESCE(p_note, '')), ''),
      decided_at = now(), decided_by = v_actor
  WHERE tenant_id = p_tenant_id AND id = p_request_id;
  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, v_actor, 'library.renewal_' || p_decision, 'library', 'library_renewal_request',
    p_request_id, jsonb_build_object('loan_id', v_request.loan_id, 'decision_note', p_note));
END;
$$;

REVOKE ALL ON FUNCTION public.get_student_library_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reserve_library_book_self(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_library_reservation_self(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_library_loan_renewal(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_renewal_requests(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_library_loan_renewal(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_library_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_library_book_self(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_library_reservation_self(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_library_loan_renewal(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_renewal_requests(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_library_loan_renewal(UUID, UUID, TEXT, TEXT) TO authenticated;
