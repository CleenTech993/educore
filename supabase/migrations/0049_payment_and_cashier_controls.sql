CREATE TABLE public.cash_collection_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  cashier_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ,
  opening_float_kes NUMERIC(12, 2) NOT NULL CHECK (opening_float_kes >= 0),
  declared_cash_kes NUMERIC(12, 2),
  system_cash_kes NUMERIC(12, 2),
  variance_kes NUMERIC(12, 2),
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'submitted', 'closed', 'cancelled')),
  bank_submission_reference VARCHAR(80),
  bank_submission_at TIMESTAMPTZ,
  notes TEXT,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, cashier_user_id, opened_at)
);

CREATE TABLE public.official_receipts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  session_id UUID,
  student_id UUID,
  student_payment_id UUID,
  receipt_number VARCHAR(50) NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  channel VARCHAR(24) NOT NULL CHECK (channel IN (
    'cash_office', 'bank_deposit', 'mpesa_daraja', 'mpesa_c2b', 'helb', 'bursary', 'sponsor', 'other'
  )),
  external_reference VARCHAR(120),
  status VARCHAR(12) NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'cancelled', 'reversed')),
  issued_by UUID REFERENCES public.user_profiles(id),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancellation_reason TEXT,
  cancelled_by UUID REFERENCES public.user_profiles(id),
  cancelled_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, receipt_number),
  FOREIGN KEY (tenant_id, session_id)
    REFERENCES public.cash_collection_sessions(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id)
    REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_payment_id)
    REFERENCES public.student_payments(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.payment_exception_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  transaction_id UUID,
  provider VARCHAR(40) NOT NULL,
  exception_type VARCHAR(40) NOT NULL,
  external_reference VARCHAR(120),
  amount_kes NUMERIC(12, 2),
  payer_phone VARCHAR(40),
  payload_hash VARCHAR(128),
  raw_payload_json JSONB,
  status VARCHAR(12) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'ignored')),
  resolution_notes TEXT,
  resolved_by UUID REFERENCES public.user_profiles(id),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, transaction_id)
    REFERENCES public.payment_transactions(tenant_id, id) ON DELETE SET NULL
);

ALTER TABLE public.cash_collection_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.official_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_exception_logs ENABLE ROW LEVEL SECURITY;

CREATE POLICY cash_sessions_read
  ON public.cash_collection_sessions FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND (
      app_security.has_permission(tenant_id, 'finance.mpesa.reconcile')
      OR app_security.has_permission(tenant_id, 'finance.invoices.manage')
      OR cashier_user_id = auth.uid()
    )
  );

CREATE POLICY official_receipts_read
  ON public.official_receipts FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND (
      app_security.has_permission(tenant_id, 'finance.read')
      OR app_security.is_student_self(tenant_id, student_id)
    )
  );

CREATE POLICY payment_exceptions_read
  ON public.payment_exception_logs FOR SELECT
  USING (
    app_security.is_module_enabled(tenant_id, 'finance')
    AND app_security.has_permission(tenant_id, 'finance.mpesa.reconcile')
  );

CREATE OR REPLACE FUNCTION public.open_cash_collection_session(
  p_tenant_id UUID,
  p_opening_float_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_opening_float_kes IS NULL OR p_opening_float_kes < 0 THEN
    RAISE EXCEPTION 'Opening float must be non-negative.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.cash_collection_sessions session
    WHERE session.tenant_id = p_tenant_id
      AND session.cashier_user_id = auth.uid()
      AND session.status = 'open'
  ) THEN
    RAISE EXCEPTION 'You already have an open cash collection session.';
  END IF;

  INSERT INTO public.cash_collection_sessions (
    tenant_id, cashier_user_id, opening_float_kes, status
  ) VALUES (
    p_tenant_id, auth.uid(), p_opening_float_kes, 'open'
  ) RETURNING id INTO v_session_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'cashier.session.open', 'finance',
    'cash_collection_session', v_session_id,
    jsonb_build_object('opening_float_kes', p_opening_float_kes)
  );
  RETURN v_session_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.issue_cash_receipt(
  p_tenant_id UUID,
  p_session_id UUID,
  p_student_id UUID,
  p_amount_kes NUMERIC,
  p_external_reference TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.cash_collection_sessions%ROWTYPE;
  v_payment_id UUID;
  v_receipt_id UUID;
  v_receipt_number VARCHAR(50);
  v_settlement JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_amount_kes IS NULL OR p_amount_kes <= 0 THEN
    RAISE EXCEPTION 'Receipt amount must be positive.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.cash_collection_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND session.id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash collection session not found.'; END IF;
  IF v_session.status <> 'open' THEN RAISE EXCEPTION 'Cash collection session is not open.'; END IF;
  IF v_session.cashier_user_id <> auth.uid() THEN RAISE EXCEPTION 'The receipt must be issued by the session cashier.'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.students student
    WHERE student.tenant_id = p_tenant_id AND student.id = p_student_id
  ) THEN RAISE EXCEPTION 'Student not found.'; END IF;

  v_settlement := public.settle_verified_student_payment(
    p_tenant_id,
    p_student_id,
    'cash_office',
    'cash_office',
    COALESCE(NULLIF(trim(COALESCE(p_external_reference, '')), ''),
      'CASH-' || upper(substr(replace(gen_random_uuid()::TEXT, '-', ''), 1, 10))),
    'CASH-OFFICE-' || gen_random_uuid()::TEXT,
    p_amount_kes,
    NULL,
    NULL
  );
  v_payment_id := (v_settlement->>'payment_id')::UUID;
  v_receipt_number := v_settlement->>'receipt_number';

  INSERT INTO public.official_receipts (
    tenant_id, session_id, student_id, student_payment_id, receipt_number,
    amount_kes, channel, external_reference, issued_by
  ) VALUES (
    p_tenant_id, p_session_id, p_student_id, v_payment_id, v_receipt_number,
    p_amount_kes, 'cash_office', NULLIF(trim(COALESCE(p_external_reference, '')), ''), auth.uid()
  ) RETURNING id INTO v_receipt_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'cashier.receipt.issue', 'finance',
    'official_receipt', v_receipt_id,
    jsonb_build_object(
      'receipt_number', v_receipt_number,
      'student_id', p_student_id,
      'amount_kes', p_amount_kes
    )
  );

  RETURN jsonb_build_object(
    'receipt_id', v_receipt_id,
    'receipt_number', v_receipt_number,
    'payment_id', v_payment_id,
    'amount_kes', p_amount_kes
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_cash_up(
  p_tenant_id UUID,
  p_session_id UUID,
  p_declared_cash_kes NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.cash_collection_sessions%ROWTYPE;
  v_receipts NUMERIC(12, 2);
  v_variance NUMERIC(12, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.invoices.manage') THEN
    RAISE EXCEPTION 'Active finance.invoices.manage access is required.';
  END IF;
  IF p_declared_cash_kes IS NULL OR p_declared_cash_kes < 0 THEN
    RAISE EXCEPTION 'Declared cash must be non-negative.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.cash_collection_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND session.id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash collection session not found.'; END IF;
  IF v_session.status <> 'open' THEN RAISE EXCEPTION 'Cash collection session is not open.'; END IF;
  IF v_session.cashier_user_id <> auth.uid() THEN RAISE EXCEPTION 'Only the session cashier can submit cash-up.'; END IF;

  SELECT COALESCE(sum(receipt.amount_kes), 0)
  INTO v_receipts
  FROM public.official_receipts receipt
  WHERE receipt.tenant_id = p_tenant_id
    AND receipt.session_id = p_session_id
    AND receipt.status = 'issued';

  v_receipts := v_receipts + v_session.opening_float_kes;
  v_variance := p_declared_cash_kes - v_receipts;

  UPDATE public.cash_collection_sessions
  SET declared_cash_kes = p_declared_cash_kes,
      system_cash_kes = v_receipts,
      variance_kes = v_variance,
      status = 'submitted',
      closed_at = now(),
      notes = NULLIF(trim(COALESCE(p_notes, '')), '')
  WHERE tenant_id = p_tenant_id AND id = p_session_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'cashier.cash_up.submit', 'finance',
    'cash_collection_session', p_session_id,
    jsonb_build_object(
      'declared_cash_kes', p_declared_cash_kes,
      'system_cash_kes', v_receipts,
      'variance_kes', v_variance
    ), true
  );

  RETURN jsonb_build_object(
    'system_cash_kes', v_receipts,
    'declared_cash_kes', p_declared_cash_kes,
    'variance_kes', v_variance
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_cash_submission(
  p_tenant_id UUID,
  p_session_id UUID,
  p_bank_reference TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_session public.cash_collection_sessions%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_bank_reference IS NULL OR length(trim(p_bank_reference)) NOT BETWEEN 3 AND 80 THEN
    RAISE EXCEPTION 'Enter a valid bank submission reference.';
  END IF;

  SELECT session.* INTO v_session
  FROM public.cash_collection_sessions session
  WHERE session.tenant_id = p_tenant_id
    AND session.id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cash collection session not found.'; END IF;
  IF v_session.status <> 'submitted' THEN RAISE EXCEPTION 'Only submitted cash sessions can be banked.'; END IF;

  UPDATE public.cash_collection_sessions
  SET status = 'closed',
      bank_submission_reference = trim(p_bank_reference),
      bank_submission_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_session_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'cashier.cash_submission.approve', 'finance',
    'cash_collection_session', p_session_id,
    jsonb_build_object('bank_reference', trim(p_bank_reference))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_official_receipt(
  p_tenant_id UUID,
  p_receipt_id UUID,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_receipt public.official_receipts%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage approval access is required.';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a receipt cancellation reason.';
  END IF;

  SELECT receipt.* INTO v_receipt
  FROM public.official_receipts receipt
  WHERE receipt.tenant_id = p_tenant_id
    AND receipt.id = p_receipt_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Official receipt not found.'; END IF;
  IF v_receipt.status <> 'issued' THEN RAISE EXCEPTION 'Receipt is already cancelled or reversed.'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.cash_collection_sessions session
    WHERE session.tenant_id = p_tenant_id
      AND session.id = v_receipt.session_id
      AND session.status = 'closed'
  ) THEN RAISE EXCEPTION 'Cannot cancel a receipt after the cash submission is closed.'; END IF;

  UPDATE public.official_receipts
  SET status = 'cancelled',
      cancellation_reason = trim(p_reason),
      cancelled_by = auth.uid(),
      cancelled_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_receipt_id;

  UPDATE public.student_payments
  SET is_reversed = true,
      reversal_reason = 'Official receipt cancelled: ' || trim(p_reason)
  WHERE tenant_id = p_tenant_id
    AND id = v_receipt.student_payment_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'cashier.receipt.cancel', 'finance',
    'official_receipt', p_receipt_id,
    jsonb_build_object('reason', trim(p_reason)), true
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_payment_exception(
  p_tenant_id UUID,
  p_exception_id UUID,
  p_status TEXT,
  p_resolution_notes TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.mpesa.reconcile') THEN
    RAISE EXCEPTION 'Active finance.mpesa.reconcile access is required.';
  END IF;
  IF p_status NOT IN ('resolved', 'ignored')
    OR p_resolution_notes IS NULL OR length(trim(p_resolution_notes)) NOT BETWEEN 3 AND 500 THEN
    RAISE EXCEPTION 'Enter a valid exception status and resolution notes.';
  END IF;

  UPDATE public.payment_exception_logs
  SET status = p_status,
      resolution_notes = trim(p_resolution_notes),
      resolved_by = auth.uid(),
      resolved_at = now()
  WHERE tenant_id = p_tenant_id
    AND id = p_exception_id
    AND status = 'open';
  IF NOT FOUND THEN RAISE EXCEPTION 'Open payment exception not found.'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.open_cash_collection_session(UUID, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_cash_receipt(UUID, UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_cash_up(UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.approve_cash_submission(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_official_receipt(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.resolve_payment_exception(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.open_cash_collection_session(UUID, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_cash_receipt(UUID, UUID, UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_cash_up(UUID, UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_cash_submission(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_official_receipt(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_payment_exception(UUID, UUID, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_cashier_workspace(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT (
      app_security.has_permission(p_tenant_id, 'finance.invoices.manage')
      OR app_security.has_permission(p_tenant_id, 'finance.mpesa.reconcile')
    ) THEN
    RAISE EXCEPTION 'Cashier or reconciliation access is required.';
  END IF;

  RETURN jsonb_build_object(
    'sessions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', session.id,
        'cashier_user_id', session.cashier_user_id,
        'status', session.status,
        'opening_float_kes', session.opening_float_kes,
        'declared_cash_kes', session.declared_cash_kes,
        'system_cash_kes', session.system_cash_kes,
        'variance_kes', session.variance_kes,
        'opened_at', session.opened_at,
        'closed_at', session.closed_at,
        'bank_submission_reference', session.bank_submission_reference
      ) ORDER BY session.opened_at DESC)
      FROM public.cash_collection_sessions session
      WHERE session.tenant_id = p_tenant_id
        AND (
          app_security.has_permission(p_tenant_id, 'finance.accounting.manage')
          OR session.cashier_user_id = auth.uid()
        )
    ), '[]'::JSONB),
    'receipts', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', receipt.id,
        'session_id', receipt.session_id,
        'student_id', receipt.student_id,
        'receipt_number', receipt.receipt_number,
        'amount_kes', receipt.amount_kes,
        'channel', receipt.channel,
        'external_reference', receipt.external_reference,
        'status', receipt.status,
        'issued_at', receipt.issued_at,
        'cancellation_reason', receipt.cancellation_reason
      ) ORDER BY receipt.issued_at DESC)
      FROM public.official_receipts receipt
      WHERE receipt.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'exceptions', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', exception.id,
        'provider', exception.provider,
        'exception_type', exception.exception_type,
        'external_reference', exception.external_reference,
        'amount_kes', exception.amount_kes,
        'payer_phone', exception.payer_phone,
        'status', exception.status,
        'resolution_notes', exception.resolution_notes,
        'created_at', exception.created_at
      ) ORDER BY exception.created_at DESC)
      FROM public.payment_exception_logs exception
      WHERE exception.tenant_id = p_tenant_id
        AND app_security.has_permission(p_tenant_id, 'finance.mpesa.reconcile')
    ), '[]'::JSONB)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_cashier_workspace(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cashier_workspace(UUID) TO authenticated;
