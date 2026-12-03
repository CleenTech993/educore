-- ============================================================================
-- EduCore IMS - Migration 0043: ICT Assets, Helpdesk & Software Licenses
-- ============================================================================

CREATE TABLE public.ict_incident_categories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  category_code VARCHAR(40) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, category_code),
  CHECK (length(trim(category_code)) BETWEEN 2 AND 40),
  CHECK (length(trim(name)) BETWEEN 2 AND 120),
  CHECK (length(trim(description)) <= 1000)
);

CREATE TABLE public.ict_assets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  asset_tag VARCHAR(50) NOT NULL,
  asset_type VARCHAR(24) NOT NULL
    CHECK (asset_type IN ('computer', 'printer', 'network_equipment', 'mobile_device', 'server', 'other')),
  asset_name VARCHAR(160) NOT NULL,
  manufacturer VARCHAR(100) NOT NULL DEFAULT '',
  model VARCHAR(100) NOT NULL DEFAULT '',
  serial_number VARCHAR(120) NOT NULL DEFAULT '',
  device_hostname VARCHAR(120) NOT NULL DEFAULT '',
  ip_address INET,
  mac_address VARCHAR(17),
  network_segment VARCHAR(120) NOT NULL DEFAULT '',
  physical_location VARCHAR(200) NOT NULL,
  assigned_staff_id UUID,
  asset_condition VARCHAR(16) NOT NULL DEFAULT 'good'
    CHECK (asset_condition IN ('new', 'good', 'fair', 'poor')),
  status VARCHAR(16) NOT NULL DEFAULT 'in_service'
    CHECK (status IN ('in_service', 'under_repair', 'retired', 'disposed')),
  purchase_date DATE,
  purchase_cost_kes NUMERIC(12, 2) CHECK (purchase_cost_kes IS NULL OR purchase_cost_kes >= 0),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, asset_tag),
  FOREIGN KEY (tenant_id, assigned_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(trim(asset_tag)) BETWEEN 2 AND 50),
  CHECK (length(trim(asset_name)) BETWEEN 2 AND 160),
  CHECK (length(trim(manufacturer)) <= 100),
  CHECK (length(trim(model)) <= 100),
  CHECK (length(trim(serial_number)) <= 120),
  CHECK (length(trim(device_hostname)) <= 120),
  CHECK (mac_address IS NULL OR mac_address ~* '^([0-9a-f]{2}:){5}[0-9a-f]{2}$'),
  CHECK (length(trim(network_segment)) <= 120),
  CHECK (length(trim(physical_location)) BETWEEN 2 AND 200),
  CHECK (length(trim(notes)) <= 2000),
  CHECK (status NOT IN ('retired', 'disposed') OR assigned_staff_id IS NULL)
);

CREATE TABLE public.ict_software_licenses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  product_name VARCHAR(160) NOT NULL,
  vendor VARCHAR(160) NOT NULL,
  license_type VARCHAR(20) NOT NULL
    CHECK (license_type IN ('subscription', 'perpetual', 'site', 'open_source', 'other')),
  total_seats INTEGER NOT NULL CHECK (total_seats BETWEEN 1 AND 1000000),
  assigned_seats INTEGER NOT NULL DEFAULT 0 CHECK (assigned_seats >= 0),
  starts_on DATE NOT NULL,
  expires_on DATE,
  renewal_cost_kes NUMERIC(12, 2) CHECK (renewal_cost_kes IS NULL OR renewal_cost_kes >= 0),
  contract_reference VARCHAR(120) NOT NULL DEFAULT '',
  status VARCHAR(16) NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK (assigned_seats <= total_seats),
  CHECK (expires_on IS NULL OR expires_on >= starts_on),
  CHECK (length(trim(product_name)) BETWEEN 2 AND 160),
  CHECK (length(trim(vendor)) BETWEEN 2 AND 160),
  CHECK (length(trim(contract_reference)) <= 120),
  CHECK (length(trim(notes)) <= 2000)
);

CREATE TABLE public.ict_support_tickets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  ticket_number VARCHAR(24) NOT NULL,
  category_id UUID NOT NULL,
  requester_staff_id UUID NOT NULL,
  subject VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  priority VARCHAR(12) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status VARCHAR(16) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'in_progress', 'waiting_user', 'resolved', 'closed', 'cancelled')),
  assigned_technician_staff_id UUID,
  reported_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_response_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  resolution_summary TEXT,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, ticket_number),
  FOREIGN KEY (tenant_id, category_id)
    REFERENCES public.ict_incident_categories(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, requester_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_technician_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(trim(ticket_number)) BETWEEN 5 AND 24),
  CHECK (length(trim(subject)) BETWEEN 3 AND 200),
  CHECK (length(trim(description)) BETWEEN 3 AND 5000),
  CHECK (resolution_summary IS NULL OR length(trim(resolution_summary)) BETWEEN 3 AND 3000),
  CHECK ((status IN ('resolved', 'closed') AND resolved_at IS NOT NULL AND resolution_summary IS NOT NULL)
    OR (status NOT IN ('resolved', 'closed') AND resolved_at IS NULL AND resolution_summary IS NULL)),
  CHECK ((status = 'closed' AND closed_at IS NOT NULL) OR (status <> 'closed' AND closed_at IS NULL))
);

CREATE TABLE public.ict_ticket_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  ticket_id UUID NOT NULL,
  old_status VARCHAR(16)
    CHECK (old_status IS NULL OR old_status IN ('open', 'assigned', 'in_progress', 'waiting_user', 'resolved', 'closed', 'cancelled')),
  new_status VARCHAR(16) NOT NULL
    CHECK (new_status IN ('open', 'assigned', 'in_progress', 'waiting_user', 'resolved', 'closed', 'cancelled')),
  assigned_technician_staff_id UUID,
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 3 AND 3000),
  actor_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, ticket_id)
    REFERENCES public.ict_support_tickets(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_technician_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.ict_asset_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  asset_id UUID NOT NULL,
  old_status VARCHAR(16)
    CHECK (old_status IS NULL OR old_status IN ('in_service', 'under_repair', 'retired', 'disposed')),
  new_status VARCHAR(16) NOT NULL
    CHECK (new_status IN ('in_service', 'under_repair', 'retired', 'disposed')),
  old_assigned_staff_id UUID,
  new_assigned_staff_id UUID,
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 3 AND 2000),
  actor_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, asset_id)
    REFERENCES public.ict_assets(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, old_assigned_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, new_assigned_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.ict_asset_service_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  asset_id UUID NOT NULL,
  technician_staff_id UUID,
  service_type VARCHAR(100) NOT NULL,
  service_note TEXT NOT NULL,
  vendor VARCHAR(160) NOT NULL DEFAULT '',
  cost_kes NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (cost_kes >= 0),
  serviced_at TIMESTAMPTZ NOT NULL,
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, asset_id)
    REFERENCES public.ict_assets(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, technician_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  CHECK (length(trim(service_type)) BETWEEN 2 AND 100),
  CHECK (length(trim(service_note)) BETWEEN 3 AND 2000),
  CHECK (length(trim(vendor)) <= 160)
);

CREATE INDEX idx_ict_assets_status ON public.ict_assets(tenant_id, status, asset_type);
CREATE INDEX idx_ict_assets_assigned ON public.ict_assets(tenant_id, assigned_staff_id);
CREATE UNIQUE INDEX idx_ict_assets_serial_unique
  ON public.ict_assets(tenant_id, serial_number) WHERE serial_number <> '';
CREATE INDEX idx_ict_licenses_expiry ON public.ict_software_licenses(tenant_id, status, expires_on);
CREATE INDEX idx_ict_tickets_queue ON public.ict_support_tickets(tenant_id, status, priority, created_at DESC);
CREATE INDEX idx_ict_tickets_technician ON public.ict_support_tickets(tenant_id, assigned_technician_staff_id, status);
CREATE INDEX idx_ict_ticket_history_recent ON public.ict_ticket_history(tenant_id, ticket_id, created_at DESC);
CREATE INDEX idx_ict_asset_history_recent ON public.ict_asset_history(tenant_id, asset_id, created_at DESC);
CREATE INDEX idx_ict_asset_service_recent ON public.ict_asset_service_history(tenant_id, asset_id, serviced_at DESC);

ALTER TABLE public.ict_incident_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ict_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ict_software_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ict_support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ict_ticket_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ict_asset_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ict_asset_service_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.ict_incident_categories, public.ict_assets,
  public.ict_software_licenses, public.ict_support_tickets,
  public.ict_ticket_history, public.ict_asset_history, public.ict_asset_service_history
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.require_ict_manager(p_tenant_id UUID)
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

CREATE OR REPLACE FUNCTION public.get_ict_helpdesk_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB;
  v_can_manage BOOLEAN;
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions') THEN
    RAISE EXCEPTION 'Active institution membership is required.';
  END IF;
  v_can_manage := app_security.has_permission(p_tenant_id, 'institution.structure.manage');

  SELECT jsonb_build_object(
    'categories', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', category.id, 'category_code', category.category_code,
        'name', category.name, 'description', category.description,
        'is_active', category.is_active
      ) ORDER BY category.name)
      FROM public.ict_incident_categories category
      WHERE category.tenant_id = p_tenant_id AND (v_can_manage OR category.is_active)
    ), '[]'::JSONB),
    'staff', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', staff.id, 'staff_number', staff.staff_number, 'first_name', staff.first_name,
        'last_name', staff.last_name, 'job_title', staff.job_title
      ) ORDER BY staff.first_name, staff.last_name)
      FROM public.staff_profiles staff
      WHERE staff.tenant_id = p_tenant_id AND staff.status = 'active'
        AND (v_can_manage OR staff.user_id = auth.uid())
    ), '[]'::JSONB),
    'assets', CASE WHEN v_can_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', asset.id, 'asset_tag', asset.asset_tag, 'asset_type', asset.asset_type,
        'asset_name', asset.asset_name, 'manufacturer', asset.manufacturer,
        'model', asset.model, 'serial_number', asset.serial_number,
        'device_hostname', asset.device_hostname, 'ip_address', asset.ip_address::TEXT,
        'mac_address', asset.mac_address, 'network_segment', asset.network_segment,
        'physical_location', asset.physical_location, 'assigned_staff_id', asset.assigned_staff_id,
        'assigned_staff_name', CASE WHEN assigned.id IS NULL THEN NULL
          ELSE concat(assigned.first_name, ' ', assigned.last_name) END,
        'condition', asset.asset_condition, 'status', asset.status,
        'purchase_date', asset.purchase_date, 'purchase_cost_kes', asset.purchase_cost_kes,
        'notes', asset.notes, 'created_at', asset.created_at, 'updated_at', asset.updated_at
      ) ORDER BY asset.asset_tag)
      FROM public.ict_assets asset
      LEFT JOIN public.staff_profiles assigned
        ON assigned.tenant_id = asset.tenant_id AND assigned.id = asset.assigned_staff_id
      WHERE asset.tenant_id = p_tenant_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'licenses', CASE WHEN v_can_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', license.id, 'product_name', license.product_name, 'vendor', license.vendor,
        'license_type', license.license_type, 'total_seats', license.total_seats,
        'assigned_seats', license.assigned_seats, 'starts_on', license.starts_on,
        'expires_on', license.expires_on, 'renewal_cost_kes', license.renewal_cost_kes,
        'contract_reference', license.contract_reference, 'status', license.status,
        'expiry_state', CASE
          WHEN license.status <> 'active' THEN license.status
          WHEN license.expires_on IS NOT NULL AND license.expires_on < current_date THEN 'expired'
          WHEN license.expires_on IS NOT NULL AND license.expires_on <= current_date + 30 THEN 'expiring'
          ELSE 'active'
        END,
        'notes', license.notes, 'updated_at', license.updated_at
      ) ORDER BY license.expires_on NULLS LAST, license.product_name)
      FROM public.ict_software_licenses license
      WHERE license.tenant_id = p_tenant_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'tickets', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', ticket.id, 'ticket_number', ticket.ticket_number,
        'category_id', ticket.category_id, 'category_name', category.name,
        'requester_staff_id', ticket.requester_staff_id,
        'requester_name', concat(requester.first_name, ' ', requester.last_name),
        'subject', ticket.subject, 'description', ticket.description,
        'priority', ticket.priority, 'status', ticket.status,
        'assigned_technician_staff_id', ticket.assigned_technician_staff_id,
        'technician_name', CASE WHEN technician.id IS NULL THEN NULL
          ELSE concat(technician.first_name, ' ', technician.last_name) END,
        'created_at', ticket.created_at, 'updated_at', ticket.updated_at,
        'first_response_at', ticket.first_response_at, 'resolved_at', ticket.resolved_at,
        'closed_at', ticket.closed_at, 'resolution_summary', ticket.resolution_summary,
        'response_minutes', CASE WHEN ticket.first_response_at IS NULL THEN NULL
          ELSE round((extract(epoch FROM ticket.first_response_at - ticket.created_at) / 60)::NUMERIC, 1) END,
        'resolution_minutes', CASE WHEN ticket.resolved_at IS NULL THEN NULL
          ELSE round((extract(epoch FROM ticket.resolved_at - ticket.created_at) / 60)::NUMERIC, 1) END
      ) ORDER BY ticket.created_at DESC)
      FROM public.ict_support_tickets ticket
      JOIN public.ict_incident_categories category
        ON category.tenant_id = ticket.tenant_id AND category.id = ticket.category_id
      JOIN public.staff_profiles requester
        ON requester.tenant_id = ticket.tenant_id AND requester.id = ticket.requester_staff_id
      LEFT JOIN public.staff_profiles technician
        ON technician.tenant_id = ticket.tenant_id AND technician.id = ticket.assigned_technician_staff_id
      WHERE ticket.tenant_id = p_tenant_id AND (
        v_can_manage OR EXISTS (
          SELECT 1 FROM public.staff_profiles own_staff
          WHERE own_staff.tenant_id = ticket.tenant_id
            AND own_staff.id = ticket.requester_staff_id
            AND own_staff.user_id = auth.uid()
        )
      )
    ), '[]'::JSONB),
    'ticket_history', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', history.id, 'ticket_id', history.ticket_id,
        'ticket_number', ticket.ticket_number, 'old_status', history.old_status,
        'new_status', history.new_status, 'assigned_technician_staff_id', history.assigned_technician_staff_id,
        'technician_name', CASE WHEN technician.id IS NULL THEN NULL
          ELSE concat(technician.first_name, ' ', technician.last_name) END,
        'note', history.note, 'actor_user_id', history.actor_user_id,
        'created_at', history.created_at
      ) ORDER BY history.created_at DESC)
      FROM public.ict_ticket_history history
      JOIN public.ict_support_tickets ticket
        ON ticket.tenant_id = history.tenant_id AND ticket.id = history.ticket_id
      LEFT JOIN public.staff_profiles technician
        ON technician.tenant_id = history.tenant_id AND technician.id = history.assigned_technician_staff_id
      WHERE history.tenant_id = p_tenant_id AND (
        v_can_manage OR EXISTS (
          SELECT 1
          FROM public.ict_support_tickets own_ticket
          JOIN public.staff_profiles own_staff
            ON own_staff.tenant_id = own_ticket.tenant_id AND own_staff.id = own_ticket.requester_staff_id
          WHERE own_ticket.tenant_id = history.tenant_id
            AND own_ticket.id = history.ticket_id AND own_staff.user_id = auth.uid()
        )
      )
    ), '[]'::JSONB),
    'asset_history', CASE WHEN v_can_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', history.id, 'asset_id', history.asset_id, 'asset_tag', asset.asset_tag,
        'old_status', history.old_status, 'new_status', history.new_status,
        'old_assigned_staff_id', history.old_assigned_staff_id,
        'new_assigned_staff_id', history.new_assigned_staff_id,
        'note', history.note, 'actor_user_id', history.actor_user_id,
        'created_at', history.created_at
      ) ORDER BY history.created_at DESC)
      FROM public.ict_asset_history history
      JOIN public.ict_assets asset
        ON asset.tenant_id = history.tenant_id AND asset.id = history.asset_id
      WHERE history.tenant_id = p_tenant_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'asset_services', CASE WHEN v_can_manage THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', service.id, 'asset_id', service.asset_id, 'asset_tag', asset.asset_tag,
        'technician_staff_id', service.technician_staff_id,
        'technician_name', CASE WHEN technician.id IS NULL THEN NULL
          ELSE concat(technician.first_name, ' ', technician.last_name) END,
        'service_type', service.service_type, 'service_note', service.service_note,
        'vendor', service.vendor, 'cost_kes', service.cost_kes,
        'serviced_at', service.serviced_at, 'recorded_by', service.recorded_by
      ) ORDER BY service.serviced_at DESC)
      FROM public.ict_asset_service_history service
      JOIN public.ict_assets asset
        ON asset.tenant_id = service.tenant_id AND asset.id = service.asset_id
      LEFT JOIN public.staff_profiles technician
        ON technician.tenant_id = service.tenant_id AND technician.id = service.technician_staff_id
      WHERE service.tenant_id = p_tenant_id
    ), '[]'::JSONB) ELSE '[]'::JSONB END,
    'metrics', (
      SELECT jsonb_build_object(
        'assets_in_service', CASE WHEN v_can_manage THEN count(*) FILTER (WHERE asset.status = 'in_service') ELSE 0 END,
        'assets_under_repair', CASE WHEN v_can_manage THEN count(*) FILTER (WHERE asset.status = 'under_repair') ELSE 0 END
      )
      FROM public.ict_assets asset
      WHERE asset.tenant_id = p_tenant_id
    ),
    'ticket_metrics', (
      SELECT jsonb_build_object(
        'open_tickets', count(*) FILTER (WHERE ticket.status IN ('open', 'assigned', 'in_progress', 'waiting_user')),
        'urgent_tickets', count(*) FILTER (WHERE ticket.priority = 'urgent'
          AND ticket.status IN ('open', 'assigned', 'in_progress', 'waiting_user')),
        'avg_response_minutes', round((avg(extract(epoch FROM ticket.first_response_at - ticket.created_at) / 60)
          FILTER (WHERE ticket.first_response_at IS NOT NULL))::NUMERIC, 1),
        'avg_resolution_minutes', round((avg(extract(epoch FROM ticket.resolved_at - ticket.created_at) / 60)
          FILTER (WHERE ticket.resolved_at IS NOT NULL))::NUMERIC, 1),
        'resolved_last_30d', count(*) FILTER (WHERE ticket.resolved_at >= now() - interval '30 days')
      )
      FROM public.ict_support_tickets ticket
      WHERE ticket.tenant_id = p_tenant_id AND (
        v_can_manage OR EXISTS (
          SELECT 1 FROM public.staff_profiles own_staff
          WHERE own_staff.tenant_id = ticket.tenant_id
            AND own_staff.id = ticket.requester_staff_id
            AND own_staff.user_id = auth.uid()
        )
      )
    )
  ) INTO v_result;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.helpdesk_dashboard_viewed', 'institutions',
    'ict_helpdesk_dashboard', jsonb_build_object('tickets_and_assets_accessed', true)
  );
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_ict_incident_category(
  p_tenant_id UUID,
  p_category_code TEXT,
  p_name TEXT,
  p_description TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM app_security.require_ict_manager(p_tenant_id);
  IF length(trim(coalesce(p_category_code, ''))) NOT BETWEEN 2 AND 40
     OR length(trim(coalesce(p_name, ''))) NOT BETWEEN 2 AND 120
     OR length(trim(coalesce(p_description, ''))) > 1000 THEN
    RAISE EXCEPTION 'Enter a valid incident category code, name, and description.';
  END IF;
  INSERT INTO public.ict_incident_categories (
    tenant_id, category_code, name, description, created_by
  ) VALUES (
    p_tenant_id, upper(trim(p_category_code)), trim(p_name),
    trim(coalesce(p_description, '')), auth.uid()
  ) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.incident_category_created', 'institutions',
    'ict_incident_category', v_id, jsonb_build_object('code', upper(trim(p_category_code)), 'name', trim(p_name))
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_ict_asset(
  p_tenant_id UUID,
  p_asset_tag TEXT,
  p_asset_type TEXT,
  p_asset_name TEXT,
  p_manufacturer TEXT,
  p_model TEXT,
  p_serial_number TEXT,
  p_device_hostname TEXT,
  p_ip_address TEXT,
  p_mac_address TEXT,
  p_network_segment TEXT,
  p_physical_location TEXT,
  p_assigned_staff_id UUID,
  p_condition TEXT,
  p_purchase_date DATE,
  p_purchase_cost_kes NUMERIC,
  p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_ip INET;
  v_status TEXT := 'in_service';
BEGIN
  PERFORM app_security.require_ict_manager(p_tenant_id);
  IF length(trim(coalesce(p_asset_tag, ''))) NOT BETWEEN 2 AND 50
     OR p_asset_type NOT IN ('computer', 'printer', 'network_equipment', 'mobile_device', 'server', 'other')
     OR length(trim(coalesce(p_asset_name, ''))) NOT BETWEEN 2 AND 160
     OR length(trim(coalesce(p_manufacturer, ''))) > 100
     OR length(trim(coalesce(p_model, ''))) > 100
     OR length(trim(coalesce(p_serial_number, ''))) > 120
     OR length(trim(coalesce(p_device_hostname, ''))) > 120
     OR length(trim(coalesce(p_mac_address, ''))) > 17
     OR (nullif(trim(coalesce(p_mac_address, '')), '') IS NOT NULL
       AND trim(p_mac_address) !~* '^([0-9a-f]{2}:){5}[0-9a-f]{2}$')
     OR length(trim(coalesce(p_network_segment, ''))) > 120
     OR length(trim(coalesce(p_physical_location, ''))) NOT BETWEEN 2 AND 200
     OR p_condition NOT IN ('new', 'good', 'fair', 'poor')
     OR (p_purchase_cost_kes IS NOT NULL AND p_purchase_cost_kes < 0)
     OR length(trim(coalesce(p_notes, ''))) > 2000 THEN
    RAISE EXCEPTION 'Enter valid asset identity, type, location, condition, and purchase details.';
  END IF;
  IF p_assigned_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_assigned_staff_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Assigned staff member must be active in this institution.';
  END IF;
  IF nullif(trim(coalesce(p_ip_address, '')), '') IS NOT NULL THEN
    v_ip := trim(p_ip_address)::INET;
  END IF;
  INSERT INTO public.ict_assets (
    tenant_id, asset_tag, asset_type, asset_name, manufacturer, model, serial_number,
    device_hostname, ip_address, mac_address, network_segment, physical_location,
    assigned_staff_id, asset_condition, purchase_date, purchase_cost_kes, notes, created_by
  ) VALUES (
    p_tenant_id, upper(trim(p_asset_tag)), p_asset_type, trim(p_asset_name),
    trim(coalesce(p_manufacturer, '')), trim(coalesce(p_model, '')),
    trim(coalesce(p_serial_number, '')), trim(coalesce(p_device_hostname, '')),
    v_ip, nullif(upper(trim(coalesce(p_mac_address, ''))), ''),
    trim(coalesce(p_network_segment, '')), trim(p_physical_location),
    p_assigned_staff_id, p_condition, p_purchase_date, p_purchase_cost_kes,
    trim(coalesce(p_notes, '')), auth.uid()
  ) RETURNING id INTO v_id;
  INSERT INTO public.ict_asset_history (
    tenant_id, asset_id, old_status, new_status, new_assigned_staff_id, note, actor_user_id
  ) VALUES (
    p_tenant_id, v_id, NULL, v_status, p_assigned_staff_id, 'Asset registered.', auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.asset_registered', 'institutions',
    'ict_asset', v_id, jsonb_build_object(
      'asset_tag', upper(trim(p_asset_tag)), 'asset_type', p_asset_type,
      'asset_name', trim(p_asset_name), 'physical_location', trim(p_physical_location),
      'assigned_staff_id', p_assigned_staff_id
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_ict_asset(
  p_tenant_id UUID,
  p_asset_id UUID,
  p_status TEXT,
  p_assigned_staff_id UUID,
  p_condition TEXT,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_asset public.ict_assets%ROWTYPE;
BEGIN
  PERFORM app_security.require_ict_manager(p_tenant_id);
  SELECT * INTO v_asset FROM public.ict_assets
  WHERE tenant_id = p_tenant_id AND id = p_asset_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ICT asset not found in this institution.'; END IF;
  IF p_status NOT IN ('in_service', 'under_repair', 'retired', 'disposed')
     OR p_condition NOT IN ('new', 'good', 'fair', 'poor')
     OR length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'Select valid asset status and condition, and provide a change reason.';
  END IF;
  IF p_status IN ('retired', 'disposed') AND p_assigned_staff_id IS NOT NULL THEN
    RAISE EXCEPTION 'Retired or disposed assets cannot remain assigned to staff.';
  END IF;
  IF p_assigned_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_assigned_staff_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Assigned staff member must be active in this institution.';
  END IF;
  UPDATE public.ict_assets SET status = p_status, assigned_staff_id = p_assigned_staff_id,
    asset_condition = p_condition, updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_asset_id;
  INSERT INTO public.ict_asset_history (
    tenant_id, asset_id, old_status, new_status, old_assigned_staff_id,
    new_assigned_staff_id, note, actor_user_id
  ) VALUES (
    p_tenant_id, p_asset_id, v_asset.status, p_status, v_asset.assigned_staff_id,
    p_assigned_staff_id, trim(p_note), auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.asset_updated', 'institutions', 'ict_asset', p_asset_id,
    jsonb_build_object('status', v_asset.status, 'assigned_staff_id', v_asset.assigned_staff_id,
      'condition', v_asset.asset_condition),
    jsonb_build_object('status', p_status, 'assigned_staff_id', p_assigned_staff_id,
      'condition', p_condition), trim(p_note)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_ict_asset_service(
  p_tenant_id UUID,
  p_asset_id UUID,
  p_technician_staff_id UUID,
  p_service_type TEXT,
  p_service_note TEXT,
  p_vendor TEXT,
  p_cost_kes NUMERIC,
  p_serviced_at TIMESTAMPTZ
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM app_security.require_ict_manager(p_tenant_id);
  IF NOT EXISTS (SELECT 1 FROM public.ict_assets WHERE tenant_id = p_tenant_id AND id = p_asset_id) THEN
    RAISE EXCEPTION 'ICT asset not found in this institution.';
  END IF;
  IF p_technician_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_technician_staff_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Select an active technician.';
  END IF;
  IF length(trim(coalesce(p_service_type, ''))) NOT BETWEEN 2 AND 100
     OR length(trim(coalesce(p_service_note, ''))) NOT BETWEEN 3 AND 2000
     OR length(trim(coalesce(p_vendor, ''))) > 160
     OR p_cost_kes IS NULL OR p_cost_kes < 0 OR p_cost_kes > 1000000000
     OR p_serviced_at IS NULL OR p_serviced_at > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'Enter valid service details, cost, and service time.';
  END IF;
  INSERT INTO public.ict_asset_service_history (
    tenant_id, asset_id, technician_staff_id, service_type, service_note,
    vendor, cost_kes, serviced_at, recorded_by
  ) VALUES (
    p_tenant_id, p_asset_id, p_technician_staff_id, trim(p_service_type),
    trim(p_service_note), trim(coalesce(p_vendor, '')), p_cost_kes, p_serviced_at, auth.uid()
  ) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.asset_service_recorded', 'institutions',
    'ict_asset_service', v_id, jsonb_build_object(
      'asset_id', p_asset_id, 'technician_staff_id', p_technician_staff_id,
      'service_type', trim(p_service_type), 'cost_kes', p_cost_kes
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_ict_software_license(
  p_tenant_id UUID,
  p_product_name TEXT,
  p_vendor TEXT,
  p_license_type TEXT,
  p_total_seats INTEGER,
  p_assigned_seats INTEGER,
  p_starts_on DATE,
  p_expires_on DATE,
  p_renewal_cost_kes NUMERIC,
  p_contract_reference TEXT,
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
  PERFORM app_security.require_ict_manager(p_tenant_id);
  IF length(trim(coalesce(p_product_name, ''))) NOT BETWEEN 2 AND 160
     OR length(trim(coalesce(p_vendor, ''))) NOT BETWEEN 2 AND 160
     OR p_license_type NOT IN ('subscription', 'perpetual', 'site', 'open_source', 'other')
     OR p_total_seats IS NULL OR p_total_seats NOT BETWEEN 1 AND 1000000
     OR p_assigned_seats IS NULL OR p_assigned_seats < 0 OR p_assigned_seats > p_total_seats
     OR p_starts_on IS NULL OR (p_expires_on IS NOT NULL AND p_expires_on < p_starts_on)
     OR (p_renewal_cost_kes IS NOT NULL AND p_renewal_cost_kes < 0)
     OR length(trim(coalesce(p_contract_reference, ''))) > 120
     OR length(trim(coalesce(p_notes, ''))) > 2000 THEN
    RAISE EXCEPTION 'Enter valid software license, seat, date, and renewal details.';
  END IF;
  INSERT INTO public.ict_software_licenses (
    tenant_id, product_name, vendor, license_type, total_seats, assigned_seats,
    starts_on, expires_on, renewal_cost_kes, contract_reference, notes, created_by
  ) VALUES (
    p_tenant_id, trim(p_product_name), trim(p_vendor), p_license_type,
    p_total_seats, p_assigned_seats, p_starts_on, p_expires_on,
    p_renewal_cost_kes, trim(coalesce(p_contract_reference, '')),
    trim(coalesce(p_notes, '')), auth.uid()
  ) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.software_license_created', 'institutions',
    'ict_software_license', v_id, jsonb_build_object(
      'product_name', trim(p_product_name), 'vendor', trim(p_vendor),
      'total_seats', p_total_seats, 'assigned_seats', p_assigned_seats,
      'expires_on', p_expires_on
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_ict_software_license(
  p_tenant_id UUID,
  p_license_id UUID,
  p_total_seats INTEGER,
  p_assigned_seats INTEGER,
  p_starts_on DATE,
  p_expires_on DATE,
  p_renewal_cost_kes NUMERIC,
  p_status TEXT,
  p_notes TEXT,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_license public.ict_software_licenses%ROWTYPE;
BEGIN
  PERFORM app_security.require_ict_manager(p_tenant_id);
  SELECT * INTO v_license FROM public.ict_software_licenses
  WHERE tenant_id = p_tenant_id AND id = p_license_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Software license not found in this institution.'; END IF;
  IF p_total_seats IS NULL OR p_total_seats NOT BETWEEN 1 AND 1000000
     OR p_assigned_seats IS NULL OR p_assigned_seats < 0 OR p_assigned_seats > p_total_seats
     OR p_starts_on IS NULL OR (p_expires_on IS NOT NULL AND p_expires_on < p_starts_on)
     OR (p_renewal_cost_kes IS NOT NULL AND p_renewal_cost_kes < 0)
     OR p_status NOT IN ('active', 'suspended', 'cancelled')
     OR length(trim(coalesce(p_notes, ''))) > 2000
     OR length(trim(coalesce(p_reason, ''))) NOT BETWEEN 3 AND 1000 THEN
    RAISE EXCEPTION 'Enter valid license seats, dates, status, notes, and change reason.';
  END IF;
  UPDATE public.ict_software_licenses SET total_seats = p_total_seats,
    assigned_seats = p_assigned_seats, starts_on = p_starts_on, expires_on = p_expires_on,
    renewal_cost_kes = p_renewal_cost_kes, status = p_status,
    notes = trim(coalesce(p_notes, '')), updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_license_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.software_license_updated', 'institutions',
    'ict_software_license', p_license_id,
    jsonb_build_object('total_seats', v_license.total_seats, 'assigned_seats', v_license.assigned_seats,
      'expires_on', v_license.expires_on, 'status', v_license.status),
    jsonb_build_object('total_seats', p_total_seats, 'assigned_seats', p_assigned_seats,
      'expires_on', p_expires_on, 'status', p_status), trim(p_reason)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_ict_support_ticket(
  p_tenant_id UUID,
  p_category_id UUID,
  p_requester_staff_id UUID,
  p_subject TEXT,
  p_description TEXT,
  p_priority TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_ticket_number TEXT;
BEGIN
  IF auth.uid() IS NULL OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions') THEN
    RAISE EXCEPTION 'Active institution membership is required to submit an ICT ticket.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.ict_incident_categories
    WHERE tenant_id = p_tenant_id AND id = p_category_id AND is_active
  ) THEN
    RAISE EXCEPTION 'Select an active ICT incident category.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_requester_staff_id AND status = 'active'
      AND (
        user_id = auth.uid()
        OR app_security.has_permission(p_tenant_id, 'institution.structure.manage')
      )
  ) THEN
    RAISE EXCEPTION 'A staff member can submit a ticket only for themselves; managers may submit on behalf of active staff.';
  END IF;
  IF length(trim(coalesce(p_subject, ''))) NOT BETWEEN 3 AND 200
     OR length(trim(coalesce(p_description, ''))) NOT BETWEEN 3 AND 5000
     OR p_priority NOT IN ('low', 'normal', 'high', 'urgent') THEN
    RAISE EXCEPTION 'Enter a valid ticket subject, description, and priority.';
  END IF;
  v_id := uuid_generate_v4();
  v_ticket_number := 'ICT-' || upper(substr(replace(v_id::TEXT, '-', ''), 1, 10));
  INSERT INTO public.ict_support_tickets (
    id, tenant_id, ticket_number, category_id, requester_staff_id,
    subject, description, priority, reported_by
  ) VALUES (
    v_id, p_tenant_id, v_ticket_number, p_category_id, p_requester_staff_id,
    trim(p_subject), trim(p_description), p_priority, auth.uid()
  );
  INSERT INTO public.ict_ticket_history (
    tenant_id, ticket_id, old_status, new_status, note, actor_user_id
  ) VALUES (
    p_tenant_id, v_id, NULL, 'open', 'ICT support ticket created.', auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.support_ticket_created', 'institutions',
    'ict_support_ticket', v_id, jsonb_build_object(
      'ticket_number', v_ticket_number, 'category_id', p_category_id,
      'requester_staff_id', p_requester_staff_id, 'priority', p_priority
    )
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_ict_support_ticket(
  p_tenant_id UUID,
  p_ticket_id UUID,
  p_status TEXT,
  p_assigned_technician_staff_id UUID,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.ict_support_tickets%ROWTYPE;
  v_assigned_staff_id UUID;
BEGIN
  PERFORM app_security.require_ict_manager(p_tenant_id);
  SELECT * INTO v_ticket FROM public.ict_support_tickets
  WHERE tenant_id = p_tenant_id AND id = p_ticket_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ICT support ticket not found in this institution.'; END IF;
  IF length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 3000 THEN
    RAISE EXCEPTION 'Enter a ticket update note.';
  END IF;
  IF NOT (
    (v_ticket.status = 'open' AND p_status IN ('assigned', 'in_progress', 'cancelled'))
    OR (v_ticket.status = 'assigned' AND p_status IN ('assigned', 'in_progress', 'waiting_user', 'resolved', 'cancelled'))
    OR (v_ticket.status = 'in_progress' AND p_status IN ('assigned', 'in_progress', 'waiting_user', 'resolved', 'cancelled'))
    OR (v_ticket.status = 'waiting_user' AND p_status IN ('assigned', 'in_progress', 'resolved', 'cancelled'))
    OR (v_ticket.status = 'resolved' AND p_status = 'closed')
  ) THEN
    RAISE EXCEPTION 'Ticket cannot move from % to %.', v_ticket.status, p_status;
  END IF;
  IF p_assigned_technician_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_assigned_technician_staff_id AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Assigned technician must be active in this institution.';
  END IF;
  v_assigned_staff_id := coalesce(p_assigned_technician_staff_id, v_ticket.assigned_technician_staff_id);
  IF p_status IN ('assigned', 'in_progress', 'waiting_user', 'resolved')
     AND v_assigned_staff_id IS NULL THEN
    RAISE EXCEPTION 'Assign an active technician before progressing or resolving the ticket.';
  END IF;
  UPDATE public.ict_support_tickets SET
    status = p_status,
    assigned_technician_staff_id = v_assigned_staff_id,
    updated_at = now(),
    first_response_at = CASE
      WHEN p_status <> 'open' THEN coalesce(first_response_at, now())
      ELSE first_response_at
    END,
    resolved_at = CASE WHEN p_status = 'resolved' THEN now() ELSE resolved_at END,
    closed_at = CASE WHEN p_status = 'closed' THEN now() ELSE closed_at END,
    resolution_summary = CASE WHEN p_status = 'resolved' THEN trim(p_note)
      WHEN p_status = 'closed' THEN resolution_summary ELSE NULL END
  WHERE tenant_id = p_tenant_id AND id = p_ticket_id;
  INSERT INTO public.ict_ticket_history (
    tenant_id, ticket_id, old_status, new_status, assigned_technician_staff_id, note, actor_user_id
  ) VALUES (
    p_tenant_id, p_ticket_id, v_ticket.status, p_status, v_assigned_staff_id, trim(p_note), auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason
  ) VALUES (
    p_tenant_id, auth.uid(), 'ict.support_ticket_updated', 'institutions',
    'ict_support_ticket', p_ticket_id,
    jsonb_build_object('status', v_ticket.status,
      'assigned_technician_staff_id', v_ticket.assigned_technician_staff_id),
    jsonb_build_object('status', p_status, 'assigned_technician_staff_id', v_assigned_staff_id),
    trim(p_note)
  );
END;
$$;

REVOKE ALL ON FUNCTION app_security.require_ict_manager(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_ict_helpdesk_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_ict_incident_category(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_ict_asset(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_ict_asset(UUID, UUID, TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_ict_asset_service(UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, TIMESTAMPTZ) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_ict_software_license(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, DATE, DATE, NUMERIC, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_ict_software_license(UUID, UUID, INTEGER, INTEGER, DATE, DATE, NUMERIC, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_ict_support_ticket(UUID, UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_ict_support_ticket(UUID, UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_ict_helpdesk_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_ict_incident_category(UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_ict_asset(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, UUID, TEXT, DATE, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_ict_asset(UUID, UUID, TEXT, UUID, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_ict_asset_service(UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC, TIMESTAMPTZ) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_ict_software_license(UUID, TEXT, TEXT, TEXT, INTEGER, INTEGER, DATE, DATE, NUMERIC, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_ict_software_license(UUID, UUID, INTEGER, INTEGER, DATE, DATE, NUMERIC, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_ict_support_ticket(UUID, UUID, UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_ict_support_ticket(UUID, UUID, TEXT, UUID, TEXT) TO authenticated;
