-- Operational cleaning, sanitation and optional laundry records.

INSERT INTO public.permissions (code, module_code, action, description, is_sensitive)
VALUES
  ('cleaning.manage', 'institutions', 'cleaning_manage', 'Manage cleaning zones, schedules, assignments, inspections and supplies', false),
  ('laundry.manage', 'institutions', 'laundry_manage', 'Manage laundry requests, batches, linen movements and charge records', false)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE public.cleaning_zones (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  campus_id UUID NOT NULL,
  facility_id UUID,
  name VARCHAR(150) NOT NULL CHECK (length(trim(name)) BETWEEN 2 AND 150),
  location_details TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, campus_id, name),
  FOREIGN KEY (tenant_id, campus_id) REFERENCES public.campuses(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, facility_id) REFERENCES public.facilities(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cleaning_schedules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL,
  title VARCHAR(180) NOT NULL CHECK (length(trim(title)) BETWEEN 2 AND 180),
  frequency VARCHAR(16) NOT NULL CHECK (frequency IN ('daily', 'weekly', 'fortnightly', 'monthly', 'one_off')),
  starts_on DATE NOT NULL DEFAULT CURRENT_DATE,
  due_time TIME,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES public.cleaning_zones(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cleaning_checklist_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL,
  position INTEGER NOT NULL CHECK (position > 0),
  item_text VARCHAR(500) NOT NULL CHECK (length(trim(item_text)) BETWEEN 2 AND 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, schedule_id, position),
  FOREIGN KEY (tenant_id, schedule_id) REFERENCES public.cleaning_schedules(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.cleaning_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL,
  zone_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  scheduled_for DATE NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'assigned'
    CHECK (status IN ('assigned', 'in_progress', 'completed', 'verified', 'missed')),
  completion_note TEXT,
  assigned_by UUID NOT NULL REFERENCES public.user_profiles(id),
  completed_by UUID REFERENCES public.user_profiles(id),
  completed_at TIMESTAMPTZ,
  verified_by UUID REFERENCES public.user_profiles(id),
  verified_at TIMESTAMPTZ,
  verification_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, schedule_id, staff_id, scheduled_for),
  FOREIGN KEY (tenant_id, schedule_id) REFERENCES public.cleaning_schedules(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, zone_id) REFERENCES public.cleaning_zones(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, staff_id) REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cleaning_assignment_checks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL,
  checklist_item_id UUID NOT NULL,
  is_done BOOLEAN NOT NULL DEFAULT false,
  note TEXT,
  checked_by UUID REFERENCES public.user_profiles(id),
  checked_at TIMESTAMPTZ,
  UNIQUE (tenant_id, assignment_id, checklist_item_id),
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES public.cleaning_assignments(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, checklist_item_id) REFERENCES public.cleaning_checklist_items(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cleaning_supply_usage (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL,
  inventory_item_id UUID NOT NULL,
  quantity_used NUMERIC(12, 2) NOT NULL CHECK (quantity_used > 0),
  note TEXT,
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES public.cleaning_assignments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inventory_item_id) REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cleaning_waste_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL,
  assignment_id UUID,
  waste_type VARCHAR(24) NOT NULL CHECK (waste_type IN ('general', 'recyclable', 'organic', 'hazardous', 'clinical', 'other')),
  quantity NUMERIC(12, 2) NOT NULL CHECK (quantity > 0),
  unit VARCHAR(24) NOT NULL CHECK (length(trim(unit)) BETWEEN 1 AND 24),
  disposal_method VARCHAR(120) NOT NULL CHECK (length(trim(disposal_method)) BETWEEN 2 AND 120),
  note TEXT,
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES public.cleaning_zones(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES public.cleaning_assignments(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cleaning_inspections (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  zone_id UUID NOT NULL,
  assignment_id UUID,
  inspector_staff_id UUID,
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  findings TEXT NOT NULL CHECK (length(trim(findings)) BETWEEN 3 AND 4000),
  corrective_action TEXT,
  follow_up_date DATE,
  inspected_by UUID NOT NULL REFERENCES public.user_profiles(id),
  inspected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, zone_id) REFERENCES public.cleaning_zones(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES public.cleaning_assignments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inspector_staff_id) REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.laundry_charge_rates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(40) NOT NULL CHECK (length(trim(code)) BETWEEN 2 AND 40),
  description VARCHAR(180) NOT NULL CHECK (length(trim(description)) BETWEEN 2 AND 180),
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_by UUID NOT NULL REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE TABLE public.laundry_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  request_number VARCHAR(50) NOT NULL,
  requester_name VARCHAR(150) NOT NULL CHECK (length(trim(requester_name)) BETWEEN 2 AND 150),
  requester_type VARCHAR(16) NOT NULL CHECK (requester_type IN ('student', 'staff', 'department', 'other')),
  items_summary TEXT NOT NULL CHECK (length(trim(items_summary)) BETWEEN 3 AND 2000),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  due_date DATE,
  charge_rate_id UUID,
  charge_amount_kes NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (charge_amount_kes >= 0),
  status VARCHAR(16) NOT NULL DEFAULT 'received'
    CHECK (status IN ('received', 'sorted', 'processing', 'ready', 'returned', 'cancelled')),
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, request_number),
  FOREIGN KEY (tenant_id, charge_rate_id) REFERENCES public.laundry_charge_rates(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.laundry_batches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  batch_number VARCHAR(50) NOT NULL,
  batch_date DATE NOT NULL DEFAULT CURRENT_DATE,
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'processing', 'complete', 'cancelled')),
  note TEXT,
  created_by UUID NOT NULL REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, batch_number)
);

CREATE TABLE public.laundry_batch_requests (
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  batch_id UUID NOT NULL,
  laundry_request_id UUID NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, batch_id, laundry_request_id),
  UNIQUE (tenant_id, laundry_request_id),
  FOREIGN KEY (tenant_id, batch_id) REFERENCES public.laundry_batches(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, laundry_request_id) REFERENCES public.laundry_requests(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.laundry_linen_movements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  laundry_request_id UUID,
  batch_id UUID,
  inventory_item_id UUID,
  movement_type VARCHAR(12) NOT NULL CHECK (movement_type IN ('issue', 'return', 'damage', 'missing')),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  charge_rate_id UUID,
  charge_amount_kes NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (charge_amount_kes >= 0),
  note TEXT,
  recorded_by UUID NOT NULL REFERENCES public.user_profiles(id),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, laundry_request_id) REFERENCES public.laundry_requests(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, batch_id) REFERENCES public.laundry_batches(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, inventory_item_id) REFERENCES public.inventory_items(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, charge_rate_id) REFERENCES public.laundry_charge_rates(tenant_id, id) ON DELETE RESTRICT,
  CHECK (laundry_request_id IS NOT NULL OR batch_id IS NOT NULL)
);

CREATE INDEX idx_cleaning_assignments_schedule ON public.cleaning_assignments(tenant_id, scheduled_for DESC, status);
CREATE INDEX idx_cleaning_inspections_recent ON public.cleaning_inspections(tenant_id, inspected_at DESC);
CREATE INDEX idx_cleaning_waste_recent ON public.cleaning_waste_records(tenant_id, recorded_at DESC);
CREATE INDEX idx_laundry_requests_queue ON public.laundry_requests(tenant_id, status, created_at DESC);
CREATE INDEX idx_laundry_movements_recent ON public.laundry_linen_movements(tenant_id, recorded_at DESC);

DO $$
DECLARE
  v_table TEXT;
BEGIN
  FOREACH v_table IN ARRAY ARRAY[
    'cleaning_zones', 'cleaning_schedules', 'cleaning_checklist_items',
    'cleaning_assignments', 'cleaning_assignment_checks', 'cleaning_supply_usage',
    'cleaning_waste_records', 'cleaning_inspections', 'laundry_charge_rates',
    'laundry_requests', 'laundry_batches', 'laundry_batch_requests', 'laundry_linen_movements'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', v_table);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I FOR SELECT USING (app_security.is_tenant_member(tenant_id) AND app_security.is_module_enabled(tenant_id, ''institutions''))',
      v_table || '_tenant_read', v_table
    );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.require_cleaning_access(p_tenant_id UUID, p_manage BOOLEAN DEFAULT false)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions') THEN
    RAISE EXCEPTION 'Active institution membership is required for cleaning and laundry records.';
  END IF;
  IF p_manage AND NOT app_security.has_permission(p_tenant_id, 'cleaning.manage') THEN
    RAISE EXCEPTION 'cleaning.manage permission is required.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.require_laundry_access(p_tenant_id UUID, p_manage BOOLEAN DEFAULT false)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions') THEN
    RAISE EXCEPTION 'Active institution membership is required for cleaning and laundry records.';
  END IF;
  IF p_manage AND NOT app_security.has_permission(p_tenant_id, 'laundry.manage') THEN
    RAISE EXCEPTION 'laundry.manage permission is required.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_cleaning_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE v_data JSONB;
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id);
  SELECT jsonb_build_object(
    'campuses', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name)
      FROM public.campuses WHERE tenant_id=p_tenant_id AND is_active), '[]'::jsonb),
    'facilities', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'campus_id',campus_id) ORDER BY name)
      FROM public.facilities WHERE tenant_id=p_tenant_id AND is_active), '[]'::jsonb),
    'zones', COALESCE((SELECT jsonb_agg(to_jsonb(z) || jsonb_build_object('campus_name', c.name, 'facility_name', f.name) ORDER BY z.name)
      FROM public.cleaning_zones z JOIN public.campuses c ON c.tenant_id=z.tenant_id AND c.id=z.campus_id
      LEFT JOIN public.facilities f ON f.tenant_id=z.tenant_id AND f.id=z.facility_id WHERE z.tenant_id=p_tenant_id), '[]'::jsonb),
    'schedules', COALESCE((SELECT jsonb_agg(to_jsonb(s) || jsonb_build_object('zone_name', z.name, 'checklist_items',
      COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.position) FROM public.cleaning_checklist_items i
        WHERE i.tenant_id=s.tenant_id AND i.schedule_id=s.id), '[]'::jsonb)) ORDER BY s.created_at DESC)
      FROM public.cleaning_schedules s JOIN public.cleaning_zones z ON z.tenant_id=s.tenant_id AND z.id=s.zone_id WHERE s.tenant_id=p_tenant_id), '[]'::jsonb),
    'assignments', COALESCE((SELECT jsonb_agg(to_jsonb(a) || jsonb_build_object(
      'zone_name', z.name, 'schedule_title', s.title, 'staff_name', concat_ws(' ', st.first_name, st.last_name),
      'checklist_items', COALESCE((SELECT jsonb_agg(to_jsonb(i) || jsonb_build_object(
        'is_done', COALESCE(ch.is_done, false), 'note', ch.note)
        ORDER BY i.position) FROM public.cleaning_checklist_items i
        LEFT JOIN public.cleaning_assignment_checks ch ON ch.tenant_id=i.tenant_id AND ch.assignment_id=a.id AND ch.checklist_item_id=i.id
        WHERE i.tenant_id=a.tenant_id AND i.schedule_id=a.schedule_id), '[]'::jsonb))
      ORDER BY a.scheduled_for DESC, a.created_at DESC)
      FROM public.cleaning_assignments a JOIN public.cleaning_zones z ON z.tenant_id=a.tenant_id AND z.id=a.zone_id
      JOIN public.cleaning_schedules s ON s.tenant_id=a.tenant_id AND s.id=a.schedule_id
      JOIN public.staff_profiles st ON st.tenant_id=a.tenant_id AND st.id=a.staff_id WHERE a.tenant_id=p_tenant_id), '[]'::jsonb),
    'staff', COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'staff_number',staff_number,'first_name',first_name,'last_name',last_name)
      ORDER BY first_name,last_name) FROM public.staff_profiles WHERE tenant_id=p_tenant_id AND status IN ('active','on_leave')), '[]'::jsonb),
    'inventory_items', CASE WHEN app_security.has_permission(p_tenant_id,'inventory.manage')
      AND app_security.is_module_enabled(p_tenant_id,'inventory') THEN COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id',id,'item_code',item_code,'name',name,'unit_of_measure',unit_of_measure,'quantity_on_hand',quantity_on_hand)
        ORDER BY item_code) FROM public.inventory_items WHERE tenant_id=p_tenant_id), '[]'::jsonb) ELSE '[]'::jsonb END,
    'supplies', COALESCE((SELECT jsonb_agg(to_jsonb(u) || jsonb_build_object('item_code',i.item_code,'item_name',i.name,'assignment_date',a.scheduled_for)
      ORDER BY u.recorded_at DESC) FROM public.cleaning_supply_usage u JOIN public.inventory_items i ON i.tenant_id=u.tenant_id AND i.id=u.inventory_item_id
      JOIN public.cleaning_assignments a ON a.tenant_id=u.tenant_id AND a.id=u.assignment_id WHERE u.tenant_id=p_tenant_id), '[]'::jsonb),
    'waste_records', COALESCE((SELECT jsonb_agg(to_jsonb(w) || jsonb_build_object('zone_name',z.name) ORDER BY w.recorded_at DESC)
      FROM public.cleaning_waste_records w JOIN public.cleaning_zones z ON z.tenant_id=w.tenant_id AND z.id=w.zone_id WHERE w.tenant_id=p_tenant_id), '[]'::jsonb),
    'inspections', COALESCE((SELECT jsonb_agg(to_jsonb(i) || jsonb_build_object('zone_name',z.name) ORDER BY i.inspected_at DESC)
      FROM public.cleaning_inspections i JOIN public.cleaning_zones z ON z.tenant_id=i.tenant_id AND z.id=i.zone_id WHERE i.tenant_id=p_tenant_id), '[]'::jsonb)
  ) INTO v_data;
  RETURN v_data;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_cleaning_zone(
  p_tenant_id UUID, p_campus_id UUID, p_facility_id UUID, p_name TEXT, p_location_details TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id, true);
  IF length(trim(coalesce(p_name,''))) NOT BETWEEN 2 AND 150 OR NOT EXISTS (
    SELECT 1 FROM public.campuses WHERE tenant_id=p_tenant_id AND id=p_campus_id AND is_active
  ) OR (p_facility_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.facilities WHERE tenant_id=p_tenant_id AND id=p_facility_id AND campus_id=p_campus_id AND is_active
  )) THEN RAISE EXCEPTION 'Choose a valid active campus/facility and enter a zone name.'; END IF;
  INSERT INTO public.cleaning_zones(tenant_id,campus_id,facility_id,name,location_details,created_by)
  VALUES(p_tenant_id,p_campus_id,p_facility_id,trim(p_name),nullif(trim(p_location_details),''),auth.uid()) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs(tenant_id,actor_user_id,action,module_code,entity_type,entity_id)
  VALUES(p_tenant_id,auth.uid(),'cleaning.zone_created','institutions','cleaning_zone',v_id);
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.create_cleaning_schedule(
  p_tenant_id UUID, p_zone_id UUID, p_title TEXT, p_frequency TEXT, p_starts_on DATE,
  p_due_time TIME, p_checklist_items TEXT[]
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_item TEXT; v_position INTEGER := 0;
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id,true);
  IF length(trim(coalesce(p_title,''))) NOT BETWEEN 2 AND 180
     OR p_frequency NOT IN ('daily','weekly','fortnightly','monthly','one_off')
     OR coalesce(cardinality(p_checklist_items),0) NOT BETWEEN 1 AND 100
     OR NOT EXISTS(SELECT 1 FROM public.cleaning_zones WHERE tenant_id=p_tenant_id AND id=p_zone_id AND is_active) THEN
    RAISE EXCEPTION 'Choose an active zone, valid frequency, title and at least one checklist item.';
  END IF;
  INSERT INTO public.cleaning_schedules(tenant_id,zone_id,title,frequency,starts_on,due_time,created_by)
  VALUES(p_tenant_id,p_zone_id,trim(p_title),p_frequency,coalesce(p_starts_on,CURRENT_DATE),p_due_time,auth.uid())
  RETURNING id INTO v_id;
  FOREACH v_item IN ARRAY p_checklist_items LOOP
    v_position := v_position + 1;
    IF length(trim(coalesce(v_item,''))) NOT BETWEEN 2 AND 500 THEN RAISE EXCEPTION 'Each checklist item must contain 2 to 500 characters.'; END IF;
    INSERT INTO public.cleaning_checklist_items(tenant_id,schedule_id,position,item_text)
    VALUES(p_tenant_id,v_id,v_position,trim(v_item));
  END LOOP;
  INSERT INTO public.audit_logs(tenant_id,actor_user_id,action,module_code,entity_type,entity_id)
  VALUES(p_tenant_id,auth.uid(),'cleaning.schedule_created','institutions','cleaning_schedule',v_id);
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.assign_cleaning_schedule(
  p_tenant_id UUID, p_schedule_id UUID, p_staff_id UUID, p_scheduled_for DATE
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_zone_id UUID;
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id,true);
  SELECT zone_id INTO v_zone_id FROM public.cleaning_schedules WHERE tenant_id=p_tenant_id AND id=p_schedule_id AND is_active;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.staff_profiles WHERE tenant_id=p_tenant_id AND id=p_staff_id AND status IN ('active','on_leave'))
    OR p_scheduled_for IS NULL THEN RAISE EXCEPTION 'Choose an active cleaning schedule, staff member and service date.'; END IF;
  INSERT INTO public.cleaning_assignments(tenant_id,schedule_id,zone_id,staff_id,scheduled_for,assigned_by)
  VALUES(p_tenant_id,p_schedule_id,v_zone_id,p_staff_id,p_scheduled_for,auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.set_cleaning_assignment_check(
  p_tenant_id UUID, p_assignment_id UUID, p_checklist_item_id UUID, p_is_done BOOLEAN, p_note TEXT DEFAULT NULL
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_schedule_id UUID;
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id,true);
  SELECT schedule_id INTO v_schedule_id FROM public.cleaning_assignments
  WHERE tenant_id=p_tenant_id AND id=p_assignment_id AND status IN ('assigned','in_progress') FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.cleaning_checklist_items
    WHERE tenant_id=p_tenant_id AND id=p_checklist_item_id AND schedule_id=v_schedule_id) THEN
    RAISE EXCEPTION 'Checklist item does not belong to an open assignment in this institution.';
  END IF;
  INSERT INTO public.cleaning_assignment_checks(tenant_id,assignment_id,checklist_item_id,is_done,note,checked_by,checked_at)
  VALUES(p_tenant_id,p_assignment_id,p_checklist_item_id,p_is_done,nullif(trim(p_note),''),CASE WHEN p_is_done THEN auth.uid() END,CASE WHEN p_is_done THEN now() END)
  ON CONFLICT(tenant_id,assignment_id,checklist_item_id) DO UPDATE SET
    is_done=EXCLUDED.is_done,note=EXCLUDED.note,checked_by=EXCLUDED.checked_by,checked_at=EXCLUDED.checked_at;
  UPDATE public.cleaning_assignments SET status=CASE WHEN p_is_done THEN 'in_progress' ELSE 'assigned' END
  WHERE tenant_id=p_tenant_id AND id=p_assignment_id;
END; $$;

CREATE OR REPLACE FUNCTION public.complete_cleaning_assignment(
  p_tenant_id UUID, p_assignment_id UUID, p_completion_note TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id,true);
  IF length(trim(coalesce(p_completion_note,''))) NOT BETWEEN 3 AND 2000 THEN RAISE EXCEPTION 'Enter a completion note.'; END IF;
  UPDATE public.cleaning_assignments a SET status='completed',completion_note=trim(p_completion_note),
    completed_by=auth.uid(),completed_at=now()
  WHERE a.tenant_id=p_tenant_id AND a.id=p_assignment_id AND a.status IN ('assigned','in_progress')
    AND EXISTS(SELECT 1 FROM public.cleaning_checklist_items i WHERE i.tenant_id=a.tenant_id AND i.schedule_id=a.schedule_id)
    AND NOT EXISTS(SELECT 1 FROM public.cleaning_checklist_items i LEFT JOIN public.cleaning_assignment_checks c
      ON c.tenant_id=i.tenant_id AND c.assignment_id=a.id AND c.checklist_item_id=i.id
      WHERE i.tenant_id=a.tenant_id AND i.schedule_id=a.schedule_id AND coalesce(c.is_done,false)=false);
  IF NOT FOUND THEN RAISE EXCEPTION 'Complete every checklist item before submitting the cleaning assignment.'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.verify_cleaning_assignment(
  p_tenant_id UUID, p_assignment_id UUID, p_verification_note TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id,true);
  IF length(trim(coalesce(p_verification_note,''))) NOT BETWEEN 3 AND 2000 THEN RAISE EXCEPTION 'Enter a verification note.'; END IF;
  UPDATE public.cleaning_assignments SET status='verified',verified_by=auth.uid(),verified_at=now(),verification_note=trim(p_verification_note)
  WHERE tenant_id=p_tenant_id AND id=p_assignment_id AND status='completed';
  IF NOT FOUND THEN RAISE EXCEPTION 'Only completed cleaning work can be verified.'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.record_cleaning_supply_usage(
  p_tenant_id UUID, p_assignment_id UUID, p_inventory_item_id UUID, p_quantity NUMERIC, p_note TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id,true);
  IF p_quantity IS NULL OR p_quantity<=0 OR NOT EXISTS(SELECT 1 FROM public.cleaning_assignments WHERE tenant_id=p_tenant_id AND id=p_assignment_id)
    OR NOT EXISTS(SELECT 1 FROM public.inventory_items WHERE tenant_id=p_tenant_id AND id=p_inventory_item_id) THEN
    RAISE EXCEPTION 'Select this institution''s assignment and inventory item and enter a positive quantity.';
  END IF;
  INSERT INTO public.cleaning_supply_usage(tenant_id,assignment_id,inventory_item_id,quantity_used,note,recorded_by)
  VALUES(p_tenant_id,p_assignment_id,p_inventory_item_id,p_quantity,nullif(trim(p_note),''),auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.record_cleaning_waste(
  p_tenant_id UUID, p_zone_id UUID, p_assignment_id UUID, p_waste_type TEXT, p_quantity NUMERIC,
  p_unit TEXT, p_disposal_method TEXT, p_note TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id,true);
  IF p_waste_type NOT IN ('general','recyclable','organic','hazardous','clinical','other') OR p_quantity IS NULL OR p_quantity<=0
    OR length(trim(coalesce(p_unit,''))) NOT BETWEEN 1 AND 24 OR length(trim(coalesce(p_disposal_method,''))) NOT BETWEEN 2 AND 120
    OR NOT EXISTS(SELECT 1 FROM public.cleaning_zones WHERE tenant_id=p_tenant_id AND id=p_zone_id)
    OR (p_assignment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.cleaning_assignments WHERE tenant_id=p_tenant_id AND id=p_assignment_id AND zone_id=p_zone_id)) THEN
    RAISE EXCEPTION 'Enter a valid waste record for a zone in this institution.';
  END IF;
  INSERT INTO public.cleaning_waste_records(tenant_id,zone_id,assignment_id,waste_type,quantity,unit,disposal_method,note,recorded_by)
  VALUES(p_tenant_id,p_zone_id,p_assignment_id,p_waste_type,p_quantity,trim(p_unit),trim(p_disposal_method),nullif(trim(p_note),''),auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.record_cleaning_inspection(
  p_tenant_id UUID, p_zone_id UUID, p_assignment_id UUID, p_inspector_staff_id UUID,
  p_score INTEGER, p_findings TEXT, p_corrective_action TEXT, p_follow_up_date DATE
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  PERFORM app_security.require_cleaning_access(p_tenant_id,true);
  IF p_score NOT BETWEEN 0 AND 100 OR length(trim(coalesce(p_findings,''))) NOT BETWEEN 3 AND 4000
    OR NOT EXISTS(SELECT 1 FROM public.cleaning_zones WHERE tenant_id=p_tenant_id AND id=p_zone_id)
    OR (p_assignment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.cleaning_assignments WHERE tenant_id=p_tenant_id AND id=p_assignment_id AND zone_id=p_zone_id))
    OR (p_inspector_staff_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.staff_profiles WHERE tenant_id=p_tenant_id AND id=p_inspector_staff_id AND status IN ('active','on_leave'))) THEN
    RAISE EXCEPTION 'Enter valid inspection details and references from this institution.';
  END IF;
  INSERT INTO public.cleaning_inspections(tenant_id,zone_id,assignment_id,inspector_staff_id,score,findings,corrective_action,follow_up_date,inspected_by)
  VALUES(p_tenant_id,p_zone_id,p_assignment_id,p_inspector_staff_id,p_score,trim(p_findings),nullif(trim(p_corrective_action),''),p_follow_up_date,auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.get_laundry_dashboard(p_tenant_id UUID)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_data JSONB;
BEGIN
  PERFORM app_security.require_laundry_access(p_tenant_id);
  SELECT jsonb_build_object(
    'requests',COALESCE((SELECT jsonb_agg(to_jsonb(r) || jsonb_build_object('charge_code',c.code) ORDER BY r.created_at DESC)
      FROM public.laundry_requests r LEFT JOIN public.laundry_charge_rates c ON c.tenant_id=r.tenant_id AND c.id=r.charge_rate_id WHERE r.tenant_id=p_tenant_id),'[]'::jsonb),
    'batches',COALESCE((SELECT jsonb_agg(to_jsonb(b) || jsonb_build_object('request_count',
      (SELECT count(*) FROM public.laundry_batch_requests br WHERE br.tenant_id=b.tenant_id AND br.batch_id=b.id)) ORDER BY b.created_at DESC)
      FROM public.laundry_batches b WHERE b.tenant_id=p_tenant_id),'[]'::jsonb),
    'movements',COALESCE((SELECT jsonb_agg(to_jsonb(m) || jsonb_build_object('request_number',r.request_number,'batch_number',b.batch_number,
      'item_code',i.item_code,'item_name',i.name,'charge_code',c.code) ORDER BY m.recorded_at DESC)
      FROM public.laundry_linen_movements m LEFT JOIN public.laundry_requests r ON r.tenant_id=m.tenant_id AND r.id=m.laundry_request_id
      LEFT JOIN public.laundry_batches b ON b.tenant_id=m.tenant_id AND b.id=m.batch_id
      LEFT JOIN public.inventory_items i ON i.tenant_id=m.tenant_id AND i.id=m.inventory_item_id
      LEFT JOIN public.laundry_charge_rates c ON c.tenant_id=m.tenant_id AND c.id=m.charge_rate_id WHERE m.tenant_id=p_tenant_id),'[]'::jsonb),
    'charge_rates',COALESCE((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.code) FROM public.laundry_charge_rates c WHERE c.tenant_id=p_tenant_id),'[]'::jsonb),
    'inventory_items',CASE WHEN app_security.has_permission(p_tenant_id,'inventory.manage') AND app_security.is_module_enabled(p_tenant_id,'inventory')
      THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'item_code',item_code,'name',name,'unit_of_measure',unit_of_measure)
        ORDER BY item_code) FROM public.inventory_items WHERE tenant_id=p_tenant_id),'[]'::jsonb) ELSE '[]'::jsonb END
  ) INTO v_data;
  RETURN v_data;
END; $$;

CREATE OR REPLACE FUNCTION public.set_laundry_charge_rate(
  p_tenant_id UUID, p_rate_id UUID, p_code TEXT, p_description TEXT, p_amount_kes NUMERIC, p_is_active BOOLEAN
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID;
BEGIN
  PERFORM app_security.require_laundry_access(p_tenant_id,true);
  IF length(trim(coalesce(p_code,''))) NOT BETWEEN 2 AND 40 OR length(trim(coalesce(p_description,''))) NOT BETWEEN 2 AND 180
    OR p_amount_kes IS NULL OR p_amount_kes<0 THEN RAISE EXCEPTION 'Enter a valid charge code, description and non-negative amount.'; END IF;
  IF p_rate_id IS NULL THEN
    INSERT INTO public.laundry_charge_rates(tenant_id,code,description,amount_kes,is_active,updated_by)
    VALUES(p_tenant_id,trim(p_code),trim(p_description),p_amount_kes,coalesce(p_is_active,true),auth.uid()) RETURNING id INTO v_id;
  ELSE
    UPDATE public.laundry_charge_rates SET code=trim(p_code),description=trim(p_description),amount_kes=p_amount_kes,
      is_active=coalesce(p_is_active,true),updated_by=auth.uid(),updated_at=now()
    WHERE tenant_id=p_tenant_id AND id=p_rate_id RETURNING id INTO v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Laundry charge rate not found in this institution.'; END IF;
  END IF;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.create_laundry_request(
  p_tenant_id UUID, p_requester_name TEXT, p_requester_type TEXT, p_items_summary TEXT, p_quantity INTEGER,
  p_due_date DATE, p_charge_rate_id UUID
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_rate NUMERIC(12,2) := 0;
BEGIN
  PERFORM app_security.require_laundry_access(p_tenant_id,true);
  IF length(trim(coalesce(p_requester_name,''))) NOT BETWEEN 2 AND 150 OR p_requester_type NOT IN ('student','staff','department','other')
    OR length(trim(coalesce(p_items_summary,''))) NOT BETWEEN 3 AND 2000 OR p_quantity IS NULL OR p_quantity<=0 THEN
    RAISE EXCEPTION 'Enter valid requester, item details, requester type and quantity.';
  END IF;
  IF p_charge_rate_id IS NOT NULL THEN
    SELECT amount_kes INTO v_rate FROM public.laundry_charge_rates WHERE tenant_id=p_tenant_id AND id=p_charge_rate_id AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active charge rate belonging to this institution.'; END IF;
  END IF;
  INSERT INTO public.laundry_requests(tenant_id,request_number,requester_name,requester_type,items_summary,quantity,due_date,charge_rate_id,charge_amount_kes,created_by)
  VALUES(p_tenant_id,'LR-'||upper(substr(replace(uuid_generate_v4()::text,'-',''),1,12)),trim(p_requester_name),p_requester_type,
    trim(p_items_summary),p_quantity,p_due_date,p_charge_rate_id,v_rate*p_quantity,auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.update_laundry_request_status(
  p_tenant_id UUID, p_request_id UUID, p_status TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_security.require_laundry_access(p_tenant_id,true);
  IF p_status NOT IN ('received','sorted','processing','ready','returned','cancelled') THEN RAISE EXCEPTION 'Invalid laundry status.'; END IF;
  UPDATE public.laundry_requests SET status=p_status,updated_at=now()
  WHERE tenant_id=p_tenant_id AND id=p_request_id AND status NOT IN ('returned','cancelled');
  IF NOT FOUND THEN RAISE EXCEPTION 'Laundry request not found or already closed.'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.create_laundry_batch(
  p_tenant_id UUID, p_request_ids UUID[], p_batch_date DATE, p_note TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_count INTEGER;
BEGIN
  PERFORM app_security.require_laundry_access(p_tenant_id,true);
  IF coalesce(cardinality(p_request_ids),0) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Select between 1 and 100 requests for the batch.'; END IF;
  SELECT count(*) INTO v_count FROM public.laundry_requests WHERE tenant_id=p_tenant_id AND id=ANY(p_request_ids)
    AND status IN ('received','sorted');
  IF v_count<>cardinality(p_request_ids) THEN RAISE EXCEPTION 'Every batch request must be open and belong to this institution.'; END IF;
  INSERT INTO public.laundry_batches(tenant_id,batch_number,batch_date,note,created_by)
  VALUES(p_tenant_id,'LB-'||upper(substr(replace(uuid_generate_v4()::text,'-',''),1,12)),coalesce(p_batch_date,CURRENT_DATE),nullif(trim(p_note),''),auth.uid())
  RETURNING id INTO v_id;
  INSERT INTO public.laundry_batch_requests(tenant_id,batch_id,laundry_request_id) SELECT p_tenant_id,v_id,unnest(p_request_ids);
  UPDATE public.laundry_requests SET status='processing',updated_at=now() WHERE tenant_id=p_tenant_id AND id=ANY(p_request_ids);
  RETURN v_id;
END; $$;

CREATE OR REPLACE FUNCTION public.update_laundry_batch_status(
  p_tenant_id UUID, p_batch_id UUID, p_status TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_security.require_laundry_access(p_tenant_id,true);
  IF p_status NOT IN ('open','processing','complete','cancelled') THEN RAISE EXCEPTION 'Invalid batch status.'; END IF;
  UPDATE public.laundry_batches SET status=p_status WHERE tenant_id=p_tenant_id AND id=p_batch_id AND status NOT IN ('complete','cancelled');
  IF NOT FOUND THEN RAISE EXCEPTION 'Laundry batch not found or already closed.'; END IF;
END; $$;

CREATE OR REPLACE FUNCTION public.record_laundry_linen_movement(
  p_tenant_id UUID, p_request_id UUID, p_batch_id UUID, p_inventory_item_id UUID, p_movement_type TEXT,
  p_quantity INTEGER, p_charge_rate_id UUID, p_note TEXT
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_rate NUMERIC(12,2) := 0;
BEGIN
  PERFORM app_security.require_laundry_access(p_tenant_id,true);
  IF p_movement_type NOT IN ('issue','return','damage','missing') OR p_quantity IS NULL OR p_quantity<=0
    OR (p_request_id IS NULL AND p_batch_id IS NULL)
    OR (p_request_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.laundry_requests WHERE tenant_id=p_tenant_id AND id=p_request_id))
    OR (p_batch_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.laundry_batches WHERE tenant_id=p_tenant_id AND id=p_batch_id))
    OR (p_inventory_item_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.inventory_items WHERE tenant_id=p_tenant_id AND id=p_inventory_item_id)) THEN
    RAISE EXCEPTION 'Enter a valid linen movement and references from this institution.';
  END IF;
  IF p_charge_rate_id IS NOT NULL THEN
    SELECT amount_kes INTO v_rate FROM public.laundry_charge_rates WHERE tenant_id=p_tenant_id AND id=p_charge_rate_id AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Choose an active charge rate belonging to this institution.'; END IF;
  END IF;
  INSERT INTO public.laundry_linen_movements(tenant_id,laundry_request_id,batch_id,inventory_item_id,movement_type,quantity,
    charge_rate_id,charge_amount_kes,note,recorded_by)
  VALUES(p_tenant_id,p_request_id,p_batch_id,p_inventory_item_id,p_movement_type,p_quantity,p_charge_rate_id,
    v_rate*p_quantity,nullif(trim(p_note),''),auth.uid()) RETURNING id INTO v_id;
  RETURN v_id;
END; $$;

REVOKE ALL ON FUNCTION app_security.require_cleaning_access(UUID,BOOLEAN) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION app_security.require_laundry_access(UUID,BOOLEAN) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION app_security.require_cleaning_access(UUID,BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION app_security.require_laundry_access(UUID,BOOLEAN) TO authenticated;

DO $$
DECLARE v_signature TEXT;
BEGIN
  FOREACH v_signature IN ARRAY ARRAY[
    'public.get_cleaning_dashboard(UUID)',
    'public.create_cleaning_zone(UUID,UUID,UUID,TEXT,TEXT)',
    'public.create_cleaning_schedule(UUID,UUID,TEXT,TEXT,DATE,TIME,TEXT[])',
    'public.assign_cleaning_schedule(UUID,UUID,UUID,DATE)',
    'public.set_cleaning_assignment_check(UUID,UUID,UUID,BOOLEAN,TEXT)',
    'public.complete_cleaning_assignment(UUID,UUID,TEXT)',
    'public.verify_cleaning_assignment(UUID,UUID,TEXT)',
    'public.record_cleaning_supply_usage(UUID,UUID,UUID,NUMERIC,TEXT)',
    'public.record_cleaning_waste(UUID,UUID,UUID,TEXT,NUMERIC,TEXT,TEXT,TEXT)',
    'public.record_cleaning_inspection(UUID,UUID,UUID,UUID,INTEGER,TEXT,TEXT,DATE)',
    'public.get_laundry_dashboard(UUID)',
    'public.set_laundry_charge_rate(UUID,UUID,TEXT,TEXT,NUMERIC,BOOLEAN)',
    'public.create_laundry_request(UUID,TEXT,TEXT,TEXT,INTEGER,DATE,UUID)',
    'public.update_laundry_request_status(UUID,UUID,TEXT)',
    'public.create_laundry_batch(UUID,UUID[],DATE,TEXT)',
    'public.update_laundry_batch_status(UUID,UUID,TEXT)',
    'public.record_laundry_linen_movement(UUID,UUID,UUID,UUID,TEXT,INTEGER,UUID,TEXT)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon',v_signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated',v_signature);
  END LOOP;
END;
$$;
