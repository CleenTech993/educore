CREATE TABLE IF NOT EXISTS public.library_branches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  branch_code VARCHAR(24) NOT NULL,
  name VARCHAR(120) NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, branch_code),
  CHECK (length(btrim(branch_code)) BETWEEN 2 AND 24),
  CHECK (length(btrim(name)) BETWEEN 2 AND 120)
);

INSERT INTO public.library_branches (tenant_id, branch_code, name)
SELECT institution.id, 'MAIN', 'Main Library'
FROM public.institutions institution
ON CONFLICT (tenant_id, branch_code) DO NOTHING;

ALTER TABLE public.library_copies
  ADD COLUMN IF NOT EXISTS accession_number VARCHAR(40),
  ADD COLUMN IF NOT EXISTS branch_id UUID,
  ADD COLUMN IF NOT EXISTS shelf_location VARCHAR(80),
  ADD COLUMN IF NOT EXISTS rack_location VARCHAR(80),
  ADD COLUMN IF NOT EXISTS classification_number VARCHAR(80),
  ADD COLUMN IF NOT EXISTS acquisition_date DATE,
  ADD COLUMN IF NOT EXISTS acquisition_method VARCHAR(24) NOT NULL DEFAULT 'purchase',
  ADD COLUMN IF NOT EXISTS acquisition_reference VARCHAR(120),
  ADD COLUMN IF NOT EXISTS supplier_or_donor VARCHAR(180),
  ADD COLUMN IF NOT EXISTS acquisition_price_kes NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS funding_source VARCHAR(120),
  ADD COLUMN IF NOT EXISTS department_relevance TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS programme_relevance TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS resource_category VARCHAR(80),
  ADD COLUMN IF NOT EXISTS condition VARCHAR(20) NOT NULL DEFAULT 'good',
  ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ;

UPDATE public.library_copies copy
SET branch_id = branch.id
FROM public.library_branches branch
WHERE branch.tenant_id = copy.tenant_id
  AND branch.branch_code = 'MAIN'
  AND copy.branch_id IS NULL;

WITH numbered_copies AS (
  SELECT copy.tenant_id, copy.id,
    row_number() OVER (PARTITION BY copy.tenant_id ORDER BY copy.id) AS sequence_number
  FROM public.library_copies copy
  WHERE copy.accession_number IS NULL
)
UPDATE public.library_copies copy
SET accession_number = 'LEGACY-' || lpad(numbered_copies.sequence_number::TEXT, 8, '0')
FROM numbered_copies
WHERE numbered_copies.tenant_id = copy.tenant_id
  AND numbered_copies.id = copy.id;

ALTER TABLE public.library_copies
  ALTER COLUMN accession_number SET NOT NULL,
  ALTER COLUMN branch_id SET NOT NULL;

ALTER TABLE public.library_copies
  DROP CONSTRAINT IF EXISTS library_copies_status_check,
  DROP CONSTRAINT IF EXISTS library_copies_condition_check,
  DROP CONSTRAINT IF EXISTS library_copies_acquisition_method_check,
  DROP CONSTRAINT IF EXISTS library_copies_acquisition_price_kes_check;

ALTER TABLE public.library_copies
  ADD CONSTRAINT library_copies_status_check
    CHECK (status IN ('available', 'borrowed', 'reserved', 'lost', 'damaged',
      'under_repair', 'under_processing', 'withdrawn', 'archived')),
  ADD CONSTRAINT library_copies_condition_check
    CHECK (condition IN ('new', 'good', 'fair', 'poor', 'damaged')),
  ADD CONSTRAINT library_copies_acquisition_method_check
    CHECK (acquisition_method IN ('purchase', 'donation', 'transfer', 'other')),
  ADD CONSTRAINT library_copies_acquisition_price_kes_check
    CHECK (acquisition_price_kes IS NULL OR acquisition_price_kes >= 0);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'library_copies_branch_tenant_fk'
      AND conrelid = 'public.library_copies'::regclass
  ) THEN
    ALTER TABLE public.library_copies
      ADD CONSTRAINT library_copies_branch_tenant_fk
      FOREIGN KEY (tenant_id, branch_id)
      REFERENCES public.library_branches(tenant_id, id) ON DELETE RESTRICT;
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS library_copies_accession_unique
  ON public.library_copies(tenant_id, accession_number);
CREATE INDEX IF NOT EXISTS library_copies_branch_shelf_idx
  ON public.library_copies(tenant_id, branch_id, shelf_location, rack_location);

CREATE TABLE IF NOT EXISTS public.library_accession_counters (
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  accession_year INTEGER NOT NULL CHECK (accession_year BETWEEN 2000 AND 9999),
  last_number BIGINT NOT NULL CHECK (last_number > 0),
  PRIMARY KEY (tenant_id, accession_year)
);

ALTER TABLE public.library_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_accession_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.library_branches, public.library_accession_counters
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_library_branches(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  branch_code VARCHAR,
  name VARCHAR,
  address TEXT,
  is_active BOOLEAN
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
  SELECT branch.id, branch.branch_code, branch.name, branch.address, branch.is_active
  FROM public.library_branches branch
  WHERE branch.tenant_id = p_tenant_id
  ORDER BY branch.name, branch.branch_code;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_library_branch(
  p_tenant_id UUID, p_branch_code TEXT, p_name TEXT, p_address TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_branch_id UUID;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF length(btrim(COALESCE(p_branch_code, ''))) NOT BETWEEN 2 AND 24
     OR length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 2 AND 120
     OR length(COALESCE(p_address, '')) > 2000 THEN
    RAISE EXCEPTION 'Enter a valid library branch code, name and address.';
  END IF;

  INSERT INTO public.library_branches(tenant_id, branch_code, name, address, created_by)
  VALUES (p_tenant_id, upper(btrim(p_branch_code)), btrim(p_name), btrim(COALESCE(p_address, '')), v_actor)
  RETURNING id INTO v_branch_id;

  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, v_actor, 'library.branch_created', 'library', 'library_branch', v_branch_id,
    jsonb_build_object('branch_code', upper(btrim(p_branch_code)), 'name', btrim(p_name)));
  RETURN v_branch_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.register_library_copies(
  p_tenant_id UUID,
  p_book_id UUID,
  p_count INTEGER,
  p_branch_id UUID,
  p_shelf_location TEXT DEFAULT NULL,
  p_rack_location TEXT DEFAULT NULL,
  p_classification_number TEXT DEFAULT NULL,
  p_acquisition_date DATE DEFAULT NULL,
  p_acquisition_method TEXT DEFAULT 'purchase',
  p_acquisition_reference TEXT DEFAULT NULL,
  p_supplier_or_donor TEXT DEFAULT NULL,
  p_acquisition_price_kes NUMERIC DEFAULT NULL,
  p_funding_source TEXT DEFAULT NULL,
  p_department_relevance TEXT[] DEFAULT '{}',
  p_programme_relevance TEXT[] DEFAULT '{}',
  p_resource_category TEXT DEFAULT NULL,
  p_condition TEXT DEFAULT 'good'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
  v_number BIGINT;
  v_accession TEXT;
  v_copy_id UUID;
  v_copies JSONB := '[]'::JSONB;
  v_index INTEGER;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF p_count IS NULL OR p_count NOT BETWEEN 1 AND 500
     OR p_acquisition_method NOT IN ('purchase', 'donation', 'transfer', 'other')
     OR p_condition NOT IN ('new', 'good', 'fair', 'poor', 'damaged')
     OR (p_acquisition_price_kes IS NOT NULL AND p_acquisition_price_kes < 0)
     OR length(COALESCE(p_shelf_location, '')) > 80
     OR length(COALESCE(p_rack_location, '')) > 80
     OR length(COALESCE(p_classification_number, '')) > 80
     OR length(COALESCE(p_acquisition_reference, '')) > 120
     OR length(COALESCE(p_supplier_or_donor, '')) > 180
     OR length(COALESCE(p_funding_source, '')) > 120
     OR length(COALESCE(p_resource_category, '')) > 80
     OR cardinality(COALESCE(p_department_relevance, '{}')) > 50
     OR cardinality(COALESCE(p_programme_relevance, '{}')) > 50 THEN
    RAISE EXCEPTION 'Enter valid copy quantity, acquisition details, location and condition.';
  END IF;

  PERFORM 1 FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id AND book.id = p_book_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Catalogue title not found in this institution.'; END IF;
  PERFORM 1 FROM public.library_branches branch
  WHERE branch.tenant_id = p_tenant_id AND branch.id = p_branch_id AND branch.is_active
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active library branch in this institution.'; END IF;

  FOR v_index IN 1..p_count LOOP
    INSERT INTO public.library_accession_counters AS counter(tenant_id, accession_year, last_number)
    VALUES (p_tenant_id, v_year, 1)
    ON CONFLICT (tenant_id, accession_year)
    DO UPDATE SET last_number = counter.last_number + 1
    RETURNING last_number INTO v_number;

    v_accession := 'LIB-' || v_year::TEXT || '-' || lpad(v_number::TEXT, GREATEST(6, length(v_number::TEXT)), '0');
    INSERT INTO public.library_copies(
      tenant_id, book_id, barcode, accession_number, branch_id, status,
      shelf_location, rack_location, classification_number,
      acquisition_date, acquisition_method, acquisition_reference,
      supplier_or_donor, acquisition_price_kes, funding_source,
      department_relevance, programme_relevance, resource_category, condition
    ) VALUES (
      p_tenant_id, p_book_id, v_accession, v_accession, p_branch_id,
      CASE WHEN p_condition = 'damaged' THEN 'damaged' ELSE 'available' END,
      NULLIF(btrim(COALESCE(p_shelf_location, '')), ''),
      NULLIF(btrim(COALESCE(p_rack_location, '')), ''),
      NULLIF(btrim(COALESCE(p_classification_number, '')), ''),
      p_acquisition_date, p_acquisition_method,
      NULLIF(btrim(COALESCE(p_acquisition_reference, '')), ''),
      NULLIF(btrim(COALESCE(p_supplier_or_donor, '')), ''),
      p_acquisition_price_kes, NULLIF(btrim(COALESCE(p_funding_source, '')), ''),
      COALESCE(p_department_relevance, '{}'), COALESCE(p_programme_relevance, '{}'),
      NULLIF(btrim(COALESCE(p_resource_category, '')), ''), p_condition
    ) RETURNING id INTO v_copy_id;

    IF p_condition <> 'damaged' THEN
      PERFORM app_security.promote_library_reservation(p_tenant_id, p_book_id, v_copy_id);
    END IF;
    v_copies := v_copies || jsonb_build_array(jsonb_build_object(
      'id', v_copy_id, 'book_id', p_book_id, 'accession_number', v_accession, 'barcode', v_accession
    ));
    INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
    VALUES (p_tenant_id, v_actor, 'library.copy_accessioned', 'library', 'library_copy', v_copy_id,
      jsonb_build_object('book_id', p_book_id, 'accession_number', v_accession, 'branch_id', p_branch_id));
  END LOOP;

  RETURN v_copies;
END;
$$;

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
  v_condition TEXT;
BEGIN
  SELECT copy.condition INTO v_condition
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id
    AND copy.book_id = p_book_id
    AND copy.id = p_copy_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Library copy not found for reservation promotion.';
  END IF;
  IF v_condition = 'damaged' THEN
    UPDATE public.library_copies
    SET status = 'damaged'
    WHERE tenant_id = p_tenant_id AND id = p_copy_id;
    RETURN;
  END IF;

  SELECT reservation.id INTO v_reservation_id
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
    WHERE tenant_id = p_tenant_id AND id = p_copy_id;
    RETURN;
  END IF;

  UPDATE public.library_reservations
  SET status = 'ready', reserved_copy_id = p_copy_id, ready_at = now()
  WHERE tenant_id = p_tenant_id AND id = v_reservation_id;
  UPDATE public.library_copies
  SET status = 'reserved'
  WHERE tenant_id = p_tenant_id AND id = p_copy_id;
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
  v_accession TEXT;
  v_year INTEGER := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
  v_number BIGINT;
  v_branch_id UUID;
  v_barcode TEXT := btrim(COALESCE(p_barcode, ''));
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
  IF NOT FOUND THEN RAISE EXCEPTION 'Catalogue title not found in this institution.'; END IF;
  SELECT branch.id INTO v_branch_id
  FROM public.library_branches branch
  WHERE branch.tenant_id = p_tenant_id AND branch.branch_code = 'MAIN' AND branch.is_active;
  IF v_branch_id IS NULL THEN RAISE EXCEPTION 'The institution has no active main library branch.'; END IF;

  INSERT INTO public.library_accession_counters AS counter(tenant_id, accession_year, last_number)
  VALUES (p_tenant_id, v_year, 1)
  ON CONFLICT (tenant_id, accession_year)
  DO UPDATE SET last_number = counter.last_number + 1
  RETURNING last_number INTO v_number;
  v_accession := 'LIB-' || v_year::TEXT || '-' || lpad(v_number::TEXT, GREATEST(6, length(v_number::TEXT)), '0');

  INSERT INTO public.library_copies(tenant_id, book_id, barcode, accession_number, branch_id)
  VALUES (p_tenant_id, p_book_id, v_barcode, v_accession, v_branch_id)
  RETURNING id INTO v_copy_id;
  PERFORM app_security.promote_library_reservation(p_tenant_id, p_book_id, v_copy_id);

  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, v_actor, 'library.copy_accessioned', 'library', 'library_copy', v_copy_id,
    jsonb_build_object('book_id', p_book_id, 'barcode', v_barcode, 'accession_number', v_accession));
  RETURN v_copy_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_copy_register(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  book_id UUID,
  title VARCHAR,
  barcode VARCHAR,
  accession_number VARCHAR,
  status VARCHAR,
  condition VARCHAR,
  branch_id UUID,
  branch_name VARCHAR,
  shelf_location VARCHAR,
  rack_location VARCHAR,
  classification_number VARCHAR,
  acquisition_date DATE,
  acquisition_method VARCHAR,
  acquisition_reference VARCHAR,
  supplier_or_donor VARCHAR,
  acquisition_price_kes NUMERIC,
  funding_source VARCHAR,
  department_relevance TEXT[],
  programme_relevance TEXT[],
  resource_category VARCHAR,
  reserved_for_admission VARCHAR,
  borrower_admission_number VARCHAR,
  last_transaction_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ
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
  SELECT copy.id, copy.book_id, book.title, copy.barcode, copy.accession_number,
    copy.status, copy.condition, copy.branch_id, branch.name,
    copy.shelf_location, copy.rack_location, copy.classification_number,
    copy.acquisition_date, copy.acquisition_method, copy.acquisition_reference,
    copy.supplier_or_donor, copy.acquisition_price_kes, copy.funding_source,
    copy.department_relevance, copy.programme_relevance, copy.resource_category,
    reservation_student.admission_number, borrower.admission_number,
    last_loan.last_transaction_at, copy.last_verified_at
  FROM public.library_copies copy
  JOIN public.library_books book ON book.tenant_id = copy.tenant_id AND book.id = copy.book_id
  JOIN public.library_branches branch ON branch.tenant_id = copy.tenant_id AND branch.id = copy.branch_id
  LEFT JOIN LATERAL (
    SELECT loan.student_id,
      GREATEST(loan.borrowed_at, COALESCE(loan.returned_at, loan.borrowed_at)) AS last_transaction_at
    FROM public.library_loans loan
    WHERE loan.tenant_id = copy.tenant_id AND loan.copy_id = copy.id
    ORDER BY GREATEST(loan.borrowed_at, COALESCE(loan.returned_at, loan.borrowed_at)) DESC, loan.id DESC
    LIMIT 1
  ) last_loan ON true
  LEFT JOIN public.library_reservations reservation
    ON reservation.tenant_id = copy.tenant_id
    AND reservation.reserved_copy_id = copy.id
    AND reservation.status = 'ready'
  LEFT JOIN public.students reservation_student
    ON reservation_student.tenant_id = reservation.tenant_id
    AND reservation_student.id = reservation.student_id
  LEFT JOIN LATERAL (
    SELECT loan.student_id
    FROM public.library_loans loan
    WHERE loan.tenant_id = copy.tenant_id
      AND loan.copy_id = copy.id
      AND loan.returned_at IS NULL
    ORDER BY loan.borrowed_at DESC, loan.id DESC
    LIMIT 1
  ) current_loan ON true
  LEFT JOIN public.students borrower
    ON borrower.tenant_id = copy.tenant_id AND borrower.id = current_loan.student_id
  WHERE copy.tenant_id = p_tenant_id
  ORDER BY book.title, branch.name, copy.accession_number;
END;
$$;

REVOKE ALL ON FUNCTION public.list_library_branches(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_library_branch(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.register_library_copies(UUID, UUID, INTEGER, UUID, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT[], TEXT[], TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_copy_register(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_library_branches(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_library_branch(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_library_copies(UUID, UUID, INTEGER, UUID, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, TEXT, NUMERIC, TEXT, TEXT[], TEXT[], TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_copy_register(UUID) TO authenticated;
