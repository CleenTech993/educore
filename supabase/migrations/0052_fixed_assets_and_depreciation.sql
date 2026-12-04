CREATE TABLE public.fixed_assets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  asset_tag VARCHAR(80) NOT NULL,
  asset_name VARCHAR(180) NOT NULL,
  category VARCHAR(100),
  description TEXT,
  source_bill_id UUID NOT NULL,
  source_journal_entry_id UUID NOT NULL,
  asset_account_id UUID NOT NULL,
  accumulated_depreciation_account_id UUID NOT NULL,
  depreciation_expense_account_id UUID NOT NULL,
  acquisition_cost_kes NUMERIC(14, 2) NOT NULL CHECK (acquisition_cost_kes > 0),
  salvage_value_kes NUMERIC(14, 2) NOT NULL DEFAULT 0
    CHECK (salvage_value_kes >= 0 AND salvage_value_kes < acquisition_cost_kes),
  useful_life_months INTEGER NOT NULL CHECK (useful_life_months BETWEEN 1 AND 1200),
  depreciation_method VARCHAR(20) NOT NULL DEFAULT 'straight_line'
    CHECK (depreciation_method IN ('straight_line')),
  placed_in_service_date DATE NOT NULL,
  accumulated_depreciation_kes NUMERIC(14, 2) NOT NULL DEFAULT 0
    CHECK (accumulated_depreciation_kes >= 0 AND accumulated_depreciation_kes <= acquisition_cost_kes - salvage_value_kes),
  status VARCHAR(20) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'fully_depreciated', 'retired')),
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, asset_tag),
  FOREIGN KEY (tenant_id, source_bill_id)
    REFERENCES public.accounts_payable_bills(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, source_journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, asset_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, accumulated_depreciation_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, depreciation_expense_account_id)
    REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.fixed_asset_depreciations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  asset_id UUID NOT NULL,
  period_id UUID NOT NULL,
  depreciation_amount_kes NUMERIC(14, 2) NOT NULL CHECK (depreciation_amount_kes > 0),
  journal_entry_id UUID NOT NULL,
  posted_by UUID REFERENCES public.user_profiles(id),
  posted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, asset_id, period_id),
  FOREIGN KEY (tenant_id, asset_id)
    REFERENCES public.fixed_assets(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, period_id)
    REFERENCES public.accounting_periods(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, journal_entry_id)
    REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX fixed_assets_tenant_status_idx
  ON public.fixed_assets (tenant_id, status, asset_tag);
CREATE INDEX fixed_asset_depreciations_period_idx
  ON public.fixed_asset_depreciations (tenant_id, period_id, asset_id);

ALTER TABLE public.fixed_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_asset_depreciations ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.create_fixed_asset_from_ap_bill(
  p_tenant_id UUID,
  p_bill_id UUID,
  p_asset_tag TEXT,
  p_asset_name TEXT,
  p_category TEXT,
  p_description TEXT,
  p_acquisition_cost_kes NUMERIC,
  p_salvage_value_kes NUMERIC,
  p_useful_life_months INTEGER,
  p_accumulated_depreciation_account_id UUID,
  p_depreciation_expense_account_id UUID,
  p_placed_in_service_date DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bill public.accounts_payable_bills%ROWTYPE;
  v_asset_id UUID;
  v_registered_cost NUMERIC(14, 2);
  v_posted_asset_debits NUMERIC(14, 2);
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;
  IF p_asset_tag IS NULL OR length(trim(p_asset_tag)) NOT BETWEEN 1 AND 80
    OR p_asset_name IS NULL OR length(trim(p_asset_name)) NOT BETWEEN 2 AND 180
    OR length(trim(coalesce(p_category, ''))) > 100
    OR length(trim(coalesce(p_description, ''))) > 1000
    OR p_acquisition_cost_kes IS NULL OR p_acquisition_cost_kes <= 0
    OR p_salvage_value_kes IS NULL OR p_salvage_value_kes < 0
    OR p_salvage_value_kes >= p_acquisition_cost_kes
    OR p_useful_life_months IS NULL OR p_useful_life_months NOT BETWEEN 1 AND 1200
    OR p_placed_in_service_date IS NULL THEN
    RAISE EXCEPTION 'Enter valid asset details, value, salvage value, useful life, and service date.';
  END IF;
  IF round((p_acquisition_cost_kes - p_salvage_value_kes) / p_useful_life_months, 2) <= 0 THEN
    RAISE EXCEPTION 'The depreciable value must produce at least KES 0.01 per useful-life month.';
  END IF;

  SELECT bill.* INTO v_bill
  FROM public.accounts_payable_bills bill
  WHERE bill.tenant_id = p_tenant_id AND bill.id = p_bill_id
  FOR UPDATE;
  IF NOT FOUND
    OR v_bill.status NOT IN ('approved', 'partial', 'paid')
    OR v_bill.approval_journal_entry_id IS NULL THEN
    RAISE EXCEPTION 'Select an approved supplier bill with a posted journal entry.';
  END IF;
  IF p_placed_in_service_date < v_bill.invoice_date THEN
    RAISE EXCEPTION 'The service date cannot precede the supplier invoice date.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = v_bill.expense_account_id
      AND account.account_type = 'asset'
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'The approved supplier bill must have been posted to an active asset account.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_accumulated_depreciation_account_id
      AND account.account_type = 'asset'
      AND account.is_active
      AND account.id <> v_bill.expense_account_id
  ) OR NOT EXISTS (
    SELECT 1 FROM public.chart_of_accounts account
    WHERE account.tenant_id = p_tenant_id
      AND account.id = p_depreciation_expense_account_id
      AND account.account_type = 'expense'
      AND account.is_active
  ) THEN
    RAISE EXCEPTION 'Choose active asset and expense accounts for depreciation.';
  END IF;

  SELECT COALESCE(sum(asset.acquisition_cost_kes), 0)
  INTO v_registered_cost
  FROM public.fixed_assets asset
  WHERE asset.tenant_id = p_tenant_id AND asset.source_bill_id = p_bill_id;
  IF v_registered_cost + p_acquisition_cost_kes > v_bill.amount_kes THEN
    RAISE EXCEPTION 'Registered asset costs cannot exceed the supplier bill amount of KES %.', v_bill.amount_kes;
  END IF;

  SELECT COALESCE(sum(line.debit_kes), 0)
  INTO v_posted_asset_debits
  FROM public.journal_lines line
  WHERE line.tenant_id = p_tenant_id
    AND line.journal_entry_id = v_bill.approval_journal_entry_id
    AND line.account_id = v_bill.expense_account_id;
  IF v_posted_asset_debits < v_registered_cost + p_acquisition_cost_kes THEN
    RAISE EXCEPTION 'The approved journal does not contain enough asset-account value for this registration.';
  END IF;

  INSERT INTO public.fixed_assets (
    tenant_id, asset_tag, asset_name, category, description,
    source_bill_id, source_journal_entry_id, asset_account_id,
    accumulated_depreciation_account_id, depreciation_expense_account_id,
    acquisition_cost_kes, salvage_value_kes, useful_life_months,
    placed_in_service_date, created_by
  ) VALUES (
    p_tenant_id, trim(p_asset_tag), trim(p_asset_name),
    NULLIF(trim(coalesce(p_category, '')), ''),
    NULLIF(trim(coalesce(p_description, '')), ''),
    p_bill_id, v_bill.approval_journal_entry_id, v_bill.expense_account_id,
    p_accumulated_depreciation_account_id, p_depreciation_expense_account_id,
    p_acquisition_cost_kes, p_salvage_value_kes, p_useful_life_months,
    p_placed_in_service_date, auth.uid()
  )
  RETURNING id INTO v_asset_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.fixed_asset.register', 'finance',
    'fixed_asset', v_asset_id,
    jsonb_build_object(
      'asset_tag', trim(p_asset_tag), 'source_bill_id', p_bill_id,
      'acquisition_cost_kes', p_acquisition_cost_kes,
      'useful_life_months', p_useful_life_months
    ), true
  );
  RETURN v_asset_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.post_fixed_asset_depreciation(
  p_tenant_id UUID,
  p_asset_id UUID,
  p_period_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_asset public.fixed_assets%ROWTYPE;
  v_period public.accounting_periods%ROWTYPE;
  v_existing_total NUMERIC(14, 2);
  v_existing_count INTEGER;
  v_remaining NUMERIC(14, 2);
  v_monthly_amount NUMERIC(14, 2);
  v_depreciation_amount NUMERIC(14, 2);
  v_journal JSONB;
  v_depreciation_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.accounting.manage') THEN
    RAISE EXCEPTION 'Active finance.accounting.manage access is required.';
  END IF;

  SELECT asset.* INTO v_asset
  FROM public.fixed_assets asset
  WHERE asset.tenant_id = p_tenant_id AND asset.id = p_asset_id
  FOR UPDATE;
  IF NOT FOUND OR v_asset.status <> 'active' THEN
    RAISE EXCEPTION 'Only active fixed assets can be depreciated.';
  END IF;

  SELECT period.* INTO v_period
  FROM public.accounting_periods period
  WHERE period.tenant_id = p_tenant_id AND period.id = p_period_id;
  IF NOT FOUND OR v_period.status <> 'open'
    OR v_period.ends_on < v_asset.placed_in_service_date THEN
    RAISE EXCEPTION 'Choose an open accounting period on or after the asset service date.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.accounting_periods prior_period
    WHERE prior_period.tenant_id = p_tenant_id
      AND prior_period.starts_on < v_period.starts_on
      AND prior_period.ends_on >= v_asset.placed_in_service_date
      AND NOT EXISTS (
        SELECT 1 FROM public.fixed_asset_depreciations depreciation
        WHERE depreciation.tenant_id = p_tenant_id
          AND depreciation.asset_id = p_asset_id
          AND depreciation.period_id = prior_period.id
      )
  ) THEN
    RAISE EXCEPTION 'Post depreciation in chronological order; an earlier eligible period is missing.';
  END IF;

  SELECT COALESCE(sum(depreciation.depreciation_amount_kes), 0), count(*)
  INTO v_existing_total, v_existing_count
  FROM public.fixed_asset_depreciations depreciation
  WHERE depreciation.tenant_id = p_tenant_id
    AND depreciation.asset_id = p_asset_id;
  IF v_existing_total <> v_asset.accumulated_depreciation_kes THEN
    RAISE EXCEPTION 'Asset depreciation history does not match the register total.';
  END IF;

  v_remaining := v_asset.acquisition_cost_kes - v_asset.salvage_value_kes - v_existing_total;
  IF v_remaining <= 0 THEN
    RAISE EXCEPTION 'The asset has reached its salvage value and has no further depreciation.';
  END IF;
  v_monthly_amount := round(
    (v_asset.acquisition_cost_kes - v_asset.salvage_value_kes) / v_asset.useful_life_months,
    2
  );
  v_depreciation_amount := CASE
    WHEN v_existing_count + 1 >= v_asset.useful_life_months THEN v_remaining
    ELSE LEAST(v_monthly_amount, v_remaining)
  END;

  v_journal := public.post_journal_voucher(
    p_tenant_id,
    p_period_id,
    v_period.ends_on,
    'Fixed asset depreciation: ' || v_asset.asset_tag,
    jsonb_build_array(
      jsonb_build_object(
        'account_id', v_asset.depreciation_expense_account_id,
        'debit_kes', v_depreciation_amount,
        'credit_kes', 0,
        'memo', 'Depreciation for ' || v_asset.asset_name
      ),
      jsonb_build_object(
        'account_id', v_asset.accumulated_depreciation_account_id,
        'debit_kes', 0,
        'credit_kes', v_depreciation_amount,
        'memo', 'Accumulated depreciation for ' || v_asset.asset_tag
      )
    )
  );

  INSERT INTO public.fixed_asset_depreciations (
    tenant_id, asset_id, period_id, depreciation_amount_kes,
    journal_entry_id, posted_by
  ) VALUES (
    p_tenant_id, p_asset_id, p_period_id, v_depreciation_amount,
    (v_journal->>'id')::UUID, auth.uid()
  )
  RETURNING id INTO v_depreciation_id;

  UPDATE public.fixed_assets
  SET accumulated_depreciation_kes = accumulated_depreciation_kes + v_depreciation_amount,
      status = CASE
        WHEN accumulated_depreciation_kes + v_depreciation_amount
          = acquisition_cost_kes - salvage_value_kes THEN 'fully_depreciated'
        ELSE 'active'
      END
  WHERE tenant_id = p_tenant_id AND id = p_asset_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'finance.fixed_asset.depreciation.post', 'finance',
    'fixed_asset_depreciation', v_depreciation_id,
    jsonb_build_object(
      'asset_id', p_asset_id, 'period_id', p_period_id,
      'amount_kes', v_depreciation_amount, 'journal_entry_id', v_journal->>'id'
    ), true
  );
  RETURN jsonb_build_object(
    'depreciation_id', v_depreciation_id,
    'journal_entry_id', v_journal->>'id',
    'amount_kes', v_depreciation_amount
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_fixed_asset_workspace(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
    OR NOT app_security.is_module_enabled(p_tenant_id, 'finance')
    OR NOT app_security.has_permission(p_tenant_id, 'finance.read') THEN
    RAISE EXCEPTION 'Active finance.read access is required.';
  END IF;

  RETURN jsonb_build_object(
    'assets', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', asset.id, 'asset_tag', asset.asset_tag, 'asset_name', asset.asset_name,
        'category', asset.category, 'description', asset.description,
        'source_bill_id', asset.source_bill_id, 'source_journal_entry_id', asset.source_journal_entry_id,
        'acquisition_cost_kes', asset.acquisition_cost_kes,
        'salvage_value_kes', asset.salvage_value_kes,
        'useful_life_months', asset.useful_life_months,
        'placed_in_service_date', asset.placed_in_service_date,
        'accumulated_depreciation_kes', asset.accumulated_depreciation_kes,
        'book_value_kes', asset.acquisition_cost_kes - asset.accumulated_depreciation_kes,
        'status', asset.status
      ) ORDER BY asset.asset_tag)
      FROM public.fixed_assets asset
      WHERE asset.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'depreciations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', depreciation.id, 'asset_id', depreciation.asset_id,
        'asset_tag', asset.asset_tag, 'asset_name', asset.asset_name,
        'period_id', depreciation.period_id, 'period_name', period.period_name,
        'amount_kes', depreciation.depreciation_amount_kes,
        'journal_entry_id', depreciation.journal_entry_id,
        'posted_at', depreciation.posted_at
      ) ORDER BY period.starts_on DESC, asset.asset_tag)
      FROM public.fixed_asset_depreciations depreciation
      JOIN public.fixed_assets asset
        ON asset.tenant_id = depreciation.tenant_id AND asset.id = depreciation.asset_id
      JOIN public.accounting_periods period
        ON period.tenant_id = depreciation.tenant_id AND period.id = depreciation.period_id
      WHERE depreciation.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_fixed_asset_from_ap_bill(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, UUID, UUID, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.post_fixed_asset_depreciation(UUID, UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_fixed_asset_workspace(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_fixed_asset_from_ap_bill(UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, NUMERIC, INTEGER, UUID, UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.post_fixed_asset_depreciation(UUID, UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_fixed_asset_workspace(UUID) TO authenticated;
