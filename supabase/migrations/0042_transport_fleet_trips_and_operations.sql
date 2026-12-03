-- ============================================================================
-- EduCore IMS - Migration 0042: Transport Fleet, Trips & Operations
-- ============================================================================

CREATE TABLE public.transport_vehicles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  registration_number VARCHAR(24) NOT NULL,
  make VARCHAR(80) NOT NULL,
  model VARCHAR(80) NOT NULL,
  seat_capacity INTEGER NOT NULL CHECK (seat_capacity BETWEEN 1 AND 100),
  odometer_km NUMERIC(12, 1) NOT NULL DEFAULT 0 CHECK (odometer_km >= 0),
  status VARCHAR(16) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'maintenance', 'retired')),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, registration_number),
  CHECK (length(trim(registration_number)) BETWEEN 2 AND 24),
  CHECK (length(trim(make)) BETWEEN 1 AND 80),
  CHECK (length(trim(model)) BETWEEN 1 AND 80),
  CHECK (length(trim(notes)) <= 1500)
);

CREATE TABLE public.transport_trips (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  requester_staff_id UUID NOT NULL,
  purpose TEXT NOT NULL CHECK (length(trim(purpose)) BETWEEN 3 AND 1500),
  origin VARCHAR(200) NOT NULL CHECK (length(trim(origin)) BETWEEN 2 AND 200),
  destination VARCHAR(200) NOT NULL CHECK (length(trim(destination)) BETWEEN 2 AND 200),
  passenger_count INTEGER NOT NULL CHECK (passenger_count BETWEEN 1 AND 100),
  planned_departure_at TIMESTAMPTZ NOT NULL,
  planned_return_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'approved', 'rejected', 'in_progress', 'completed', 'cancelled')),
  decision_note TEXT,
  decided_by UUID REFERENCES public.user_profiles(id),
  decided_at TIMESTAMPTZ,
  cancellation_note TEXT,
  cancelled_by UUID REFERENCES public.user_profiles(id),
  cancelled_at TIMESTAMPTZ,
  vehicle_id UUID,
  driver_staff_id UUID,
  departure_odometer_km NUMERIC(12, 1) CHECK (departure_odometer_km IS NULL OR departure_odometer_km >= 0),
  return_odometer_km NUMERIC(12, 1) CHECK (return_odometer_km IS NULL OR return_odometer_km >= 0),
  requested_by UUID NOT NULL REFERENCES public.user_profiles(id),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, requester_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, vehicle_id)
    REFERENCES public.transport_vehicles(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, driver_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  CHECK (planned_return_at > planned_departure_at),
  CHECK (
    (status IN ('requested', 'rejected', 'cancelled') AND vehicle_id IS NULL AND driver_staff_id IS NULL)
    OR (status IN ('approved', 'in_progress', 'completed') AND vehicle_id IS NOT NULL AND driver_staff_id IS NOT NULL)
  ),
  CHECK (
    (status IN ('in_progress', 'completed') AND departure_odometer_km IS NOT NULL)
    OR (status NOT IN ('in_progress', 'completed') AND departure_odometer_km IS NULL)
  ),
  CHECK (
    (status = 'completed' AND return_odometer_km IS NOT NULL AND completed_at IS NOT NULL)
    OR (status <> 'completed' AND return_odometer_km IS NULL AND completed_at IS NULL)
  ),
  CHECK (
    (status = 'cancelled' AND length(trim(cancellation_note)) BETWEEN 3 AND 1500
      AND cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL)
    OR (status <> 'cancelled' AND cancellation_note IS NULL
      AND cancelled_by IS NULL AND cancelled_at IS NULL)
  ),
  CHECK (return_odometer_km IS NULL OR departure_odometer_km IS NULL OR return_odometer_km >= departure_odometer_km)
);

CREATE TABLE public.transport_fuel_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL,
  trip_id UUID,
  recorded_at TIMESTAMPTZ NOT NULL,
  odometer_km NUMERIC(12, 1) NOT NULL CHECK (odometer_km >= 0),
  fuel_type VARCHAR(24) NOT NULL
    CHECK (fuel_type IN ('petrol', 'diesel', 'electric_charge', 'other')),
  quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0 AND quantity <= 100000),
  total_cost_kes NUMERIC(12, 2) NOT NULL CHECK (total_cost_kes >= 0 AND total_cost_kes <= 1000000000),
  vendor VARCHAR(160) NOT NULL DEFAULT '',
  receipt_reference VARCHAR(120) NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, vehicle_id)
    REFERENCES public.transport_vehicles(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, trip_id)
    REFERENCES public.transport_trips(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(trim(vendor)) <= 160),
  CHECK (length(trim(receipt_reference)) <= 120),
  CHECK (length(trim(notes)) <= 1500)
);

CREATE TABLE public.transport_vehicle_maintenance (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  vehicle_id UUID NOT NULL,
  service_date DATE NOT NULL,
  service_type VARCHAR(100) NOT NULL CHECK (length(trim(service_type)) BETWEEN 2 AND 100),
  odometer_km NUMERIC(12, 1) NOT NULL CHECK (odometer_km >= 0),
  cost_kes NUMERIC(12, 2) NOT NULL CHECK (cost_kes >= 0 AND cost_kes <= 1000000000),
  vendor VARCHAR(160) NOT NULL DEFAULT '',
  notes TEXT NOT NULL CHECK (length(trim(notes)) BETWEEN 3 AND 2000),
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, vehicle_id)
    REFERENCES public.transport_vehicles(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(trim(vendor)) <= 160)
);

CREATE INDEX idx_transport_vehicles_status
  ON public.transport_vehicles(tenant_id, status, registration_number);
CREATE INDEX idx_transport_trips_queue
  ON public.transport_trips(tenant_id, status, planned_departure_at);
CREATE INDEX idx_transport_trip_vehicle_schedule
  ON public.transport_trips(tenant_id, vehicle_id, planned_departure_at, planned_return_at)
  WHERE status IN ('approved', 'in_progress');
CREATE INDEX idx_transport_fuel_recent
  ON public.transport_fuel_records(tenant_id, vehicle_id, recorded_at DESC);
CREATE INDEX idx_transport_maintenance_recent
  ON public.transport_vehicle_maintenance(tenant_id, vehicle_id, service_date DESC);

ALTER TABLE public.transport_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_fuel_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transport_vehicle_maintenance ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.transport_vehicles, public.transport_trips,
  public.transport_fuel_records, public.transport_vehicle_maintenance
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.require_transport_manager(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.has_permission(p_tenant_id, 'institution.structure.manage') THEN
    RAISE EXCEPTION 'Active institution.structure.manage access is required.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_transport_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);

  SELECT jsonb_build_object(
    'vehicles', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', vehicle.id, 'registration_number', vehicle.registration_number,
        'make', vehicle.make, 'model', vehicle.model, 'seat_capacity', vehicle.seat_capacity,
        'odometer_km', vehicle.odometer_km, 'status', vehicle.status, 'notes', vehicle.notes,
        'created_at', vehicle.created_at, 'updated_at', vehicle.updated_at
      ) ORDER BY vehicle.registration_number)
      FROM public.transport_vehicles vehicle
      WHERE vehicle.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'staff', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', staff.id, 'staff_number', staff.staff_number, 'first_name', staff.first_name,
        'last_name', staff.last_name, 'job_title', staff.job_title
      ) ORDER BY staff.first_name, staff.last_name)
      FROM public.staff_profiles staff
      WHERE staff.tenant_id = p_tenant_id AND staff.status = 'active'
    ), '[]'::JSONB),
    'trips', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', trip.id, 'requester_staff_id', trip.requester_staff_id,
        'requester_name', concat(requester.first_name, ' ', requester.last_name),
        'purpose', trip.purpose, 'origin', trip.origin, 'destination', trip.destination,
        'passenger_count', trip.passenger_count,
        'planned_departure_at', trip.planned_departure_at,
        'planned_return_at', trip.planned_return_at, 'status', trip.status,
        'decision_note', trip.decision_note, 'vehicle_id', trip.vehicle_id,
        'cancellation_note', trip.cancellation_note, 'cancelled_at', trip.cancelled_at,
        'registration_number', vehicle.registration_number, 'driver_staff_id', trip.driver_staff_id,
        'driver_name', CASE WHEN driver.id IS NULL THEN NULL ELSE concat(driver.first_name, ' ', driver.last_name) END,
        'departure_odometer_km', trip.departure_odometer_km,
        'return_odometer_km', trip.return_odometer_km, 'requested_at', trip.requested_at,
        'started_at', trip.started_at, 'completed_at', trip.completed_at
      ) ORDER BY trip.requested_at DESC)
      FROM public.transport_trips trip
      JOIN public.staff_profiles requester
        ON requester.tenant_id = trip.tenant_id AND requester.id = trip.requester_staff_id
      LEFT JOIN public.transport_vehicles vehicle
        ON vehicle.tenant_id = trip.tenant_id AND vehicle.id = trip.vehicle_id
      LEFT JOIN public.staff_profiles driver
        ON driver.tenant_id = trip.tenant_id AND driver.id = trip.driver_staff_id
      WHERE trip.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'fuel_records', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', fuel.id, 'vehicle_id', fuel.vehicle_id,
        'registration_number', vehicle.registration_number, 'trip_id', fuel.trip_id,
        'recorded_at', fuel.recorded_at, 'odometer_km', fuel.odometer_km,
        'fuel_type', fuel.fuel_type, 'quantity', fuel.quantity,
        'total_cost_kes', fuel.total_cost_kes, 'vendor', fuel.vendor,
        'receipt_reference', fuel.receipt_reference, 'notes', fuel.notes,
        'recorded_by', fuel.recorded_by
      ) ORDER BY fuel.recorded_at DESC)
      FROM public.transport_fuel_records fuel
      JOIN public.transport_vehicles vehicle
        ON vehicle.tenant_id = fuel.tenant_id AND vehicle.id = fuel.vehicle_id
      WHERE fuel.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'maintenance', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', maintenance.id, 'vehicle_id', maintenance.vehicle_id,
        'registration_number', vehicle.registration_number,
        'service_date', maintenance.service_date, 'service_type', maintenance.service_type,
        'odometer_km', maintenance.odometer_km, 'cost_kes', maintenance.cost_kes,
        'vendor', maintenance.vendor, 'notes', maintenance.notes,
        'recorded_by', maintenance.recorded_by, 'created_at', maintenance.created_at
      ) ORDER BY maintenance.service_date DESC, maintenance.created_at DESC)
      FROM public.transport_vehicle_maintenance maintenance
      JOIN public.transport_vehicles vehicle
        ON vehicle.tenant_id = maintenance.tenant_id AND vehicle.id = maintenance.vehicle_id
      WHERE maintenance.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'utilization', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'vehicle_id', vehicle.id, 'registration_number', vehicle.registration_number,
        'completed_trips_30d', (
          SELECT count(*) FROM public.transport_trips trip
          WHERE trip.tenant_id = vehicle.tenant_id AND trip.vehicle_id = vehicle.id
            AND trip.status = 'completed' AND trip.completed_at >= now() - interval '30 days'
        ),
        'distance_km_30d', COALESCE((
          SELECT sum(trip.return_odometer_km - trip.departure_odometer_km)
          FROM public.transport_trips trip
          WHERE trip.tenant_id = vehicle.tenant_id AND trip.vehicle_id = vehicle.id
            AND trip.status = 'completed' AND trip.completed_at >= now() - interval '30 days'
        ), 0),
        'fuel_cost_kes_30d', COALESCE((
          SELECT sum(fuel.total_cost_kes)
          FROM public.transport_fuel_records fuel
          WHERE fuel.tenant_id = vehicle.tenant_id AND fuel.vehicle_id = vehicle.id
            AND fuel.recorded_at >= now() - interval '30 days'
        ), 0),
        'active_trips', (
          SELECT count(*) FROM public.transport_trips trip
          WHERE trip.tenant_id = vehicle.tenant_id AND trip.vehicle_id = vehicle.id
            AND trip.status IN ('approved', 'in_progress')
        )
      ) ORDER BY vehicle.registration_number)
      FROM public.transport_vehicles vehicle
      WHERE vehicle.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  ) INTO v_result;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.dashboard_viewed', 'institutions',
    'transport_dashboard', jsonb_build_object('period_days', 30)
  );
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_transport_vehicle(
  p_tenant_id UUID,
  p_registration_number TEXT,
  p_make TEXT,
  p_model TEXT,
  p_seat_capacity INTEGER,
  p_odometer_km NUMERIC,
  p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  IF length(trim(coalesce(p_registration_number, ''))) NOT BETWEEN 2 AND 24
     OR length(trim(coalesce(p_make, ''))) NOT BETWEEN 1 AND 80
     OR length(trim(coalesce(p_model, ''))) NOT BETWEEN 1 AND 80
     OR p_seat_capacity IS NULL OR p_seat_capacity NOT BETWEEN 1 AND 100
     OR p_odometer_km IS NULL OR p_odometer_km < 0 OR p_odometer_km > 999999999
     OR length(trim(coalesce(p_notes, ''))) > 1500 THEN
    RAISE EXCEPTION 'Enter a valid registration, vehicle details, capacity, odometer, and notes.';
  END IF;
  INSERT INTO public.transport_vehicles (
    tenant_id, registration_number, make, model, seat_capacity, odometer_km, notes, created_by
  ) VALUES (
    p_tenant_id, upper(trim(p_registration_number)), trim(p_make), trim(p_model),
    p_seat_capacity, p_odometer_km, trim(coalesce(p_notes, '')), auth.uid()
  ) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.vehicle_registered', 'institutions',
    'transport_vehicle', v_id, jsonb_build_object(
      'registration_number', upper(trim(p_registration_number)), 'make', trim(p_make),
      'model', trim(p_model), 'seat_capacity', p_seat_capacity, 'odometer_km', p_odometer_km
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_transport_vehicle_status(
  p_tenant_id UUID,
  p_vehicle_id UUID,
  p_status TEXT,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vehicle public.transport_vehicles%ROWTYPE;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::TEXT, 0));
  SELECT * INTO v_vehicle FROM public.transport_vehicles
  WHERE tenant_id = p_tenant_id AND id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle not found in this institution.'; END IF;
  IF p_status NOT IN ('active', 'maintenance', 'retired')
     OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Select a valid vehicle status and provide a reason for the change.';
  END IF;
  IF p_status <> 'active' AND EXISTS (
    SELECT 1 FROM public.transport_trips
    WHERE tenant_id = p_tenant_id AND vehicle_id = p_vehicle_id
      AND status IN ('approved', 'in_progress')
  ) THEN
    RAISE EXCEPTION 'A vehicle assigned to an approved or active trip cannot be taken out of service.';
  END IF;
  UPDATE public.transport_vehicles SET status = p_status, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_vehicle_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.vehicle_status_changed', 'institutions',
    'transport_vehicle', p_vehicle_id,
    jsonb_build_object('status', v_vehicle.status),
    jsonb_build_object('status', p_status), trim(p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_transport_trip_request(
  p_tenant_id UUID,
  p_requester_staff_id UUID,
  p_purpose TEXT,
  p_origin TEXT,
  p_destination TEXT,
  p_passenger_count INTEGER,
  p_planned_departure_at TIMESTAMPTZ,
  p_planned_return_at TIMESTAMPTZ
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  IF NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_requester_staff_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Select an active staff member as the trip requester.';
  END IF;
  IF length(trim(coalesce(p_purpose, ''))) NOT BETWEEN 3 AND 1500
     OR length(trim(coalesce(p_origin, ''))) NOT BETWEEN 2 AND 200
     OR length(trim(coalesce(p_destination, ''))) NOT BETWEEN 2 AND 200
     OR p_passenger_count IS NULL OR p_passenger_count NOT BETWEEN 1 AND 100
     OR p_planned_departure_at IS NULL OR p_planned_return_at IS NULL
     OR p_planned_return_at <= p_planned_departure_at
     OR p_planned_departure_at < now() - interval '1 minute'
     OR p_planned_return_at > p_planned_departure_at + interval '30 days' THEN
    RAISE EXCEPTION 'Enter a valid purpose, route, passenger count, and future trip schedule.';
  END IF;
  INSERT INTO public.transport_trips (
    tenant_id, requester_staff_id, purpose, origin, destination, passenger_count,
    planned_departure_at, planned_return_at, requested_by
  ) VALUES (
    p_tenant_id, p_requester_staff_id, trim(p_purpose), trim(p_origin), trim(p_destination),
    p_passenger_count, p_planned_departure_at, p_planned_return_at, auth.uid()
  ) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.trip_requested', 'institutions',
    'transport_trip', v_id, jsonb_build_object(
      'requester_staff_id', p_requester_staff_id, 'origin', trim(p_origin),
      'destination', trim(p_destination), 'passenger_count', p_passenger_count,
      'planned_departure_at', p_planned_departure_at, 'planned_return_at', p_planned_return_at
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_transport_trip(
  p_tenant_id UUID,
  p_trip_id UUID,
  p_approve BOOLEAN,
  p_vehicle_id UUID,
  p_driver_staff_id UUID,
  p_decision_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip public.transport_trips%ROWTYPE;
  v_vehicle public.transport_vehicles%ROWTYPE;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::TEXT, 0));
  SELECT * INTO v_trip FROM public.transport_trips
  WHERE tenant_id = p_tenant_id AND id = p_trip_id FOR UPDATE;
  IF NOT FOUND OR v_trip.status <> 'requested' THEN
    RAISE EXCEPTION 'Only a pending trip request can be decided.';
  END IF;
  IF p_approve IS NULL THEN
    RAISE EXCEPTION 'Choose whether to approve or reject the trip request.';
  END IF;
  IF v_trip.requested_by = auth.uid() OR EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = v_trip.requester_staff_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'A requester cannot decide their own trip request.';
  END IF;
  IF length(trim(coalesce(p_decision_note, ''))) NOT BETWEEN 3 AND 1500 THEN
    RAISE EXCEPTION 'Enter a decision note.';
  END IF;
  IF p_approve THEN
    SELECT * INTO v_vehicle FROM public.transport_vehicles
    WHERE tenant_id = p_tenant_id AND id = p_vehicle_id FOR UPDATE;
    IF NOT FOUND OR v_vehicle.status <> 'active' THEN
      RAISE EXCEPTION 'Select an active vehicle.';
    END IF;
    IF v_vehicle.seat_capacity < v_trip.passenger_count THEN
      RAISE EXCEPTION 'Selected vehicle does not have enough passenger seats.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.staff_profiles
      WHERE tenant_id = p_tenant_id AND id = p_driver_staff_id AND status = 'active'
    ) THEN
      RAISE EXCEPTION 'Select an active staff driver.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.transport_trips trip
      WHERE trip.tenant_id = p_tenant_id
        AND trip.status IN ('approved', 'in_progress')
        AND (trip.vehicle_id = p_vehicle_id OR trip.driver_staff_id = p_driver_staff_id)
        AND (
          trip.status = 'in_progress'
          OR (
            trip.planned_departure_at < v_trip.planned_return_at
            AND trip.planned_return_at > v_trip.planned_departure_at
          )
        )
    ) THEN
      RAISE EXCEPTION 'The selected vehicle or driver is already assigned during this time.';
    END IF;
  ELSIF p_vehicle_id IS NOT NULL OR p_driver_staff_id IS NOT NULL THEN
    RAISE EXCEPTION 'A rejected trip must not include vehicle or driver assignments.';
  END IF;

  UPDATE public.transport_trips
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      vehicle_id = CASE WHEN p_approve THEN p_vehicle_id ELSE NULL END,
      driver_staff_id = CASE WHEN p_approve THEN p_driver_staff_id ELSE NULL END,
      decision_note = trim(p_decision_note), decided_by = auth.uid(), decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_trip_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(),
    CASE WHEN p_approve THEN 'transport.trip_approved' ELSE 'transport.trip_rejected' END,
    'institutions', 'transport_trip', p_trip_id,
    jsonb_build_object('status', v_trip.status),
    jsonb_build_object('status', CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      'vehicle_id', p_vehicle_id, 'driver_staff_id', p_driver_staff_id),
    trim(p_decision_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.start_transport_trip(
  p_tenant_id UUID,
  p_trip_id UUID,
  p_departure_odometer_km NUMERIC,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip public.transport_trips%ROWTYPE;
  v_vehicle public.transport_vehicles%ROWTYPE;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::TEXT, 0));
  SELECT * INTO v_trip FROM public.transport_trips
  WHERE tenant_id = p_tenant_id AND id = p_trip_id FOR UPDATE;
  IF NOT FOUND OR v_trip.status <> 'approved' THEN
    RAISE EXCEPTION 'Only an approved trip can be started.';
  END IF;
  SELECT * INTO v_vehicle FROM public.transport_vehicles
  WHERE tenant_id = p_tenant_id AND id = v_trip.vehicle_id FOR UPDATE;
  IF NOT FOUND OR v_vehicle.status <> 'active'
     OR p_departure_odometer_km IS NULL OR p_departure_odometer_km < v_vehicle.odometer_km
     OR p_departure_odometer_km > 999999999
     OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Enter a valid departure odometer and trip-start note for an active vehicle.';
  END IF;
  UPDATE public.transport_trips SET status = 'in_progress',
    departure_odometer_km = p_departure_odometer_km, started_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_trip_id;
  UPDATE public.transport_vehicles SET odometer_km = p_departure_odometer_km, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = v_vehicle.id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.trip_started', 'institutions',
    'transport_trip', p_trip_id,
    jsonb_build_object('departure_odometer_km', p_departure_odometer_km), trim(p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_transport_trip(
  p_tenant_id UUID,
  p_trip_id UUID,
  p_cancellation_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip public.transport_trips%ROWTYPE;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::TEXT, 0));
  SELECT * INTO v_trip FROM public.transport_trips
  WHERE tenant_id = p_tenant_id AND id = p_trip_id FOR UPDATE;
  IF NOT FOUND OR v_trip.status <> 'approved' THEN
    RAISE EXCEPTION 'Only an approved trip that has not started can be cancelled.';
  END IF;
  IF length(trim(coalesce(p_cancellation_note, ''))) NOT BETWEEN 3 AND 1500 THEN
    RAISE EXCEPTION 'Enter a reason for cancelling the trip.';
  END IF;
  UPDATE public.transport_trips
  SET status = 'cancelled', vehicle_id = NULL, driver_staff_id = NULL,
      cancellation_note = trim(p_cancellation_note), cancelled_by = auth.uid(),
      cancelled_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_trip_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.trip_cancelled', 'institutions',
    'transport_trip', p_trip_id,
    jsonb_build_object('status', v_trip.status, 'vehicle_id', v_trip.vehicle_id,
      'driver_staff_id', v_trip.driver_staff_id),
    jsonb_build_object('status', 'cancelled'), trim(p_cancellation_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_transport_trip(
  p_tenant_id UUID,
  p_trip_id UUID,
  p_return_odometer_km NUMERIC,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trip public.transport_trips%ROWTYPE;
  v_vehicle public.transport_vehicles%ROWTYPE;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::TEXT, 0));
  SELECT * INTO v_trip FROM public.transport_trips
  WHERE tenant_id = p_tenant_id AND id = p_trip_id FOR UPDATE;
  IF NOT FOUND OR v_trip.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Only an in-progress trip can be completed.';
  END IF;
  SELECT * INTO v_vehicle FROM public.transport_vehicles
  WHERE tenant_id = p_tenant_id AND id = v_trip.vehicle_id FOR UPDATE;
  IF p_return_odometer_km IS NULL
     OR p_return_odometer_km < v_trip.departure_odometer_km
     OR p_return_odometer_km < v_vehicle.odometer_km
     OR p_return_odometer_km > 999999999
     OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 1500 THEN
    RAISE EXCEPTION 'Return odometer cannot be below the departure or latest recorded mileage; enter a trip report.';
  END IF;
  UPDATE public.transport_trips SET status = 'completed',
    return_odometer_km = p_return_odometer_km, completed_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_trip_id;
  UPDATE public.transport_vehicles SET odometer_km = p_return_odometer_km, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = v_vehicle.id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.trip_completed', 'institutions',
    'transport_trip', p_trip_id,
    jsonb_build_object('return_odometer_km', p_return_odometer_km,
      'distance_km', p_return_odometer_km - v_trip.departure_odometer_km), trim(p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_transport_fuel(
  p_tenant_id UUID,
  p_vehicle_id UUID,
  p_trip_id UUID,
  p_recorded_at TIMESTAMPTZ,
  p_odometer_km NUMERIC,
  p_fuel_type TEXT,
  p_quantity NUMERIC,
  p_total_cost_kes NUMERIC,
  p_vendor TEXT,
  p_receipt_reference TEXT,
  p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vehicle public.transport_vehicles%ROWTYPE;
  v_trip public.transport_trips%ROWTYPE;
  v_id UUID;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::TEXT, 0));
  SELECT * INTO v_vehicle FROM public.transport_vehicles
  WHERE tenant_id = p_tenant_id AND id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle not found in this institution.'; END IF;
  IF p_trip_id IS NOT NULL THEN
    SELECT * INTO v_trip FROM public.transport_trips
    WHERE tenant_id = p_tenant_id AND id = p_trip_id AND vehicle_id = p_vehicle_id;
    IF NOT FOUND OR v_trip.status NOT IN ('approved', 'in_progress') THEN
      RAISE EXCEPTION 'Fuel must be linked to an assigned trip for this vehicle.';
    END IF;
  END IF;
  IF p_recorded_at IS NULL OR p_recorded_at > now() + interval '5 minutes'
     OR p_odometer_km IS NULL OR p_odometer_km < v_vehicle.odometer_km
     OR p_odometer_km > 999999999
     OR p_fuel_type NOT IN ('petrol', 'diesel', 'electric_charge', 'other')
     OR p_quantity IS NULL OR p_quantity <= 0 OR p_quantity > 100000
     OR p_total_cost_kes IS NULL OR p_total_cost_kes < 0 OR p_total_cost_kes > 1000000000
     OR length(trim(coalesce(p_vendor, ''))) > 160
     OR length(trim(coalesce(p_receipt_reference, ''))) > 120
     OR length(trim(coalesce(p_notes, ''))) > 1500 THEN
    RAISE EXCEPTION 'Enter valid fuel, cost, vendor, receipt, time, and non-decreasing odometer details.';
  END IF;
  INSERT INTO public.transport_fuel_records (
    tenant_id, vehicle_id, trip_id, recorded_at, odometer_km, fuel_type,
    quantity, total_cost_kes, vendor, receipt_reference, notes, recorded_by
  ) VALUES (
    p_tenant_id, p_vehicle_id, p_trip_id, p_recorded_at, p_odometer_km, p_fuel_type,
    p_quantity, p_total_cost_kes, trim(coalesce(p_vendor, '')),
    trim(coalesce(p_receipt_reference, '')), trim(coalesce(p_notes, '')), auth.uid()
  ) RETURNING id INTO v_id;
  UPDATE public.transport_vehicles SET odometer_km = greatest(odometer_km, p_odometer_km), updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_vehicle_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.fuel_recorded', 'institutions',
    'transport_fuel_record', v_id, jsonb_build_object(
      'vehicle_id', p_vehicle_id, 'trip_id', p_trip_id, 'fuel_type', p_fuel_type,
      'quantity', p_quantity, 'total_cost_kes', p_total_cost_kes, 'odometer_km', p_odometer_km
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_transport_maintenance(
  p_tenant_id UUID,
  p_vehicle_id UUID,
  p_service_date DATE,
  p_service_type TEXT,
  p_odometer_km NUMERIC,
  p_cost_kes NUMERIC,
  p_vendor TEXT,
  p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_vehicle public.transport_vehicles%ROWTYPE;
  v_id UUID;
BEGIN
  PERFORM app_security.require_transport_manager(p_tenant_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_tenant_id::TEXT, 0));
  SELECT * INTO v_vehicle FROM public.transport_vehicles
  WHERE tenant_id = p_tenant_id AND id = p_vehicle_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle not found in this institution.'; END IF;
  IF p_service_date IS NULL OR p_service_date > current_date
     OR length(trim(coalesce(p_service_type, ''))) NOT BETWEEN 2 AND 100
     OR p_odometer_km IS NULL OR p_odometer_km < 0 OR p_odometer_km > 999999999
     OR p_cost_kes IS NULL OR p_cost_kes < 0 OR p_cost_kes > 1000000000
     OR length(trim(coalesce(p_vendor, ''))) > 160
     OR length(trim(coalesce(p_notes, ''))) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'Enter valid service date, type, odometer, cost, vendor, and maintenance notes.';
  END IF;
  INSERT INTO public.transport_vehicle_maintenance (
    tenant_id, vehicle_id, service_date, service_type, odometer_km,
    cost_kes, vendor, notes, recorded_by
  ) VALUES (
    p_tenant_id, p_vehicle_id, p_service_date, trim(p_service_type),
    p_odometer_km, p_cost_kes, trim(coalesce(p_vendor, '')), trim(p_notes), auth.uid()
  ) RETURNING id INTO v_id;
  UPDATE public.transport_vehicles
  SET odometer_km = greatest(odometer_km, p_odometer_km), updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_vehicle_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'transport.maintenance_recorded', 'institutions',
    'transport_vehicle_maintenance', v_id, jsonb_build_object(
      'vehicle_id', p_vehicle_id, 'service_date', p_service_date,
      'service_type', trim(p_service_type), 'cost_kes', p_cost_kes, 'odometer_km', p_odometer_km
    )
  );
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.require_transport_manager(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_transport_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_transport_vehicle(UUID, TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_transport_vehicle_status(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_transport_trip_request(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_transport_trip(UUID, UUID, BOOLEAN, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.start_transport_trip(UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_transport_trip(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_transport_trip(UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_transport_fuel(UUID, UUID, UUID, TIMESTAMPTZ, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_transport_maintenance(UUID, UUID, DATE, TEXT, NUMERIC, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_transport_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_transport_vehicle(UUID, TEXT, TEXT, TEXT, INTEGER, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_transport_vehicle_status(UUID, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_transport_trip_request(UUID, UUID, TEXT, TEXT, TEXT, INTEGER, TIMESTAMPTZ, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_transport_trip(UUID, UUID, BOOLEAN, UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_transport_trip(UUID, UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_transport_trip(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_transport_trip(UUID, UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_transport_fuel(UUID, UUID, UUID, TIMESTAMPTZ, NUMERIC, TEXT, NUMERIC, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_transport_maintenance(UUID, UUID, DATE, TEXT, NUMERIC, NUMERIC, TEXT, TEXT) TO authenticated;
