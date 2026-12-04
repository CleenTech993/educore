CREATE UNIQUE INDEX IF NOT EXISTS journal_lines_tenant_id_id_idx
  ON public.journal_lines (tenant_id, id);

ALTER TABLE public.bank_reconciliation_items
  ADD COLUMN statement_line_key TEXT,
  ADD COLUMN matched_journal_line_id UUID;

UPDATE public.bank_reconciliation_items
SET statement_line_key = 'LEGACY-' || id::TEXT
WHERE statement_line_key IS NULL;

ALTER TABLE public.bank_reconciliation_items
  ALTER COLUMN statement_line_key SET NOT NULL,
  ADD CONSTRAINT bank_reconciliation_items_matched_line_fk
    FOREIGN KEY (tenant_id, matched_journal_line_id)
    REFERENCES public.journal_lines(tenant_id, id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX bank_reconciliation_items_statement_key_idx
  ON public.bank_reconciliation_items (tenant_id, session_id, statement_line_key);
CREATE UNIQUE INDEX bank_reconciliation_items_matched_line_idx
  ON public.bank_reconciliation_items (tenant_id, matched_journal_line_id)
  WHERE matched_journal_line_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.import_bank_statement_lines(
  p_tenant_id UUID,
  p_session_id UUID,
  p_lines JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.bank_reconciliation_sessions%ROWTYPE;
  v_line JSONB;
  v_index INTEGER := 0;
  v_inserted_count INTEGER := 0;
  v_auto_matched_count INTEGER := 0;
  v_candidate_count INTEGER;
  v_candidate_line_id UUID;
  v_item_id UUID;
  v_transaction_date DATE;
  v_amount NUMERIC(14, 2);
  v_item_type TEXT;
  v_description TEXT;
  v_reference TEXT;
  v_net_statement_activity NUMERIC(14, 2) := 0;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Import between 1 and 500 bank-statement lines.';
  END IF;
  IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Import between 1 and 500 bank-statement lines.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.bank_reconciliation_sessions session
  WHERE session.tenant_id = p_tenant_id AND session.id = p_session_id
  FOR UPDATE;
  IF NOT FOUND OR v_session.status <> 'draft' THEN
    RAISE EXCEPTION 'Statement lines can only be imported into a draft reconciliation.';
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    v_transaction_date := (v_line->>'transaction_date')::DATE;
    v_amount := (v_line->>'amount_kes')::NUMERIC;
    v_item_type := lower(trim(coalesce(v_line->>'item_type', '')));
    v_description := trim(coalesce(v_line->>'description', ''));
    v_reference := trim(coalesce(v_line->>'reference', ''));
    IF v_transaction_date IS NULL OR v_transaction_date > v_session.statement_date
      OR v_amount IS NULL OR v_amount <= 0
      OR v_item_type NOT IN ('deposit', 'withdrawal')
      OR length(v_description) NOT BETWEEN 1 AND 500
      OR length(v_reference) > 120 THEN
      RAISE EXCEPTION 'Each statement line needs a valid date, description, positive amount, and deposit/withdrawal type.';
    END IF;
    v_net_statement_activity := v_net_statement_activity
      + CASE WHEN v_item_type = 'deposit' THEN v_amount ELSE -v_amount END;
  END LOOP;

  IF v_session.statement_opening_kes + v_net_statement_activity
    <> v_session.statement_closing_kes THEN
    RAISE EXCEPTION 'Statement lines do not reconcile to the supplied opening and closing balances.';
  END IF;

  FOR v_line IN SELECT value FROM jsonb_array_elements(p_lines)
  LOOP
    v_index := v_index + 1;
    v_transaction_date := (v_line->>'transaction_date')::DATE;
    v_amount := (v_line->>'amount_kes')::NUMERIC;
    v_item_type := lower(trim(v_line->>'item_type'));
    v_description := trim(v_line->>'description');
    v_reference := NULLIF(trim(coalesce(v_line->>'reference', '')), '');

    INSERT INTO public.bank_reconciliation_items (
      tenant_id, session_id, statement_line_key, description, transaction_date,
      reference, amount_kes, item_type
    ) VALUES (
      p_tenant_id, p_session_id,
      md5(jsonb_build_object(
        'date', v_transaction_date, 'description', v_description,
        'reference', v_reference, 'amount', v_amount,
        'type', v_item_type, 'line', v_index
      )::TEXT),
      v_description, v_transaction_date, v_reference, v_amount, v_item_type
    )
    ON CONFLICT (tenant_id, session_id, statement_line_key) DO NOTHING
    RETURNING id INTO v_item_id;

    IF NOT FOUND THEN
      SELECT item.id INTO v_item_id
      FROM public.bank_reconciliation_items item
      WHERE item.tenant_id = p_tenant_id
        AND item.session_id = p_session_id
        AND item.statement_line_key = md5(jsonb_build_object(
          'date', v_transaction_date, 'description', v_description,
          'reference', v_reference, 'amount', v_amount,
          'type', v_item_type, 'line', v_index
        )::TEXT);
    ELSE
      v_inserted_count := v_inserted_count + 1;
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.bank_reconciliation_items item
      WHERE item.tenant_id = p_tenant_id
        AND item.id = v_item_id
        AND item.matched_journal_line_id IS NOT NULL
    ) THEN
      CONTINUE;
    END IF;

    SELECT count(*), (array_agg(candidate.id ORDER BY candidate.id))[1]
    INTO v_candidate_count, v_candidate_line_id
    FROM (
      SELECT line.id
      FROM public.bank_accounts bank
      JOIN public.journal_lines line
        ON line.tenant_id = bank.tenant_id
        AND line.account_id = bank.gl_account_id
      JOIN public.journal_entries entry
        ON entry.tenant_id = line.tenant_id
        AND entry.id = line.journal_entry_id
        AND entry.is_posted
      WHERE bank.tenant_id = p_tenant_id
        AND bank.id = v_session.bank_account_id
        AND entry.entry_date = v_transaction_date
        AND (
          (v_item_type = 'deposit' AND line.debit_kes = v_amount AND line.credit_kes = 0)
          OR (v_item_type = 'withdrawal' AND line.credit_kes = v_amount AND line.debit_kes = 0)
        )
        AND NOT EXISTS (
          SELECT 1 FROM public.bank_reconciliation_items matched
          WHERE matched.tenant_id = p_tenant_id
            AND matched.matched_journal_line_id = line.id
            AND matched.id <> v_item_id
        )
    ) candidate;

    IF v_candidate_count = 1 THEN
      UPDATE public.bank_reconciliation_items
      SET matched_journal_line_id = v_candidate_line_id,
          matched_journal_id = (
            SELECT line.journal_entry_id FROM public.journal_lines line
            WHERE line.tenant_id = p_tenant_id AND line.id = v_candidate_line_id
          )
      WHERE tenant_id = p_tenant_id AND id = v_item_id
        AND matched_journal_line_id IS NULL;
      IF FOUND THEN v_auto_matched_count := v_auto_matched_count + 1; END IF;
    END IF;
  END LOOP;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.bank_statement.import', 'finance',
    'bank_reconciliation', p_session_id,
    jsonb_build_object(
      'lines_imported', v_inserted_count,
      'lines_auto_matched', v_auto_matched_count
    ), true
  );
  RETURN jsonb_build_object(
    'lines_imported', v_inserted_count,
    'lines_auto_matched', v_auto_matched_count
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_bank_reconciliation_details(
  p_tenant_id UUID,
  p_session_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.bank_reconciliation_sessions%ROWTYPE;
  v_gl_closing NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.bank_reconciliation_sessions session
  WHERE session.tenant_id = p_tenant_id AND session.id = p_session_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bank reconciliation not found.'; END IF;

  SELECT bank.current_balance_kes + COALESCE((
    SELECT sum(line.debit_kes - line.credit_kes)
    FROM public.journal_lines line
    JOIN public.journal_entries entry
      ON entry.tenant_id = line.tenant_id
      AND entry.id = line.journal_entry_id
      AND entry.is_posted
      AND entry.entry_date <= v_session.statement_date
    WHERE line.tenant_id = bank.tenant_id
      AND line.account_id = bank.gl_account_id
  ), 0)
  INTO v_gl_closing
  FROM public.bank_accounts bank
  WHERE bank.tenant_id = p_tenant_id
    AND bank.id = v_session.bank_account_id;

  RETURN jsonb_build_object(
    'session_id', v_session.id,
    'status', v_session.status,
    'statement_date', v_session.statement_date,
    'statement_opening_kes', v_session.statement_opening_kes,
    'statement_closing_kes', v_session.statement_closing_kes,
    'gl_closing_kes', v_gl_closing,
    'difference_kes', v_session.statement_closing_kes - v_gl_closing,
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', item.id, 'description', item.description,
        'transaction_date', item.transaction_date, 'reference', item.reference,
        'amount_kes', item.amount_kes, 'item_type', item.item_type,
        'matched_journal_line_id', item.matched_journal_line_id,
        'matched_journal_id', item.matched_journal_id,
        'candidates', COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'line_id', line.id, 'journal_id', entry.id,
            'entry_number', entry.entry_number, 'entry_date', entry.entry_date,
            'description', entry.description, 'memo', line.memo,
            'debit_kes', line.debit_kes, 'credit_kes', line.credit_kes
          ) ORDER BY entry.entry_number)
          FROM public.bank_accounts bank
          JOIN public.journal_lines line
            ON line.tenant_id = bank.tenant_id
            AND line.account_id = bank.gl_account_id
          JOIN public.journal_entries entry
            ON entry.tenant_id = line.tenant_id
            AND entry.id = line.journal_entry_id
            AND entry.is_posted
          WHERE bank.tenant_id = p_tenant_id
            AND bank.id = v_session.bank_account_id
            AND entry.entry_date = item.transaction_date
            AND (
              (item.item_type = 'deposit' AND line.debit_kes = item.amount_kes AND line.credit_kes = 0)
              OR (item.item_type = 'withdrawal' AND line.credit_kes = item.amount_kes AND line.debit_kes = 0)
            )
            AND NOT EXISTS (
              SELECT 1 FROM public.bank_reconciliation_items matched
              WHERE matched.tenant_id = p_tenant_id
                AND matched.matched_journal_line_id = line.id
                AND matched.id <> item.id
            )
        ), '[]'::JSONB)
      ) ORDER BY item.transaction_date, item.created_at)
      FROM public.bank_reconciliation_items item
      WHERE item.tenant_id = p_tenant_id AND item.session_id = p_session_id
    ), '[]'::JSONB)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.match_bank_reconciliation_item(
  p_tenant_id UUID,
  p_item_id UUID,
  p_journal_line_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.bank_reconciliation_items%ROWTYPE;
  v_session public.bank_reconciliation_sessions%ROWTYPE;
  v_journal_entry_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.bank_reconciliation_sessions session
  JOIN public.bank_reconciliation_items item
    ON item.tenant_id = session.tenant_id AND item.session_id = session.id
  WHERE session.tenant_id = p_tenant_id AND item.id = p_item_id
  FOR UPDATE OF session;
  IF NOT FOUND THEN RAISE EXCEPTION 'Statement line not found.'; END IF;
  IF v_session.status <> 'draft' THEN RAISE EXCEPTION 'Completed reconciliations cannot be changed.'; END IF;

  SELECT item.* INTO v_item
  FROM public.bank_reconciliation_items item
  WHERE item.tenant_id = p_tenant_id AND item.id = p_item_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Statement line not found.'; END IF;
  IF v_item.matched_journal_line_id IS NOT NULL THEN
    RAISE EXCEPTION 'Statement line is already matched. Unmatch it before selecting another entry.';
  END IF;

  SELECT entry.id INTO v_journal_entry_id
  FROM public.bank_accounts bank
  JOIN public.journal_lines line
    ON line.tenant_id = bank.tenant_id AND line.account_id = bank.gl_account_id
  JOIN public.journal_entries entry
    ON entry.tenant_id = line.tenant_id
    AND entry.id = line.journal_entry_id
    AND entry.is_posted
  WHERE bank.tenant_id = p_tenant_id
    AND bank.id = v_session.bank_account_id
    AND line.id = p_journal_line_id
    AND entry.entry_date = v_item.transaction_date
    AND (
      (v_item.item_type = 'deposit' AND line.debit_kes = v_item.amount_kes AND line.credit_kes = 0)
      OR (v_item.item_type = 'withdrawal' AND line.credit_kes = v_item.amount_kes AND line.debit_kes = 0)
    )
    AND NOT EXISTS (
      SELECT 1 FROM public.bank_reconciliation_items matched
      WHERE matched.tenant_id = p_tenant_id
        AND matched.matched_journal_line_id = line.id
    );
  IF v_journal_entry_id IS NULL THEN
    RAISE EXCEPTION 'Choose an unmatched posted bank-ledger line with the same date, direction, and amount.';
  END IF;

  UPDATE public.bank_reconciliation_items
  SET matched_journal_line_id = p_journal_line_id,
      matched_journal_id = v_journal_entry_id
  WHERE tenant_id = p_tenant_id AND id = p_item_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.bank_statement.match', 'finance',
    'bank_reconciliation_item', p_item_id,
    jsonb_build_object('journal_entry_id', v_journal_entry_id, 'journal_line_id', p_journal_line_id), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.unmatch_bank_reconciliation_item(
  p_tenant_id UUID,
  p_item_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item public.bank_reconciliation_items%ROWTYPE;
  v_session public.bank_reconciliation_sessions%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Enter a reason for changing the bank-statement match.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.bank_reconciliation_sessions session
  JOIN public.bank_reconciliation_items item
    ON item.tenant_id = session.tenant_id AND item.session_id = session.id
  WHERE session.tenant_id = p_tenant_id AND item.id = p_item_id
  FOR UPDATE OF session;
  IF NOT FOUND THEN RAISE EXCEPTION 'Matched statement line not found.'; END IF;
  IF v_session.status <> 'draft' THEN RAISE EXCEPTION 'Completed reconciliations cannot be changed.'; END IF;

  SELECT item.* INTO v_item
  FROM public.bank_reconciliation_items item
  WHERE item.tenant_id = p_tenant_id AND item.id = p_item_id
  FOR UPDATE;
  IF NOT FOUND OR v_item.matched_journal_line_id IS NULL THEN
    RAISE EXCEPTION 'Matched statement line not found.';
  END IF;

  UPDATE public.bank_reconciliation_items
  SET matched_journal_line_id = NULL, matched_journal_id = NULL
  WHERE tenant_id = p_tenant_id AND id = p_item_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.bank_statement.unmatch', 'finance',
    'bank_reconciliation_item', p_item_id,
    jsonb_build_object('reason', trim(p_reason), 'journal_line_id', v_item.matched_journal_line_id), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_bank_reconciliation(
  p_tenant_id UUID,
  p_session_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.bank_reconciliation_sessions%ROWTYPE;
  v_unmatched_count INTEGER;
  v_gl_closing NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.bank_reconciliation_sessions session
  WHERE session.tenant_id = p_tenant_id AND session.id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Bank reconciliation not found.'; END IF;
  IF v_session.status = 'completed' THEN RAISE EXCEPTION 'Bank reconciliation is already completed.'; END IF;

  SELECT bank.current_balance_kes + COALESCE((
    SELECT sum(line.debit_kes - line.credit_kes)
    FROM public.journal_lines line
    JOIN public.journal_entries entry
      ON entry.tenant_id = line.tenant_id
      AND entry.id = line.journal_entry_id
      AND entry.is_posted
      AND entry.entry_date <= v_session.statement_date
    WHERE line.tenant_id = bank.tenant_id
      AND line.account_id = bank.gl_account_id
  ), 0)
  INTO v_gl_closing
  FROM public.bank_accounts bank
  WHERE bank.tenant_id = p_tenant_id
    AND bank.id = v_session.bank_account_id;
  IF v_gl_closing IS NULL THEN RAISE EXCEPTION 'Bank account ledger was not found.'; END IF;

  UPDATE public.bank_reconciliation_sessions
  SET gl_closing_kes = v_gl_closing,
      difference_kes = statement_closing_kes - v_gl_closing
  WHERE tenant_id = p_tenant_id AND id = p_session_id;
  v_session.difference_kes := v_session.statement_closing_kes - v_gl_closing;

  SELECT count(*) INTO v_unmatched_count
  FROM public.bank_reconciliation_items item
  WHERE item.tenant_id = p_tenant_id
    AND item.session_id = p_session_id
    AND item.matched_journal_line_id IS NULL;
  IF v_unmatched_count > 0 THEN
    RAISE EXCEPTION 'Match all % imported statement lines before completing reconciliation.', v_unmatched_count;
  END IF;
  IF v_session.difference_kes <> 0 THEN
    RAISE EXCEPTION 'Only a reconciliation with zero statement-to-ledger difference can be completed.';
  END IF;

  UPDATE public.bank_reconciliation_sessions
  SET status = 'completed',
      reconciled_by = auth.uid(),
      reconciled_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_session_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id
  ) VALUES (
    p_tenant_id, auth.uid(), 'accounting.bank_reconciliation.complete', 'finance',
    'bank_reconciliation', p_session_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.import_bank_statement_lines(UUID, UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_bank_reconciliation_details(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.match_bank_reconciliation_item(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.unmatch_bank_reconciliation_item(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_bank_reconciliation(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.import_bank_statement_lines(UUID, UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_bank_reconciliation_details(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.match_bank_reconciliation_item(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.unmatch_bank_reconciliation_item(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_bank_reconciliation(UUID, UUID) TO authenticated;
