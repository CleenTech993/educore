-- ============================================================================
-- EduCore IMS - Migration 0041: Facilities Maintenance & Work Orders
-- ============================================================================

CREATE TABLE public.facility_service_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  facility_id UUID NOT NULL,
  request_type VARCHAR(16) NOT NULL
    CHECK (request_type IN ('repair', 'inspection', 'preventive', 'safety', 'cleaning', 'other')),
  priority VARCHAR(12) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  description TEXT NOT NULL CHECK (length(trim(description)) BETWEEN 3 AND 2000),
  status VARCHAR(20) NOT NULL DEFAULT 'reported'
    CHECK (status IN ('reported', 'inspected', 'work_order_created', 'in_progress', 'completed', 'cancelled')),
  reported_by UUID NOT NULL REFERENCES public.user_profiles(id),
  reported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES public.facilities(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.facility_inspections (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  service_request_id UUID NOT NULL,
  risk_level VARCHAR(12) NOT NULL CHECK (risk_level IN ('low', 'medium', 'high', 'critical')),
  condition_summary TEXT NOT NULL CHECK (length(trim(condition_summary)) BETWEEN 3 AND 2000),
  findings TEXT NOT NULL CHECK (length(trim(findings)) BETWEEN 3 AND 4000),
  recommendation TEXT NOT NULL CHECK (length(trim(recommendation)) BETWEEN 3 AND 2000),
  inspected_by_staff_id UUID,
  inspected_by UUID NOT NULL REFERENCES public.user_profiles(id),
  inspected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, service_request_id)
    REFERENCES public.facility_service_requests(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inspected_by_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.facility_work_orders (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  service_request_id UUID NOT NULL,
  work_order_number VARCHAR(50) NOT NULL,
  assigned_staff_id UUID,
  priority VARCHAR(12) NOT NULL CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status VARCHAR(16) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'in_progress', 'completed', 'cancelled')),
  scheduled_for DATE,
  estimated_cost_kes NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_cost_kes >= 0),
  actual_cost_kes NUMERIC(12, 2) CHECK (actual_cost_kes IS NULL OR actual_cost_kes >= 0),
  completion_report TEXT,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, service_request_id),
  UNIQUE (tenant_id, work_order_number),
  FOREIGN KEY (tenant_id, service_request_id)
    REFERENCES public.facility_service_requests(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.facility_work_order_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  work_order_id UUID NOT NULL,
  status VARCHAR(16) NOT NULL
    CHECK (status IN ('open', 'assigned', 'in_progress', 'completed', 'cancelled')),
  assigned_staff_id UUID,
  note TEXT NOT NULL CHECK (length(trim(note)) BETWEEN 3 AND 2000),
  cost_kes NUMERIC(12, 2) CHECK (cost_kes IS NULL OR cost_kes >= 0),
  actor_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, work_order_id)
    REFERENCES public.facility_work_orders(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assigned_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.facility_work_order_materials (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  work_order_id UUID NOT NULL,
  inventory_item_id UUID NOT NULL,
  stock_movement_id UUID NOT NULL,
  quantity_requested NUMERIC(12, 2) NOT NULL CHECK (quantity_requested > 0),
  quantity_issued NUMERIC(12, 2) CHECK (quantity_issued IS NULL OR quantity_issued > 0),
  unit_cost_kes NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost_kes >= 0),
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'issued', 'rejected', 'cancelled')),
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, stock_movement_id),
  FOREIGN KEY (tenant_id, work_order_id)
    REFERENCES public.facility_work_orders(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inventory_item_id)
    REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, stock_movement_id)
    REFERENCES public.inventory_stock_movements(tenant_id, id) ON DELETE RESTRICT,
  CHECK (
    (status = 'issued' AND quantity_issued IS NOT NULL)
    OR (status <> 'issued' AND quantity_issued IS NULL)
  )
);

CREATE INDEX idx_facility_requests_queue
  ON public.facility_service_requests(tenant_id, status, priority, reported_at DESC);
CREATE INDEX idx_facility_inspections_recent
  ON public.facility_inspections(tenant_id, service_request_id, inspected_at DESC);
CREATE INDEX idx_facility_work_orders_recent
  ON public.facility_work_orders(tenant_id, status, created_at DESC);
CREATE INDEX idx_facility_work_order_history_recent
  ON public.facility_work_order_history(tenant_id, work_order_id, created_at DESC);

ALTER TABLE public.facility_service_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_inspections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_work_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_work_order_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.facility_work_order_materials ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.facility_service_requests, public.facility_inspections,
  public.facility_work_orders, public.facility_work_order_history,
  public.facility_work_order_materials
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.require_facilities_manager(p_tenant_id UUID)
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

CREATE OR REPLACE FUNCTION app_security.sync_facility_material_issue()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.status IS NOT DISTINCT FROM NEW.status THEN
    RETURN NEW;
  END IF;

  UPDATE public.facility_work_order_materials
  SET status = CASE NEW.status
        WHEN 'approved' THEN 'issued'
        WHEN 'rejected' THEN 'rejected'
        WHEN 'cancelled' THEN 'cancelled'
        ELSE status
      END,
      quantity_issued = CASE
        WHEN NEW.status = 'approved' THEN abs(NEW.quantity_delta)
        ELSE NULL
      END
  WHERE tenant_id = NEW.tenant_id
    AND stock_movement_id = NEW.id;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_facility_material_issue
  AFTER UPDATE OF status ON public.inventory_stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION app_security.sync_facility_material_issue();

CREATE OR REPLACE FUNCTION public.get_facilities_maintenance_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dashboard JSONB;
BEGIN
  PERFORM app_security.require_facilities_manager(p_tenant_id);

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'facilities.maintenance_dashboard_viewed',
    'institutions', 'facilities_maintenance',
    jsonb_build_object('maintenance_records_accessed', true)
  );

  SELECT jsonb_build_object(
    'facilities', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', facility.id, 'code', facility.code, 'name', facility.name,
        'facility_type', facility.facility_type, 'campus_id', facility.campus_id,
        'campus_name', campus.name, 'capacity', facility.capacity,
        'is_active', facility.is_active
      ) ORDER BY campus.name, facility.name)
      FROM public.facilities facility
      JOIN public.campuses campus
        ON campus.tenant_id = facility.tenant_id AND campus.id = facility.campus_id
      WHERE facility.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'staff', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', staff.id, 'staff_number', staff.staff_number,
        'first_name', staff.first_name, 'last_name', staff.last_name,
        'job_title', staff.job_title
      ) ORDER BY staff.first_name, staff.last_name)
      FROM public.staff_profiles staff
      WHERE staff.tenant_id = p_tenant_id AND staff.status IN ('active', 'on_leave')
    ), '[]'::JSONB),
    'inventory_items', CASE
      WHEN app_security.has_permission(p_tenant_id, 'inventory.manage')
       AND app_security.is_module_enabled(p_tenant_id, 'inventory')
      THEN COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', item.id, 'item_code', item.item_code, 'name', item.name,
          'unit_of_measure', item.unit_of_measure, 'quantity_on_hand', item.quantity_on_hand,
          'facility_id', item.facility_id
        ) ORDER BY item.item_code)
        FROM public.inventory_items item
        WHERE item.tenant_id = p_tenant_id
          AND (item.facility_id IS NULL OR EXISTS (
            SELECT 1 FROM public.facilities facility
            WHERE facility.tenant_id = item.tenant_id
              AND facility.id = item.facility_id
          ))
      ), '[]'::JSONB)
      ELSE '[]'::JSONB
    END,
    'requests', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', request.id, 'facility_id', request.facility_id,
        'facility_name', facility.name, 'facility_code', facility.code,
        'campus_name', campus.name, 'request_type', request.request_type,
        'priority', request.priority, 'description', request.description,
        'status', request.status, 'reported_by', request.reported_by,
        'reported_at', request.reported_at, 'updated_at', request.updated_at,
        'inspection_count', (
          SELECT count(*) FROM public.facility_inspections inspection
          WHERE inspection.tenant_id = request.tenant_id
            AND inspection.service_request_id = request.id
        ),
        'latest_inspection', (
          SELECT jsonb_build_object(
            'id', inspection.id, 'risk_level', inspection.risk_level,
            'condition_summary', inspection.condition_summary,
            'findings', inspection.findings, 'recommendation', inspection.recommendation,
            'inspected_by_staff_id', inspection.inspected_by_staff_id,
            'inspected_at', inspection.inspected_at
          )
          FROM public.facility_inspections inspection
          WHERE inspection.tenant_id = request.tenant_id
            AND inspection.service_request_id = request.id
          ORDER BY inspection.inspected_at DESC
          LIMIT 1
        )
      ) ORDER BY request.reported_at DESC)
      FROM public.facility_service_requests request
      JOIN public.facilities facility
        ON facility.tenant_id = request.tenant_id AND facility.id = request.facility_id
      JOIN public.campuses campus
        ON campus.tenant_id = facility.tenant_id AND campus.id = facility.campus_id
      WHERE request.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'inspections', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', inspection.id, 'service_request_id', inspection.service_request_id,
        'facility_name', facility.name, 'facility_code', facility.code,
        'risk_level', inspection.risk_level, 'condition_summary', inspection.condition_summary,
        'findings', inspection.findings, 'recommendation', inspection.recommendation,
        'inspected_by_staff_id', inspection.inspected_by_staff_id,
        'inspected_by', inspection.inspected_by,
        'inspected_at', inspection.inspected_at
      ) ORDER BY inspection.inspected_at DESC)
      FROM public.facility_inspections inspection
      JOIN public.facility_service_requests request
        ON request.tenant_id = inspection.tenant_id AND request.id = inspection.service_request_id
      JOIN public.facilities facility
        ON facility.tenant_id = request.tenant_id AND facility.id = request.facility_id
      WHERE inspection.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'work_orders', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', work_order.id, 'service_request_id', work_order.service_request_id,
        'work_order_number', work_order.work_order_number,
        'facility_id', request.facility_id, 'facility_name', facility.name,
        'facility_code', facility.code, 'request_type', request.request_type,
        'request_description', request.description, 'priority', work_order.priority,
        'status', work_order.status, 'assigned_staff_id', work_order.assigned_staff_id,
        'assigned_staff_name', concat_ws(' ', staff.first_name, staff.last_name),
        'scheduled_for', work_order.scheduled_for, 'estimated_cost_kes', work_order.estimated_cost_kes,
        'actual_cost_kes', work_order.actual_cost_kes, 'completion_report', work_order.completion_report,
        'created_at', work_order.created_at, 'started_at', work_order.started_at,
        'completed_at', work_order.completed_at
      ) ORDER BY work_order.created_at DESC)
      FROM public.facility_work_orders work_order
      JOIN public.facility_service_requests request
        ON request.tenant_id = work_order.tenant_id AND request.id = work_order.service_request_id
      JOIN public.facilities facility
        ON facility.tenant_id = request.tenant_id AND facility.id = request.facility_id
      LEFT JOIN public.staff_profiles staff
        ON staff.tenant_id = work_order.tenant_id AND staff.id = work_order.assigned_staff_id
      WHERE work_order.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'work_order_history', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', history.id, 'work_order_id', history.work_order_id,
        'work_order_number', work_order.work_order_number, 'status', history.status,
        'assigned_staff_id', history.assigned_staff_id,
        'assigned_staff_name', concat_ws(' ', staff.first_name, staff.last_name),
        'note', history.note, 'cost_kes', history.cost_kes,
        'actor_user_id', history.actor_user_id, 'created_at', history.created_at
      ) ORDER BY history.created_at DESC)
      FROM public.facility_work_order_history history
      JOIN public.facility_work_orders work_order
        ON work_order.tenant_id = history.tenant_id AND work_order.id = history.work_order_id
      LEFT JOIN public.staff_profiles staff
        ON staff.tenant_id = history.tenant_id AND staff.id = history.assigned_staff_id
      WHERE history.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'materials', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', material.id, 'work_order_id', material.work_order_id,
        'work_order_number', work_order.work_order_number,
        'inventory_item_id', material.inventory_item_id,
        'item_code', item.item_code, 'item_name', item.name,
        'unit_of_measure', item.unit_of_measure,
        'quantity_requested', material.quantity_requested,
        'quantity_issued', material.quantity_issued,
        'unit_cost_kes', material.unit_cost_kes,
        'material_cost_kes', coalesce(material.quantity_issued, material.quantity_requested) * material.unit_cost_kes,
        'status', material.status,
        'stock_movement_id', material.stock_movement_id,
        'recorded_at', material.recorded_at
      ) ORDER BY material.recorded_at DESC)
      FROM public.facility_work_order_materials material
      JOIN public.facility_work_orders work_order
        ON work_order.tenant_id = material.tenant_id AND work_order.id = material.work_order_id
      JOIN public.inventory_items item
        ON item.tenant_id = material.tenant_id AND item.id = material.inventory_item_id
      WHERE material.tenant_id = p_tenant_id
    ), '[]'::JSONB)
  ) INTO v_dashboard;

  RETURN v_dashboard;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_facility_service_request(
  p_tenant_id UUID,
  p_facility_id UUID,
  p_request_type TEXT,
  p_priority TEXT,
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
  PERFORM app_security.require_facilities_manager(p_tenant_id);
  IF p_request_type NOT IN ('repair', 'inspection', 'preventive', 'safety', 'cleaning', 'other')
     OR p_priority NOT IN ('low', 'normal', 'high', 'urgent')
     OR length(trim(coalesce(p_description, ''))) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'Enter a valid request category, priority, and description.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.facilities
    WHERE tenant_id = p_tenant_id AND id = p_facility_id AND is_active
  ) THEN
    RAISE EXCEPTION 'An active facility in this institution is required.';
  END IF;

  INSERT INTO public.facility_service_requests (
    tenant_id, facility_id, request_type, priority, description, reported_by
  ) VALUES (
    p_tenant_id, p_facility_id, p_request_type, p_priority, trim(p_description), auth.uid()
  ) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'facilities.service_request_created', 'institutions',
    'facility_service_request', v_id,
    jsonb_build_object('facility_id', p_facility_id, 'request_type', p_request_type, 'priority', p_priority)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_facility_inspection(
  p_tenant_id UUID,
  p_service_request_id UUID,
  p_risk_level TEXT,
  p_condition_summary TEXT,
  p_findings TEXT,
  p_recommendation TEXT,
  p_inspected_by_staff_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.facility_service_requests%ROWTYPE;
  v_id UUID;
BEGIN
  PERFORM app_security.require_facilities_manager(p_tenant_id);
  SELECT * INTO v_request
  FROM public.facility_service_requests
  WHERE tenant_id = p_tenant_id AND id = p_service_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status NOT IN ('reported', 'inspected') THEN
    RAISE EXCEPTION 'Only an open facility request can be inspected.';
  END IF;
  IF p_risk_level NOT IN ('low', 'medium', 'high', 'critical')
     OR length(trim(coalesce(p_condition_summary, ''))) NOT BETWEEN 3 AND 2000
     OR length(trim(coalesce(p_findings, ''))) NOT BETWEEN 3 AND 4000
     OR length(trim(coalesce(p_recommendation, ''))) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'Complete the risk level, condition summary, findings, and recommendation.';
  END IF;
  IF p_inspected_by_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_inspected_by_staff_id AND status IN ('active', 'on_leave')
  ) THEN
    RAISE EXCEPTION 'Inspection staff member must be active in this institution.';
  END IF;

  INSERT INTO public.facility_inspections (
    tenant_id, service_request_id, risk_level, condition_summary, findings,
    recommendation, inspected_by_staff_id, inspected_by
  ) VALUES (
    p_tenant_id, p_service_request_id, p_risk_level, trim(p_condition_summary),
    trim(p_findings), trim(p_recommendation), p_inspected_by_staff_id, auth.uid()
  ) RETURNING id INTO v_id;
  UPDATE public.facility_service_requests
  SET status = 'inspected', updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_service_request_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'facilities.inspection_recorded', 'institutions',
    'facility_inspection', v_id,
    jsonb_build_object('request_id', p_service_request_id, 'risk_level', p_risk_level)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_facility_work_order(
  p_tenant_id UUID,
  p_service_request_id UUID,
  p_assigned_staff_id UUID,
  p_scheduled_for DATE,
  p_estimated_cost_kes NUMERIC,
  p_opening_note TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.facility_service_requests%ROWTYPE;
  v_latest_inspection public.facility_inspections%ROWTYPE;
  v_work_order_id UUID;
  v_status TEXT;
  v_work_order_number TEXT;
BEGIN
  PERFORM app_security.require_facilities_manager(p_tenant_id);
  SELECT * INTO v_request
  FROM public.facility_service_requests
  WHERE tenant_id = p_tenant_id AND id = p_service_request_id
  FOR UPDATE;
  IF NOT FOUND OR v_request.status <> 'inspected' THEN
    RAISE EXCEPTION 'Record an inspection before creating a work order.';
  END IF;
  SELECT * INTO v_latest_inspection
  FROM public.facility_inspections
  WHERE tenant_id = p_tenant_id AND service_request_id = p_service_request_id
  ORDER BY inspected_at DESC
  LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Inspection record is required.'; END IF;
  IF p_estimated_cost_kes IS NULL OR p_estimated_cost_kes < 0 OR p_estimated_cost_kes > 1000000000
     OR length(trim(coalesce(p_opening_note, ''))) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'Enter a valid estimated cost and work-order note.';
  END IF;
  IF p_assigned_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_assigned_staff_id AND status IN ('active', 'on_leave')
  ) THEN
    RAISE EXCEPTION 'Assigned technician must be active in this institution.';
  END IF;

  v_status := CASE WHEN p_assigned_staff_id IS NULL THEN 'open' ELSE 'assigned' END;
  INSERT INTO public.facility_work_orders (
    tenant_id, service_request_id, work_order_number, assigned_staff_id,
    priority, status, scheduled_for, estimated_cost_kes, created_by
  ) VALUES (
    p_tenant_id, p_service_request_id, 'FWO-' || upper(replace(uuid_generate_v4()::TEXT, '-', '')),
    p_assigned_staff_id, v_request.priority, v_status, p_scheduled_for,
    p_estimated_cost_kes, auth.uid()
  ) RETURNING id, work_order_number INTO v_work_order_id, v_work_order_number;

  UPDATE public.facility_service_requests
  SET status = 'work_order_created', updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_service_request_id;
  INSERT INTO public.facility_work_order_history (
    tenant_id, work_order_id, status, assigned_staff_id, note, actor_user_id
  ) VALUES (
    p_tenant_id, v_work_order_id, v_status, p_assigned_staff_id,
    trim(p_opening_note), auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'facilities.work_order_created', 'institutions',
    'facility_work_order', v_work_order_id,
    jsonb_build_object('work_order_number', v_work_order_number,
      'request_id', p_service_request_id, 'assigned_staff_id', p_assigned_staff_id,
      'estimated_cost_kes', p_estimated_cost_kes)
  );
  RETURN v_work_order_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_facility_work_order(
  p_tenant_id UUID,
  p_work_order_id UUID,
  p_status TEXT,
  p_assigned_staff_id UUID,
  p_actual_cost_kes NUMERIC,
  p_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.facility_work_orders%ROWTYPE;
BEGIN
  PERFORM app_security.require_facilities_manager(p_tenant_id);
  SELECT * INTO v_order
  FROM public.facility_work_orders
  WHERE tenant_id = p_tenant_id AND id = p_work_order_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Work order not found in this institution.'; END IF;
  IF NOT (
    (v_order.status = 'open' AND p_status IN ('assigned', 'in_progress', 'cancelled'))
    OR (v_order.status = 'assigned' AND p_status IN ('assigned', 'in_progress', 'cancelled'))
    OR (v_order.status = 'in_progress' AND p_status IN ('in_progress', 'completed', 'cancelled'))
  ) THEN
    RAISE EXCEPTION 'Work order cannot move from % to %.', v_order.status, p_status;
  END IF;
  IF length(trim(coalesce(p_note, ''))) NOT BETWEEN 3 AND 2000
     OR (p_actual_cost_kes IS NOT NULL AND (p_actual_cost_kes < 0 OR p_actual_cost_kes > 1000000000))
     OR (p_status = 'completed' AND p_actual_cost_kes IS NULL) THEN
    RAISE EXCEPTION 'Enter a work note and a valid actual cost when completing the order.';
  END IF;
  IF p_status = 'assigned' AND p_assigned_staff_id IS NULL THEN
    RAISE EXCEPTION 'Select a technician before assigning the work order.';
  END IF;
  IF p_assigned_staff_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE tenant_id = p_tenant_id AND id = p_assigned_staff_id AND status IN ('active', 'on_leave')
  ) THEN
    RAISE EXCEPTION 'Assigned technician must be active in this institution.';
  END IF;
  IF p_status = 'completed' AND EXISTS (
    SELECT 1 FROM public.facility_work_order_materials material
    WHERE material.tenant_id = p_tenant_id
      AND material.work_order_id = p_work_order_id
      AND material.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Resolve all pending inventory issues before completing this work order.';
  END IF;

  UPDATE public.facility_work_orders
  SET status = p_status,
      assigned_staff_id = coalesce(p_assigned_staff_id, assigned_staff_id),
      actual_cost_kes = CASE WHEN p_status = 'completed' THEN p_actual_cost_kes ELSE actual_cost_kes END,
      completion_report = CASE WHEN p_status = 'completed' THEN trim(p_note) ELSE completion_report END,
      started_at = CASE WHEN p_status = 'in_progress' THEN coalesce(started_at, now()) ELSE started_at END,
      completed_at = CASE WHEN p_status = 'completed' THEN now() ELSE completed_at END
  WHERE tenant_id = p_tenant_id AND id = p_work_order_id;

  UPDATE public.facility_service_requests
  SET status = CASE
        WHEN p_status = 'completed' THEN 'completed'
        WHEN p_status = 'cancelled' THEN 'cancelled'
        WHEN p_status = 'in_progress' THEN 'in_progress'
        ELSE status
      END,
      updated_at = now()
  WHERE tenant_id = p_tenant_id AND id = v_order.service_request_id;

  INSERT INTO public.facility_work_order_history (
    tenant_id, work_order_id, status, assigned_staff_id, note, cost_kes, actor_user_id
  ) VALUES (
    p_tenant_id, p_work_order_id, p_status,
    coalesce(p_assigned_staff_id, v_order.assigned_staff_id), trim(p_note),
    p_actual_cost_kes, auth.uid()
  );
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'facilities.work_order_updated', 'institutions',
    'facility_work_order', p_work_order_id,
    jsonb_build_object('status', v_order.status, 'assigned_staff_id', v_order.assigned_staff_id,
      'actual_cost_kes', v_order.actual_cost_kes),
    jsonb_build_object('status', p_status, 'assigned_staff_id', p_assigned_staff_id,
      'actual_cost_kes', p_actual_cost_kes, 'note', trim(p_note))
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_facility_material_issue(
  p_tenant_id UUID,
  p_work_order_id UUID,
  p_inventory_item_id UUID,
  p_quantity NUMERIC,
  p_unit_cost_kes NUMERIC,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.facility_work_orders%ROWTYPE;
  v_request public.facility_service_requests%ROWTYPE;
  v_movement_id UUID;
  v_material_id UUID;
BEGIN
  PERFORM app_security.require_facilities_manager(p_tenant_id);
  IF NOT app_security.is_module_enabled(p_tenant_id, 'inventory')
     OR NOT app_security.has_permission(p_tenant_id, 'inventory.manage') THEN
    RAISE EXCEPTION 'Active inventory.manage access is required to request stock for a work order.';
  END IF;
  IF p_quantity IS NULL OR p_quantity <= 0 OR p_quantity > 9999999999.99
     OR p_unit_cost_kes IS NULL OR p_unit_cost_kes < 0 OR p_unit_cost_kes > 1000000000
     OR length(trim(coalesce(p_reason, ''))) NOT BETWEEN 3 AND 1500 THEN
    RAISE EXCEPTION 'Enter a positive quantity, valid unit cost, and material-use reason.';
  END IF;

  SELECT * INTO v_order
  FROM public.facility_work_orders
  WHERE tenant_id = p_tenant_id AND id = p_work_order_id
  FOR UPDATE;
  IF NOT FOUND OR v_order.status NOT IN ('assigned', 'in_progress') THEN
    RAISE EXCEPTION 'Material can only be issued to an assigned or in-progress work order.';
  END IF;
  SELECT * INTO v_request FROM public.facility_service_requests
  WHERE tenant_id = p_tenant_id AND id = v_order.service_request_id;
  IF NOT EXISTS (
    SELECT 1 FROM public.inventory_items item
    WHERE item.tenant_id = p_tenant_id
      AND item.id = p_inventory_item_id
      AND (item.facility_id IS NULL OR item.facility_id = v_request.facility_id)
  ) THEN
    RAISE EXCEPTION 'Select an inventory item available to this facility.';
  END IF;

  v_movement_id := public.submit_inventory_stock_movement(
    p_tenant_id,
    p_inventory_item_id,
    'issue',
    p_quantity,
    'Facilities work order ' || v_order.work_order_number || ': ' || trim(p_reason),
    v_order.work_order_number
  );

  INSERT INTO public.facility_work_order_materials (
    tenant_id, work_order_id, inventory_item_id, stock_movement_id,
    quantity_requested, unit_cost_kes, recorded_by
  ) VALUES (
    p_tenant_id, p_work_order_id, p_inventory_item_id, v_movement_id,
    p_quantity, p_unit_cost_kes, auth.uid()
  ) RETURNING id INTO v_material_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'facilities.material_issue_requested', 'institutions',
    'facility_work_order_material', v_material_id,
    jsonb_build_object('work_order_id', p_work_order_id, 'stock_movement_id', v_movement_id,
      'inventory_item_id', p_inventory_item_id, 'quantity_requested', p_quantity,
      'unit_cost_kes', p_unit_cost_kes)
  );
  RETURN v_material_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.require_facilities_manager(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.sync_facility_material_issue() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_facilities_maintenance_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_facility_service_request(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_facility_inspection(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_facility_work_order(UUID, UUID, UUID, DATE, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_facility_work_order(UUID, UUID, TEXT, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_facility_material_issue(UUID, UUID, UUID, NUMERIC, NUMERIC, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_facilities_maintenance_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_facility_service_request(UUID, UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_facility_inspection(UUID, UUID, TEXT, TEXT, TEXT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_facility_work_order(UUID, UUID, UUID, DATE, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_facility_work_order(UUID, UUID, TEXT, UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_facility_material_issue(UUID, UUID, UUID, NUMERIC, NUMERIC, TEXT) TO authenticated;
