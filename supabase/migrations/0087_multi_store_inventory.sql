CREATE TABLE IF NOT EXISTS public.inventory_stores (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  store_code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  store_type VARCHAR(24) NOT NULL DEFAULT 'main'
    CHECK (store_type IN ('main', 'departmental', 'kitchen', 'workshop', 'ict', 'maintenance', 'medical', 'other')),
  location VARCHAR(200) NOT NULL DEFAULT '',
  is_primary BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, store_code),
  CHECK (length(btrim(store_code)) BETWEEN 2 AND 32),
  CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  CHECK (length(btrim(location)) <= 200)
);

CREATE UNIQUE INDEX IF NOT EXISTS inventory_stores_one_primary_per_tenant
  ON public.inventory_stores(tenant_id)
  WHERE is_primary;

CREATE TABLE IF NOT EXISTS public.inventory_store_balances (
  tenant_id UUID NOT NULL,
  store_id UUID NOT NULL,
  inventory_item_id UUID NOT NULL,
  quantity_on_hand NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  reorder_level NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, store_id, inventory_item_id),
  FOREIGN KEY (tenant_id, store_id)
    REFERENCES public.inventory_stores(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inventory_item_id)
    REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS public.inventory_stock_batches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  store_id UUID NOT NULL,
  inventory_item_id UUID NOT NULL,
  batch_number VARCHAR(80) NOT NULL,
  expiry_date DATE,
  unit_cost_kes NUMERIC(12, 2) CHECK (unit_cost_kes IS NULL OR unit_cost_kes >= 0),
  quantity_on_hand NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, store_id, inventory_item_id, batch_number),
  FOREIGN KEY (tenant_id, store_id)
    REFERENCES public.inventory_stores(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inventory_item_id)
    REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(btrim(batch_number)) BETWEEN 1 AND 80)
);

ALTER TABLE public.inventory_items
  ADD COLUMN IF NOT EXISTS requires_batch BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requires_expiry_date BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.inventory_stock_movements
  ADD COLUMN IF NOT EXISTS store_id UUID,
  ADD COLUMN IF NOT EXISTS batch_id UUID,
  ADD COLUMN IF NOT EXISTS transfer_reference VARCHAR(80),
  ADD COLUMN IF NOT EXISTS store_quantity_before NUMERIC(12, 2),
  ADD COLUMN IF NOT EXISTS store_quantity_after NUMERIC(12, 2);

INSERT INTO public.inventory_stores (
  tenant_id, store_code, name, store_type, is_primary
)
SELECT institution.id, 'MAIN', 'Main Store', 'main', true
FROM public.institutions institution
WHERE NOT EXISTS (
  SELECT 1 FROM public.inventory_stores store
  WHERE store.tenant_id = institution.id AND store.is_primary
)
ON CONFLICT (tenant_id, store_code)
DO UPDATE SET is_primary = true, is_active = true;

UPDATE public.inventory_stock_movements movement
SET store_id = store.id
FROM public.inventory_stores store
WHERE movement.tenant_id = store.tenant_id
  AND store.is_primary
  AND movement.store_id IS NULL;

INSERT INTO public.inventory_store_balances (
  tenant_id, store_id, inventory_item_id, quantity_on_hand, reorder_level
)
SELECT item.tenant_id, store.id, item.id, item.quantity_on_hand, item.reorder_level
FROM public.inventory_items item
JOIN public.inventory_stores store
  ON store.tenant_id = item.tenant_id AND store.is_primary
ON CONFLICT (tenant_id, store_id, inventory_item_id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.inventory_stock_movements'::regclass
      AND conname = 'inventory_stock_movement_store_fk'
  ) THEN
    ALTER TABLE public.inventory_stock_movements
      ADD CONSTRAINT inventory_stock_movement_store_fk
      FOREIGN KEY (tenant_id, store_id)
      REFERENCES public.inventory_stores(tenant_id, id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.inventory_stock_movements'::regclass
      AND conname = 'inventory_stock_movement_batch_fk'
  ) THEN
    ALTER TABLE public.inventory_stock_movements
      ADD CONSTRAINT inventory_stock_movement_batch_fk
      FOREIGN KEY (tenant_id, batch_id)
      REFERENCES public.inventory_stock_batches(tenant_id, id) ON DELETE RESTRICT;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS inventory_store_balances_reorder
  ON public.inventory_store_balances(tenant_id, store_id, inventory_item_id)
  WHERE quantity_on_hand <= reorder_level;
CREATE INDEX IF NOT EXISTS inventory_batches_expiry
  ON public.inventory_stock_batches(tenant_id, store_id, expiry_date)
  WHERE expiry_date IS NOT NULL AND quantity_on_hand > 0;
CREATE INDEX IF NOT EXISTS inventory_movements_store_recent
  ON public.inventory_stock_movements(tenant_id, store_id, created_at DESC);

ALTER TABLE public.inventory_stores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_store_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_stock_batches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.inventory_stores, public.inventory_store_balances,
  public.inventory_stock_batches FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.assign_inventory_movement_store()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.store_id IS NULL THEN
    SELECT store.id INTO NEW.store_id
    FROM public.inventory_stores store
    WHERE store.tenant_id = NEW.tenant_id AND store.is_primary AND store.is_active;
    IF NEW.store_id IS NULL THEN
      RAISE EXCEPTION 'A primary active store must be configured before recording stock movements.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS inventory_stock_movement_assign_store
  ON public.inventory_stock_movements;
CREATE TRIGGER inventory_stock_movement_assign_store
  BEFORE INSERT ON public.inventory_stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION app_security.assign_inventory_movement_store();

CREATE OR REPLACE FUNCTION app_security.apply_inventory_store_movement()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quantity_before NUMERIC(12, 2);
  v_quantity NUMERIC(12, 2);
BEGIN
  IF OLD.status = 'approved' OR NEW.status <> 'approved' THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.inventory_store_balances (
    tenant_id, store_id, inventory_item_id, quantity_on_hand
  ) VALUES (
    NEW.tenant_id, NEW.store_id, NEW.inventory_item_id, 0
  )
  ON CONFLICT (tenant_id, store_id, inventory_item_id) DO NOTHING;

  SELECT balance.quantity_on_hand INTO v_quantity_before
  FROM public.inventory_store_balances balance
  WHERE balance.tenant_id = NEW.tenant_id
    AND balance.store_id = NEW.store_id
    AND balance.inventory_item_id = NEW.inventory_item_id
  FOR UPDATE;

  UPDATE public.inventory_store_balances
  SET quantity_on_hand = quantity_on_hand + NEW.quantity_delta,
      updated_at = now()
  WHERE tenant_id = NEW.tenant_id
    AND store_id = NEW.store_id
    AND inventory_item_id = NEW.inventory_item_id
    AND quantity_on_hand + NEW.quantity_delta >= 0
    AND quantity_on_hand + NEW.quantity_delta <= 9999999999.99
  RETURNING quantity_on_hand INTO v_quantity;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The approved movement would make this store balance negative or exceed its supported range.';
  END IF;

  IF NEW.batch_id IS NOT NULL THEN
    UPDATE public.inventory_stock_batches
    SET quantity_on_hand = quantity_on_hand + NEW.quantity_delta
    WHERE tenant_id = NEW.tenant_id
      AND id = NEW.batch_id
      AND quantity_on_hand + NEW.quantity_delta >= 0
      AND quantity_on_hand + NEW.quantity_delta <= 9999999999.99;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The approved movement would make this batch balance negative or exceed its supported range.';
    END IF;
  END IF;

  UPDATE public.inventory_stock_movements
  SET store_quantity_before = v_quantity_before,
      store_quantity_after = v_quantity
  WHERE tenant_id = NEW.tenant_id AND id = NEW.id;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS inventory_stock_movement_update_store_balance
  ON public.inventory_stock_movements;
CREATE TRIGGER inventory_stock_movement_update_store_balance
  AFTER UPDATE OF status ON public.inventory_stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_inventory_store_movement();

CREATE OR REPLACE FUNCTION public.list_inventory_stores(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  store_code VARCHAR,
  name VARCHAR,
  store_type VARCHAR,
  location VARCHAR,
  is_primary BOOLEAN,
  is_active BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;

  RETURN QUERY
  SELECT store.id, store.store_code, store.name, store.store_type,
         store.location, store.is_primary, store.is_active
  FROM public.inventory_stores store
  WHERE store.tenant_id = p_tenant_id
    AND store.is_active
  ORDER BY store.is_primary DESC, store.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_inventory_store(
  p_tenant_id UUID,
  p_store_code TEXT,
  p_name TEXT,
  p_store_type TEXT,
  p_location TEXT DEFAULT ''
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID := uuid_generate_v4();
  v_code TEXT := upper(btrim(COALESCE(p_store_code, '')));
  v_name TEXT := btrim(COALESCE(p_name, ''));
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF v_code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'
     OR length(v_name) NOT BETWEEN 2 AND 120
     OR length(btrim(COALESCE(p_location, ''))) > 200
     OR p_store_type NOT IN ('departmental', 'kitchen', 'workshop', 'ict', 'maintenance', 'medical', 'other') THEN
    RAISE EXCEPTION 'Enter a valid store code, name, type, and location.';
  END IF;

  INSERT INTO public.inventory_stores (
    id, tenant_id, store_code, name, store_type, location, created_by
  ) VALUES (
    v_id, p_tenant_id, v_code, v_name, p_store_type,
    btrim(COALESCE(p_location, '')), auth.uid()
  );
  INSERT INTO public.inventory_store_balances (tenant_id, store_id, inventory_item_id)
  SELECT p_tenant_id, v_id, item.id
  FROM public.inventory_items item
  WHERE item.tenant_id = p_tenant_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_inventory_store_movement(
  p_tenant_id UUID,
  p_store_id UUID,
  p_inventory_item_id UUID,
  p_movement_type TEXT,
  p_quantity NUMERIC,
  p_reason TEXT,
  p_reference_number TEXT DEFAULT NULL,
  p_batch_number TEXT DEFAULT NULL,
  p_expiry_date DATE DEFAULT NULL,
  p_unit_cost_kes NUMERIC DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_movement_id UUID;
  v_batch_id UUID;
  v_item public.inventory_items%ROWTYPE;
  v_balance NUMERIC(12, 2);
  v_batch_balance NUMERIC(12, 2);
  v_delta NUMERIC(12, 2);
  v_batch_number TEXT := NULLIF(btrim(COALESCE(p_batch_number, '')), '');
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;

  SELECT item.* INTO v_item
  FROM public.inventory_items item
  WHERE item.tenant_id = p_tenant_id AND item.id = p_inventory_item_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inventory item not found in this institution.'; END IF;

  PERFORM 1 FROM public.inventory_stores store
  WHERE store.tenant_id = p_tenant_id AND store.id = p_store_id AND store.is_active
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active store in this institution.'; END IF;

  v_delta := CASE
    WHEN p_movement_type = 'issue' THEN -p_quantity
    ELSE p_quantity
  END;

  INSERT INTO public.inventory_store_balances (
    tenant_id, store_id, inventory_item_id, quantity_on_hand, reorder_level
  ) VALUES (
    p_tenant_id, p_store_id, p_inventory_item_id, 0, v_item.reorder_level
  )
  ON CONFLICT (tenant_id, store_id, inventory_item_id) DO NOTHING;

  SELECT balance.quantity_on_hand INTO v_balance
  FROM public.inventory_store_balances balance
  WHERE balance.tenant_id = p_tenant_id
    AND balance.store_id = p_store_id
    AND balance.inventory_item_id = p_inventory_item_id
  FOR UPDATE;

  IF v_item.requires_batch AND v_batch_number IS NULL THEN
    RAISE EXCEPTION 'A batch number is required for this inventory item.';
  END IF;
  IF v_item.requires_expiry_date
     AND p_movement_type IN ('receipt', 'adjustment')
     AND v_delta > 0
     AND p_expiry_date IS NULL THEN
    RAISE EXCEPTION 'An expiry date is required for this inventory item.';
  END IF;
  IF v_batch_number IS NOT NULL THEN
    IF length(v_batch_number) > 80 OR (p_expiry_date IS NOT NULL AND p_expiry_date < CURRENT_DATE) THEN
      RAISE EXCEPTION 'Enter a valid batch number and a non-expired date.';
    END IF;
    IF v_delta > 0 THEN
      INSERT INTO public.inventory_stock_batches (
        tenant_id, store_id, inventory_item_id, batch_number, expiry_date, unit_cost_kes
      ) VALUES (
        p_tenant_id, p_store_id, p_inventory_item_id, v_batch_number, p_expiry_date, p_unit_cost_kes
      )
      ON CONFLICT (tenant_id, store_id, inventory_item_id, batch_number) DO NOTHING;
    END IF;
    SELECT batch.id, batch.quantity_on_hand
    INTO v_batch_id, v_batch_balance
    FROM public.inventory_stock_batches batch
    WHERE batch.tenant_id = p_tenant_id
      AND batch.store_id = p_store_id
      AND batch.inventory_item_id = p_inventory_item_id
      AND batch.batch_number = v_batch_number
      AND (batch.expiry_date IS NULL OR batch.expiry_date >= CURRENT_DATE)
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'The selected active batch was not found in this store.'; END IF;
    IF v_delta > 0 AND EXISTS (
      SELECT 1
      FROM public.inventory_stock_batches batch
      WHERE batch.tenant_id = p_tenant_id
        AND batch.id = v_batch_id
        AND (
          (p_expiry_date IS NOT NULL AND batch.expiry_date IS DISTINCT FROM p_expiry_date)
          OR (p_unit_cost_kes IS NOT NULL AND batch.unit_cost_kes IS DISTINCT FROM p_unit_cost_kes)
        )
    ) THEN
      RAISE EXCEPTION 'The existing batch has different expiry or unit-cost details.';
    END IF;
    IF v_delta < 0 AND v_batch_balance + COALESCE((
      SELECT sum(movement.quantity_delta)
      FROM public.inventory_stock_movements movement
      WHERE movement.tenant_id = p_tenant_id
        AND movement.batch_id = v_batch_id
        AND movement.status = 'pending'
    ), 0) + v_delta < 0 THEN
      RAISE EXCEPTION 'The requested issue exceeds available stock in this batch.';
    END IF;
  END IF;
  IF v_delta < 0 AND v_balance + COALESCE((
    SELECT sum(movement.quantity_delta)
    FROM public.inventory_stock_movements movement
    WHERE movement.tenant_id = p_tenant_id
      AND movement.store_id = p_store_id
      AND movement.inventory_item_id = p_inventory_item_id
      AND movement.status = 'pending'
      AND movement.quantity_delta < 0
  ), 0) + v_delta < 0 THEN
    RAISE EXCEPTION 'The requested issue exceeds available stock in this store.';
  END IF;

  v_movement_id := public.submit_inventory_stock_movement(
    p_tenant_id, p_inventory_item_id, p_movement_type, p_quantity, p_reason, p_reference_number
  );
  UPDATE public.inventory_stock_movements
  SET store_id = p_store_id, batch_id = v_batch_id
  WHERE tenant_id = p_tenant_id
    AND id = v_movement_id
    AND status = 'pending'
    AND submitted_by = auth.uid();
  IF NOT FOUND THEN RAISE EXCEPTION 'The pending stock movement could not be assigned to its store.'; END IF;
  RETURN v_movement_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_inventory_store_balances(
  p_tenant_id UUID,
  p_store_id UUID
)
RETURNS TABLE (
  inventory_item_id UUID,
  item_code VARCHAR,
  item_name VARCHAR,
  unit_of_measure VARCHAR,
  quantity_on_hand NUMERIC,
  reorder_level NUMERIC,
  requires_batch BOOLEAN,
  requires_expiry_date BOOLEAN
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage')
     OR NOT EXISTS (
       SELECT 1 FROM public.inventory_stores store
       WHERE store.tenant_id = p_tenant_id
         AND store.id = p_store_id
         AND store.is_active
     ) THEN
    RAISE EXCEPTION 'Active inventory.manage access to this store is required.';
  END IF;

  RETURN QUERY
  SELECT item.id, item.item_code, item.name, item.unit_of_measure,
         balance.quantity_on_hand, balance.reorder_level,
         item.requires_batch, item.requires_expiry_date
  FROM public.inventory_store_balances balance
  JOIN public.inventory_items item
    ON item.tenant_id = balance.tenant_id
    AND item.id = balance.inventory_item_id
  WHERE balance.tenant_id = p_tenant_id
    AND balance.store_id = p_store_id
  ORDER BY item.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_inventory_store_batches(
  p_tenant_id UUID,
  p_store_id UUID
)
RETURNS TABLE (
  id UUID,
  inventory_item_id UUID,
  item_code VARCHAR,
  item_name VARCHAR,
  batch_number VARCHAR,
  expiry_date DATE,
  unit_cost_kes NUMERIC,
  quantity_on_hand NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage')
     OR NOT EXISTS (
       SELECT 1 FROM public.inventory_stores store
       WHERE store.tenant_id = p_tenant_id
         AND store.id = p_store_id
     ) THEN
    RAISE EXCEPTION 'Active inventory.manage access to this store is required.';
  END IF;

  RETURN QUERY
  SELECT batch.id, batch.inventory_item_id, item.item_code, item.name,
         batch.batch_number, batch.expiry_date, batch.unit_cost_kes,
         batch.quantity_on_hand
  FROM public.inventory_stock_batches batch
  JOIN public.inventory_items item
    ON item.tenant_id = batch.tenant_id
    AND item.id = batch.inventory_item_id
  WHERE batch.tenant_id = p_tenant_id
    AND batch.store_id = p_store_id
  ORDER BY batch.expiry_date NULLS LAST, item.name, batch.batch_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_inventory_item_tracking(
  p_tenant_id UUID,
  p_inventory_item_id UUID,
  p_requires_batch BOOLEAN,
  p_requires_expiry_date BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF p_requires_expiry_date AND NOT p_requires_batch THEN
    RAISE EXCEPTION 'Expiry tracking requires batch tracking.';
  END IF;

  UPDATE public.inventory_items
  SET requires_batch = p_requires_batch,
      requires_expiry_date = p_requires_expiry_date
  WHERE tenant_id = p_tenant_id AND id = p_inventory_item_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inventory item not found in this institution.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_inventory_store_reorder_level(
  p_tenant_id UUID,
  p_store_id UUID,
  p_inventory_item_id UUID,
  p_reorder_level NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required.';
  END IF;
  IF p_reorder_level IS NULL OR p_reorder_level < 0 OR p_reorder_level > 9999999999.99 THEN
    RAISE EXCEPTION 'Reorder level must be a non-negative supported quantity.';
  END IF;

  UPDATE public.inventory_store_balances
  SET reorder_level = p_reorder_level, updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND store_id = p_store_id
    AND inventory_item_id = p_inventory_item_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The inventory item is not configured in this store.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_inventory_store_movements(
  p_tenant_id UUID,
  p_store_id UUID
)
RETURNS TABLE (
  id UUID,
  inventory_item_id UUID,
  item_code VARCHAR,
  item_name VARCHAR,
  store_name VARCHAR,
  batch_number VARCHAR,
  movement_type VARCHAR,
  quantity_delta NUMERIC,
  quantity_before NUMERIC,
  quantity_after NUMERIC,
  status VARCHAR,
  reason TEXT,
  reference_number VARCHAR,
  created_at TIMESTAMPTZ,
  workflow_request_status VARCHAR,
  current_step_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage')
     OR NOT EXISTS (
       SELECT 1 FROM public.inventory_stores store
       WHERE store.tenant_id = p_tenant_id AND store.id = p_store_id
     ) THEN
    RAISE EXCEPTION 'Active inventory.manage access to this store is required.';
  END IF;

  RETURN QUERY
  SELECT movement.id, movement.inventory_item_id, item.item_code, item.name,
         store.name, batch.batch_number, movement.movement_type,
         movement.quantity_delta, movement.store_quantity_before, movement.store_quantity_after,
         movement.status, movement.reason, movement.reference_number, movement.created_at,
         workflow_request.status, workflow_request.current_step_name
  FROM public.inventory_stock_movements movement
  JOIN public.inventory_items item
    ON item.tenant_id = movement.tenant_id
    AND item.id = movement.inventory_item_id
  JOIN public.inventory_stores store
    ON store.tenant_id = movement.tenant_id
    AND store.id = movement.store_id
  LEFT JOIN public.inventory_stock_batches batch
    ON batch.tenant_id = movement.tenant_id
    AND batch.id = movement.batch_id
  LEFT JOIN LATERAL (
    SELECT request.status::VARCHAR AS status,
      (
        SELECT step.value->>'step_name'
        FROM jsonb_array_elements(request.step_snapshot) step(value)
        WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
      ) AS current_step_name
    FROM public.institution_workflow_requests request
    JOIN public.institution_workflow_definitions workflow
      ON workflow.tenant_id = request.tenant_id
      AND workflow.id = request.workflow_id
      AND workflow.code = 'inventory_stock_movement_approval'
    WHERE request.tenant_id = movement.tenant_id
      AND request.entity_type = 'inventory_stock_movement'
      AND request.entity_id = movement.id
    ORDER BY request.submitted_at DESC, request.id DESC
    LIMIT 1
  ) workflow_request ON true
  WHERE movement.tenant_id = p_tenant_id
    AND movement.store_id = p_store_id
  ORDER BY movement.created_at DESC
  LIMIT 200;
END;
$$;

REVOKE ALL ON FUNCTION app_security.assign_inventory_movement_store() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.apply_inventory_store_movement() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_inventory_stores(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_inventory_store(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_inventory_store_movement(UUID, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, DATE, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_inventory_store_balances(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_inventory_store_batches(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_inventory_item_tracking(UUID, UUID, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_inventory_store_reorder_level(UUID, UUID, UUID, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_inventory_store_movements(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_inventory_stores(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_inventory_store(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_inventory_store_movement(UUID, UUID, UUID, TEXT, NUMERIC, TEXT, TEXT, TEXT, DATE, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_inventory_store_balances(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_inventory_store_batches(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_inventory_item_tracking(UUID, UUID, BOOLEAN, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_inventory_store_reorder_level(UUID, UUID, UUID, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_inventory_store_movements(UUID, UUID) TO authenticated;
