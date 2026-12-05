INSERT INTO public.permissions (code, module_code, action, description, is_sensitive)
VALUES
  ('library.metadata.search', 'library', 'search_metadata', 'Search external bibliographic metadata providers', false),
  ('library.metadata.import', 'library', 'import_metadata', 'Import confirmed bibliographic metadata into the catalogue', false)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN public.permissions permission
  ON permission.code IN ('library.metadata.search', 'library.metadata.import')
WHERE role.code = 'librarian'
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

ALTER TABLE public.library_books
  ADD COLUMN IF NOT EXISTS subtitle VARCHAR(500),
  ADD COLUMN IF NOT EXISTS edition_label VARCHAR(200),
  ADD COLUMN IF NOT EXISTS language_codes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS subjects TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS open_library_work_id VARCHAR(32),
  ADD COLUMN IF NOT EXISTS open_library_edition_id VARCHAR(32),
  ADD COLUMN IF NOT EXISTS external_cover_url TEXT,
  ADD COLUMN IF NOT EXISTS metadata_provider VARCHAR(32),
  ADD COLUMN IF NOT EXISTS metadata_retrieved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS number_of_pages INTEGER,
  ADD COLUMN IF NOT EXISTS first_published_year INTEGER;

CREATE UNIQUE INDEX IF NOT EXISTS library_books_openlibrary_edition_unique
  ON public.library_books(tenant_id, open_library_edition_id)
  WHERE open_library_edition_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.library_openlibrary_cache (
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  cache_key VARCHAR(500) NOT NULL,
  payload JSONB NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (tenant_id, cache_key),
  CHECK (length(cache_key) BETWEEN 1 AND 500),
  CHECK (expires_at > retrieved_at)
);

ALTER TABLE public.library_openlibrary_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.library_openlibrary_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.library_openlibrary_cache TO service_role;

CREATE OR REPLACE FUNCTION public.assert_library_open_library_access(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'library.metadata.search')
       OR app_security.has_permission(p_tenant_id, 'library.manage')
     ) THEN
    RAISE EXCEPTION 'Library metadata search permission is required.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.find_library_book_duplicates(
  p_tenant_id UUID,
  p_isbn TEXT,
  p_open_library_edition_id TEXT,
  p_title TEXT,
  p_author TEXT
)
RETURNS TABLE (
  book_id UUID,
  title VARCHAR,
  author VARCHAR,
  isbn VARCHAR,
  open_library_edition_id VARCHAR,
  match_reason TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_isbn TEXT := regexp_replace(upper(COALESCE(p_isbn, '')), '[^0-9X]', '', 'g');
  v_edition_id TEXT := NULLIF(btrim(COALESCE(p_open_library_edition_id, '')), '');
  v_title TEXT := lower(regexp_replace(btrim(COALESCE(p_title, '')), '\s+', ' ', 'g'));
  v_author TEXT := lower(regexp_replace(btrim(COALESCE(p_author, '')), '\s+', ' ', 'g'));
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'library.metadata.search')
       OR app_security.has_permission(p_tenant_id, 'library.manage')
     ) THEN
    RAISE EXCEPTION 'Library metadata search permission is required.';
  END IF;

  RETURN QUERY
  SELECT book.id, book.title, book.author, book.isbn, book.open_library_edition_id,
    CASE
      WHEN v_edition_id IS NOT NULL AND book.open_library_edition_id = v_edition_id THEN 'Open Library edition'
      WHEN v_isbn <> '' AND regexp_replace(upper(COALESCE(book.isbn, '')), '[^0-9X]', '', 'g') = v_isbn THEN 'ISBN'
      ELSE 'Normalized title and author'
    END
  FROM public.library_books book
  WHERE book.tenant_id = p_tenant_id
    AND (
      (v_edition_id IS NOT NULL AND book.open_library_edition_id = v_edition_id)
      OR (v_isbn <> '' AND regexp_replace(upper(COALESCE(book.isbn, '')), '[^0-9X]', '', 'g') = v_isbn)
      OR (
        v_title <> '' AND v_author <> ''
        AND lower(regexp_replace(btrim(book.title), '\s+', ' ', 'g')) = v_title
        AND lower(regexp_replace(btrim(book.author), '\s+', ' ', 'g')) = v_author
      )
    )
  ORDER BY
    CASE
      WHEN v_edition_id IS NOT NULL AND book.open_library_edition_id = v_edition_id THEN 1
      WHEN v_isbn <> '' AND regexp_replace(upper(COALESCE(book.isbn, '')), '[^0-9X]', '', 'g') = v_isbn THEN 2
      ELSE 3
    END,
    book.title
  LIMIT 10;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_library_book_from_open_library(
  p_tenant_id UUID,
  p_isbn TEXT,
  p_title TEXT,
  p_author TEXT,
  p_publisher TEXT,
  p_category TEXT,
  p_publication_year INTEGER,
  p_metadata JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_book_id UUID;
  v_edition_id TEXT := NULLIF(p_metadata->>'editionId', '');
  v_work_id TEXT := NULLIF(p_metadata->>'workId', '');
  v_cover_url TEXT := NULLIF(p_metadata->>'coverUrl', '');
  v_title TEXT := btrim(COALESCE(p_title, ''));
  v_author TEXT := btrim(COALESCE(p_author, ''));
  v_category TEXT := btrim(COALESCE(p_category, ''));
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'library.metadata.import')
       OR app_security.has_permission(p_tenant_id, 'library.manage')
     ) THEN
    RAISE EXCEPTION 'Library metadata import permission is required.';
  END IF;
  IF length(v_title) NOT BETWEEN 1 AND 200
     OR length(v_author) NOT BETWEEN 1 AND 180
     OR length(v_category) NOT BETWEEN 1 AND 80
     OR length(btrim(COALESCE(p_publisher, ''))) > 150
     OR length(btrim(COALESCE(p_isbn, ''))) > 32
     OR (p_publication_year IS NOT NULL AND p_publication_year NOT BETWEEN 1450 AND extract(year FROM current_date)::INTEGER + 1)
     OR p_metadata IS NULL
     OR jsonb_typeof(p_metadata) <> 'object'
     OR (p_metadata ? 'editionId' AND v_edition_id IS NOT NULL AND v_edition_id !~ '^OL[0-9]+M$')
     OR (p_metadata ? 'workId' AND v_work_id IS NOT NULL AND v_work_id !~ '^OL[0-9]+W$')
     OR (p_metadata ? 'coverUrl' AND v_cover_url IS NOT NULL AND
       v_cover_url !~ '^https://covers\.openlibrary\.org/b/id/[1-9][0-9]*-M\.jpg\?default=false$')
     OR (p_metadata ? 'languages' AND jsonb_typeof(p_metadata->'languages') <> 'array')
     OR (p_metadata ? 'subjects' AND jsonb_typeof(p_metadata->'subjects') <> 'array')
     OR (p_metadata ? 'description' AND length(COALESCE(p_metadata->>'description', '')) > 5000)
     OR (p_metadata ? 'subtitle' AND length(COALESCE(p_metadata->>'subtitle', '')) > 500)
     OR (p_metadata ? 'edition' AND length(COALESCE(p_metadata->>'edition', '')) > 200)
     OR (p_metadata ? 'numberOfPages' AND p_metadata->>'numberOfPages' IS NOT NULL
       AND p_metadata->>'numberOfPages' !~ '^[1-9][0-9]{0,5}$')
     OR (p_metadata ? 'firstPublishedYear' AND p_metadata->>'firstPublishedYear' IS NOT NULL
       AND p_metadata->>'firstPublishedYear' !~ '^(1[0-9]{3}|20[0-9]{2}|2100)$') THEN
    RAISE EXCEPTION 'Open Library metadata contains invalid fields.';
  END IF;
  IF v_edition_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.library_books book
    WHERE book.tenant_id = p_tenant_id
      AND book.open_library_edition_id = v_edition_id
  ) THEN
    RAISE EXCEPTION 'This edition is already in the catalogue. Add a copy to the existing title.';
  END IF;

  INSERT INTO public.library_books (
    tenant_id, isbn, title, author, publisher, category,
    publication_year, is_digital, digital_file_path
  ) VALUES (
    p_tenant_id, NULLIF(btrim(COALESCE(p_isbn, '')), ''), v_title, v_author,
    NULLIF(btrim(COALESCE(p_publisher, '')), ''), v_category,
    p_publication_year, false, NULL
  )
  RETURNING id INTO v_book_id;

  UPDATE public.library_books
  SET subtitle = NULLIF(p_metadata->>'subtitle', ''),
      edition_label = NULLIF(p_metadata->>'edition', ''),
      language_codes = CASE
        WHEN jsonb_typeof(p_metadata->'languages') = 'array'
        THEN ARRAY(SELECT value FROM jsonb_array_elements_text(p_metadata->'languages') value LIMIT 10)
        ELSE ARRAY[]::TEXT[]
      END,
      subjects = CASE
        WHEN jsonb_typeof(p_metadata->'subjects') = 'array'
        THEN ARRAY(SELECT left(value, 200) FROM jsonb_array_elements_text(p_metadata->'subjects') value LIMIT 20)
        ELSE ARRAY[]::TEXT[]
      END,
      description = NULLIF(p_metadata->>'description', ''),
      open_library_work_id = v_work_id,
      open_library_edition_id = v_edition_id,
      external_cover_url = v_cover_url,
      metadata_provider = 'openlibrary',
      metadata_retrieved_at = now(),
      number_of_pages = CASE
        WHEN p_metadata->>'numberOfPages' ~ '^[1-9][0-9]{0,5}$'
        THEN (p_metadata->>'numberOfPages')::INTEGER
        ELSE NULL
      END,
      first_published_year = CASE
        WHEN p_metadata->>'firstPublishedYear' ~ '^(1[0-9]{3}|20[0-9]{2}|2100)$'
        THEN (p_metadata->>'firstPublishedYear')::INTEGER
        ELSE NULL
      END
  WHERE tenant_id = p_tenant_id AND id = v_book_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, v_actor, 'library.open_library_metadata_imported',
    'library', 'library_book', v_book_id,
    jsonb_build_object('provider', 'openlibrary', 'work_id', v_work_id, 'edition_id', v_edition_id)
  );
  RETURN v_book_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_library_catalogue_with_metadata(p_tenant_id UUID)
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
  waiting_reservations BIGINT,
  subtitle VARCHAR,
  edition_label VARCHAR,
  language_codes TEXT[],
  subjects TEXT[],
  description TEXT,
  open_library_work_id VARCHAR,
  open_library_edition_id VARCHAR,
  external_cover_url TEXT,
  metadata_provider VARCHAR,
  metadata_retrieved_at TIMESTAMPTZ,
  number_of_pages INTEGER,
  first_published_year INTEGER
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
  SELECT book.id, book.isbn, book.title, book.author, book.publisher, book.category,
    book.publication_year, book.is_digital,
    CASE WHEN book.is_digital AND book.digital_file_path ~* '^https://' THEN book.digital_file_path ELSE NULL END,
    COALESCE(copy_counts.total_copies, 0), COALESCE(copy_counts.available_copies, 0),
    COALESCE(copy_counts.reserved_copies, 0), COALESCE(reservation_counts.waiting_reservations, 0),
    book.subtitle, book.edition_label, book.language_codes, book.subjects, book.description,
    book.open_library_work_id, book.open_library_edition_id, book.external_cover_url,
    book.metadata_provider, book.metadata_retrieved_at, book.number_of_pages,
    book.first_published_year
  FROM public.library_books book
  LEFT JOIN LATERAL (
    SELECT count(*) AS total_copies,
      count(*) FILTER (WHERE copy.status = 'available') AS available_copies,
      count(*) FILTER (WHERE copy.status = 'reserved') AS reserved_copies
    FROM public.library_copies copy
    WHERE copy.tenant_id = book.tenant_id AND copy.book_id = book.id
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

GRANT EXECUTE ON FUNCTION public.assert_library_open_library_access(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.find_library_book_duplicates(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_library_book_from_open_library(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_library_catalogue_with_metadata(UUID) TO authenticated;
REVOKE ALL ON FUNCTION public.assert_library_open_library_access(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.find_library_book_duplicates(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_library_book_from_open_library(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INTEGER, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_library_catalogue_with_metadata(UUID) FROM PUBLIC, anon;
