DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  FOR v_constraint IN
    SELECT constraint_row.conname
    FROM pg_constraint constraint_row
    WHERE constraint_row.conrelid = 'public.library_stocktakes'::regclass
      AND constraint_row.contype = 'c'
      AND (
        pg_get_constraintdef(constraint_row.oid) ILIKE '%status%'
        OR pg_get_constraintdef(constraint_row.oid) ILIKE '%completed_at%'
      )
  LOOP
    EXECUTE format(
      'ALTER TABLE public.library_stocktakes DROP CONSTRAINT %I',
      v_constraint.conname
    );
  END LOOP;
END;
$$;

UPDATE public.library_stocktakes
SET status = 'pending_review'
WHERE status = 'completed';

ALTER TABLE public.library_stocktakes
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.user_profiles(id),
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_note TEXT,
  ADD CONSTRAINT library_stocktakes_status_check
    CHECK (status IN ('in_progress', 'pending_review', 'approved', 'rejected', 'cancelled')),
  ADD CONSTRAINT library_stocktakes_completion_check
    CHECK ((status IN ('pending_review', 'approved', 'rejected')) = (completed_at IS NOT NULL)),
  ADD CONSTRAINT library_stocktakes_review_check
    CHECK ((status IN ('approved', 'rejected')) = (reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)),
  ADD CONSTRAINT library_stocktakes_review_note_check
    CHECK (review_note IS NULL OR length(review_note) <= 2000);

CREATE OR REPLACE FUNCTION public.prepare_library_stocktake_review()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.status = 'in_progress' AND NEW.status = 'completed' THEN
    NEW.status := 'pending_review';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER library_stocktake_pending_review
  BEFORE UPDATE OF status ON public.library_stocktakes
  FOR EACH ROW
  EXECUTE FUNCTION public.prepare_library_stocktake_review();

CREATE OR REPLACE FUNCTION public.decide_library_stocktake(
  p_tenant_id UUID,
  p_stocktake_id UUID,
  p_decision TEXT,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_stocktake public.library_stocktakes%ROWTYPE;
  v_lost_count BIGINT := 0;
BEGIN
  IF v_actor IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'library')
     OR NOT app_security.has_permission(p_tenant_id, 'library.manage') THEN
    RAISE EXCEPTION 'Active library.manage access is required.';
  END IF;
  IF p_decision IS NULL
     OR p_decision NOT IN ('approved', 'rejected')
     OR length(COALESCE(p_note, '')) > 2000
     OR (p_decision = 'rejected' AND length(btrim(COALESCE(p_note, ''))) < 3) THEN
    RAISE EXCEPTION 'Choose an approval decision and provide a rejection reason of at least 3 characters.';
  END IF;

  SELECT stocktake.* INTO v_stocktake
  FROM public.library_stocktakes stocktake
  WHERE stocktake.tenant_id = p_tenant_id
    AND stocktake.id = p_stocktake_id
    AND stocktake.status = 'pending_review'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pending stocktake review not found.';
  END IF;
  IF v_actor = v_stocktake.started_by OR v_actor = v_stocktake.completed_by THEN
    RAISE EXCEPTION 'A different staff member must review the stocktake.';
  END IF;

  IF p_decision = 'approved' THEN
    UPDATE public.library_copies copy
    SET status = 'lost'
    FROM public.library_stocktake_items item
    WHERE item.tenant_id = p_tenant_id
      AND item.stocktake_id = p_stocktake_id
      AND item.copy_id = copy.id
      AND copy.tenant_id = p_tenant_id
      AND copy.branch_id = v_stocktake.branch_id
      AND copy.status = 'available'
      AND item.verified_at IS NULL;
    GET DIAGNOSTICS v_lost_count = ROW_COUNT;
  END IF;

  UPDATE public.library_stocktakes
  SET status = p_decision,
      reviewed_by = v_actor,
      reviewed_at = now(),
      review_note = NULLIF(btrim(COALESCE(p_note, '')), '')
  WHERE tenant_id = p_tenant_id AND id = p_stocktake_id;

  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (
    p_tenant_id, v_actor, 'library.stocktake_' || p_decision, 'library',
    'library_stocktake', p_stocktake_id,
    jsonb_build_object('review_note', NULLIF(btrim(COALESCE(p_note, '')), ''), 'copies_marked_lost', v_lost_count)
  );
  RETURN jsonb_build_object(
    'stocktake_id', p_stocktake_id,
    'decision', p_decision,
    'copies_marked_lost', v_lost_count
  );
END;
$$;

REVOKE ALL ON FUNCTION public.decide_library_stocktake(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_library_stocktake(UUID, UUID, TEXT, TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.prepare_library_stocktake_review() FROM PUBLIC, anon, authenticated;
