-- Tenant-scoped security operations and a separate, restricted health unit.
-- These permissions are intentionally not assigned to broad institution roles.
INSERT INTO public.permissions (code, module_code, action, description, is_sensitive)
VALUES
  ('security.operations.manage', 'institutions', 'security_operations_manage',
   'Manage institution security rosters, access registers, incidents, keys and patrols', true),
  ('health.records.manage', 'institutions', 'health_records_manage',
   'Manage private health unit service records, first-aid stock, referrals and emergencies', true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE public.security_staff_rosters (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  staff_profile_id UUID NOT NULL,
  duty_role VARCHAR(80) NOT NULL,
  post_id UUID,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, staff_profile_id),
  FOREIGN KEY (tenant_id, staff_profile_id) REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.security_posts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  post_code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  location VARCHAR(180) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, post_code)
);

ALTER TABLE public.security_staff_rosters
  ADD CONSTRAINT security_staff_rosters_post_fk
  FOREIGN KEY (tenant_id, post_id) REFERENCES public.security_posts(tenant_id, id) ON DELETE RESTRICT;

CREATE TABLE public.security_access_register (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  person_name VARCHAR(180) NOT NULL,
  person_type VARCHAR(24) NOT NULL CHECK (person_type IN ('visitor', 'contractor', 'delivery', 'other')),
  purpose VARCHAR(240) NOT NULL,
  vehicle_registration VARCHAR(32),
  entered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  exited_at TIMESTAMPTZ,
  registered_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (exited_at IS NULL OR exited_at >= entered_at)
);

CREATE TABLE public.security_incidents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  incident_type VARCHAR(80) NOT NULL,
  severity VARCHAR(20) NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  location VARCHAR(180) NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  summary TEXT NOT NULL,
  restricted_detail TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'investigating', 'resolved', 'closed')),
  reported_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.security_lost_property (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  item_description VARCHAR(500) NOT NULL,
  found_location VARCHAR(180) NOT NULL,
  found_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  owner_name VARCHAR(180),
  status VARCHAR(24) NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'claimed', 'disposed')),
  released_by UUID REFERENCES auth.users(id),
  released_at TIMESTAMPTZ,
  recorded_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.security_key_register (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  key_reference VARCHAR(80) NOT NULL,
  secured_location VARCHAR(180) NOT NULL,
  issued_to VARCHAR(180) NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_back_at TIMESTAMPTZ,
  returned_at TIMESTAMPTZ,
  issued_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (returned_at IS NULL OR returned_at >= issued_at)
);

CREATE TABLE public.security_patrol_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  patrol_route VARCHAR(180) NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ,
  observations TEXT NOT NULL,
  exceptions TEXT,
  recorded_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (completed_at IS NULL OR completed_at >= started_at)
);

CREATE TABLE public.security_emergency_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  emergency_type VARCHAR(80) NOT NULL,
  location VARCHAR(180) NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  response_summary TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'contained', 'closed')),
  recorded_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.health_unit_visits (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  visitor_type VARCHAR(20) NOT NULL CHECK (visitor_type IN ('student', 'staff', 'visitor')),
  visitor_label VARCHAR(180) NOT NULL,
  service_type VARCHAR(80) NOT NULL,
  basic_service_note VARCHAR(500) NOT NULL,
  referred BOOLEAN NOT NULL DEFAULT false,
  visited_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.health_first_aid_stock (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  inventory_item_id UUID,
  item_name VARCHAR(180) NOT NULL,
  lot_reference VARCHAR(80) NOT NULL,
  quantity NUMERIC(10, 2) NOT NULL CHECK (quantity >= 0),
  unit_of_measure VARCHAR(30) NOT NULL DEFAULT 'units',
  expires_on DATE NOT NULL,
  recorded_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, inventory_item_id) REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.health_referrals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  person_label VARCHAR(180) NOT NULL,
  destination VARCHAR(180) NOT NULL,
  referral_reason VARCHAR(500) NOT NULL,
  referred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'cancelled')),
  recorded_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.health_emergency_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  person_label VARCHAR(180) NOT NULL,
  emergency_type VARCHAR(80) NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  response_summary VARCHAR(500) NOT NULL,
  referred BOOLEAN NOT NULL DEFAULT false,
  recorded_by UUID NOT NULL REFERENCES auth.users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE INDEX security_access_active_idx ON public.security_access_register (tenant_id, entered_at DESC) WHERE exited_at IS NULL;
CREATE INDEX security_incidents_recent_idx ON public.security_incidents (tenant_id, occurred_at DESC);
CREATE INDEX security_keys_due_idx ON public.security_key_register (tenant_id, due_back_at) WHERE returned_at IS NULL;
CREATE INDEX health_visits_recent_idx ON public.health_unit_visits (tenant_id, visited_at DESC);
CREATE INDEX health_stock_expiry_idx ON public.health_first_aid_stock (tenant_id, expires_on);
CREATE INDEX health_referrals_open_idx ON public.health_referrals (tenant_id, referred_at DESC) WHERE status = 'open';

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'security_staff_rosters', 'security_posts', 'security_access_register',
    'security_incidents', 'security_lost_property', 'security_key_register',
    'security_patrol_records', 'security_emergency_records'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', v_table);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', v_table);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (app_security.is_tenant_member(tenant_id) AND app_security.has_permission(tenant_id, ''security.operations.manage''))',
      v_table || '_read', v_table);
  END LOOP;

  FOREACH v_table IN ARRAY ARRAY[
    'health_unit_visits', 'health_first_aid_stock', 'health_referrals', 'health_emergency_records'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon', v_table);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', v_table);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (app_security.is_tenant_member(tenant_id) AND app_security.has_permission(tenant_id, ''health.records.manage''))',
      v_table || '_read', v_table);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_security_operations_dashboard(p_tenant_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_result JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN
    RAISE EXCEPTION 'Security operations permission is required.';
  END IF;
  SELECT jsonb_build_object(
    'staff', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', roster.id, 'staff_profile_id', roster.staff_profile_id, 'staff_name', staff.first_name || ' ' || staff.last_name,
      'staff_number', staff.staff_number, 'duty_role', roster.duty_role, 'post_id', roster.post_id,
      'post_name', post.name, 'is_active', roster.is_active
    ) ORDER BY staff.last_name) FROM public.security_staff_rosters roster
      JOIN public.staff_profiles staff ON staff.tenant_id = roster.tenant_id AND staff.id = roster.staff_profile_id
      LEFT JOIN public.security_posts post ON post.tenant_id = roster.tenant_id AND post.id = roster.post_id
      WHERE roster.tenant_id = p_tenant_id), '[]'::jsonb),
    'available_staff', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', staff.id, 'staff_number', staff.staff_number, 'name', staff.first_name || ' ' || staff.last_name,
      'job_title', staff.job_title
    ) ORDER BY staff.last_name) FROM public.staff_profiles staff
      WHERE staff.tenant_id = p_tenant_id AND staff.status IN ('active', 'on_leave')), '[]'::jsonb),
    'posts', COALESCE((SELECT jsonb_agg(to_jsonb(post) - 'tenant_id' ORDER BY post.name)
      FROM public.security_posts post WHERE post.tenant_id = p_tenant_id), '[]'::jsonb),
    'access_register', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.entered_at DESC)
      FROM public.security_access_register record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'incidents', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.occurred_at DESC)
      FROM public.security_incidents record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'lost_property', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.found_at DESC)
      FROM public.security_lost_property record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'keys', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.issued_at DESC)
      FROM public.security_key_register record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'patrols', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.started_at DESC)
      FROM public.security_patrol_records record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'emergencies', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.occurred_at DESC)
      FROM public.security_emergency_records record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb)
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_security_post(
  p_tenant_id UUID, p_post_code TEXT, p_name TEXT, p_location TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  IF length(trim(p_post_code)) = 0 OR length(trim(p_name)) = 0 OR length(trim(p_location)) = 0 THEN RAISE EXCEPTION 'Post code, name and location are required.'; END IF;
  INSERT INTO public.security_posts(tenant_id, post_code, name, location) VALUES (p_tenant_id, trim(p_post_code), trim(p_name), trim(p_location)) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_security_roster_entry(
  p_tenant_id UUID, p_staff_profile_id UUID, p_duty_role TEXT, p_post_id UUID DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  IF length(trim(p_duty_role)) = 0 THEN RAISE EXCEPTION 'Duty role is required.'; END IF;
  INSERT INTO public.security_staff_rosters(tenant_id, staff_profile_id, duty_role, post_id)
  VALUES (p_tenant_id, p_staff_profile_id, trim(p_duty_role), p_post_id) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_security_access_record(
  p_tenant_id UUID, p_person_name TEXT, p_person_type TEXT, p_purpose TEXT, p_vehicle_registration TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  INSERT INTO public.security_access_register(tenant_id, person_name, person_type, purpose, vehicle_registration, registered_by)
  VALUES (p_tenant_id, trim(p_person_name), p_person_type, trim(p_purpose), nullif(trim(p_vehicle_registration), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.close_security_access_record(p_tenant_id UUID, p_record_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  UPDATE public.security_access_register SET exited_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_record_id AND exited_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Active access record not found.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_security_incident(
  p_tenant_id UUID, p_incident_type TEXT, p_severity TEXT, p_location TEXT, p_occurred_at TIMESTAMPTZ, p_summary TEXT, p_restricted_detail TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  INSERT INTO public.security_incidents(tenant_id, incident_type, severity, location, occurred_at, summary, restricted_detail, reported_by)
  VALUES (p_tenant_id, trim(p_incident_type), p_severity, trim(p_location), p_occurred_at, trim(p_summary), nullif(trim(p_restricted_detail), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_security_lost_property(
  p_tenant_id UUID, p_item_description TEXT, p_found_location TEXT, p_owner_name TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  INSERT INTO public.security_lost_property(tenant_id, item_description, found_location, owner_name, recorded_by)
  VALUES (p_tenant_id, trim(p_item_description), trim(p_found_location), nullif(trim(p_owner_name), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_security_key_record(
  p_tenant_id UUID, p_key_reference TEXT, p_secured_location TEXT, p_issued_to TEXT, p_due_back_at TIMESTAMPTZ DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  INSERT INTO public.security_key_register(tenant_id, key_reference, secured_location, issued_to, due_back_at, issued_by)
  VALUES (p_tenant_id, trim(p_key_reference), trim(p_secured_location), trim(p_issued_to), p_due_back_at, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.return_security_key(p_tenant_id UUID, p_record_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  UPDATE public.security_key_register SET returned_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_record_id AND returned_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Outstanding key record not found.'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_security_patrol_record(
  p_tenant_id UUID, p_patrol_route TEXT, p_started_at TIMESTAMPTZ, p_completed_at TIMESTAMPTZ, p_observations TEXT, p_exceptions TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  INSERT INTO public.security_patrol_records(tenant_id, patrol_route, started_at, completed_at, observations, exceptions, recorded_by)
  VALUES (p_tenant_id, trim(p_patrol_route), p_started_at, p_completed_at, trim(p_observations), nullif(trim(p_exceptions), ''), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_security_emergency_record(
  p_tenant_id UUID, p_emergency_type TEXT, p_location TEXT, p_occurred_at TIMESTAMPTZ, p_response_summary TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'security.operations.manage') THEN RAISE EXCEPTION 'Security operations permission is required.'; END IF;
  INSERT INTO public.security_emergency_records(tenant_id, emergency_type, location, occurred_at, response_summary, recorded_by)
  VALUES (p_tenant_id, trim(p_emergency_type), trim(p_location), p_occurred_at, trim(p_response_summary), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_health_unit_dashboard(p_tenant_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_result JSONB;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'health.records.manage') THEN RAISE EXCEPTION 'Explicit health.records.manage permission is required.'; END IF;
  SELECT jsonb_build_object(
    'visits', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.visited_at DESC) FROM public.health_unit_visits record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'inventory_items', COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id', item.id, 'item_code', item.item_code, 'name', item.name, 'unit_of_measure', item.unit_of_measure
    ) ORDER BY item.name) FROM public.inventory_items item
      WHERE item.tenant_id = p_tenant_id AND item.is_fixed_asset = false), '[]'::jsonb),
    'stock', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.expires_on) FROM public.health_first_aid_stock record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'referrals', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.referred_at DESC) FROM public.health_referrals record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'emergencies', COALESCE((SELECT jsonb_agg(to_jsonb(record) - 'tenant_id' ORDER BY record.occurred_at DESC) FROM public.health_emergency_records record WHERE record.tenant_id = p_tenant_id), '[]'::jsonb),
    'metrics', jsonb_build_object(
      'visits_today', (SELECT count(*) FROM public.health_unit_visits WHERE tenant_id = p_tenant_id AND visited_at >= date_trunc('day', now())),
      'open_referrals', (SELECT count(*) FROM public.health_referrals WHERE tenant_id = p_tenant_id AND status = 'open'),
      'emergencies_30d', (SELECT count(*) FROM public.health_emergency_records WHERE tenant_id = p_tenant_id AND occurred_at >= now() - interval '30 days'),
      'stock_expiring_30d', (SELECT count(*) FROM public.health_first_aid_stock WHERE tenant_id = p_tenant_id AND expires_on >= current_date AND expires_on <= current_date + 30),
      'stock_expired', (SELECT count(*) FROM public.health_first_aid_stock WHERE tenant_id = p_tenant_id AND expires_on < current_date)
    )
  ) INTO v_result;
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_health_unit_visit(
  p_tenant_id UUID, p_visitor_type TEXT, p_visitor_label TEXT, p_service_type TEXT, p_basic_service_note TEXT, p_referred BOOLEAN DEFAULT false
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'health.records.manage') THEN RAISE EXCEPTION 'Explicit health.records.manage permission is required.'; END IF;
  INSERT INTO public.health_unit_visits(tenant_id, visitor_type, visitor_label, service_type, basic_service_note, referred, recorded_by)
  VALUES (p_tenant_id, p_visitor_type, trim(p_visitor_label), trim(p_service_type), trim(p_basic_service_note), p_referred, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_health_first_aid_stock(
  p_tenant_id UUID, p_inventory_item_id UUID, p_item_name TEXT, p_lot_reference TEXT, p_quantity NUMERIC, p_unit_of_measure TEXT, p_expires_on DATE
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'health.records.manage') THEN RAISE EXCEPTION 'Explicit health.records.manage permission is required.'; END IF;
  INSERT INTO public.health_first_aid_stock(tenant_id, inventory_item_id, item_name, lot_reference, quantity, unit_of_measure, expires_on, recorded_by)
  VALUES (p_tenant_id, p_inventory_item_id, trim(p_item_name), trim(p_lot_reference), p_quantity, trim(p_unit_of_measure), p_expires_on, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_health_referral(
  p_tenant_id UUID, p_person_label TEXT, p_destination TEXT, p_referral_reason TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'health.records.manage') THEN RAISE EXCEPTION 'Explicit health.records.manage permission is required.'; END IF;
  INSERT INTO public.health_referrals(tenant_id, person_label, destination, referral_reason, recorded_by)
  VALUES (p_tenant_id, trim(p_person_label), trim(p_destination), trim(p_referral_reason), auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_health_emergency(
  p_tenant_id UUID, p_person_label TEXT, p_emergency_type TEXT, p_occurred_at TIMESTAMPTZ, p_response_summary TEXT, p_referred BOOLEAN DEFAULT false
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app_security AS $$
DECLARE v_id UUID;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id) OR NOT app_security.has_permission(p_tenant_id, 'health.records.manage') THEN RAISE EXCEPTION 'Explicit health.records.manage permission is required.'; END IF;
  INSERT INTO public.health_emergency_records(tenant_id, person_label, emergency_type, occurred_at, response_summary, referred, recorded_by)
  VALUES (p_tenant_id, trim(p_person_label), trim(p_emergency_type), p_occurred_at, trim(p_response_summary), p_referred, auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_security_operations_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_security_post(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_security_roster_entry(UUID, UUID, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_security_access_record(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_security_access_record(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_security_incident(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_security_lost_property(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_security_key_record(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.return_security_key(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_security_patrol_record(UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_security_emergency_record(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_health_unit_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_health_unit_visit(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_health_first_aid_stock(UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_health_referral(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_health_emergency(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_security_operations_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_security_post(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_security_roster_entry(UUID, UUID, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_security_access_record(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_security_access_record(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_security_incident(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_security_lost_property(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_security_key_record(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.return_security_key(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_security_patrol_record(UUID, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_security_emergency_record(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_health_unit_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_health_unit_visit(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_health_first_aid_stock(UUID, UUID, TEXT, TEXT, NUMERIC, TEXT, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_health_referral(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_health_emergency(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, BOOLEAN) TO authenticated;
