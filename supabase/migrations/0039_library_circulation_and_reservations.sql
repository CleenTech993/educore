ALTER TABLE public.library_loans
  ALTER COLUMN borrower_user_id DROP NOT NULL,
  ADD COLUMN fine_payment_reference VARCHAR(120),
  ADD COLUMN fine_paid_at TIMESTAMPTZ,
  ADD CONSTRAINT library_loans_student_tenant_fk
    FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) NOT VALID;

CREATE INDEX idx_library_loans_open_student
  ON public.library_loans(tenant_id, student_id, due_date)
  WHERE returned_at IS NULL;

CREATE TABLE public.library_settings (
  tenant_id UUID PRIMARY KEY REFERENCES public.institutions(id) ON DELETE CASCADE,
  standard_loan_days INTEGER NOT NULL DEFAULT 14 CHECK (standard_loan_days BETWEEN 1 AND 365),
  fine_per_day_kes NUMERIC(8, 2) NOT NULL DEFAULT 10 CHECK (fine_per_day_kes BETWEEN 0 AND 1000),
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.library_reservations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  book_id UUID NOT NULL,
  student_id UUID NOT NULL,
  reserved_copy_id UUID,
  status VARCHAR(16) NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'ready', 'fulfilled', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ready_at TIMESTAMPTZ,
  fulfilled_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, book_id) REFERENCES public.library_books(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, reserved_copy_id) REFERENCES public.library_copies(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (status = 'ready' AND reserved_copy_id IS NOT NULL AND ready_at IS NOT NULL)
    OR (status <> 'ready' AND reserved_copy_id IS NULL)
  )
);

CREATE UNIQUE INDEX idx_library_reservation_active_student_book
  ON public.library_reservations(tenant_id, student_id, book_id)
  WHERE status IN ('waiting', 'ready');
CREATE UNIQUE INDEX idx_library_reservation_ready_copy
  ON public.library_reservations(tenant_id, reserved_copy_id)
  WHERE status = 'ready';
CREATE INDEX idx_library_reservation_queue
  ON public.library_reservations(tenant_id, book_id, created_at)
  WHERE status = 'waiting';

ALTER TABLE public.library_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_reservations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.library_books, public.library_copies, public.library_loans,
  public.library_settings, public.library_reservations
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.promote_library_reservation(
  p_tenant_id UUID,
  p_book_id UUID,
  p_copy_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reservation_id UUID;
BEGIN
  SELECT reservation.id
  INTO v_reservation_id
  FROM public.library_reservations reservation
  WHERE reservation.tenant_id = p_tenant_id
    AND reservation.book_id = p_book_id
    AND reservation.status = 'waiting'
  ORDER BY reservation.created_at, reservation.id
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF v_reservation_id IS NULL THEN
    UPDATE public.library_copies
    SET status = 'available'
    WHERE tenant_id = p_tenant_id
      AND id = p_copy_id;
    RETURN;
  END IF;

  UPDATE public.library_reservations
  SET status = 'ready',
      reserved_copy_id = p_copy_id,
      ready_at = now()
  WHERE tenant_id = p_tenant_id
    AND id = v_reservation_id;

  UPDATE public.library_copies
  SET status = 'reserved'
  WHERE tenant_id = p_tenant_id
    AND id = p_copy_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_library_settings(p_tenant_id UUID)
RETURNS TABLE (
  standard_loan_days INTEGER,
  fine_per_day_kes NUMERIC
)
LANGUAGE plpgsql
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
  SELECT coalesce(settings.standard_loan_days, 14),
         coalesce(settings.fine_per_day_kes, 10)::NUMERIC
  FROM public.institutions institution
  LEFT JOIN public.library_settings settings ON settings.tenant_id = institution.id
  WHERE institution.id = p_tenant_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_library_settings(
  p_tenant_id UUID,
  p_standard_loan_days INTEGER,
  p_fine_per_day_kes NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_old JSONB;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF p_standard_loan_days NOT BETWEEN 1 AND 365
     OR p_fine_per_day_kes NOT BETWEEN 0 AND 1000 THEN
    RAISE EXCEPTION 'Loan duration must be 1-365 days and daily fines must be KES 0-1,000.';
  END IF;

  SELECT jsonb_build_object(
    'standard_loan_days', coalesce(settings.standard_loan_days, 14),
    'fine_per_day_kes', coalesce(settings.fine_per_day_kes, 10)
  )
  INTO v_old
  FROM public.institutions institution
  LEFT JOIN public.library_settings settings ON settings.tenant_id = institution.id
  WHERE institution.id = p_tenant_id;

  INSERT INTO public.library_settings (
    tenant_id, standard_loan_days, fine_per_day_kes, updated_by
  ) VALUES (
    p_tenant_id, p_standard_loan_days, p_fine_per_day_kes, v_actor
  )
  ON CONFLICT (tenant_id) DO UPDATE
  SET standard_loan_days = EXCLUDED.standard_loan_days,
      fine_per_day_kes = EXCLUDED.fine_per_day_kes,
      updated_by = v_actor,
      updated_at = now();

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type,
    old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, 'library.settings_updated', 'library', 'library_settings',
    v_old,
    jsonb_build_object(
      'standard_loan_days', p_standard_loan_days,
      'fine_per_day_kes', p_fine_per_day_kes
    ),
    false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_catalogue(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  isbn VARCHAR,
  title VARCHAR,
  author VARCHAR,
  publisher VARCHAR,
  category VARCHAR,
  publication_year INTEGER,
  is_digital BOOLEAN,
  digital_url TEXT,
  total_copies BIGINT,
  available_copies BIGINT,
  reserved_copies BIGINT,
  waiting_reservations BIGINT
)
LANGUAGE plpgsql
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
  SELECT
    book.id,
    book.isbn,
    book.title,
    book.author,
    book.publisher,
    book.category,
    book.publication_year,
    book.is_digital,
    CASE WHEN book.is_digital AND book.digital_file_path ~* '^https://' THEN book.digital_file_path ELSE NULL END,
    coalesce(copy_counts.total_copies, 0),
    coalesce(copy_counts.available_copies, 0),
    coalesce(copy_counts.reserved_copies, 0),
    coalesce(reservation_counts.waiting_reservations, 0)
  FROM public.library_books book
  LEFT JOIN LATERAL (
    SELECT count(*) AS total_copies,
           count(*) FILTER (WHERE copy.status = 'available') AS available_copies,
           count(*) FILTER (WHERE copy.status = 'reserved') AS reserved_copies
    FROM public.library_copies copy
    WHERE copy.tenant_id = book.tenant_id
      AND copy.book_id = book.id
  ) copy_counts ON true
  LEFT JOIN LATERAL (
    SELECT count(*) AS waiting_reservations
    FROM public.library_reservations reservation
    WHERE reservation.tenant_id = book.tenant_id
      AND reservation.book_id = book.id
      AND reservation.status = 'waiting'
  ) reservation_counts ON true
  WHERE book.tenant_id = p_tenant_id
  ORDER BY book.title;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_library_book(
  p_tenant_id UUID,
  p_isbn TEXT,
  p_title TEXT,
  p_author TEXT,
  p_publisher TEXT,
  p_category TEXT,
  p_publication_year INTEGER,
  p_is_digital BOOLEAN,
  p_digital_url TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_book_id UUID;
  v_title TEXT := trim(coalesce(p_title, ''));
  v_author TEXT := trim(coalesce(p_author, ''));
  v_category TEXT := trim(coalesce(p_category, ''));
  v_digital_url TEXT := nullif(trim(coalesce(p_digital_url, '')), '');
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF length(v_title) NOT BETWEEN 1 AND 200
     OR length(v_author) NOT BETWEEN 1 AND 180
     OR length(v_category) NOT BETWEEN 1 AND 80
     OR length(trim(coalesce(p_publisher, ''))) > 150
     OR length(trim(coalesce(p_isbn, ''))) > 32
     OR (p_publication_year IS NOT NULL AND p_publication_year NOT BETWEEN 1450 AND extract(year FROM current_date)::INTEGER + 1)
     OR (coalesce(p_is_digital, false) AND (
       v_digital_url IS NULL OR v_digital_url !~* '^https://'
     ))
     OR (NOT coalesce(p_is_digital, false) AND v_digital_url IS NOT NULL) THEN
    RAISE EXCEPTION 'Enter valid catalogue details; digital materials require an HTTPS URL.';
  END IF;

  INSERT INTO public.library_books (
    tenant_id, isbn, title, author, publisher, category,
    publication_year, is_digital, digital_file_path
  ) VALUES (
    p_tenant_id, nullif(trim(coalesce(p_isbn, '')), ''), v_title, v_author,
    nullif(trim(coalesce(p_publisher, '')), ''), v_category,
    p_publication_year, coalesce(p_is_digital, false), v_digital_url
  )
  RETURNING id INTO v_book_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.book_created', 'library', 'library_book', v_book_id,
    jsonb_build_object('title', v_title, 'is_digital', coalesce(p_is_digital, false))
  );

  RETURN v_book_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_library_copy(
  p_tenant_id UUID,
  p_book_id UUID,
  p_barcode TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_copy_id UUID;
  v_barcode TEXT := trim(coalesce(p_barcode, ''));
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF length(v_barcode) NOT BETWEEN 1 AND 64 THEN
    RAISE EXCEPTION 'Copy barcode must contain 1-64 characters.';
  END IF;
  PERFORM 1 FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id AND book.id = p_book_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catalogue title not found in this institution.';
  END IF;

  INSERT INTO public.library_copies (tenant_id, book_id, barcode)
  VALUES (p_tenant_id, p_book_id, v_barcode)
  RETURNING id INTO v_copy_id;
  PERFORM app_security.promote_library_reservation(p_tenant_id, p_book_id, v_copy_id);

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.copy_added', 'library', 'library_copy', v_copy_id,
    jsonb_build_object('book_id', p_book_id, 'barcode', v_barcode)
  );

  RETURN v_copy_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_library_copy_condition(
  p_tenant_id UUID,
  p_copy_id UUID,
  p_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_book_id UUID;
  v_copy public.library_copies%ROWTYPE;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF p_status NOT IN ('available', 'lost', 'damaged') THEN
    RAISE EXCEPTION 'Copy condition must be available, lost, or damaged.';
  END IF;

  SELECT copy.book_id INTO v_book_id
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id AND copy.id = p_copy_id;
  IF v_book_id IS NULL THEN
    RAISE EXCEPTION 'Library copy not found in this institution.';
  END IF;
  PERFORM 1 FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id AND book.id = v_book_id
  FOR UPDATE;
  SELECT copy.* INTO v_copy
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id AND copy.id = p_copy_id
  FOR UPDATE;
  IF v_copy.status NOT IN ('available', 'lost', 'damaged') THEN
    RAISE EXCEPTION 'Borrowed or reserved copies cannot have their condition changed.';
  END IF;

  IF p_status = 'available' THEN
    PERFORM app_security.promote_library_reservation(p_tenant_id, v_book_id, p_copy_id);
  ELSE
    UPDATE public.library_copies
    SET status = p_status
    WHERE tenant_id = p_tenant_id AND id = p_copy_id;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.copy_condition_updated', 'library', 'library_copy', p_copy_id,
    jsonb_build_object('status', v_copy.status),
    jsonb_build_object('status', CASE
      WHEN p_status = 'available' AND EXISTS (
        SELECT 1 FROM public.library_reservations reservation
        WHERE reservation.tenant_id = p_tenant_id
          AND reservation.reserved_copy_id = p_copy_id
          AND reservation.status = 'ready'
      ) THEN 'reserved'
      ELSE p_status
    END)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_copies(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  book_id UUID,
  title VARCHAR,
  barcode VARCHAR,
  status VARCHAR,
  reserved_for_admission VARCHAR
)
LANGUAGE plpgsql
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
  SELECT copy.id, copy.book_id, book.title, copy.barcode, copy.status, student.admission_number
  FROM public.library_copies copy
  JOIN public.library_books book
    ON book.tenant_id = copy.tenant_id AND book.id = copy.book_id
  LEFT JOIN public.library_reservations reservation
    ON reservation.tenant_id = copy.tenant_id
    AND reservation.reserved_copy_id = copy.id
    AND reservation.status = 'ready'
  LEFT JOIN public.students student
    ON student.tenant_id = reservation.tenant_id
    AND student.id = reservation.student_id
  WHERE copy.tenant_id = p_tenant_id
  ORDER BY book.title, copy.barcode;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_students(p_tenant_id UUID)
RETURNS TABLE (
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR
)
LANGUAGE plpgsql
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
  SELECT student.id, student.admission_number, student.first_name, student.last_name
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.status = 'active'
  ORDER BY student.admission_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_loans(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  copy_id UUID,
  book_title VARCHAR,
  barcode VARCHAR,
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  borrowed_at TIMESTAMPTZ,
  due_date DATE,
  returned_at TIMESTAMPTZ,
  fine_amount_kes NUMERIC,
  fine_due_kes NUMERIC,
  fine_paid BOOLEAN,
  fine_payment_reference VARCHAR,
  overdue_days INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'library.loan_history_viewed', 'library', 'library_loan',
    jsonb_build_object('loan_history_accessed', true), true
  );

  RETURN QUERY
  SELECT
    loan.id,
    loan.copy_id,
    book.title,
    copy.barcode,
    loan.student_id,
    student.admission_number,
    student.first_name,
    student.last_name,
    loan.borrowed_at,
    loan.due_date,
    loan.returned_at,
    loan.fine_amount_kes,
    CASE
      WHEN loan.returned_at IS NULL THEN
        greatest(current_date - loan.due_date, 0) * coalesce(settings.fine_per_day_kes, 10)
      ELSE loan.fine_amount_kes
    END,
    loan.fine_paid,
    loan.fine_payment_reference,
    CASE WHEN loan.returned_at IS NULL THEN greatest(current_date - loan.due_date, 0) ELSE 0 END
  FROM public.library_loans loan
  JOIN public.library_copies copy
    ON copy.tenant_id = loan.tenant_id AND copy.id = loan.copy_id
  JOIN public.library_books book
    ON book.tenant_id = copy.tenant_id AND book.id = copy.book_id
  LEFT JOIN public.students student
    ON student.tenant_id = loan.tenant_id AND student.id = loan.student_id
  LEFT JOIN public.library_settings settings ON settings.tenant_id = loan.tenant_id
  WHERE loan.tenant_id = p_tenant_id
  ORDER BY loan.borrowed_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_reservations(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  book_id UUID,
  book_title VARCHAR,
  student_id UUID,
  admission_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  reserved_copy_id UUID,
  status VARCHAR,
  created_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'library.reservation_history_viewed', 'library', 'library_reservation',
    jsonb_build_object('reservation_history_accessed', true), true
  );

  RETURN QUERY
  SELECT
    reservation.id,
    reservation.book_id,
    book.title,
    reservation.student_id,
    student.admission_number,
    student.first_name,
    student.last_name,
    reservation.reserved_copy_id,
    reservation.status,
    reservation.created_at,
    reservation.ready_at
  FROM public.library_reservations reservation
  JOIN public.library_books book
    ON book.tenant_id = reservation.tenant_id AND book.id = reservation.book_id
  JOIN public.students student
    ON student.tenant_id = reservation.tenant_id AND student.id = reservation.student_id
  WHERE reservation.tenant_id = p_tenant_id
  ORDER BY reservation.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.checkout_library_copy(
  p_tenant_id UUID,
  p_copy_id UUID,
  p_student_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_book_id UUID;
  v_copy public.library_copies%ROWTYPE;
  v_user_id UUID;
  v_loan_days INTEGER;
  v_reservation_id UUID;
  v_loan_id UUID;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;

  SELECT copy.book_id INTO v_book_id
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id AND copy.id = p_copy_id;
  IF v_book_id IS NULL THEN
    RAISE EXCEPTION 'Library copy not found in this institution.';
  END IF;
  PERFORM 1 FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id AND book.id = v_book_id
  FOR UPDATE;
  SELECT copy.* INTO v_copy
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id AND copy.id = p_copy_id
  FOR UPDATE;

  SELECT student.user_id INTO v_user_id
  FROM public.students student
  WHERE student.tenant_id = p_tenant_id
    AND student.id = p_student_id
    AND student.status = 'active'
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Select an active student in this institution.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.library_loans loan
    JOIN public.library_copies copy
      ON copy.tenant_id = loan.tenant_id AND copy.id = loan.copy_id
    WHERE loan.tenant_id = p_tenant_id
      AND loan.student_id = p_student_id
      AND copy.book_id = v_book_id
      AND loan.returned_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This student already has an unreturned copy of the title.';
  END IF;

  SELECT reservation.id INTO v_reservation_id
  FROM public.library_reservations reservation
  WHERE reservation.tenant_id = p_tenant_id
    AND reservation.book_id = v_book_id
    AND reservation.student_id = p_student_id
    AND reservation.reserved_copy_id = p_copy_id
    AND reservation.status = 'ready'
  FOR UPDATE;

  IF v_copy.status = 'reserved' AND v_reservation_id IS NULL THEN
    RAISE EXCEPTION 'This copy is reserved for another student.';
  END IF;
  IF v_copy.status NOT IN ('available', 'reserved') THEN
    RAISE EXCEPTION 'This copy is not available for checkout.';
  END IF;
  IF v_reservation_id IS NULL AND EXISTS (
    SELECT 1 FROM public.library_reservations reservation
    WHERE reservation.tenant_id = p_tenant_id
      AND reservation.book_id = v_book_id
      AND reservation.status IN ('waiting', 'ready')
  ) THEN
    RAISE EXCEPTION 'This title has an active reservation queue; checkout must follow its order.';
  END IF;

  INSERT INTO public.library_settings (tenant_id)
  VALUES (p_tenant_id)
  ON CONFLICT (tenant_id) DO NOTHING;
  SELECT settings.standard_loan_days INTO v_loan_days
  FROM public.library_settings settings
  WHERE settings.tenant_id = p_tenant_id;

  INSERT INTO public.library_loans (
    tenant_id, copy_id, borrower_user_id, student_id, due_date
  ) VALUES (
    p_tenant_id, p_copy_id, v_user_id, p_student_id, current_date + v_loan_days
  )
  RETURNING id INTO v_loan_id;

  UPDATE public.library_copies
  SET status = 'borrowed'
  WHERE tenant_id = p_tenant_id AND id = p_copy_id;
  IF v_reservation_id IS NOT NULL THEN
    UPDATE public.library_reservations
    SET status = 'fulfilled',
        reserved_copy_id = NULL,
        fulfilled_at = now()
    WHERE tenant_id = p_tenant_id AND id = v_reservation_id;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.copy_checked_out', 'library', 'library_loan', v_loan_id,
    jsonb_build_object('copy_id', p_copy_id, 'student_id', p_student_id, 'due_date', current_date + v_loan_days)
  );
  RETURN v_loan_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.return_library_copy(p_tenant_id UUID, p_loan_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_book_id UUID;
  v_loan public.library_loans%ROWTYPE;
  v_copy_id UUID;
  v_fine_rate NUMERIC;
  v_overdue_days INTEGER;
  v_fine NUMERIC(10, 2);
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;

  SELECT loan.copy_id INTO v_copy_id
  FROM public.library_loans loan
  WHERE loan.tenant_id = p_tenant_id AND loan.id = p_loan_id;
  SELECT copy.book_id INTO v_book_id
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id AND copy.id = v_copy_id;
  IF v_book_id IS NULL THEN
    RAISE EXCEPTION 'Active loan not found in this institution.';
  END IF;
  PERFORM 1 FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id AND book.id = v_book_id
  FOR UPDATE;
  SELECT loan.* INTO v_loan
  FROM public.library_loans loan
  WHERE loan.tenant_id = p_tenant_id AND loan.id = p_loan_id
  FOR UPDATE;
  IF NOT FOUND OR v_loan.returned_at IS NOT NULL THEN
    RAISE EXCEPTION 'This loan is already returned or does not exist.';
  END IF;
  PERFORM 1 FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id AND copy.id = v_loan.copy_id
  FOR UPDATE;

  INSERT INTO public.library_settings (tenant_id)
  VALUES (p_tenant_id)
  ON CONFLICT (tenant_id) DO NOTHING;
  SELECT settings.fine_per_day_kes INTO v_fine_rate
  FROM public.library_settings settings
  WHERE settings.tenant_id = p_tenant_id;
  v_overdue_days := greatest(current_date - v_loan.due_date, 0);
  v_fine := round(v_overdue_days * v_fine_rate, 2);

  UPDATE public.library_loans
  SET returned_at = now(),
      fine_amount_kes = v_fine,
      fine_paid = (v_fine = 0),
      fine_paid_at = CASE WHEN v_fine = 0 THEN now() ELSE NULL END
  WHERE tenant_id = p_tenant_id AND id = p_loan_id;

  PERFORM app_security.promote_library_reservation(p_tenant_id, v_book_id, v_loan.copy_id);

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.copy_returned', 'library', 'library_loan', p_loan_id,
    jsonb_build_object('overdue_days', v_overdue_days, 'fine_amount_kes', v_fine)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_library_book(
  p_tenant_id UUID,
  p_book_id UUID,
  p_student_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_reservation_id UUID;
  v_copy_id UUID;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  PERFORM 1 FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id AND book.id = p_book_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catalogue title not found in this institution.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.students student
    WHERE student.tenant_id = p_tenant_id
      AND student.id = p_student_id
      AND student.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Select an active student in this institution.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.library_copies copy
    WHERE copy.tenant_id = p_tenant_id
      AND copy.book_id = p_book_id
  ) THEN
    RAISE EXCEPTION 'This title has no physical copies to reserve.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.library_loans loan
    JOIN public.library_copies copy ON copy.tenant_id = loan.tenant_id AND copy.id = loan.copy_id
    WHERE loan.tenant_id = p_tenant_id
      AND loan.student_id = p_student_id
      AND copy.book_id = p_book_id
      AND loan.returned_at IS NULL
  ) THEN
    RAISE EXCEPTION 'This student already has an unreturned copy of the title.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.library_reservations reservation
    WHERE reservation.tenant_id = p_tenant_id
      AND reservation.book_id = p_book_id
      AND reservation.student_id = p_student_id
      AND reservation.status IN ('waiting', 'ready')
  ) THEN
    RAISE EXCEPTION 'This student already has an active reservation for the title.';
  END IF;

  INSERT INTO public.library_reservations (tenant_id, book_id, student_id)
  VALUES (p_tenant_id, p_book_id, p_student_id)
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
    UPDATE public.library_copies
    SET status = 'reserved'
    WHERE tenant_id = p_tenant_id AND id = v_copy_id;
    UPDATE public.library_reservations
    SET status = 'ready',
        reserved_copy_id = v_copy_id,
        ready_at = now()
    WHERE tenant_id = p_tenant_id AND id = v_reservation_id;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.book_reserved', 'library', 'library_reservation', v_reservation_id,
    jsonb_build_object('book_id', p_book_id, 'student_id', p_student_id, 'status', CASE WHEN v_copy_id IS NULL THEN 'waiting' ELSE 'ready' END)
  );
  RETURN v_reservation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_library_reservation(
  p_tenant_id UUID,
  p_reservation_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_book_id UUID;
  v_reservation public.library_reservations%ROWTYPE;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  SELECT reservation.book_id INTO v_book_id
  FROM public.library_reservations reservation
  WHERE reservation.tenant_id = p_tenant_id AND reservation.id = p_reservation_id;
  IF v_book_id IS NULL THEN
    RAISE EXCEPTION 'Reservation not found in this institution.';
  END IF;
  PERFORM 1 FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id AND book.id = v_book_id
  FOR UPDATE;
  SELECT reservation.* INTO v_reservation
  FROM public.library_reservations reservation
  WHERE reservation.tenant_id = p_tenant_id AND reservation.id = p_reservation_id
  FOR UPDATE;
  IF v_reservation.status NOT IN ('waiting', 'ready') THEN
    RAISE EXCEPTION 'Only waiting or ready reservations can be cancelled.';
  END IF;

  UPDATE public.library_reservations
  SET status = 'cancelled',
      reserved_copy_id = NULL,
      cancelled_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_reservation_id;
  IF v_reservation.status = 'ready' THEN
    PERFORM 1 FROM public.library_copies copy
    WHERE copy.tenant_id = p_tenant_id AND copy.id = v_reservation.reserved_copy_id
    FOR UPDATE;
    PERFORM app_security.promote_library_reservation(
      p_tenant_id, v_book_id, v_reservation.reserved_copy_id
    );
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.reservation_cancelled', 'library', 'library_reservation', p_reservation_id,
    jsonb_build_object('status', v_reservation.status),
    jsonb_build_object('status', 'cancelled')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_library_fine_paid(
  p_tenant_id UUID,
  p_loan_id UUID,
  p_payment_reference TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_loan public.library_loans%ROWTYPE;
  v_reference TEXT := trim(coalesce(p_payment_reference, ''));
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF length(v_reference) NOT BETWEEN 3 AND 120 THEN
    RAISE EXCEPTION 'Enter a payment reference between 3 and 120 characters.';
  END IF;
  SELECT loan.* INTO v_loan
  FROM public.library_loans loan
  WHERE loan.tenant_id = p_tenant_id AND loan.id = p_loan_id
  FOR UPDATE;
  IF NOT FOUND OR v_loan.returned_at IS NULL OR v_loan.fine_amount_kes <= 0 THEN
    RAISE EXCEPTION 'Only a returned loan with a fine can be settled.';
  END IF;
  IF v_loan.fine_paid THEN
    RAISE EXCEPTION 'This fine is already marked as paid.';
  END IF;

  UPDATE public.library_loans
  SET fine_paid = true,
      fine_paid_at = now(),
      fine_payment_reference = v_reference
  WHERE tenant_id = p_tenant_id AND id = p_loan_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.fine_paid', 'library', 'library_loan', p_loan_id,
    jsonb_build_object('amount_kes', v_loan.fine_amount_kes, 'payment_reference', v_reference)
  );
END;
$$;

REVOKE ALL ON FUNCTION app_security.promote_library_reservation(UUID, UUID, UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_library_settings(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_library_settings(UUID, INTEGER, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_catalogue(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_library_book(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_library_copy(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_library_copy_condition(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_copies(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_students(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_loans(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_reservations(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.checkout_library_copy(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.return_library_copy(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reserve_library_book(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_library_reservation(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.mark_library_fine_paid(UUID, UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_library_settings(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_library_settings(UUID, INTEGER, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_catalogue(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_library_book(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_library_copy(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_library_copy_condition(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_copies(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_students(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_loans(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_reservations(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.checkout_library_copy(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.return_library_copy(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_library_book(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_library_reservation(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_library_fine_paid(UUID, UUID, TEXT) TO authenticated;
