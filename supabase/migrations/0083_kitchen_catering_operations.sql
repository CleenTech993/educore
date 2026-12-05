CREATE TABLE public.kitchen_menu_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'main',
  dietary_notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name)
);

CREATE TABLE public.kitchen_recipes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  menu_item_id UUID NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  yield_servings NUMERIC(10,2) NOT NULL CHECK (yield_servings > 0),
  instructions TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, menu_item_id, version),
  FOREIGN KEY (tenant_id, menu_item_id)
    REFERENCES public.kitchen_menu_items(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.kitchen_recipe_ingredients (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  recipe_id UUID NOT NULL,
  inventory_item_id UUID NOT NULL,
  quantity_per_yield NUMERIC(12,4) NOT NULL CHECK (quantity_per_yield > 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, recipe_id, inventory_item_id),
  FOREIGN KEY (tenant_id, recipe_id)
    REFERENCES public.kitchen_recipes(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, inventory_item_id)
    REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.kitchen_menu_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  service_date DATE NOT NULL,
  meal_period VARCHAR(16) NOT NULL CHECK (meal_period IN ('breakfast','lunch','dinner','snack')),
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','closed','cancelled')),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, service_date, meal_period)
);

CREATE TABLE public.kitchen_menu_plan_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  menu_plan_id UUID NOT NULL,
  menu_item_id UUID NOT NULL,
  recipe_id UUID NOT NULL,
  planned_servings INTEGER NOT NULL CHECK (planned_servings > 0),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, menu_plan_id, menu_item_id),
  FOREIGN KEY (tenant_id, menu_plan_id)
    REFERENCES public.kitchen_menu_plans(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, menu_item_id)
    REFERENCES public.kitchen_menu_items(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, recipe_id)
    REFERENCES public.kitchen_recipes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.kitchen_production_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  menu_plan_item_id UUID NOT NULL,
  planned_servings INTEGER NOT NULL CHECK (planned_servings > 0),
  actual_servings INTEGER NOT NULL CHECK (actual_servings >= 0),
  wastage_servings INTEGER NOT NULL DEFAULT 0 CHECK (wastage_servings >= 0),
  notes TEXT,
  produced_by UUID NOT NULL REFERENCES public.user_profiles(id),
  produced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, menu_plan_item_id)
    REFERENCES public.kitchen_menu_plan_items(tenant_id, id) ON DELETE RESTRICT,
  CHECK (actual_servings + wastage_servings > 0)
);

CREATE TABLE public.kitchen_safety_checks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  check_type VARCHAR(24) NOT NULL CHECK (check_type IN ('hygiene','receiving','cold_storage','hot_holding','cooking','other')),
  location VARCHAR(160) NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  temperature_celsius NUMERIC(5,2),
  acceptable_min_celsius NUMERIC(5,2),
  acceptable_max_celsius NUMERIC(5,2),
  passed BOOLEAN NOT NULL,
  findings TEXT NOT NULL DEFAULT '',
  corrective_action TEXT,
  corrective_action_status VARCHAR(16) NOT NULL DEFAULT 'not_required'
    CHECK (corrective_action_status IN ('not_required','open','completed')),
  corrective_action_completed_at TIMESTAMPTZ,
  checked_by UUID NOT NULL REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, id),
  CHECK (acceptable_min_celsius IS NULL OR acceptable_max_celsius IS NULL OR acceptable_max_celsius >= acceptable_min_celsius),
  CHECK (
    (passed AND corrective_action_status = 'not_required' AND corrective_action IS NULL)
    OR (NOT passed AND corrective_action_status IN ('open','completed') AND length(trim(coalesce(corrective_action,''))) >= 3)
  ),
  CHECK ((corrective_action_status = 'completed') = (corrective_action_completed_at IS NOT NULL))
);

CREATE TABLE public.kitchen_student_meal_entitlements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  student_id UUID NOT NULL,
  valid_from DATE NOT NULL,
  valid_until DATE NOT NULL,
  meal_period VARCHAR(16) NOT NULL DEFAULT 'all' CHECK (meal_period IN ('all','breakfast','lunch','dinner','snack')),
  daily_serving_limit INTEGER NOT NULL DEFAULT 1 CHECK (daily_serving_limit > 0),
  status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','expired')),
  reference TEXT NOT NULL,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  CHECK (valid_until >= valid_from),
  CHECK (length(trim(reference)) BETWEEN 2 AND 300)
);

CREATE TABLE public.kitchen_meal_services (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  menu_plan_item_id UUID NOT NULL,
  student_id UUID,
  entitlement_id UUID,
  service_date DATE NOT NULL DEFAULT CURRENT_DATE,
  servings NUMERIC(5,2) NOT NULL DEFAULT 1 CHECK (servings > 0),
  served_by UUID NOT NULL REFERENCES public.user_profiles(id),
  served_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notes TEXT,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, menu_plan_item_id)
    REFERENCES public.kitchen_menu_plan_items(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, entitlement_id)
    REFERENCES public.kitchen_student_meal_entitlements(tenant_id, id) ON DELETE RESTRICT,
  CHECK ((student_id IS NULL) = (entitlement_id IS NULL))
);

CREATE INDEX kitchen_menu_plans_service_date_idx
  ON public.kitchen_menu_plans(tenant_id, service_date DESC);
CREATE INDEX kitchen_production_runs_recent_idx
  ON public.kitchen_production_runs(tenant_id, produced_at DESC);
CREATE INDEX kitchen_safety_checks_recent_idx
  ON public.kitchen_safety_checks(tenant_id, checked_at DESC);
CREATE INDEX kitchen_meal_services_recent_idx
  ON public.kitchen_meal_services(tenant_id, service_date DESC);
CREATE INDEX kitchen_entitlement_lookup_idx
  ON public.kitchen_student_meal_entitlements(tenant_id, student_id, valid_from, valid_until)
  WHERE status = 'active';

INSERT INTO public.permissions (code, module_code, action, description, is_sensitive)
VALUES
  ('kitchen.view', 'kitchen', 'view', 'View kitchen menu, production, safety and meal service records', false),
  ('kitchen.manage', 'kitchen', 'manage', 'Manage kitchen menus, recipes, production, safety checks and meal service', false)
ON CONFLICT (code) DO NOTHING;

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'kitchen_menu_items', 'kitchen_recipes', 'kitchen_recipe_ingredients',
    'kitchen_menu_plans', 'kitchen_menu_plan_items', 'kitchen_production_runs',
    'kitchen_safety_checks', 'kitchen_student_meal_entitlements', 'kitchen_meal_services'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_table);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT USING (
        app_security.is_tenant_member(tenant_id)
        AND app_security.is_module_enabled(tenant_id, ''kitchen'')
        AND (app_security.has_permission(tenant_id, ''kitchen.view'')
          OR app_security.has_permission(tenant_id, ''kitchen.manage''))
      )',
      v_table || '_tenant_read', v_table
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_kitchen_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT (
       app_security.has_permission(p_tenant_id, 'kitchen.view')
       OR app_security.has_permission(p_tenant_id, 'kitchen.manage')
     ) THEN
    RAISE EXCEPTION 'Active kitchen.view or kitchen.manage access is required.';
  END IF;

  SELECT jsonb_build_object(
    'menu_items', (SELECT coalesce(jsonb_agg(to_jsonb(row_data) ORDER BY row_data.name), '[]'::jsonb)
      FROM (SELECT id, name, category, dietary_notes, is_active FROM public.kitchen_menu_items WHERE tenant_id = p_tenant_id) row_data),
    'recipes', (SELECT coalesce(jsonb_agg(to_jsonb(row_data) ORDER BY row_data.created_at DESC), '[]'::jsonb)
      FROM (
        SELECT recipe.id, recipe.menu_item_id, menu_item.name AS menu_item_name, recipe.version,
          recipe.yield_servings, recipe.instructions, recipe.is_active, recipe.created_at,
          CASE
           WHEN app_security.is_module_enabled(p_tenant_id, 'inventory')
             AND app_security.has_permission(p_tenant_id, 'inventory.manage')
           THEN (SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id', ingredient.id, 'inventory_item_id', ingredient.inventory_item_id,
            'item_name', inventory_item.name, 'item_code', inventory_item.item_code,
            'unit_of_measure', inventory_item.unit_of_measure,
            'quantity_per_yield', ingredient.quantity_per_yield, 'notes', ingredient.notes
          ) ORDER BY inventory_item.name), '[]'::jsonb)
           FROM public.kitchen_recipe_ingredients ingredient
           JOIN public.inventory_items inventory_item
             ON inventory_item.tenant_id = ingredient.tenant_id
             AND inventory_item.id = ingredient.inventory_item_id
           WHERE ingredient.tenant_id = recipe.tenant_id AND ingredient.recipe_id = recipe.id)
           ELSE '[]'::jsonb
          END AS ingredients
        FROM public.kitchen_recipes recipe
        JOIN public.kitchen_menu_items menu_item
          ON menu_item.tenant_id = recipe.tenant_id AND menu_item.id = recipe.menu_item_id
        WHERE recipe.tenant_id = p_tenant_id
      ) row_data),
    'plans', (SELECT coalesce(jsonb_agg(to_jsonb(row_data) ORDER BY row_data.service_date DESC), '[]'::jsonb)
      FROM (
        SELECT plan.id, plan.service_date, plan.meal_period, plan.status, plan.notes, plan.created_at,
          (SELECT coalesce(jsonb_agg(jsonb_build_object(
            'id', plan_item.id, 'menu_item_id', plan_item.menu_item_id,
            'menu_item_name', menu_item.name, 'recipe_id', plan_item.recipe_id,
            'planned_servings', plan_item.planned_servings, 'notes', plan_item.notes
          ) ORDER BY menu_item.name), '[]'::jsonb)
           FROM public.kitchen_menu_plan_items plan_item
           JOIN public.kitchen_menu_items menu_item
             ON menu_item.tenant_id = plan_item.tenant_id AND menu_item.id = plan_item.menu_item_id
           WHERE plan_item.tenant_id = plan.tenant_id AND plan_item.menu_plan_id = plan.id) AS items
        FROM public.kitchen_menu_plans plan
        WHERE plan.tenant_id = p_tenant_id
        ORDER BY plan.service_date DESC LIMIT 100
      ) row_data),
    'production', (SELECT coalesce(jsonb_agg(to_jsonb(row_data) ORDER BY row_data.produced_at DESC), '[]'::jsonb)
      FROM (
        SELECT run.id, run.menu_plan_item_id, menu_item.name AS menu_item_name, plan.service_date,
          plan.meal_period, run.planned_servings, run.actual_servings, run.wastage_servings,
          run.notes, run.produced_at
        FROM public.kitchen_production_runs run
        JOIN public.kitchen_menu_plan_items plan_item
          ON plan_item.tenant_id = run.tenant_id AND plan_item.id = run.menu_plan_item_id
        JOIN public.kitchen_menu_items menu_item
          ON menu_item.tenant_id = plan_item.tenant_id AND menu_item.id = plan_item.menu_item_id
        JOIN public.kitchen_menu_plans plan
          ON plan.tenant_id = plan_item.tenant_id AND plan.id = plan_item.menu_plan_id
        WHERE run.tenant_id = p_tenant_id
        ORDER BY run.produced_at DESC LIMIT 200
      ) row_data),
    'checks', (SELECT coalesce(jsonb_agg(to_jsonb(row_data) ORDER BY row_data.checked_at DESC), '[]'::jsonb)
      FROM (SELECT id, check_type, location, checked_at, temperature_celsius,
        acceptable_min_celsius, acceptable_max_celsius, passed, findings,
        corrective_action, corrective_action_status, corrective_action_completed_at
        FROM public.kitchen_safety_checks WHERE tenant_id = p_tenant_id
        ORDER BY checked_at DESC LIMIT 200) row_data),
    'services', (SELECT coalesce(jsonb_agg(to_jsonb(row_data) ORDER BY row_data.served_at DESC), '[]'::jsonb)
      FROM (
        SELECT service.id, service.service_date, service.servings, service.served_at,
          service.student_id, student.admission_number,
          concat_ws(' ', student.first_name, student.last_name) AS student_name,
          menu_item.name AS menu_item_name, plan.meal_period, entitlement.reference AS entitlement_reference
        FROM public.kitchen_meal_services service
        LEFT JOIN public.students student
          ON student.tenant_id = service.tenant_id AND student.id = service.student_id
        JOIN public.kitchen_menu_plan_items plan_item
          ON plan_item.tenant_id = service.tenant_id AND plan_item.id = service.menu_plan_item_id
        JOIN public.kitchen_menu_items menu_item
          ON menu_item.tenant_id = plan_item.tenant_id AND menu_item.id = plan_item.menu_item_id
        JOIN public.kitchen_menu_plans plan
          ON plan.tenant_id = plan_item.tenant_id AND plan.id = plan_item.menu_plan_id
        LEFT JOIN public.kitchen_student_meal_entitlements entitlement
          ON entitlement.tenant_id = service.tenant_id AND entitlement.id = service.entitlement_id
        WHERE service.tenant_id = p_tenant_id
        ORDER BY service.served_at DESC LIMIT 300
      ) row_data),
    'inventory_items', CASE
      WHEN app_security.is_module_enabled(p_tenant_id, 'inventory')
        AND app_security.has_permission(p_tenant_id, 'inventory.manage')
      THEN (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', id, 'item_code', item_code, 'name', name, 'unit_of_measure', unit_of_measure,
        'quantity_on_hand', quantity_on_hand
      ) ORDER BY name), '[]'::jsonb)
      FROM public.inventory_items WHERE tenant_id = p_tenant_id AND NOT is_fixed_asset)
      ELSE '[]'::jsonb
    END
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_kitchen_menu_item(
  p_tenant_id UUID, p_name TEXT, p_category TEXT, p_dietary_notes TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  IF length(trim(coalesce(p_name,''))) NOT BETWEEN 2 AND 160
     OR length(trim(coalesce(p_category,''))) NOT BETWEEN 2 AND 60
     OR length(coalesce(p_dietary_notes,'')) > 1000 THEN
    RAISE EXCEPTION 'Enter a valid menu item name, category and dietary notes.';
  END IF;
  INSERT INTO public.kitchen_menu_items(tenant_id, name, category, dietary_notes, created_by)
  VALUES (p_tenant_id, trim(p_name), trim(p_category), nullif(trim(coalesce(p_dietary_notes,'')),''), v_actor)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_kitchen_recipe(
  p_tenant_id UUID, p_menu_item_id UUID, p_yield_servings NUMERIC,
  p_instructions TEXT, p_ingredients JSONB
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor UUID := auth.uid(); v_recipe_id UUID; v_version INTEGER; v_ingredient JSONB;
  v_item_id UUID; v_quantity NUMERIC;
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  IF NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Inventory access with inventory.manage is required to maintain linked recipes.';
  END IF;
  IF p_yield_servings IS NULL OR p_yield_servings <= 0
     OR length(coalesce(p_instructions,'')) > 4000
     OR jsonb_typeof(p_ingredients) <> 'array'
     OR jsonb_array_length(p_ingredients) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'A recipe needs a positive yield, up to 4,000 instruction characters and 1-100 ingredients.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.kitchen_menu_items
    WHERE tenant_id = p_tenant_id AND id = p_menu_item_id AND is_active) THEN
    RAISE EXCEPTION 'Select an active menu item in this institution.';
  END IF;
  SELECT coalesce(max(version),0) + 1 INTO v_version
  FROM public.kitchen_recipes WHERE tenant_id = p_tenant_id AND menu_item_id = p_menu_item_id;
  INSERT INTO public.kitchen_recipes(tenant_id, menu_item_id, version, yield_servings, instructions, created_by)
  VALUES (p_tenant_id, p_menu_item_id, v_version, p_yield_servings, coalesce(p_instructions,''), v_actor)
  RETURNING id INTO v_recipe_id;
  FOR v_ingredient IN SELECT value FROM jsonb_array_elements(p_ingredients) LOOP
    v_item_id := (v_ingredient->>'inventory_item_id')::UUID;
    v_quantity := (v_ingredient->>'quantity_per_yield')::NUMERIC;
    IF v_quantity <= 0 OR NOT EXISTS (
      SELECT 1 FROM public.inventory_items
      WHERE tenant_id = p_tenant_id AND id = v_item_id AND NOT is_fixed_asset
    ) THEN
      RAISE EXCEPTION 'Each ingredient must reference a stock item in this institution and have a positive quantity.';
    END IF;
    INSERT INTO public.kitchen_recipe_ingredients(
      tenant_id, recipe_id, inventory_item_id, quantity_per_yield, notes
    ) VALUES (
      p_tenant_id, v_recipe_id, v_item_id, v_quantity,
      nullif(left(trim(coalesce(v_ingredient->>'notes','')),500),'')
    );
  END LOOP;
  RETURN v_recipe_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_kitchen_menu_plan(
  p_tenant_id UUID, p_service_date DATE, p_meal_period TEXT, p_notes TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  IF p_service_date IS NULL OR p_meal_period NOT IN ('breakfast','lunch','dinner','snack')
     OR length(coalesce(p_notes,'')) > 2000 THEN
    RAISE EXCEPTION 'Enter a valid menu date, meal period and notes.';
  END IF;
  INSERT INTO public.kitchen_menu_plans(tenant_id, service_date, meal_period, notes, created_by)
  VALUES (p_tenant_id, p_service_date, p_meal_period, nullif(trim(coalesce(p_notes,'')),''), v_actor)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_kitchen_menu_plan_item(
  p_tenant_id UUID, p_menu_plan_id UUID, p_menu_item_id UUID,
  p_recipe_id UUID, p_planned_servings INTEGER, p_notes TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  IF p_planned_servings IS NULL OR p_planned_servings <= 0 OR length(coalesce(p_notes,'')) > 1000
     OR NOT EXISTS (
       SELECT 1 FROM public.kitchen_menu_plans plan
       JOIN public.kitchen_recipes recipe
         ON recipe.tenant_id = plan.tenant_id AND recipe.menu_item_id = p_menu_item_id AND recipe.id = p_recipe_id
       WHERE plan.tenant_id = p_tenant_id AND plan.id = p_menu_plan_id
         AND plan.status = 'draft' AND recipe.is_active
     ) THEN
    RAISE EXCEPTION 'Choose a draft menu plan and matching active menu-item recipe with valid servings.';
  END IF;
  INSERT INTO public.kitchen_menu_plan_items(
    tenant_id, menu_plan_id, menu_item_id, recipe_id, planned_servings, notes
  ) VALUES (
    p_tenant_id, p_menu_plan_id, p_menu_item_id, p_recipe_id, p_planned_servings,
    nullif(trim(coalesce(p_notes,'')),'')
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.publish_kitchen_menu_plan(p_tenant_id UUID, p_menu_plan_id UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  UPDATE public.kitchen_menu_plans SET status = 'published', published_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_menu_plan_id AND status = 'draft'
    AND EXISTS (SELECT 1 FROM public.kitchen_menu_plan_items
      WHERE tenant_id = p_tenant_id AND menu_plan_id = p_menu_plan_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'A draft plan with at least one menu item is required.'; END IF;
  RETURN p_menu_plan_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_kitchen_production(
  p_tenant_id UUID, p_menu_plan_item_id UUID, p_actual_servings INTEGER,
  p_wastage_servings INTEGER, p_notes TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor UUID := auth.uid(); v_id UUID; v_item public.kitchen_menu_plan_items%ROWTYPE;
  v_plan public.kitchen_menu_plans%ROWTYPE; v_recipe public.kitchen_recipes%ROWTYPE;
  v_ingredient RECORD; v_quantity NUMERIC;
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  IF NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Production stock issues require the Inventory entitlement and inventory.manage permission.';
  END IF;
  IF p_actual_servings IS NULL OR p_actual_servings < 0 OR p_wastage_servings IS NULL
     OR p_wastage_servings < 0 OR p_actual_servings + p_wastage_servings <= 0
     OR length(coalesce(p_notes,'')) > 2000 THEN
    RAISE EXCEPTION 'Enter non-negative actual and wastage servings, with at least one produced serving.';
  END IF;
  SELECT plan_item.* INTO v_item
  FROM public.kitchen_menu_plan_items plan_item
  JOIN public.kitchen_menu_plans plan
    ON plan.tenant_id = plan_item.tenant_id AND plan.id = plan_item.menu_plan_id
  WHERE plan_item.tenant_id = p_tenant_id AND plan_item.id = p_menu_plan_item_id
    AND plan.status = 'published';
  IF NOT FOUND THEN RAISE EXCEPTION 'Production requires an item on a published menu plan.'; END IF;
  SELECT * INTO v_plan FROM public.kitchen_menu_plans
  WHERE tenant_id = p_tenant_id AND id = v_item.menu_plan_id;
  SELECT * INTO v_recipe FROM public.kitchen_recipes
  WHERE tenant_id = p_tenant_id AND id = v_item.recipe_id AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'The selected recipe is no longer active.'; END IF;

  INSERT INTO public.kitchen_production_runs(
    tenant_id, menu_plan_item_id, planned_servings, actual_servings, wastage_servings, notes, produced_by
  ) VALUES (
    p_tenant_id, p_menu_plan_item_id, v_item.planned_servings, p_actual_servings,
    p_wastage_servings, nullif(trim(coalesce(p_notes,'')),''), v_actor
  ) RETURNING id INTO v_id;

  FOR v_ingredient IN
    SELECT ingredient.inventory_item_id, ingredient.quantity_per_yield, inventory_item.name,
      inventory_item.unit_of_measure
    FROM public.kitchen_recipe_ingredients ingredient
    JOIN public.inventory_items inventory_item
      ON inventory_item.tenant_id = ingredient.tenant_id
      AND inventory_item.id = ingredient.inventory_item_id
    WHERE ingredient.tenant_id = p_tenant_id AND ingredient.recipe_id = v_recipe.id
  LOOP
    v_quantity := round(
      v_ingredient.quantity_per_yield * (p_actual_servings + p_wastage_servings) / v_recipe.yield_servings,
      2
    );
    IF v_quantity <= 0 THEN
      RAISE EXCEPTION 'A recipe ingredient usage rounds below the supported inventory issue precision.';
    END IF;
    PERFORM public.submit_inventory_stock_movement(
      p_tenant_id,
      v_ingredient.inventory_item_id,
      'issue',
      v_quantity,
      format('Kitchen production run %s - %s', v_id, v_ingredient.name),
      left(format('KITCHEN:%s', v_id), 100)
    );
  END LOOP;
  INSERT INTO public.audit_logs(
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, 'kitchen.production_recorded', 'kitchen', 'kitchen_production_run', v_id,
    jsonb_build_object(
      'menu_plan_item_id', p_menu_plan_item_id, 'service_date', v_plan.service_date,
      'actual_servings', p_actual_servings, 'wastage_servings', p_wastage_servings
    ), false
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_kitchen_safety_check(
  p_tenant_id UUID, p_check_type TEXT, p_location TEXT, p_passed BOOLEAN,
  p_temperature_celsius NUMERIC DEFAULT NULL, p_acceptable_min_celsius NUMERIC DEFAULT NULL,
  p_acceptable_max_celsius NUMERIC DEFAULT NULL, p_findings TEXT DEFAULT '',
  p_corrective_action TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor UUID := auth.uid(); v_id UUID;
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  IF p_check_type NOT IN ('hygiene','receiving','cold_storage','hot_holding','cooking','other')
     OR length(trim(coalesce(p_location,''))) NOT BETWEEN 2 AND 160
     OR p_passed IS NULL OR length(coalesce(p_findings,'')) > 2000
     OR (p_acceptable_min_celsius IS NOT NULL AND p_acceptable_max_celsius IS NOT NULL
       AND p_acceptable_max_celsius < p_acceptable_min_celsius)
     OR (p_passed AND p_temperature_celsius IS NOT NULL AND (
       (p_acceptable_min_celsius IS NOT NULL AND p_temperature_celsius < p_acceptable_min_celsius)
       OR (p_acceptable_max_celsius IS NOT NULL AND p_temperature_celsius > p_acceptable_max_celsius)
     ))
     OR (NOT p_passed AND length(trim(coalesce(p_corrective_action,''))) NOT BETWEEN 3 AND 2000)
     OR (p_passed AND p_corrective_action IS NOT NULL) THEN
    RAISE EXCEPTION 'Enter a valid check, location, findings, temperature range and corrective action where required.';
  END IF;
  INSERT INTO public.kitchen_safety_checks(
    tenant_id, check_type, location, temperature_celsius, acceptable_min_celsius,
    acceptable_max_celsius, passed, findings, corrective_action, corrective_action_status, checked_by
  ) VALUES (
    p_tenant_id, p_check_type, trim(p_location), p_temperature_celsius,
    p_acceptable_min_celsius, p_acceptable_max_celsius, p_passed, coalesce(p_findings,''),
    CASE WHEN p_passed THEN NULL ELSE trim(p_corrective_action) END,
    CASE WHEN p_passed THEN 'not_required' ELSE 'open' END, v_actor
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_kitchen_corrective_action(
  p_tenant_id UUID, p_check_id UUID
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor UUID := auth.uid();
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  UPDATE public.kitchen_safety_checks
  SET corrective_action_status = 'completed', corrective_action_completed_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_check_id AND corrective_action_status = 'open';
  IF NOT FOUND THEN RAISE EXCEPTION 'No open corrective action was found.'; END IF;
  RETURN p_check_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_kitchen_meal_entitlement(
  p_tenant_id UUID, p_student_id UUID, p_valid_from DATE, p_valid_until DATE,
  p_meal_period TEXT, p_daily_serving_limit INTEGER, p_reference TEXT
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor UUID := auth.uid(); v_id UUID;
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  IF p_valid_from IS NULL OR p_valid_until IS NULL OR p_valid_until < p_valid_from
     OR p_meal_period NOT IN ('all','breakfast','lunch','dinner','snack')
     OR p_daily_serving_limit IS NULL OR p_daily_serving_limit NOT BETWEEN 1 AND 10
     OR length(trim(coalesce(p_reference,''))) NOT BETWEEN 2 AND 300
     OR NOT EXISTS (SELECT 1 FROM public.students WHERE tenant_id = p_tenant_id AND id = p_student_id) THEN
    RAISE EXCEPTION 'Enter a valid student, entitlement period, meal period, daily limit and reference.';
  END IF;
  INSERT INTO public.kitchen_student_meal_entitlements(
    tenant_id, student_id, valid_from, valid_until, meal_period,
    daily_serving_limit, reference, created_by
  ) VALUES (
    p_tenant_id, p_student_id, p_valid_from, p_valid_until, p_meal_period,
    p_daily_serving_limit, trim(p_reference), v_actor
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_kitchen_meal_service(
  p_tenant_id UUID, p_menu_plan_item_id UUID, p_student_id UUID,
  p_service_date DATE, p_servings NUMERIC DEFAULT 1, p_notes TEXT DEFAULT NULL
) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor UUID := auth.uid(); v_id UUID; v_plan public.kitchen_menu_plans%ROWTYPE;
  v_entitlement public.kitchen_student_meal_entitlements%ROWTYPE; v_served NUMERIC;
BEGIN
  IF v_actor IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'kitchen')
     OR NOT app_security.has_permission(p_tenant_id, 'kitchen.manage') THEN
    RAISE EXCEPTION 'Active kitchen.manage access is required.';
  END IF;
  IF p_service_date IS NULL OR p_servings IS NULL OR p_servings <= 0 OR p_servings > 100
     OR length(coalesce(p_notes,'')) > 1000 THEN
    RAISE EXCEPTION 'Enter a valid service date, servings and notes.';
  END IF;
  SELECT plan.* INTO v_plan
  FROM public.kitchen_menu_plan_items plan_item
  JOIN public.kitchen_menu_plans plan
    ON plan.tenant_id = plan_item.tenant_id AND plan.id = plan_item.menu_plan_id
  WHERE plan_item.tenant_id = p_tenant_id AND plan_item.id = p_menu_plan_item_id
    AND plan.status IN ('published','closed') AND plan.service_date = p_service_date;
  IF NOT FOUND THEN RAISE EXCEPTION 'Meal service must reference a published menu for the service date.'; END IF;

  IF p_student_id IS NOT NULL THEN
    SELECT entitlement.* INTO v_entitlement
    FROM public.kitchen_student_meal_entitlements entitlement
    WHERE entitlement.tenant_id = p_tenant_id AND entitlement.student_id = p_student_id
      AND entitlement.status = 'active'
      AND p_service_date BETWEEN entitlement.valid_from AND entitlement.valid_until
      AND entitlement.meal_period IN ('all', v_plan.meal_period)
    ORDER BY entitlement.created_at DESC
    LIMIT 1
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'No active meal entitlement exists for this student, date and meal period.'; END IF;
    SELECT coalesce(sum(service.servings),0) INTO v_served
    FROM public.kitchen_meal_services service
    WHERE service.tenant_id = p_tenant_id AND service.student_id = p_student_id
      AND service.service_date = p_service_date AND service.entitlement_id = v_entitlement.id;
    IF v_served + p_servings > v_entitlement.daily_serving_limit THEN
      RAISE EXCEPTION 'This service exceeds the student entitlement daily serving limit.';
    END IF;
  END IF;
  INSERT INTO public.kitchen_meal_services(
    tenant_id, menu_plan_item_id, student_id, entitlement_id, service_date, servings, served_by, notes
  ) VALUES (
    p_tenant_id, p_menu_plan_item_id, p_student_id,
    CASE WHEN p_student_id IS NULL THEN NULL ELSE v_entitlement.id END,
    p_service_date, p_servings, v_actor, nullif(trim(coalesce(p_notes,'')),'')
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_kitchen_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_kitchen_menu_item(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_kitchen_recipe(UUID, UUID, NUMERIC, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_kitchen_menu_plan(UUID, DATE, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.add_kitchen_menu_plan_item(UUID, UUID, UUID, UUID, INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.publish_kitchen_menu_plan(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_kitchen_production(UUID, UUID, INTEGER, INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_kitchen_safety_check(UUID, TEXT, TEXT, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_kitchen_corrective_action(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_kitchen_meal_entitlement(UUID, UUID, DATE, DATE, TEXT, INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_kitchen_meal_service(UUID, UUID, UUID, DATE, NUMERIC, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_kitchen_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_kitchen_menu_item(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_kitchen_recipe(UUID, UUID, NUMERIC, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_kitchen_menu_plan(UUID, DATE, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.add_kitchen_menu_plan_item(UUID, UUID, UUID, UUID, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.publish_kitchen_menu_plan(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_kitchen_production(UUID, UUID, INTEGER, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_kitchen_safety_check(UUID, TEXT, TEXT, BOOLEAN, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_kitchen_corrective_action(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_kitchen_meal_entitlement(UUID, UUID, DATE, DATE, TEXT, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_kitchen_meal_service(UUID, UUID, UUID, DATE, NUMERIC, TEXT) TO authenticated;
