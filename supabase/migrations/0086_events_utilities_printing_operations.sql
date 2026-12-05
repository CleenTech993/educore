-- Events/conference facilities, utility consumption, and printing operations.
-- These are operational registers only: no accounting journal or invoice is
-- created by this migration.

INSERT INTO public.permissions (code, module_code, action, description, is_sensitive) VALUES
  ('events.view', 'events', 'view', 'View event, venue and attendance records', false),
  ('events.proposals.submit', 'events', 'submit_proposal', 'Submit event proposals and required services', false),
  ('events.proposals.approve', 'events', 'approve_proposal', 'Approve or decline event proposals', true),
  ('events.venues.manage', 'events', 'manage_venues', 'Register conference venues and availability', true),
  ('events.operations.manage', 'events', 'manage_operations', 'Record event needs and attendance accountability', true),
  ('events.reports.view', 'events', 'view_reports', 'View events operations reports', false),
  ('utilities.view', 'utilities', 'view', 'View utility providers, meters and consumption', false),
  ('utilities.manage', 'utilities', 'manage', 'Manage utility providers, meters and bills', true),
  ('utilities.readings.record', 'utilities', 'record_readings', 'Record meter readings', false),
  ('utilities.reports.view', 'utilities', 'view_reports', 'View utility consumption and bill reports', false),
  ('printing.view', 'printing', 'view', 'View print room jobs, rates and reports', false),
  ('printing.jobs.manage', 'printing', 'manage_jobs', 'Create and process print room job cards', false),
  ('printing.rates.manage', 'printing', 'manage_rates', 'Configure print room service rates', true),
  ('printing.reports.view', 'printing', 'view_reports', 'View print room operational reports', false)
ON CONFLICT (code) DO UPDATE SET
  module_code = EXCLUDED.module_code,
  action = EXCLUDED.action,
  description = EXCLUDED.description,
  is_sensitive = EXCLUDED.is_sensitive;

INSERT INTO public.tenant_roles (tenant_id, code, name, is_system, hierarchy_level)
SELECT institution.id, role.code, role.name, true, role.hierarchy_level
FROM public.institutions institution
CROSS JOIN (VALUES
  ('events_coordinator', 'Events & Conference Coordinator', 55),
  ('utilities_manager', 'Utilities Manager', 55),
  ('printing_officer', 'Printing & Reprographics Officer', 50)
) AS role(code, name, hierarchy_level)
ON CONFLICT (tenant_id, code) DO NOTHING;

WITH role_permission_map(role_code, permission_code) AS (
  VALUES
    ('principal', 'events.view'), ('principal', 'events.proposals.submit'),
    ('principal', 'events.proposals.approve'), ('principal', 'events.venues.manage'),
    ('principal', 'events.operations.manage'), ('principal', 'events.reports.view'),
    ('principal', 'utilities.view'), ('principal', 'utilities.manage'),
    ('principal', 'utilities.readings.record'), ('principal', 'utilities.reports.view'),
    ('principal', 'printing.view'), ('principal', 'printing.jobs.manage'),
    ('principal', 'printing.rates.manage'), ('principal', 'printing.reports.view'),
    ('events_coordinator', 'events.view'), ('events_coordinator', 'events.proposals.submit'),
    ('events_coordinator', 'events.venues.manage'), ('events_coordinator', 'events.operations.manage'),
    ('events_coordinator', 'events.reports.view'),
    ('utilities_manager', 'utilities.view'), ('utilities_manager', 'utilities.manage'),
    ('utilities_manager', 'utilities.readings.record'), ('utilities_manager', 'utilities.reports.view'),
    ('printing_officer', 'printing.view'), ('printing_officer', 'printing.jobs.manage'),
    ('printing_officer', 'printing.reports.view'),
    ('storekeeper', 'printing.view'), ('storekeeper', 'printing.jobs.manage'),
    ('storekeeper', 'printing.rates.manage'), ('storekeeper', 'printing.reports.view')
)
INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN role_permission_map mapped ON mapped.role_code = role.code
JOIN public.permissions permission ON permission.code = mapped.permission_code
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

-- Existing institution structure managers are expected to manage physical
-- conference facilities, utility records, and service rates.
INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN public.tenant_role_permissions existing ON existing.tenant_id = role.tenant_id
  AND existing.role_id = role.id
JOIN public.permissions existing_permission ON existing_permission.id = existing.permission_id
JOIN public.permissions permission ON permission.code IN (
  'events.venues.manage', 'events.operations.manage', 'events.reports.view',
  'utilities.view', 'utilities.manage', 'utilities.readings.record', 'utilities.reports.view',
  'printing.view', 'printing.rates.manage', 'printing.reports.view'
)
WHERE existing_permission.code = 'institution.structure.manage'
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;

CREATE TABLE public.event_venues (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  facility_id UUID,
  name VARCHAR(160) NOT NULL,
  venue_type VARCHAR(32) NOT NULL DEFAULT 'conference'
    CHECK (venue_type IN ('auditorium', 'conference', 'classroom', 'outdoor', 'other')),
  location TEXT,
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, name),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES public.facilities(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.event_proposals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  venue_id UUID NOT NULL,
  title VARCHAR(180) NOT NULL,
  event_type VARCHAR(40) NOT NULL DEFAULT 'conference',
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  expected_attendance INTEGER NOT NULL DEFAULT 1 CHECK (expected_attendance > 0),
  audience TEXT,
  objectives TEXT,
  estimated_cost_kes NUMERIC(12,2) CHECK (estimated_cost_kes IS NULL OR estimated_cost_kes >= 0),
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  decision_note TEXT,
  submitted_by UUID NOT NULL REFERENCES public.user_profiles(id),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_by UUID REFERENCES public.user_profiles(id),
  decided_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, venue_id) REFERENCES public.event_venues(tenant_id, id) ON DELETE RESTRICT,
  CHECK (ends_at > starts_at),
  CHECK (expected_attendance <= 100000)
);

CREATE TABLE public.event_service_needs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  event_id UUID NOT NULL,
  need_type VARCHAR(16) NOT NULL CHECK (need_type IN ('equipment', 'catering', 'transport')),
  description VARCHAR(500) NOT NULL,
  quantity NUMERIC(12,2) NOT NULL DEFAULT 1 CHECK (quantity > 0),
  unit VARCHAR(40),
  estimated_cost_kes NUMERIC(12,2) CHECK (estimated_cost_kes IS NULL OR estimated_cost_kes >= 0),
  fulfillment_status VARCHAR(16) NOT NULL DEFAULT 'requested'
    CHECK (fulfillment_status IN ('requested', 'confirmed', 'fulfilled', 'cancelled')),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, event_id) REFERENCES public.event_proposals(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.event_attendance (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  event_id UUID NOT NULL,
  attendee_type VARCHAR(16) NOT NULL CHECK (attendee_type IN ('student', 'staff', 'guest')),
  attendee_reference VARCHAR(100),
  attendee_name VARCHAR(180) NOT NULL,
  attendance_status VARCHAR(12) NOT NULL DEFAULT 'expected'
    CHECK (attendance_status IN ('expected', 'present', 'absent', 'excused')),
  checked_in_at TIMESTAMPTZ,
  accountability_note TEXT,
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, event_id) REFERENCES public.event_proposals(tenant_id, id) ON DELETE CASCADE,
  CHECK ((attendance_status = 'present') = (checked_in_at IS NOT NULL))
);

CREATE INDEX event_proposals_venue_schedule_idx
  ON public.event_proposals (tenant_id, venue_id, starts_at, ends_at)
  WHERE status IN ('pending', 'approved');
CREATE INDEX event_attendance_event_idx ON public.event_attendance (tenant_id, event_id);
CREATE UNIQUE INDEX event_attendance_person_reference_uidx
  ON public.event_attendance (tenant_id, event_id, attendee_type, attendee_reference)
  WHERE attendee_reference IS NOT NULL;

CREATE TABLE public.utility_providers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  provider_name VARCHAR(180) NOT NULL,
  service_type VARCHAR(16) NOT NULL
    CHECK (service_type IN ('electricity', 'water', 'gas', 'internet', 'waste', 'other')),
  account_reference VARCHAR(100),
  contact_details TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, service_type, provider_name, account_reference)
);

CREATE TABLE public.utility_meters (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL,
  facility_id UUID,
  meter_number VARCHAR(100) NOT NULL,
  unit VARCHAR(24) NOT NULL,
  multiplier NUMERIC(12,4) NOT NULL DEFAULT 1 CHECK (multiplier > 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, meter_number),
  FOREIGN KEY (tenant_id, provider_id) REFERENCES public.utility_providers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, facility_id) REFERENCES public.facilities(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.utility_meter_readings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  meter_id UUID NOT NULL,
  reading_date DATE NOT NULL,
  reading_value NUMERIC(16,4) NOT NULL CHECK (reading_value >= 0),
  consumption NUMERIC(16,4) NOT NULL CHECK (consumption >= 0),
  notes TEXT,
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, meter_id, reading_date),
  FOREIGN KEY (tenant_id, meter_id) REFERENCES public.utility_meters(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.utility_bills (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL,
  meter_id UUID,
  bill_reference VARCHAR(100),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  amount_kes NUMERIC(12,2) NOT NULL CHECK (amount_kes >= 0),
  billed_consumption NUMERIC(16,4) CHECK (billed_consumption IS NULL OR billed_consumption >= 0),
  due_date DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'recorded'
    CHECK (status IN ('recorded', 'verified', 'disputed', 'paid')),
  notes TEXT,
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, provider_id) REFERENCES public.utility_providers(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, meter_id) REFERENCES public.utility_meters(tenant_id, id) ON DELETE RESTRICT,
  CHECK (period_end >= period_start)
);
CREATE INDEX utility_readings_meter_date_idx ON public.utility_meter_readings (tenant_id, meter_id, reading_date DESC);
CREATE INDEX utility_bills_period_idx ON public.utility_bills (tenant_id, period_end DESC);

CREATE TABLE public.printing_service_rates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  service_code VARCHAR(24) NOT NULL
    CHECK (service_code IN ('printing', 'photocopy', 'binding', 'stationery')),
  description VARCHAR(180) NOT NULL,
  unit VARCHAR(32) NOT NULL DEFAULT 'page',
  rate_kes NUMERIC(12,2) NOT NULL CHECK (rate_kes >= 0),
  inventory_item_id UUID,
  stock_quantity_per_unit NUMERIC(12,4) NOT NULL DEFAULT 0 CHECK (stock_quantity_per_unit >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID NOT NULL REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, service_code, description),
  FOREIGN KEY (tenant_id, inventory_item_id) REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT,
  CHECK ((inventory_item_id IS NULL AND stock_quantity_per_unit = 0)
      OR (inventory_item_id IS NOT NULL AND stock_quantity_per_unit > 0))
);

CREATE TABLE public.printing_job_cards (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  job_number VARCHAR(40) NOT NULL,
  requester_name VARCHAR(180) NOT NULL,
  requester_reference VARCHAR(100),
  department_name VARCHAR(120),
  description TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'queued', 'in_progress', 'completed', 'collected', 'cancelled')),
  total_amount_kes NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_amount_kes >= 0),
  submitted_by UUID NOT NULL REFERENCES public.user_profiles(id),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  collected_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, job_number)
);

CREATE TABLE public.printing_job_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  job_id UUID NOT NULL,
  service_rate_id UUID NOT NULL,
  service_code VARCHAR(24) NOT NULL,
  description VARCHAR(180) NOT NULL,
  quantity NUMERIC(12,2) NOT NULL CHECK (quantity > 0),
  unit_rate_kes NUMERIC(12,2) NOT NULL CHECK (unit_rate_kes >= 0),
  line_total_kes NUMERIC(12,2) NOT NULL CHECK (line_total_kes >= 0),
  inventory_item_id UUID,
  stock_quantity NUMERIC(12,4) NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  FOREIGN KEY (tenant_id, job_id) REFERENCES public.printing_job_cards(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, service_rate_id) REFERENCES public.printing_service_rates(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inventory_item_id) REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.printing_stock_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  job_id UUID NOT NULL,
  inventory_item_id UUID NOT NULL,
  quantity_requested NUMERIC(12,4) NOT NULL CHECK (quantity_requested > 0),
  status VARCHAR(12) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'issued', 'cancelled')),
  stock_movement_id UUID,
  requested_by UUID NOT NULL REFERENCES public.user_profiles(id),
  issued_by UUID REFERENCES public.user_profiles(id),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, job_id, inventory_item_id),
  FOREIGN KEY (tenant_id, job_id) REFERENCES public.printing_job_cards(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, inventory_item_id) REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, stock_movement_id) REFERENCES public.inventory_stock_movements(tenant_id, id) ON DELETE RESTRICT,
  CHECK ((status = 'issued') = (stock_movement_id IS NOT NULL AND issued_by IS NOT NULL AND issued_at IS NOT NULL))
);

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'event_venues', 'event_proposals', 'event_service_needs', 'event_attendance',
    'utility_providers', 'utility_meters', 'utility_meter_readings', 'utility_bills',
    'printing_service_rates', 'printing_job_cards', 'printing_job_lines', 'printing_stock_requests'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
  END LOOP;
END;
$$;

CREATE POLICY event_venues_read ON public.event_venues FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'events.view')
    OR app_security.has_permission(tenant_id, 'events.venues.manage')
    OR app_security.has_permission(tenant_id, 'events.proposals.submit'))
);
CREATE POLICY event_proposals_read ON public.event_proposals FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'events.view')
    OR app_security.has_permission(tenant_id, 'events.proposals.submit')
    OR app_security.has_permission(tenant_id, 'events.proposals.approve')
    OR app_security.has_permission(tenant_id, 'events.operations.manage'))
);
CREATE POLICY event_service_needs_read ON public.event_service_needs FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'events.view')
    OR app_security.has_permission(tenant_id, 'events.operations.manage'))
);
CREATE POLICY event_attendance_read ON public.event_attendance FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'events.view')
    OR app_security.has_permission(tenant_id, 'events.operations.manage'))
);
CREATE POLICY utility_providers_read ON public.utility_providers FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'utilities.view')
    OR app_security.has_permission(tenant_id, 'utilities.manage')
    OR app_security.has_permission(tenant_id, 'utilities.readings.record')
    OR app_security.has_permission(tenant_id, 'utilities.reports.view'))
);
CREATE POLICY utility_meters_read ON public.utility_meters FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'utilities.view')
    OR app_security.has_permission(tenant_id, 'utilities.manage')
    OR app_security.has_permission(tenant_id, 'utilities.readings.record')
    OR app_security.has_permission(tenant_id, 'utilities.reports.view'))
);
CREATE POLICY utility_readings_read ON public.utility_meter_readings FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'utilities.view')
    OR app_security.has_permission(tenant_id, 'utilities.manage')
    OR app_security.has_permission(tenant_id, 'utilities.readings.record')
    OR app_security.has_permission(tenant_id, 'utilities.reports.view'))
);
CREATE POLICY utility_bills_read ON public.utility_bills FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'utilities.view')
    OR app_security.has_permission(tenant_id, 'utilities.manage')
    OR app_security.has_permission(tenant_id, 'utilities.reports.view'))
);
CREATE POLICY printing_rates_read ON public.printing_service_rates FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'printing.view')
    OR app_security.has_permission(tenant_id, 'printing.jobs.manage')
    OR app_security.has_permission(tenant_id, 'printing.rates.manage')
    OR app_security.has_permission(tenant_id, 'printing.reports.view'))
);
CREATE POLICY printing_jobs_read ON public.printing_job_cards FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'printing.view')
    OR app_security.has_permission(tenant_id, 'printing.jobs.manage')
    OR app_security.has_permission(tenant_id, 'printing.reports.view'))
);
CREATE POLICY printing_job_lines_read ON public.printing_job_lines FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'printing.view')
    OR app_security.has_permission(tenant_id, 'printing.jobs.manage')
    OR app_security.has_permission(tenant_id, 'printing.reports.view'))
);
CREATE POLICY printing_stock_requests_read ON public.printing_stock_requests FOR SELECT USING (
  app_security.is_tenant_member(tenant_id)
  AND (app_security.has_permission(tenant_id, 'printing.view')
    OR app_security.has_permission(tenant_id, 'printing.jobs.manage')
    OR app_security.has_permission(tenant_id, 'inventory.manage'))
);

GRANT SELECT ON public.event_venues, public.event_proposals, public.event_service_needs,
  public.event_attendance, public.utility_providers, public.utility_meters,
  public.utility_meter_readings, public.utility_bills, public.printing_service_rates,
  public.printing_job_cards, public.printing_job_lines, public.printing_stock_requests TO authenticated;

CREATE OR REPLACE FUNCTION public.get_events_operations_dashboard(p_tenant_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, app_security AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT (app_security.has_permission(p_tenant_id, 'events.view')
       OR app_security.has_permission(p_tenant_id, 'events.proposals.submit')
       OR app_security.has_permission(p_tenant_id, 'events.proposals.approve')
       OR app_security.has_permission(p_tenant_id, 'events.operations.manage')
       OR app_security.has_permission(p_tenant_id, 'events.venues.manage')
       OR app_security.has_permission(p_tenant_id, 'events.reports.view')) THEN
    RAISE EXCEPTION 'Events access is required.';
  END IF;
  RETURN jsonb_build_object(
    'venues', COALESCE((SELECT jsonb_agg(to_jsonb(v) ORDER BY v.name) FROM public.event_venues v WHERE v.tenant_id = p_tenant_id), '[]'::jsonb),
    'proposals', COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.starts_at DESC) FROM public.event_proposals e WHERE e.tenant_id = p_tenant_id), '[]'::jsonb),
    'needs', COALESCE((SELECT jsonb_agg(to_jsonb(n) ORDER BY n.created_at DESC) FROM public.event_service_needs n WHERE n.tenant_id = p_tenant_id), '[]'::jsonb),
    'attendance', COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.updated_at DESC) FROM public.event_attendance a WHERE a.tenant_id = p_tenant_id), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_event_venue(
  p_tenant_id UUID, p_name TEXT, p_venue_type TEXT, p_location TEXT, p_capacity INTEGER,
  p_facility_id UUID DEFAULT NULL, p_notes TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'events.venues.manage') THEN
    RAISE EXCEPTION 'Active events.venues.manage access is required.';
  END IF;
  IF length(trim(p_name)) NOT BETWEEN 2 AND 160 OR p_capacity NOT BETWEEN 1 AND 100000 THEN
    RAISE EXCEPTION 'Venue name and capacity are invalid.';
  END IF;
  INSERT INTO public.event_venues(tenant_id, facility_id, name, venue_type, location, capacity, notes, created_by)
  VALUES (p_tenant_id, p_facility_id, trim(p_name), p_venue_type, NULLIF(trim(p_location), ''),
    p_capacity, NULLIF(trim(p_notes), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_event_proposal(
  p_tenant_id UUID, p_venue_id UUID, p_title TEXT, p_event_type TEXT,
  p_starts_at TIMESTAMPTZ, p_ends_at TIMESTAMPTZ, p_expected_attendance INTEGER,
  p_audience TEXT DEFAULT NULL, p_objectives TEXT DEFAULT NULL,
  p_estimated_cost_kes NUMERIC DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'events.proposals.submit') THEN
    RAISE EXCEPTION 'Active events.proposals.submit access is required.';
  END IF;
  IF p_starts_at IS NULL OR p_ends_at <= p_starts_at OR p_expected_attendance NOT BETWEEN 1 AND 100000
     OR length(trim(p_title)) NOT BETWEEN 3 AND 180 THEN
    RAISE EXCEPTION 'Proposal details are invalid.';
  END IF;
  PERFORM 1 FROM public.event_venues WHERE tenant_id = p_tenant_id AND id = p_venue_id
    AND is_active AND capacity >= p_expected_attendance FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'An active venue with sufficient capacity is required.'; END IF;
  IF EXISTS (SELECT 1 FROM public.event_proposals e
    WHERE e.tenant_id = p_tenant_id AND e.venue_id = p_venue_id
      AND e.status IN ('pending', 'approved')
      AND tstzrange(e.starts_at, e.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')) THEN
    RAISE EXCEPTION 'The venue is already reserved for some or all of this time.';
  END IF;
  INSERT INTO public.event_proposals(tenant_id, venue_id, title, event_type, starts_at, ends_at,
    expected_attendance, audience, objectives, estimated_cost_kes, submitted_by)
  VALUES (p_tenant_id, p_venue_id, trim(p_title), COALESCE(NULLIF(trim(p_event_type), ''), 'conference'),
    p_starts_at, p_ends_at, p_expected_attendance, NULLIF(trim(p_audience), ''),
    NULLIF(trim(p_objectives), ''), p_estimated_cost_kes, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_event_proposal(
  p_tenant_id UUID, p_event_id UUID, p_decision TEXT, p_note TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_event public.event_proposals%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'events.proposals.approve') THEN
    RAISE EXCEPTION 'Active events.proposals.approve access is required.';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN RAISE EXCEPTION 'Invalid proposal decision.'; END IF;
  SELECT * INTO v_event FROM public.event_proposals
    WHERE tenant_id = p_tenant_id AND id = p_event_id FOR UPDATE;
  IF NOT FOUND OR v_event.status <> 'pending' THEN RAISE EXCEPTION 'Only pending proposals can be decided.'; END IF;
  IF p_decision = 'approved' THEN
    PERFORM 1 FROM public.event_venues WHERE tenant_id = p_tenant_id AND id = v_event.venue_id
      AND is_active AND capacity >= v_event.expected_attendance FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'The venue is inactive or cannot accommodate the attendance.'; END IF;
    IF EXISTS (SELECT 1 FROM public.event_proposals e
      WHERE e.tenant_id = p_tenant_id AND e.venue_id = v_event.venue_id AND e.id <> p_event_id
        AND e.status IN ('pending', 'approved')
        AND tstzrange(e.starts_at, e.ends_at, '[)') && tstzrange(v_event.starts_at, v_event.ends_at, '[)')) THEN
      RAISE EXCEPTION 'Venue availability conflict; proposal was not approved.';
    END IF;
  END IF;
  UPDATE public.event_proposals SET status = p_decision, decision_note = NULLIF(trim(p_note), ''),
    decided_by = auth.uid(), decided_at = now() WHERE tenant_id = p_tenant_id AND id = p_event_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_event_service_needs(
  p_tenant_id UUID, p_event_id UUID, p_needs JSONB
) RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_count INTEGER;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'events.operations.manage') THEN
    RAISE EXCEPTION 'Active events.operations.manage access is required.';
  END IF;
  IF p_needs IS NULL OR jsonb_typeof(p_needs) <> 'array' THEN
    RAISE EXCEPTION 'Event requirements must be provided as an array.';
  END IF;
  IF jsonb_array_length(p_needs) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Provide between one and 100 event service needs.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_needs) AS item(
      need_type TEXT, description TEXT, quantity NUMERIC, unit TEXT, estimated_cost_kes NUMERIC, notes TEXT
    ) WHERE item.need_type IS NULL OR item.need_type NOT IN ('equipment', 'catering', 'transport')
      OR item.description IS NULL OR length(trim(item.description)) NOT BETWEEN 2 AND 500
      OR item.quantity IS NULL OR item.quantity <= 0
      OR (item.estimated_cost_kes IS NOT NULL AND item.estimated_cost_kes < 0)) THEN
    RAISE EXCEPTION 'One or more event requirements are invalid.';
  END IF;
  PERFORM 1 FROM public.event_proposals WHERE tenant_id = p_tenant_id AND id = p_event_id
    AND status = 'approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Service needs may only be recorded for an approved event.'; END IF;
  INSERT INTO public.event_service_needs(tenant_id, event_id, need_type, description, quantity, unit,
    estimated_cost_kes, notes, created_by)
  SELECT p_tenant_id, p_event_id, item.need_type, trim(item.description), item.quantity,
    NULLIF(trim(item.unit), ''), item.estimated_cost_kes, NULLIF(trim(item.notes), ''), auth.uid()
  FROM jsonb_to_recordset(p_needs) AS item(
    need_type TEXT, description TEXT, quantity NUMERIC, unit TEXT, estimated_cost_kes NUMERIC, notes TEXT
  );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_event_service_need(
  p_tenant_id UUID, p_need_id UUID, p_status TEXT, p_notes TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_status TEXT;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'events.operations.manage') THEN
    RAISE EXCEPTION 'Active events.operations.manage access is required.';
  END IF;
  SELECT fulfillment_status INTO v_status FROM public.event_service_needs
    WHERE tenant_id = p_tenant_id AND id = p_need_id FOR UPDATE;
  IF NOT FOUND OR p_status NOT IN ('confirmed', 'fulfilled', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid event requirement or target status.';
  END IF;
  IF NOT ((v_status = 'requested' AND p_status IN ('confirmed', 'cancelled'))
      OR (v_status = 'confirmed' AND p_status IN ('fulfilled', 'cancelled'))) THEN
    RAISE EXCEPTION 'Event requirement status transition is not allowed.';
  END IF;
  UPDATE public.event_service_needs SET fulfillment_status = p_status,
    notes = COALESCE(NULLIF(trim(p_notes), ''), notes),
    updated_by = auth.uid(), updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_need_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_event_attendance(
  p_tenant_id UUID, p_event_id UUID, p_attendees JSONB
) RETURNS INTEGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_count INTEGER;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'events.operations.manage') THEN
    RAISE EXCEPTION 'Active events.operations.manage access is required.';
  END IF;
  IF p_attendees IS NULL OR jsonb_typeof(p_attendees) <> 'array' THEN
    RAISE EXCEPTION 'Attendance records must be provided as an array.';
  END IF;
  IF jsonb_array_length(p_attendees) NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'Provide between one and 5000 attendance records.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_attendees) AS item(
      attendee_type TEXT, attendee_reference TEXT, attendee_name TEXT,
      attendance_status TEXT, checked_in_at TIMESTAMPTZ, accountability_note TEXT
    ) WHERE item.attendee_type IS NULL OR item.attendee_type NOT IN ('student', 'staff', 'guest')
      OR item.attendance_status IS NULL OR item.attendance_status NOT IN ('expected', 'present', 'absent', 'excused')
      OR item.attendee_name IS NULL OR length(trim(item.attendee_name)) NOT BETWEEN 1 AND 180) THEN
    RAISE EXCEPTION 'One or more attendance records are invalid.';
  END IF;
  PERFORM 1 FROM public.event_proposals WHERE tenant_id = p_tenant_id AND id = p_event_id
    AND status = 'approved' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Attendance can only be recorded for an approved event.'; END IF;
  INSERT INTO public.event_attendance(tenant_id, event_id, attendee_type, attendee_reference,
    attendee_name, attendance_status, checked_in_at, accountability_note, recorded_by)
  SELECT p_tenant_id, p_event_id, item.attendee_type, NULLIF(trim(item.attendee_reference), ''),
    trim(item.attendee_name), item.attendance_status,
    CASE WHEN item.attendance_status = 'present' THEN COALESCE(item.checked_in_at, now()) ELSE NULL END,
    NULLIF(trim(item.accountability_note), ''), auth.uid()
  FROM jsonb_to_recordset(p_attendees) AS item(
    attendee_type TEXT, attendee_reference TEXT, attendee_name TEXT,
    attendance_status TEXT, checked_in_at TIMESTAMPTZ, accountability_note TEXT
  )
  ON CONFLICT (tenant_id, event_id, attendee_type, attendee_reference)
    WHERE attendee_reference IS NOT NULL
  DO UPDATE SET attendee_name = EXCLUDED.attendee_name,
    attendance_status = EXCLUDED.attendance_status,
    checked_in_at = EXCLUDED.checked_in_at,
    accountability_note = EXCLUDED.accountability_note,
    recorded_by = EXCLUDED.recorded_by,
    updated_at = now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_event_venue_availability(
  p_tenant_id UUID, p_venue_id UUID, p_starts_at TIMESTAMPTZ, p_ends_at TIMESTAMPTZ
) RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, app_security AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT (app_security.has_permission(p_tenant_id, 'events.view')
       OR app_security.has_permission(p_tenant_id, 'events.proposals.submit')
       OR app_security.has_permission(p_tenant_id, 'events.proposals.approve')) THEN
    RAISE EXCEPTION 'Events access is required.';
  END IF;
  IF p_ends_at <= p_starts_at THEN RAISE EXCEPTION 'End time must follow start time.'; END IF;
  RETURN EXISTS (SELECT 1 FROM public.event_venues v
    WHERE v.tenant_id = p_tenant_id AND v.id = p_venue_id AND v.is_active
      AND NOT EXISTS (SELECT 1 FROM public.event_proposals e
        WHERE e.tenant_id = p_tenant_id AND e.venue_id = p_venue_id
          AND e.status IN ('pending', 'approved')
          AND tstzrange(e.starts_at, e.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')));
END;
$$;

CREATE OR REPLACE FUNCTION public.get_utilities_dashboard(p_tenant_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, app_security AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT (app_security.has_permission(p_tenant_id, 'utilities.view')
       OR app_security.has_permission(p_tenant_id, 'utilities.manage')
       OR app_security.has_permission(p_tenant_id, 'utilities.readings.record')
       OR app_security.has_permission(p_tenant_id, 'utilities.reports.view')) THEN
    RAISE EXCEPTION 'Utilities access is required.';
  END IF;
  RETURN jsonb_build_object(
    'providers', COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.provider_name) FROM public.utility_providers p WHERE p.tenant_id = p_tenant_id), '[]'::jsonb),
    'meters', COALESCE((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.meter_number) FROM public.utility_meters m WHERE m.tenant_id = p_tenant_id), '[]'::jsonb),
    'readings', COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.reading_date DESC) FROM public.utility_meter_readings r WHERE r.tenant_id = p_tenant_id), '[]'::jsonb),
    'bills', COALESCE((SELECT jsonb_agg(to_jsonb(b) ORDER BY b.period_end DESC) FROM public.utility_bills b WHERE b.tenant_id = p_tenant_id), '[]'::jsonb),
    'monthly_consumption', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('month', month_key, 'meter_id', meter_id, 'consumption', consumption) ORDER BY month_key DESC)
      FROM (SELECT date_trunc('month', reading_date)::date AS month_key, meter_id,
          sum(consumption) AS consumption
        FROM public.utility_meter_readings WHERE tenant_id = p_tenant_id
        GROUP BY date_trunc('month', reading_date)::date, meter_id) trend
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_utility_provider(
  p_tenant_id UUID, p_provider_name TEXT, p_service_type TEXT,
  p_account_reference TEXT DEFAULT NULL, p_contact_details TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'utilities.manage') THEN
    RAISE EXCEPTION 'Active utilities.manage access is required.';
  END IF;
  IF length(trim(p_provider_name)) NOT BETWEEN 2 AND 180 THEN RAISE EXCEPTION 'Provider name is required.'; END IF;
  INSERT INTO public.utility_providers(tenant_id, provider_name, service_type, account_reference, contact_details, created_by)
  VALUES (p_tenant_id, trim(p_provider_name), p_service_type, NULLIF(trim(p_account_reference), ''),
    NULLIF(trim(p_contact_details), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_utility_meter(
  p_tenant_id UUID, p_provider_id UUID, p_meter_number TEXT, p_unit TEXT,
  p_facility_id UUID DEFAULT NULL, p_multiplier NUMERIC DEFAULT 1, p_notes TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'utilities.manage') THEN
    RAISE EXCEPTION 'Active utilities.manage access is required.';
  END IF;
  IF length(trim(p_meter_number)) NOT BETWEEN 1 AND 100 OR length(trim(p_unit)) NOT BETWEEN 1 AND 24
     OR p_multiplier <= 0 THEN RAISE EXCEPTION 'Meter details are invalid.'; END IF;
  INSERT INTO public.utility_meters(tenant_id, provider_id, facility_id, meter_number, unit, multiplier, notes, created_by)
  VALUES (p_tenant_id, p_provider_id, p_facility_id, trim(p_meter_number), trim(p_unit),
    p_multiplier, NULLIF(trim(p_notes), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_utility_meter_reading(
  p_tenant_id UUID, p_meter_id UUID, p_reading_date DATE, p_reading_value NUMERIC, p_notes TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_previous NUMERIC; v_consumption NUMERIC; v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT (app_security.has_permission(p_tenant_id, 'utilities.readings.record')
       OR app_security.has_permission(p_tenant_id, 'utilities.manage')) THEN
    RAISE EXCEPTION 'Active utilities.readings.record access is required.';
  END IF;
  PERFORM 1 FROM public.utility_meters WHERE tenant_id = p_tenant_id AND id = p_meter_id AND is_active FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active meter not found.'; END IF;
  SELECT reading_value INTO v_previous FROM public.utility_meter_readings
    WHERE tenant_id = p_tenant_id AND meter_id = p_meter_id AND reading_date < p_reading_date
    ORDER BY reading_date DESC LIMIT 1;
  IF EXISTS (SELECT 1 FROM public.utility_meter_readings
    WHERE tenant_id = p_tenant_id AND meter_id = p_meter_id AND reading_date >= p_reading_date) THEN
    RAISE EXCEPTION 'A reading already exists on or after this date; record readings chronologically.';
  END IF;
  IF v_previous IS NOT NULL AND p_reading_value < v_previous THEN
    RAISE EXCEPTION 'Meter readings cannot be lower than the previous reading.';
  END IF;
  v_consumption := (p_reading_value - COALESCE(v_previous, p_reading_value)) *
    (SELECT multiplier FROM public.utility_meters WHERE tenant_id = p_tenant_id AND id = p_meter_id);
  INSERT INTO public.utility_meter_readings(tenant_id, meter_id, reading_date, reading_value,
    consumption, notes, recorded_by)
  VALUES (p_tenant_id, p_meter_id, p_reading_date, p_reading_value, v_consumption,
    NULLIF(trim(p_notes), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_utility_bill(
  p_tenant_id UUID, p_provider_id UUID, p_period_start DATE, p_period_end DATE,
  p_amount_kes NUMERIC, p_meter_id UUID DEFAULT NULL, p_bill_reference TEXT DEFAULT NULL,
  p_billed_consumption NUMERIC DEFAULT NULL, p_due_date DATE DEFAULT NULL, p_notes TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'utilities.manage') THEN
    RAISE EXCEPTION 'Active utilities.manage access is required.';
  END IF;
  INSERT INTO public.utility_bills(tenant_id, provider_id, meter_id, bill_reference, period_start,
    period_end, amount_kes, billed_consumption, due_date, notes, recorded_by)
  VALUES (p_tenant_id, p_provider_id, p_meter_id, NULLIF(trim(p_bill_reference), ''),
    p_period_start, p_period_end, p_amount_kes, p_billed_consumption, p_due_date,
    NULLIF(trim(p_notes), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_printing_dashboard(p_tenant_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, app_security AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT (app_security.has_permission(p_tenant_id, 'printing.view')
       OR app_security.has_permission(p_tenant_id, 'printing.jobs.manage')
       OR app_security.has_permission(p_tenant_id, 'printing.rates.manage')
       OR app_security.has_permission(p_tenant_id, 'printing.reports.view')
       OR app_security.has_permission(p_tenant_id, 'inventory.manage')) THEN
    RAISE EXCEPTION 'Printing access is required.';
  END IF;
  RETURN jsonb_build_object(
    'rates', COALESCE((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.service_code, r.description) FROM public.printing_service_rates r WHERE r.tenant_id = p_tenant_id), '[]'::jsonb),
    'jobs', COALESCE((SELECT jsonb_agg(to_jsonb(j) ORDER BY j.submitted_at DESC) FROM public.printing_job_cards j WHERE j.tenant_id = p_tenant_id), '[]'::jsonb),
    'lines', COALESCE((SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM public.printing_job_lines l WHERE l.tenant_id = p_tenant_id), '[]'::jsonb),
    'stock_requests', COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.requested_at DESC) FROM public.printing_stock_requests s WHERE s.tenant_id = p_tenant_id), '[]'::jsonb),
    'inventory_items', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'item_code', i.item_code, 'name', i.name, 'unit_of_measure', i.unit_of_measure, 'quantity_on_hand', i.quantity_on_hand) ORDER BY i.name)
      FROM public.inventory_items i WHERE i.tenant_id = p_tenant_id AND app_security.has_permission(p_tenant_id, 'inventory.manage')), '[]'::jsonb),
    'monthly_jobs', COALESCE((SELECT jsonb_agg(jsonb_build_object('month', month_key, 'job_count', job_count, 'operational_value_kes', operational_value) ORDER BY month_key DESC)
      FROM (SELECT date_trunc('month', submitted_at)::date AS month_key, count(*) AS job_count,
          sum(total_amount_kes) AS operational_value
        FROM public.printing_job_cards WHERE tenant_id = p_tenant_id
        GROUP BY date_trunc('month', submitted_at)::date) trend), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_printing_service_rate(
  p_tenant_id UUID, p_service_code TEXT, p_description TEXT, p_unit TEXT,
  p_rate_kes NUMERIC, p_inventory_item_id UUID DEFAULT NULL, p_stock_quantity_per_unit NUMERIC DEFAULT 0
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'printing.rates.manage') THEN
    RAISE EXCEPTION 'Active printing.rates.manage access is required.';
  END IF;
  INSERT INTO public.printing_service_rates(tenant_id, service_code, description, unit,
    rate_kes, inventory_item_id, stock_quantity_per_unit, updated_by)
  VALUES (p_tenant_id, p_service_code, trim(p_description), trim(p_unit), p_rate_kes,
    p_inventory_item_id, p_stock_quantity_per_unit, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_printing_service_rate(
  p_tenant_id UUID, p_rate_id UUID, p_rate_kes NUMERIC,
  p_inventory_item_id UUID, p_stock_quantity_per_unit NUMERIC, p_is_active BOOLEAN
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'printing.rates.manage') THEN
    RAISE EXCEPTION 'Active printing.rates.manage access is required.';
  END IF;
  UPDATE public.printing_service_rates SET rate_kes = p_rate_kes,
    inventory_item_id = p_inventory_item_id,
    stock_quantity_per_unit = p_stock_quantity_per_unit,
    is_active = p_is_active,
    updated_by = auth.uid(),
    updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_rate_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Printing service rate was not found.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_printing_job(
  p_tenant_id UUID, p_requester_name TEXT, p_requester_reference TEXT,
  p_department_name TEXT, p_description TEXT, p_lines JSONB
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_job_id UUID; v_number TEXT; v_total NUMERIC;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'printing.jobs.manage') THEN
    RAISE EXCEPTION 'Active printing.jobs.manage access is required.';
  END IF;
  IF length(trim(p_requester_name)) NOT BETWEEN 1 AND 180 THEN
    RAISE EXCEPTION 'A requester name is required.';
  END IF;
  IF p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
    RAISE EXCEPTION 'Job lines must be provided as an array.';
  END IF;
  IF jsonb_array_length(p_lines) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'A requester and between one and 100 job lines are required.';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_lines) AS item(rate_id UUID, quantity NUMERIC)
    WHERE item.rate_id IS NULL OR item.quantity IS NULL OR item.quantity <= 0 OR item.quantity > 100000) THEN
    RAISE EXCEPTION 'Job line rates or quantities are invalid.';
  END IF;
  IF EXISTS (SELECT item.rate_id FROM jsonb_to_recordset(p_lines) AS item(rate_id UUID, quantity NUMERIC)
    LEFT JOIN public.printing_service_rates rate ON rate.tenant_id = p_tenant_id
      AND rate.id = item.rate_id AND rate.is_active WHERE rate.id IS NULL) THEN
    RAISE EXCEPTION 'One or more selected print service rates are unavailable.';
  END IF;
  SELECT sum(item.quantity * rate.rate_kes) INTO v_total
  FROM jsonb_to_recordset(p_lines) AS item(rate_id UUID, quantity NUMERIC)
  JOIN public.printing_service_rates rate ON rate.tenant_id = p_tenant_id AND rate.id = item.rate_id;
  v_number := 'PR-' || to_char(clock_timestamp(), 'YYMMDD') || '-' || upper(substr(replace(uuid_generate_v4()::text, '-', ''), 1, 8));
  INSERT INTO public.printing_job_cards(tenant_id, job_number, requester_name, requester_reference,
    department_name, description, total_amount_kes, submitted_by)
  VALUES (p_tenant_id, v_number, trim(p_requester_name), NULLIF(trim(p_requester_reference), ''),
    NULLIF(trim(p_department_name), ''), NULLIF(trim(p_description), ''), v_total, auth.uid())
  RETURNING id INTO v_job_id;
  INSERT INTO public.printing_job_lines(tenant_id, job_id, service_rate_id, service_code,
    description, quantity, unit_rate_kes, line_total_kes, inventory_item_id, stock_quantity)
  SELECT p_tenant_id, v_job_id, rate.id, rate.service_code, rate.description,
    item.quantity, rate.rate_kes, item.quantity * rate.rate_kes, rate.inventory_item_id,
    item.quantity * rate.stock_quantity_per_unit
  FROM jsonb_to_recordset(p_lines) AS item(rate_id UUID, quantity NUMERIC)
  JOIN public.printing_service_rates rate ON rate.tenant_id = p_tenant_id AND rate.id = item.rate_id;
  RETURN v_job_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_printing_job_status(
  p_tenant_id UUID, p_job_id UUID, p_status TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_job public.printing_job_cards%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'printing.jobs.manage') THEN
    RAISE EXCEPTION 'Active printing.jobs.manage access is required.';
  END IF;
  SELECT * INTO v_job FROM public.printing_job_cards
    WHERE tenant_id = p_tenant_id AND id = p_job_id FOR UPDATE;
  IF NOT FOUND OR p_status NOT IN ('queued', 'in_progress', 'completed', 'collected', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid print job or target status.';
  END IF;
  IF NOT ((v_job.status = 'submitted' AND p_status IN ('queued', 'cancelled'))
      OR (v_job.status = 'queued' AND p_status IN ('in_progress', 'cancelled'))
      OR (v_job.status = 'in_progress' AND p_status IN ('completed', 'cancelled'))
      OR (v_job.status = 'completed' AND p_status = 'collected')) THEN
    RAISE EXCEPTION 'Print job status transition is not allowed.';
  END IF;
  UPDATE public.printing_job_cards SET status = p_status, updated_at = now(),
    completed_at = CASE WHEN p_status = 'completed' THEN now() ELSE completed_at END,
    collected_at = CASE WHEN p_status = 'collected' THEN now() ELSE collected_at END
  WHERE tenant_id = p_tenant_id AND id = p_job_id;
  IF p_status = 'completed' THEN
    INSERT INTO public.printing_stock_requests(tenant_id, job_id, inventory_item_id, quantity_requested, requested_by)
    SELECT p_tenant_id, p_job_id, line.inventory_item_id, sum(line.stock_quantity), auth.uid()
    FROM public.printing_job_lines line WHERE line.tenant_id = p_tenant_id
      AND line.job_id = p_job_id AND line.inventory_item_id IS NOT NULL AND line.stock_quantity > 0
    GROUP BY line.inventory_item_id
    ON CONFLICT (tenant_id, job_id, inventory_item_id) DO NOTHING;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.link_printing_stock_issue(
  p_tenant_id UUID, p_request_id UUID, p_stock_movement_id UUID
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_request public.printing_stock_requests%ROWTYPE;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required to confirm a stock issue.';
  END IF;
  SELECT * INTO v_request FROM public.printing_stock_requests
    WHERE tenant_id = p_tenant_id AND id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'requested' THEN RAISE EXCEPTION 'Stock request is not pending.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inventory_stock_movements movement
    WHERE movement.tenant_id = p_tenant_id AND movement.id = p_stock_movement_id
      AND movement.inventory_item_id = v_request.inventory_item_id
      AND movement.movement_type = 'issue' AND movement.status = 'approved'
      AND abs(movement.quantity_delta) = v_request.quantity_requested) THEN
    RAISE EXCEPTION 'Select an approved stock issue for the requested item and quantity.';
  END IF;
  UPDATE public.printing_stock_requests SET status = 'issued', stock_movement_id = p_stock_movement_id,
    issued_by = auth.uid(), issued_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_request_id;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.seed_events_operations_role_permissions()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_permission_codes TEXT[];
  v_permission_code TEXT;
BEGIN
  IF NEW.code = 'principal' THEN
    v_permission_codes := ARRAY[
      'events.view', 'events.proposals.submit', 'events.proposals.approve',
      'events.venues.manage', 'events.operations.manage', 'events.reports.view',
      'utilities.view', 'utilities.manage', 'utilities.readings.record', 'utilities.reports.view',
      'printing.view', 'printing.jobs.manage', 'printing.rates.manage', 'printing.reports.view'
    ];
  ELSIF NEW.code = 'events_coordinator' THEN
    v_permission_codes := ARRAY[
      'events.view', 'events.proposals.submit', 'events.venues.manage',
      'events.operations.manage', 'events.reports.view'
    ];
  ELSIF NEW.code = 'utilities_manager' THEN
    v_permission_codes := ARRAY[
      'utilities.view', 'utilities.manage', 'utilities.readings.record', 'utilities.reports.view'
    ];
  ELSIF NEW.code = 'printing_officer' THEN
    v_permission_codes := ARRAY['printing.view', 'printing.jobs.manage', 'printing.reports.view'];
  ELSIF NEW.code = 'storekeeper' THEN
    v_permission_codes := ARRAY[
      'printing.view', 'printing.jobs.manage', 'printing.rates.manage', 'printing.reports.view'
    ];
  ELSE
    RETURN NEW;
  END IF;

  FOREACH v_permission_code IN ARRAY v_permission_codes LOOP
    INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
    SELECT NEW.tenant_id, NEW.id, permission.id
    FROM public.permissions permission
    WHERE permission.code = v_permission_code
    ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER seed_events_operations_role_permissions
  AFTER INSERT ON public.tenant_roles
  FOR EACH ROW EXECUTE FUNCTION app_security.seed_events_operations_role_permissions();

CREATE OR REPLACE FUNCTION app_security.seed_facility_operations_permissions()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_permission_code TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.permissions
    WHERE id = NEW.permission_id AND code = 'institution.structure.manage') THEN
    RETURN NEW;
  END IF;
  FOREACH v_permission_code IN ARRAY ARRAY[
    'events.venues.manage', 'events.operations.manage', 'events.reports.view',
    'utilities.view', 'utilities.manage', 'utilities.readings.record', 'utilities.reports.view',
    'printing.view', 'printing.rates.manage', 'printing.reports.view'
  ] LOOP
    INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
    SELECT NEW.tenant_id, NEW.role_id, permission.id
    FROM public.permissions permission
    WHERE permission.code = v_permission_code
    ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER seed_facility_operations_permissions
  AFTER INSERT ON public.tenant_role_permissions
  FOR EACH ROW EXECUTE FUNCTION app_security.seed_facility_operations_permissions();

DO $$
DECLARE function_signature TEXT;
BEGIN
  FOREACH function_signature IN ARRAY ARRAY[
    'public.get_events_operations_dashboard(uuid)',
    'public.create_event_venue(uuid,text,text,text,integer,uuid,text)',
    'public.create_event_proposal(uuid,uuid,text,text,timestamp with time zone,timestamp with time zone,integer,text,text,numeric)',
    'public.decide_event_proposal(uuid,uuid,text,text)',
    'public.set_event_service_needs(uuid,uuid,jsonb)',
    'public.update_event_service_need(uuid,uuid,text,text)',
    'public.record_event_attendance(uuid,uuid,jsonb)',
    'public.get_event_venue_availability(uuid,uuid,timestamp with time zone,timestamp with time zone)',
    'public.get_utilities_dashboard(uuid)',
    'public.create_utility_provider(uuid,text,text,text,text)',
    'public.create_utility_meter(uuid,uuid,text,text,uuid,numeric,text)',
    'public.record_utility_meter_reading(uuid,uuid,date,numeric,text)',
    'public.record_utility_bill(uuid,uuid,date,date,numeric,uuid,text,numeric,date,text)',
    'public.get_printing_dashboard(uuid)',
    'public.create_printing_service_rate(uuid,text,text,text,numeric,uuid,numeric)',
    'public.update_printing_service_rate(uuid,uuid,numeric,uuid,numeric,boolean)',
    'public.create_printing_job(uuid,text,text,text,text,jsonb)',
    'public.update_printing_job_status(uuid,uuid,text)',
    'public.link_printing_stock_issue(uuid,uuid,uuid)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', function_signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', function_signature);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION app_security.seed_events_operations_role_permissions() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.seed_facility_operations_permissions() FROM PUBLIC, anon, authenticated;
