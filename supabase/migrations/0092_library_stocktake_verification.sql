CREATE TABLE IF NOT EXISTS public.library_stocktakes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  title VARCHAR(160) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'in_progress'
    CHECK (status IN ('in_progress', 'completed', 'cancelled')),
  started_by UUID NOT NULL REFERENCES public.user_profiles(id),
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_by UUID REFERENCES public.user_profiles(id),
  completed_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, branch_id)
    REFERENCES public.library_branches(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(btrim(title)) BETWEEN 2 AND 160),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.library_stocktake_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  stocktake_id UUID NOT NULL,
  copy_id UUID NOT NULL,
  expected_shelf_location VARCHAR(80),
  expected_rack_location VARCHAR(80),
  expected_condition VARCHAR(20) NOT NULL,
  observed_condition VARCHAR(20),
  verified_by UUID REFERENCES public.user_profiles(id),
  verified_at TIMESTAMPTZ,
  observed_shelf_location VARCHAR(80),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, stocktake_id, copy_id),
  FOREIGN KEY (tenant_id, stocktake_id)
    REFERENCES public.library_stocktakes(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, copy_id)
    REFERENCES public.library_copies(tenant_id, id) ON DELETE RESTRICT,
  CHECK ((verified_at IS NULL) = (verified_by IS NULL))
);

CREATE TABLE IF NOT EXISTS public.library_stocktake_scans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  stocktake_id UUID NOT NULL,
  copy_id UUID,
  barcode VARCHAR(64) NOT NULL,
  scan_result VARCHAR(16) NOT NULL
    CHECK (scan_result IN ('verified', 'duplicate', 'unrecorded', 'misplaced', 'unexpected')),
  scanned_by UUID NOT NULL REFERENCES public.user_profiles(id),
  scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, stocktake_id)
    REFERENCES public.library_stocktakes(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, copy_id)
    REFERENCES public.library_copies(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS library_stocktakes_branch_recent_idx
  ON public.library_stocktakes(tenant_id, branch_id, started_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS library_stocktakes_one_active_per_branch
  ON public.library_stocktakes(tenant_id, branch_id)
  WHERE status = 'in_progress';
CREATE INDEX IF NOT EXISTS library_stocktake_scans_recent_idx
  ON public.library_stocktake_scans(tenant_id, stocktake_id, scanned_at DESC);

ALTER TABLE public.library_stocktakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_stocktake_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.library_stocktake_scans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.library_stocktakes, public.library_stocktake_items,
  public.library_stocktake_scans FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.start_library_stocktake(
  p_tenant_id UUID,
  p_branch_id UUID,
  p_title TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_stocktake_id UUID;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF length(btrim(COALESCE(p_title, ''))) NOT BETWEEN 2 AND 160 THEN
    RAISE EXCEPTION 'Enter a stocktake title between 2 and 160 characters.';
  END IF;
  PERFORM 1 FROM public.library_branches branch
  WHERE branch.tenant_id = p_tenant_id AND branch.id = p_branch_id AND branch.is_active
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active library branch in this institution.'; END IF;

  INSERT INTO public.library_stocktakes(tenant_id, branch_id, title, started_by)
  VALUES (p_tenant_id, p_branch_id, btrim(p_title), v_actor)
  RETURNING id INTO v_stocktake_id;

  INSERT INTO public.library_stocktake_items(
    tenant_id, stocktake_id, copy_id, expected_shelf_location,
    expected_rack_location, expected_condition
  )
  SELECT copy.tenant_id, v_stocktake_id, copy.id, copy.shelf_location,
    copy.rack_location, copy.condition
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id
    AND copy.branch_id = p_branch_id
    AND copy.status NOT IN ('withdrawn', 'archived');

  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, v_actor, 'library.stocktake_started', 'library', 'library_stocktake', v_stocktake_id,
    jsonb_build_object('branch_id', p_branch_id, 'title', btrim(p_title)));
  RETURN v_stocktake_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.scan_library_stocktake_copy(
  p_tenant_id UUID,
  p_stocktake_id UUID,
  p_barcode TEXT,
  p_observed_shelf_location TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_stocktake public.library_stocktakes%ROWTYPE;
  v_copy public.library_copies%ROWTYPE;
  v_item public.library_stocktake_items%ROWTYPE;
  v_result TEXT;
  v_copy_found BOOLEAN := false;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF length(btrim(COALESCE(p_barcode, ''))) NOT BETWEEN 1 AND 64
     OR length(COALESCE(p_observed_shelf_location, '')) > 80 THEN
    RAISE EXCEPTION 'Enter a valid copy barcode and shelf location.';
  END IF;
  SELECT stocktake.* INTO v_stocktake
  FROM public.library_stocktakes stocktake
  WHERE stocktake.tenant_id = p_tenant_id AND stocktake.id = p_stocktake_id
  FOR UPDATE;
  IF NOT FOUND OR v_stocktake.status <> 'in_progress' THEN
    RAISE EXCEPTION 'The selected stocktake is not in progress.';
  END IF;

  SELECT copy.* INTO v_copy
  FROM public.library_copies copy
  WHERE copy.tenant_id = p_tenant_id AND copy.barcode = btrim(p_barcode);
  v_copy_found := FOUND;

  IF NOT v_copy_found THEN
    v_result := 'unrecorded';
  ELSIF v_copy.branch_id <> v_stocktake.branch_id THEN
    v_result := 'misplaced';
  ELSE
    SELECT item.* INTO v_item
    FROM public.library_stocktake_items item
    WHERE item.tenant_id = p_tenant_id
      AND item.stocktake_id = p_stocktake_id
      AND item.copy_id = v_copy.id
    FOR UPDATE;
    IF NOT FOUND THEN
      v_result := 'unexpected';
    ELSIF v_item.verified_at IS NOT NULL THEN
      v_result := 'duplicate';
    ELSE
      v_result := 'verified';
      UPDATE public.library_stocktake_items
      SET verified_by = v_actor,
          verified_at = now(),
          observed_condition = v_copy.condition,
          observed_shelf_location = NULLIF(btrim(COALESCE(p_observed_shelf_location, '')), '')
      WHERE tenant_id = p_tenant_id AND id = v_item.id;
      UPDATE public.library_copies
      SET last_verified_at = now()
      WHERE tenant_id = p_tenant_id AND id = v_copy.id;
    END IF;
  END IF;

  INSERT INTO public.library_stocktake_scans(
    tenant_id, stocktake_id, copy_id, barcode, scan_result, scanned_by
  ) VALUES (
    p_tenant_id, p_stocktake_id,
    CASE WHEN v_copy_found THEN v_copy.id ELSE NULL END,
    btrim(p_barcode), v_result, v_actor
  );
  RETURN jsonb_build_object(
    'result', v_result,
    'barcode', btrim(p_barcode),
    'accession_number', CASE WHEN v_copy_found THEN v_copy.accession_number ELSE NULL END,
    'title', CASE WHEN v_copy_found THEN (SELECT book.title FROM public.library_books book WHERE book.tenant_id = p_tenant_id AND book.id = v_copy.book_id) ELSE NULL END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_library_stocktake(
  p_tenant_id UUID,
  p_stocktake_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_stocktake public.library_stocktakes%ROWTYPE;
  v_expected BIGINT;
  v_verified BIGINT;
  v_damaged BIGINT;
  v_missing BIGINT;
  v_location_mismatches BIGINT;
  v_unrecorded BIGINT;
  v_misplaced BIGINT;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  SELECT stocktake.* INTO v_stocktake
  FROM public.library_stocktakes stocktake
  WHERE stocktake.tenant_id = p_tenant_id AND stocktake.id = p_stocktake_id
  FOR UPDATE;
  IF NOT FOUND OR v_stocktake.status <> 'in_progress' THEN
    RAISE EXCEPTION 'The selected stocktake is not in progress.';
  END IF;

  SELECT count(*),
    count(*) FILTER (WHERE item.verified_at IS NOT NULL),
    count(*) FILTER (WHERE item.verified_at IS NULL),
    count(*) FILTER (WHERE COALESCE(item.observed_condition, item.expected_condition) = 'damaged'),
    count(*) FILTER (WHERE item.verified_at IS NOT NULL
      AND item.observed_shelf_location IS NOT NULL
      AND item.observed_shelf_location IS DISTINCT FROM item.expected_shelf_location)
  INTO v_expected, v_verified, v_missing, v_damaged, v_location_mismatches
  FROM public.library_stocktake_items item
  WHERE item.tenant_id = p_tenant_id AND item.stocktake_id = p_stocktake_id;
  SELECT count(*) FILTER (WHERE scan.scan_result = 'unrecorded'),
    count(*) FILTER (WHERE scan.scan_result = 'misplaced')
  INTO v_unrecorded, v_misplaced
  FROM public.library_stocktake_scans scan
  WHERE scan.tenant_id = p_tenant_id AND scan.stocktake_id = p_stocktake_id;

  UPDATE public.library_stocktakes
  SET status = 'completed', completed_by = v_actor, completed_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_stocktake_id;

  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, v_actor, 'library.stocktake_completed', 'library', 'library_stocktake', p_stocktake_id,
    jsonb_build_object('expected', v_expected, 'verified', v_verified, 'missing', v_missing,
      'damaged', v_damaged, 'unrecorded', v_unrecorded, 'misplaced', v_misplaced,
      'location_mismatches', v_location_mismatches));

  RETURN jsonb_build_object(
    'stocktake_id', p_stocktake_id, 'expected', v_expected, 'verified', v_verified,
    'missing', v_missing, 'damaged', v_damaged, 'unrecorded', v_unrecorded, 'misplaced', v_misplaced
    , 'location_mismatches', v_location_mismatches
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_stocktakes(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  branch_id UUID,
  branch_name VARCHAR,
  title VARCHAR,
  status VARCHAR,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  expected_count BIGINT,
  verified_count BIGINT,
  missing_count BIGINT,
  damaged_count BIGINT,
  unrecorded_count BIGINT,
  misplaced_count BIGINT,
  location_mismatch_count BIGINT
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
  SELECT stocktake.id, stocktake.branch_id, branch.name, stocktake.title,
    stocktake.status, stocktake.started_at, stocktake.completed_at,
    counts.expected_count, counts.verified_count, counts.missing_count,
    counts.damaged_count, counts.unrecorded_count, counts.misplaced_count,
    counts.location_mismatch_count
  FROM public.library_stocktakes stocktake
  JOIN public.library_branches branch
    ON branch.tenant_id = stocktake.tenant_id AND branch.id = stocktake.branch_id
  CROSS JOIN LATERAL (
    SELECT count(*) AS expected_count,
      count(*) FILTER (WHERE item.verified_at IS NOT NULL) AS verified_count,
      count(*) FILTER (WHERE item.verified_at IS NULL) AS missing_count,
      count(*) FILTER (WHERE COALESCE(item.observed_condition, item.expected_condition) = 'damaged') AS damaged_count,
      count(*) FILTER (WHERE item.verified_at IS NOT NULL
        AND item.observed_shelf_location IS NOT NULL
        AND item.observed_shelf_location IS DISTINCT FROM item.expected_shelf_location) AS location_mismatch_count,
      (SELECT count(*) FROM public.library_stocktake_scans scan
        WHERE scan.tenant_id = stocktake.tenant_id AND scan.stocktake_id = stocktake.id
          AND scan.scan_result = 'unrecorded') AS unrecorded_count,
      (SELECT count(*) FROM public.library_stocktake_scans scan
        WHERE scan.tenant_id = stocktake.tenant_id AND scan.stocktake_id = stocktake.id
          AND scan.scan_result = 'misplaced') AS misplaced_count
    FROM public.library_stocktake_items item
    WHERE item.tenant_id = stocktake.tenant_id AND item.stocktake_id = stocktake.id
  ) counts
  WHERE stocktake.tenant_id = p_tenant_id
  ORDER BY stocktake.started_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_stocktake_scans(
  p_tenant_id UUID,
  p_stocktake_id UUID
)
RETURNS TABLE (
  id UUID,
  barcode VARCHAR,
  accession_number VARCHAR,
  title VARCHAR,
  scan_result VARCHAR,
  scanned_at TIMESTAMPTZ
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
  IF NOT EXISTS (
    SELECT 1 FROM public.library_stocktakes stocktake
    WHERE stocktake.tenant_id = p_tenant_id AND stocktake.id = p_stocktake_id
  ) THEN
    RAISE EXCEPTION 'The selected stocktake does not belong to this institution.';
  END IF;

  RETURN QUERY
  SELECT scan.id, scan.barcode, copy.accession_number, book.title, scan.scan_result, scan.scanned_at
  FROM public.library_stocktake_scans scan
  LEFT JOIN public.library_copies copy
    ON copy.tenant_id = scan.tenant_id AND copy.id = scan.copy_id
  LEFT JOIN public.library_books book
    ON book.tenant_id = copy.tenant_id AND book.id = copy.book_id
  WHERE scan.tenant_id = p_tenant_id AND scan.stocktake_id = p_stocktake_id
  ORDER BY scan.scanned_at DESC, scan.id DESC
  LIMIT 100;
END;
$$;

REVOKE ALL ON FUNCTION public.start_library_stocktake(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.scan_library_stocktake_copy(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_library_stocktake(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_stocktakes(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_stocktake_scans(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_library_stocktake(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.scan_library_stocktake_copy(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_library_stocktake(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_stocktakes(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_stocktake_scans(UUID, UUID) TO authenticated;
