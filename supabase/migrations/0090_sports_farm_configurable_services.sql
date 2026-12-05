INSERT INTO public.permissions (code, module_code, action, description, is_sensitive)
VALUES
  ('sports.view', 'sports', 'view', 'View sports facilities, bookings and equipment records', false),
  ('sports.manage', 'sports', 'manage', 'Manage sports facilities, bookings, events and equipment records', false),
  ('farm.view', 'farm', 'view', 'View institutional farm production and activity records', false),
  ('farm.manage', 'farm', 'manage', 'Manage plots, crop cycles, farm activities and harvest records', false),
  ('support_services.manage', 'institutions', 'manage_support_services', 'Configure and manage institution-specific support service records', false)
ON CONFLICT (code) DO NOTHING;

INSERT INTO public.tenant_roles (tenant_id, code, name, is_system, hierarchy_level)
SELECT institution.id, role.code, role.name, true, role.hierarchy_level
FROM public.institutions institution
CROSS JOIN (VALUES
  ('sports_coordinator', 'Sports & Recreation Coordinator', 45),
  ('farm_manager', 'Institutional Farm Manager', 45),
  ('support_services_admin', 'Support Services Administrator', 60)
) AS role(code, name, hierarchy_level)
ON CONFLICT (tenant_id, code) DO NOTHING;

WITH role_permission_map(role_code, permission_code) AS (
  VALUES
    ('sports_coordinator', 'sports.view'),
    ('sports_coordinator', 'sports.manage'),
    ('farm_manager', 'farm.view'),
    ('farm_manager', 'farm.manage'),
    ('farm_manager', 'inventory.manage'),
    ('support_services_admin', 'support_services.manage')
)
INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN role_permission_map mapped ON mapped.role_code = role.code
JOIN public.permissions permission ON permission.code = mapped.permission_code
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.institution_support_services (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  service_code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  configuration JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, service_code),
  CHECK (service_code ~ '^[a-z][a-z0-9_-]{1,39}$'),
  CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  CHECK (jsonb_typeof(configuration) = 'object')
);

CREATE TABLE IF NOT EXISTS public.institution_support_service_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  service_id UUID NOT NULL,
  record_type VARCHAR(40) NOT NULL,
  title VARCHAR(180) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'completed', 'cancelled')),
  priority VARCHAR(12) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  due_date DATE,
  assigned_staff_id UUID,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, service_id)
    REFERENCES public.institution_support_services(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(btrim(record_type)) BETWEEN 2 AND 40),
  CHECK (length(btrim(title)) BETWEEN 2 AND 180),
  CHECK (jsonb_typeof(details) = 'object'),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS public.sports_facilities (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  facility_code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  sport_type VARCHAR(60) NOT NULL,
  location VARCHAR(180) NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, facility_code),
  CHECK (length(btrim(facility_code)) BETWEEN 2 AND 32),
  CHECK (length(btrim(name)) BETWEEN 2 AND 120)
);

CREATE TABLE IF NOT EXISTS public.sports_facility_bookings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  facility_id UUID NOT NULL,
  title VARCHAR(180) NOT NULL,
  event_type VARCHAR(60) NOT NULL DEFAULT 'training',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  expected_participants INTEGER NOT NULL DEFAULT 1 CHECK (expected_participants > 0),
  organizer VARCHAR(160) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'approved', 'rejected', 'cancelled', 'completed')),
  decision_note TEXT,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by UUID REFERENCES public.user_profiles(id),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, facility_id)
    REFERENCES public.sports_facilities(tenant_id, id) ON DELETE RESTRICT,
  CHECK (ends_at > starts_at),
  CHECK (length(btrim(title)) BETWEEN 2 AND 180)
);

CREATE TABLE IF NOT EXISTS public.farm_plots (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  plot_code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  area_size NUMERIC(12, 2) NOT NULL CHECK (area_size > 0),
  area_unit VARCHAR(20) NOT NULL DEFAULT 'acre',
  location TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, plot_code),
  CHECK (length(btrim(plot_code)) BETWEEN 2 AND 32),
  CHECK (length(btrim(name)) BETWEEN 2 AND 120)
);

CREATE TABLE IF NOT EXISTS public.farm_crop_cycles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  plot_id UUID NOT NULL,
  crop_name VARCHAR(120) NOT NULL,
  variety VARCHAR(100),
  planted_on DATE NOT NULL,
  expected_harvest_on DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'planted', 'growing', 'harvested', 'closed', 'cancelled')),
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, plot_id) REFERENCES public.farm_plots(tenant_id, id) ON DELETE RESTRICT,
  CHECK (expected_harvest_on IS NULL OR expected_harvest_on >= planted_on),
  CHECK (length(btrim(crop_name)) BETWEEN 2 AND 120)
);

CREATE UNIQUE INDEX IF NOT EXISTS farm_one_active_cycle_per_plot
  ON public.farm_crop_cycles(tenant_id, plot_id)
  WHERE status IN ('planned', 'planted', 'growing');

CREATE TABLE IF NOT EXISTS public.farm_activity_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  crop_cycle_id UUID NOT NULL,
  activity_type VARCHAR(24) NOT NULL
    CHECK (activity_type IN ('planting', 'irrigation', 'fertilizing', 'weeding', 'pest_control', 'harvest', 'other')),
  activity_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT NOT NULL DEFAULT '',
  quantity NUMERIC(14, 2) CHECK (quantity IS NULL OR quantity >= 0),
  quantity_unit VARCHAR(24),
  recorded_cost_kes NUMERIC(12, 2) CHECK (recorded_cost_kes IS NULL OR recorded_cost_kes >= 0),
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, crop_cycle_id) REFERENCES public.farm_crop_cycles(tenant_id, id) ON DELETE RESTRICT,
  CHECK (activity_type <> 'harvest' OR (quantity IS NOT NULL AND length(btrim(COALESCE(quantity_unit, ''))) > 0))
);

CREATE INDEX IF NOT EXISTS sports_bookings_schedule_idx
  ON public.sports_facility_bookings(tenant_id, facility_id, starts_at)
  WHERE status IN ('requested', 'approved');
CREATE INDEX IF NOT EXISTS farm_activity_cycle_idx
  ON public.farm_activity_logs(tenant_id, crop_cycle_id, activity_date DESC);
CREATE INDEX IF NOT EXISTS support_service_records_recent_idx
  ON public.institution_support_service_records(tenant_id, service_id, created_at DESC);

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'institution_support_services', 'institution_support_service_records',
    'sports_facilities', 'sports_facility_bookings', 'farm_plots',
    'farm_crop_cycles', 'farm_activity_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_table);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated', v_table);
  END LOOP;
END;
$$;

DROP POLICY IF EXISTS institution_support_services_read ON public.institution_support_services;
CREATE POLICY institution_support_services_read ON public.institution_support_services
  FOR SELECT TO authenticated USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'institutions')
    AND app_security.has_permission(tenant_id, 'support_services.manage')
  );
DROP POLICY IF EXISTS institution_support_records_read ON public.institution_support_service_records;
CREATE POLICY institution_support_records_read ON public.institution_support_service_records
  FOR SELECT TO authenticated USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'institutions')
    AND app_security.has_permission(tenant_id, 'support_services.manage')
  );
DROP POLICY IF EXISTS sports_facilities_read ON public.sports_facilities;
CREATE POLICY sports_facilities_read ON public.sports_facilities
  FOR SELECT TO authenticated USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'sports')
    AND (app_security.has_permission(tenant_id, 'sports.view') OR app_security.has_permission(tenant_id, 'sports.manage'))
  );
DROP POLICY IF EXISTS sports_bookings_read ON public.sports_facility_bookings;
CREATE POLICY sports_bookings_read ON public.sports_facility_bookings
  FOR SELECT TO authenticated USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'sports')
    AND (app_security.has_permission(tenant_id, 'sports.view') OR app_security.has_permission(tenant_id, 'sports.manage'))
  );
DROP POLICY IF EXISTS farm_plots_read ON public.farm_plots;
CREATE POLICY farm_plots_read ON public.farm_plots
  FOR SELECT TO authenticated USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'farm')
    AND (app_security.has_permission(tenant_id, 'farm.view') OR app_security.has_permission(tenant_id, 'farm.manage'))
  );
DROP POLICY IF EXISTS farm_crop_cycles_read ON public.farm_crop_cycles;
CREATE POLICY farm_crop_cycles_read ON public.farm_crop_cycles
  FOR SELECT TO authenticated USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'farm')
    AND (app_security.has_permission(tenant_id, 'farm.view') OR app_security.has_permission(tenant_id, 'farm.manage'))
  );
DROP POLICY IF EXISTS farm_activity_logs_read ON public.farm_activity_logs;
CREATE POLICY farm_activity_logs_read ON public.farm_activity_logs
  FOR SELECT TO authenticated USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'farm')
    AND (app_security.has_permission(tenant_id, 'farm.view') OR app_security.has_permission(tenant_id, 'farm.manage'))
  );

CREATE OR REPLACE FUNCTION public.get_sports_operations_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'sports')
     OR NOT (app_security.has_permission(p_tenant_id, 'sports.view') OR app_security.has_permission(p_tenant_id, 'sports.manage')) THEN
    RAISE EXCEPTION 'Active sports.view or sports.manage access is required.';
  END IF;
  RETURN jsonb_build_object(
    'facilities', COALESCE((SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.name)
      FROM (SELECT id, facility_code, name, sport_type, location, capacity, is_active FROM public.sports_facilities WHERE tenant_id = p_tenant_id) row_data), '[]'::jsonb),
    'bookings', COALESCE((SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.starts_at DESC)
      FROM (SELECT booking.id, booking.facility_id, facility.name AS facility_name, booking.title, booking.event_type, booking.starts_at, booking.ends_at, booking.expected_participants, booking.organizer, booking.status, booking.decision_note, booking.created_at FROM public.sports_facility_bookings booking JOIN public.sports_facilities facility ON facility.tenant_id = booking.tenant_id AND facility.id = booking.facility_id WHERE booking.tenant_id = p_tenant_id) row_data), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_sports_facility(
  p_tenant_id UUID, p_facility_code TEXT, p_name TEXT, p_sport_type TEXT,
  p_location TEXT, p_capacity INTEGER
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'sports')
     OR NOT app_security.has_permission(p_tenant_id, 'sports.manage') THEN
    RAISE EXCEPTION 'Active sports.manage access is required.';
  END IF;
  IF length(btrim(COALESCE(p_facility_code, ''))) NOT BETWEEN 2 AND 32
     OR length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 2 AND 120
     OR length(btrim(COALESCE(p_sport_type, ''))) NOT BETWEEN 2 AND 60
     OR length(btrim(COALESCE(p_location, ''))) > 180
     OR p_capacity IS NULL OR p_capacity < 1 OR p_capacity > 100000 THEN
    RAISE EXCEPTION 'Enter a valid sports facility code, name, sport, location, and capacity.';
  END IF;
  INSERT INTO public.sports_facilities(tenant_id, facility_code, name, sport_type, location, capacity, created_by)
  VALUES (p_tenant_id, upper(btrim(p_facility_code)), btrim(p_name), btrim(p_sport_type), btrim(p_location), p_capacity, auth.uid())
  RETURNING id INTO v_id;
  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'sports.facility.created', 'sports', 'sports_facility', v_id,
    jsonb_build_object('name', btrim(p_name), 'sport_type', btrim(p_sport_type), 'capacity', p_capacity));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.book_sports_facility(
  p_tenant_id UUID, p_facility_id UUID, p_title TEXT, p_event_type TEXT,
  p_starts_at TIMESTAMPTZ, p_ends_at TIMESTAMPTZ,
  p_expected_participants INTEGER, p_organizer TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_capacity INTEGER;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'sports')
     OR NOT app_security.has_permission(p_tenant_id, 'sports.manage') THEN
    RAISE EXCEPTION 'Active sports.manage access is required.';
  END IF;
  IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at
     OR p_starts_at < now()
     OR length(btrim(COALESCE(p_title, ''))) NOT BETWEEN 2 AND 180
     OR length(btrim(COALESCE(p_event_type, ''))) NOT BETWEEN 2 AND 60
     OR length(btrim(COALESCE(p_organizer, ''))) NOT BETWEEN 2 AND 160
     OR p_expected_participants IS NULL OR p_expected_participants < 1 THEN
    RAISE EXCEPTION 'Enter a valid future sports booking with dates, title, organizer and participant count.';
  END IF;
  SELECT facility.capacity INTO v_capacity
  FROM public.sports_facilities facility
  WHERE facility.tenant_id = p_tenant_id AND facility.id = p_facility_id AND facility.is_active
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active sports facility in this institution.'; END IF;
  IF p_expected_participants > v_capacity THEN
    RAISE EXCEPTION 'Expected participants cannot exceed the facility capacity of %.', v_capacity;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.sports_facility_bookings booking
    WHERE booking.tenant_id = p_tenant_id AND booking.facility_id = p_facility_id
      AND booking.status IN ('requested', 'approved')
      AND booking.starts_at < p_ends_at AND booking.ends_at > p_starts_at
  ) THEN
    RAISE EXCEPTION 'This facility already has a booking during the selected period.';
  END IF;
  INSERT INTO public.sports_facility_bookings(
    tenant_id, facility_id, title, event_type, starts_at, ends_at,
    expected_participants, organizer, created_by
  ) VALUES (
    p_tenant_id, p_facility_id, btrim(p_title), btrim(p_event_type), p_starts_at, p_ends_at,
    p_expected_participants, btrim(p_organizer), auth.uid()
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_sports_facility_booking(
  p_tenant_id UUID, p_booking_id UUID, p_decision TEXT, p_note TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'sports')
     OR NOT app_security.has_permission(p_tenant_id, 'sports.manage') THEN
    RAISE EXCEPTION 'Active sports.manage access is required.';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected', 'cancelled', 'completed')
     OR length(COALESCE(p_note, '')) > 2000 THEN
    RAISE EXCEPTION 'Choose a valid booking decision and note.';
  END IF;
  UPDATE public.sports_facility_bookings
  SET status = p_decision, decision_note = NULLIF(btrim(COALESCE(p_note, '')), ''),
      decided_by = auth.uid(), decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_booking_id
    AND status IN ('requested', 'approved');
  IF NOT FOUND THEN RAISE EXCEPTION 'The sports booking is not available for this decision.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_farm_operations_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'farm')
     OR NOT (app_security.has_permission(p_tenant_id, 'farm.view') OR app_security.has_permission(p_tenant_id, 'farm.manage')) THEN
    RAISE EXCEPTION 'Active farm.view or farm.manage access is required.';
  END IF;
  RETURN jsonb_build_object(
    'plots', COALESCE((SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.plot_code)
      FROM (SELECT id, plot_code, name, area_size, area_unit, location, is_active FROM public.farm_plots WHERE tenant_id = p_tenant_id) row_data), '[]'::jsonb),
    'cycles', COALESCE((SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.planted_on DESC)
      FROM (SELECT cycle.id, cycle.plot_id, plot.name AS plot_name, cycle.crop_name, cycle.variety, cycle.planted_on, cycle.expected_harvest_on, cycle.status, cycle.created_at FROM public.farm_crop_cycles cycle JOIN public.farm_plots plot ON plot.tenant_id = cycle.tenant_id AND plot.id = cycle.plot_id WHERE cycle.tenant_id = p_tenant_id) row_data), '[]'::jsonb),
    'activities', COALESCE((SELECT jsonb_agg(to_jsonb(row_data) ORDER BY row_data.activity_date DESC, row_data.created_at DESC)
      FROM (SELECT activity.id, activity.crop_cycle_id, cycle.crop_name, activity.activity_type, activity.activity_date, activity.notes, activity.quantity, activity.quantity_unit, activity.recorded_cost_kes, activity.created_at FROM public.farm_activity_logs activity JOIN public.farm_crop_cycles cycle ON cycle.tenant_id = activity.tenant_id AND cycle.id = activity.crop_cycle_id WHERE activity.tenant_id = p_tenant_id) row_data), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_farm_plot(
  p_tenant_id UUID, p_plot_code TEXT, p_name TEXT, p_area_size NUMERIC,
  p_area_unit TEXT, p_location TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'farm')
     OR NOT app_security.has_permission(p_tenant_id, 'farm.manage') THEN
    RAISE EXCEPTION 'Active farm.manage access is required.';
  END IF;
  IF length(btrim(COALESCE(p_plot_code, ''))) NOT BETWEEN 2 AND 32
     OR length(btrim(COALESCE(p_name, ''))) NOT BETWEEN 2 AND 120
     OR p_area_size IS NULL OR p_area_size <= 0 OR p_area_size > 999999999
     OR length(btrim(COALESCE(p_area_unit, ''))) NOT BETWEEN 1 AND 20
     OR length(COALESCE(p_location, '')) > 2000 THEN
    RAISE EXCEPTION 'Enter a valid plot code, name, area, unit and location.';
  END IF;
  INSERT INTO public.farm_plots(tenant_id, plot_code, name, area_size, area_unit, location, created_by)
  VALUES (p_tenant_id, upper(btrim(p_plot_code)), btrim(p_name), p_area_size, btrim(p_area_unit), btrim(COALESCE(p_location, '')), auth.uid())
  RETURNING id INTO v_id;
  INSERT INTO public.audit_logs(tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'farm.plot.created', 'farm', 'farm_plot', v_id,
    jsonb_build_object('plot_code', upper(btrim(p_plot_code)), 'name', btrim(p_name), 'area_size', p_area_size));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_farm_crop_cycle(
  p_tenant_id UUID, p_plot_id UUID, p_crop_name TEXT, p_variety TEXT,
  p_planted_on DATE, p_expected_harvest_on DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'farm')
     OR NOT app_security.has_permission(p_tenant_id, 'farm.manage') THEN
    RAISE EXCEPTION 'Active farm.manage access is required.';
  END IF;
  IF p_planted_on IS NULL OR length(btrim(COALESCE(p_crop_name, ''))) NOT BETWEEN 2 AND 120
     OR (p_expected_harvest_on IS NOT NULL AND p_expected_harvest_on < p_planted_on)
     OR length(COALESCE(p_variety, '')) > 100 THEN
    RAISE EXCEPTION 'Enter a valid crop name, planting date, variety and expected harvest date.';
  END IF;
  PERFORM 1 FROM public.farm_plots plot
  WHERE plot.tenant_id = p_tenant_id AND plot.id = p_plot_id AND plot.is_active
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an active farm plot in this institution.'; END IF;
  INSERT INTO public.farm_crop_cycles(
    tenant_id, plot_id, crop_name, variety, planted_on, expected_harvest_on, status, created_by
  ) VALUES (
    p_tenant_id, p_plot_id, btrim(p_crop_name), NULLIF(btrim(COALESCE(p_variety, '')), ''),
    p_planted_on, p_expected_harvest_on,
    CASE WHEN p_planted_on > CURRENT_DATE THEN 'planned' ELSE 'planted' END,
    auth.uid()
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_farm_activity(
  p_tenant_id UUID, p_crop_cycle_id UUID, p_activity_type TEXT,
  p_activity_date DATE, p_notes TEXT, p_quantity NUMERIC,
  p_quantity_unit TEXT, p_recorded_cost_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_cycle_status TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'farm')
     OR NOT app_security.has_permission(p_tenant_id, 'farm.manage') THEN
    RAISE EXCEPTION 'Active farm.manage access is required.';
  END IF;
  IF p_activity_type NOT IN ('planting', 'irrigation', 'fertilizing', 'weeding', 'pest_control', 'harvest', 'other')
     OR p_activity_date IS NULL OR p_activity_date > CURRENT_DATE
     OR length(COALESCE(p_notes, '')) > 4000
     OR (p_quantity IS NOT NULL AND (p_quantity < 0 OR p_quantity > 999999999999))
     OR (p_recorded_cost_kes IS NOT NULL AND (p_recorded_cost_kes < 0 OR p_recorded_cost_kes > 9999999999.99))
     OR (p_activity_type = 'harvest' AND (p_quantity IS NULL OR length(btrim(COALESCE(p_quantity_unit, ''))) = 0)) THEN
    RAISE EXCEPTION 'Enter valid farm activity details and quantities.';
  END IF;
  SELECT cycle.status INTO v_cycle_status
  FROM public.farm_crop_cycles cycle
  WHERE cycle.tenant_id = p_tenant_id AND cycle.id = p_crop_cycle_id
    AND cycle.status IN ('planned', 'planted', 'growing')
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'The selected crop cycle is not active.'; END IF;
  INSERT INTO public.farm_activity_logs(
    tenant_id, crop_cycle_id, activity_type, activity_date, notes, quantity,
    quantity_unit, recorded_cost_kes, recorded_by
  ) VALUES (
    p_tenant_id, p_crop_cycle_id, p_activity_type, p_activity_date,
    btrim(COALESCE(p_notes, '')), p_quantity,
    NULLIF(btrim(COALESCE(p_quantity_unit, '')), ''), p_recorded_cost_kes, auth.uid()
  ) RETURNING id INTO v_id;
  UPDATE public.farm_crop_cycles
  SET status = CASE WHEN p_activity_type = 'harvest' THEN 'harvested' ELSE 'growing' END
  WHERE tenant_id = p_tenant_id AND id = p_crop_cycle_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_institution_support_services(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.has_permission(p_tenant_id, 'support_services.manage') THEN
    RAISE EXCEPTION 'support_services.manage permission is required.';
  END IF;
  RETURN jsonb_build_object(
    'services', COALESCE((SELECT jsonb_agg(to_jsonb(service) ORDER BY service.name)
      FROM public.institution_support_services service WHERE service.tenant_id = p_tenant_id), '[]'::jsonb),
    'records', COALESCE((SELECT jsonb_agg(to_jsonb(record) ORDER BY record.created_at DESC)
      FROM public.institution_support_service_records record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institution_support_service(
  p_tenant_id UUID, p_service_code TEXT, p_name TEXT,
  p_description TEXT, p_configuration JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.has_permission(p_tenant_id, 'support_services.manage') THEN
    RAISE EXCEPTION 'support_services.manage permission is required.';
  END IF;
  IF p_configuration IS NULL OR jsonb_typeof(p_configuration) <> 'object'
     OR length(COALESCE(p_description, '')) > 4000 THEN
    RAISE EXCEPTION 'Enter a valid support service description and configuration.';
  END IF;
  INSERT INTO public.institution_support_services(
    tenant_id, service_code, name, description, configuration, created_by
  ) VALUES (
    p_tenant_id, lower(btrim(p_service_code)), btrim(p_name),
    btrim(COALESCE(p_description, '')), p_configuration, auth.uid()
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_institution_support_service_record(
  p_tenant_id UUID, p_service_id UUID, p_record_type TEXT, p_title TEXT,
  p_description TEXT, p_priority TEXT, p_due_date DATE,
  p_assigned_staff_id UUID, p_details JSONB
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_id UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.has_permission(p_tenant_id, 'support_services.manage') THEN
    RAISE EXCEPTION 'support_services.manage permission is required.';
  END IF;
  IF p_details IS NULL OR jsonb_typeof(p_details) <> 'object'
     OR length(COALESCE(p_description, '')) > 8000 THEN
    RAISE EXCEPTION 'Enter valid service record details.';
  END IF;
  PERFORM 1 FROM public.institution_support_services service
  WHERE service.tenant_id = p_tenant_id AND service.id = p_service_id AND service.is_enabled;
  IF NOT FOUND THEN RAISE EXCEPTION 'Select an enabled support service in this institution.'; END IF;
  INSERT INTO public.institution_support_service_records(
    tenant_id, service_id, record_type, title, description, priority, due_date,
    assigned_staff_id, details, created_by
  ) VALUES (
    p_tenant_id, p_service_id, btrim(p_record_type), btrim(p_title),
    btrim(COALESCE(p_description, '')), COALESCE(p_priority, 'normal'),
    p_due_date, p_assigned_staff_id, p_details, auth.uid()
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_institution_support_service_record(
  p_tenant_id UUID, p_record_id UUID, p_status TEXT, p_priority TEXT,
  p_due_date DATE, p_assigned_staff_id UUID, p_details JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.has_permission(p_tenant_id, 'support_services.manage') THEN
    RAISE EXCEPTION 'support_services.manage permission is required.';
  END IF;
  IF p_status NOT IN ('open', 'in_progress', 'completed', 'cancelled')
     OR p_priority NOT IN ('low', 'normal', 'high', 'urgent')
     OR p_details IS NULL OR jsonb_typeof(p_details) <> 'object' THEN
    RAISE EXCEPTION 'Enter a valid support service status, priority, and details object.';
  END IF;
  UPDATE public.institution_support_service_records
  SET status = p_status,
      priority = p_priority,
      due_date = p_due_date,
      assigned_staff_id = p_assigned_staff_id,
      details = p_details,
      updated_at = now(),
      completed_at = CASE WHEN p_status = 'completed' THEN COALESCE(completed_at, now()) ELSE NULL END
  WHERE tenant_id = p_tenant_id AND id = p_record_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Support service record not found in this institution.'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_sports_operations_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_sports_facility(UUID, TEXT, TEXT, TEXT, TEXT, INTEGER) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.book_sports_facility(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_sports_facility_booking(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_farm_operations_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_farm_plot(UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_farm_crop_cycle(UUID, UUID, TEXT, TEXT, DATE, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_farm_activity(UUID, UUID, TEXT, DATE, TEXT, NUMERIC, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_institution_support_services(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institution_support_service(UUID, TEXT, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_institution_support_service_record(UUID, UUID, TEXT, TEXT, TEXT, TEXT, DATE, UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_institution_support_service_record(UUID, UUID, TEXT, TEXT, DATE, UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_sports_operations_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_sports_facility(UUID, TEXT, TEXT, TEXT, TEXT, INTEGER) TO authenticated;
GRANT EXECUTE ON FUNCTION public.book_sports_facility(UUID, UUID, TEXT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_sports_facility_booking(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_farm_operations_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_farm_plot(UUID, TEXT, TEXT, NUMERIC, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_farm_crop_cycle(UUID, UUID, TEXT, TEXT, DATE, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_farm_activity(UUID, UUID, TEXT, DATE, TEXT, NUMERIC, TEXT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_institution_support_services(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_institution_support_service(UUID, TEXT, TEXT, TEXT, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_institution_support_service_record(UUID, UUID, TEXT, TEXT, TEXT, TEXT, DATE, UUID, JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_institution_support_service_record(UUID, UUID, TEXT, TEXT, DATE, UUID, JSONB) TO authenticated;
