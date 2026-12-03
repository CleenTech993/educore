-- ============================================================================
-- EduCore IMS - Migration 0040: Accommodation Operations
-- ============================================================================

ALTER TABLE public.hostel_allocations
  ADD CONSTRAINT hostel_allocations_tenant_id_key UNIQUE (tenant_id, id);

CREATE TABLE public.hostel_applications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  preferred_block_id UUID,
  applicant_notes TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted', 'approved', 'rejected', 'withdrawn')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  decided_by UUID REFERENCES public.user_profiles(id),
  decision_note TEXT,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, preferred_block_id) REFERENCES public.hostel_blocks(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX idx_hostel_application_open_student_term
  ON public.hostel_applications(tenant_id, student_id, academic_term_id)
  WHERE status = 'submitted';

CREATE TABLE public.hostel_transfers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  allocation_id UUID NOT NULL,
  requested_bed_id UUID NOT NULL,
  new_allocation_id UUID,
  status VARCHAR(16) NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'completed', 'rejected', 'cancelled')),
  reason TEXT NOT NULL,
  decision_note TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  decided_by UUID REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, allocation_id) REFERENCES public.hostel_allocations(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, requested_bed_id) REFERENCES public.hostel_beds(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, new_allocation_id) REFERENCES public.hostel_allocations(tenant_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX idx_hostel_transfer_pending_allocation
  ON public.hostel_transfers(tenant_id, allocation_id)
  WHERE status = 'requested';

CREATE TABLE public.hostel_maintenance_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  room_id UUID,
  bed_id UUID,
  category VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  priority VARCHAR(12) NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status VARCHAR(16) NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'assigned', 'in_progress', 'completed', 'cancelled')),
  assigned_staff_id UUID REFERENCES public.staff_profiles(id),
  estimated_cost_kes NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_cost_kes >= 0),
  actual_cost_kes NUMERIC(12, 2) CHECK (actual_cost_kes IS NULL OR actual_cost_kes >= 0),
  resolution_note TEXT,
  reported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  created_by UUID REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, room_id) REFERENCES public.hostel_rooms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, bed_id) REFERENCES public.hostel_beds(tenant_id, id) ON DELETE RESTRICT,
  CHECK (room_id IS NOT NULL OR bed_id IS NOT NULL)
);

ALTER TABLE public.hostel_maintenance_requests
  DROP CONSTRAINT hostel_maintenance_requests_assigned_staff_id_fkey,
  ADD CONSTRAINT hostel_maintenance_assignee_tenant_fk
    FOREIGN KEY (tenant_id, assigned_staff_id)
    REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT;

CREATE TABLE public.hostel_clearances (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  allocation_id UUID NOT NULL,
  room_inspected BOOLEAN NOT NULL DEFAULT false,
  key_returned BOOLEAN NOT NULL DEFAULT false,
  fees_cleared BOOLEAN NOT NULL DEFAULT false,
  status VARCHAR(12) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'hold', 'cleared')),
  notes TEXT,
  updated_by UUID REFERENCES public.user_profiles(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, allocation_id),
  FOREIGN KEY (tenant_id, allocation_id) REFERENCES public.hostel_allocations(tenant_id, id) ON DELETE RESTRICT,
  CHECK (status <> 'cleared' OR (room_inspected AND key_returned AND fees_cleared))
);

ALTER TABLE public.hostel_allocations
  ADD COLUMN hostel_invoice_id UUID;

ALTER TABLE public.hostel_allocations
  ADD CONSTRAINT hostel_allocation_invoice_tenant_fk
  FOREIGN KEY (tenant_id, hostel_invoice_id)
  REFERENCES public.student_invoices(tenant_id, id) ON DELETE RESTRICT;

CREATE INDEX idx_hostel_applications_queue
  ON public.hostel_applications(tenant_id, status, submitted_at);
CREATE INDEX idx_hostel_maintenance_open
  ON public.hostel_maintenance_requests(tenant_id, status, priority, reported_at);

ALTER TABLE public.hostel_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostel_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostel_maintenance_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hostel_clearances ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.hostel_blocks, public.hostel_rooms, public.hostel_beds,
  public.hostel_allocations, public.hostel_applications, public.hostel_transfers,
  public.hostel_maintenance_requests, public.hostel_clearances
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION app_security.require_hostel_manager(p_tenant_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hostel')
     OR NOT app_security.has_permission(p_tenant_id, 'hostel.manage') THEN
    RAISE EXCEPTION 'Active hostel.manage access is required.';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION app_security.create_hostel_invoice(
  p_tenant_id UUID,
  p_student_id UUID,
  p_term_id UUID,
  p_allocation_id UUID,
  p_amount NUMERIC,
  p_description TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_category_id UUID;
  v_invoice_id UUID;
  v_due_date DATE;
BEGIN
  IF p_amount <= 0 THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.fee_categories (tenant_id, code, name, description)
  VALUES (p_tenant_id, 'HOSTEL_ACCOMMODATION', 'Hostel Accommodation', 'Accommodation charges')
  ON CONFLICT (tenant_id, code) DO NOTHING;

  SELECT id INTO v_category_id
  FROM public.fee_categories
  WHERE tenant_id = p_tenant_id AND code = 'HOSTEL_ACCOMMODATION';

  SELECT start_date INTO v_due_date
  FROM public.academic_terms
  WHERE tenant_id = p_tenant_id AND id = p_term_id;

  INSERT INTO public.student_invoices (
    tenant_id, student_id, academic_term_id, invoice_number,
    total_amount_kes, due_date, issued_by
  ) VALUES (
    p_tenant_id, p_student_id, p_term_id,
    'HST-' || upper(replace(p_allocation_id::TEXT, '-', '')),
    p_amount, v_due_date, auth.uid()
  )
  RETURNING id INTO v_invoice_id;

  INSERT INTO public.student_invoice_items (
    tenant_id, invoice_id, fee_category_id, description, amount_kes
  ) VALUES (
    p_tenant_id, v_invoice_id, v_category_id, left(p_description, 180), p_amount
  );

  RETURN v_invoice_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_accommodation_dashboard(p_tenant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dashboard JSONB;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'hostel.dashboard_viewed', 'hostel', 'hostel_operations',
    jsonb_build_object('residence_records_accessed', true), true
  );

  SELECT jsonb_build_object(
    'blocks', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', block.id, 'tenant_id', block.tenant_id, 'campus_id', block.campus_id,
        'campus_name', campus.name, 'code', block.code, 'name', block.name,
        'gender_restriction', block.gender_restriction
      ) ORDER BY block.name)
      FROM public.hostel_blocks block
      JOIN public.campuses campus ON campus.tenant_id = block.tenant_id AND campus.id = block.campus_id
      WHERE block.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'rooms', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', room.id, 'hostel_block_id', room.hostel_block_id, 'block_name', block.name,
        'block_code', block.code, 'room_number', room.room_number,
        'floor_number', room.floor_number, 'bed_capacity', room.bed_capacity,
        'term_fee_kes', room.term_fee_kes, 'status', room.status
      ) ORDER BY block.name, room.floor_number, room.room_number)
      FROM public.hostel_rooms room
      JOIN public.hostel_blocks block ON block.tenant_id = room.tenant_id AND block.id = room.hostel_block_id
      WHERE room.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'beds', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', bed.id, 'room_id', bed.room_id, 'room_number', room.room_number,
        'block_id', block.id, 'block_name', block.name, 'bed_code', bed.bed_code,
        'is_occupied', bed.is_occupied,
        'is_available', (NOT bed.is_occupied AND room.status = 'available'
          AND NOT EXISTS (
            SELECT 1 FROM public.hostel_allocations active
            WHERE active.tenant_id = bed.tenant_id AND active.bed_id = bed.id
              AND active.status IN ('approved', 'checked_in')
          ))
      ) ORDER BY block.name, room.room_number, bed.bed_code)
      FROM public.hostel_beds bed
      JOIN public.hostel_rooms room ON room.tenant_id = bed.tenant_id AND room.id = bed.room_id
      JOIN public.hostel_blocks block ON block.tenant_id = room.tenant_id AND block.id = room.hostel_block_id
      WHERE bed.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'applications', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', application.id, 'student_id', application.student_id,
        'student_name', concat_ws(' ', student.first_name, student.last_name),
        'admission_number', student.admission_number, 'gender', student.gender,
        'academic_term_id', application.academic_term_id, 'term_name', term.name,
        'preferred_block_id', application.preferred_block_id, 'preferred_block_name', preferred.name,
        'applicant_notes', application.applicant_notes, 'status', application.status,
        'submitted_at', application.submitted_at, 'decision_note', application.decision_note
      ) ORDER BY application.submitted_at DESC)
      FROM public.hostel_applications application
      JOIN public.students student ON student.tenant_id = application.tenant_id AND student.id = application.student_id
      JOIN public.academic_terms term ON term.tenant_id = application.tenant_id AND term.id = application.academic_term_id
      LEFT JOIN public.hostel_blocks preferred ON preferred.tenant_id = application.tenant_id AND preferred.id = application.preferred_block_id
      WHERE application.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'allocations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', allocation.id, 'student_id', allocation.student_id,
        'student_name', concat_ws(' ', student.first_name, student.last_name),
        'admission_number', student.admission_number, 'gender', student.gender,
        'academic_term_id', allocation.academic_term_id, 'term_name', term.name,
        'bed_id', allocation.bed_id, 'bed_code', bed.bed_code, 'room_id', room.id,
        'room_number', room.room_number, 'block_name', block.name,
        'status', allocation.status, 'allocated_at', allocation.allocated_at,
        'checked_out_at', allocation.checked_out_at, 'hostel_invoice_id', allocation.hostel_invoice_id,
        'invoice_number', invoice.invoice_number, 'invoice_amount_kes', invoice.total_amount_kes,
        'invoice_balance_kes', invoice.balance_kes, 'invoice_status', invoice.status
      ) ORDER BY allocation.allocated_at DESC)
      FROM public.hostel_allocations allocation
      JOIN public.students student ON student.tenant_id = allocation.tenant_id AND student.id = allocation.student_id
      JOIN public.academic_terms term ON term.tenant_id = allocation.tenant_id AND term.id = allocation.academic_term_id
      JOIN public.hostel_beds bed ON bed.tenant_id = allocation.tenant_id AND bed.id = allocation.bed_id
      JOIN public.hostel_rooms room ON room.tenant_id = bed.tenant_id AND room.id = bed.room_id
      JOIN public.hostel_blocks block ON block.tenant_id = room.tenant_id AND block.id = room.hostel_block_id
      LEFT JOIN public.student_invoices invoice
        ON invoice.tenant_id = allocation.tenant_id AND invoice.id = allocation.hostel_invoice_id
      WHERE allocation.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'transfers', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', transfer.id, 'allocation_id', transfer.allocation_id,
        'student_name', concat_ws(' ', student.first_name, student.last_name),
        'admission_number', student.admission_number,
        'from_bed_code', from_bed.bed_code, 'from_room_number', from_room.room_number,
        'to_bed_id', transfer.requested_bed_id, 'to_bed_code', to_bed.bed_code,
        'to_room_number', to_room.room_number, 'to_block_name', to_block.name,
        'status', transfer.status, 'reason', transfer.reason, 'decision_note', transfer.decision_note,
        'requested_at', transfer.requested_at
      ) ORDER BY transfer.requested_at DESC)
      FROM public.hostel_transfers transfer
      JOIN public.hostel_allocations allocation ON allocation.tenant_id = transfer.tenant_id AND allocation.id = transfer.allocation_id
      JOIN public.students student ON student.tenant_id = allocation.tenant_id AND student.id = allocation.student_id
      JOIN public.hostel_beds from_bed ON from_bed.tenant_id = allocation.tenant_id AND from_bed.id = allocation.bed_id
      JOIN public.hostel_rooms from_room ON from_room.tenant_id = from_bed.tenant_id AND from_room.id = from_bed.room_id
      JOIN public.hostel_beds to_bed ON to_bed.tenant_id = transfer.tenant_id AND to_bed.id = transfer.requested_bed_id
      JOIN public.hostel_rooms to_room ON to_room.tenant_id = to_bed.tenant_id AND to_room.id = to_bed.room_id
      JOIN public.hostel_blocks to_block ON to_block.tenant_id = to_room.tenant_id AND to_block.id = to_room.hostel_block_id
      WHERE transfer.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'maintenance', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', request.id, 'room_id', request.room_id, 'room_number', room.room_number,
        'bed_id', request.bed_id, 'bed_code', bed.bed_code, 'block_name', block.name,
        'category', request.category, 'description', request.description,
        'priority', request.priority, 'status', request.status,
        'assigned_staff_id', request.assigned_staff_id,
        'estimated_cost_kes', request.estimated_cost_kes, 'actual_cost_kes', request.actual_cost_kes,
        'resolution_note', request.resolution_note, 'reported_at', request.reported_at,
        'completed_at', request.completed_at
      ) ORDER BY request.reported_at DESC)
      FROM public.hostel_maintenance_requests request
      LEFT JOIN public.hostel_rooms room ON room.tenant_id = request.tenant_id AND room.id = request.room_id
      LEFT JOIN public.hostel_blocks block ON block.tenant_id = room.tenant_id AND block.id = room.hostel_block_id
      LEFT JOIN public.hostel_beds bed ON bed.tenant_id = request.tenant_id AND bed.id = request.bed_id
      WHERE request.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'clearances', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', clearance.id, 'allocation_id', clearance.allocation_id,
        'student_name', concat_ws(' ', student.first_name, student.last_name),
        'admission_number', student.admission_number, 'bed_code', bed.bed_code,
        'room_number', room.room_number, 'block_name', block.name,
        'room_inspected', clearance.room_inspected, 'key_returned', clearance.key_returned,
        'fees_cleared', clearance.fees_cleared, 'status', clearance.status,
        'notes', clearance.notes, 'updated_at', clearance.updated_at
      ) ORDER BY clearance.updated_at DESC)
      FROM public.hostel_clearances clearance
      JOIN public.hostel_allocations allocation ON allocation.tenant_id = clearance.tenant_id AND allocation.id = clearance.allocation_id
      JOIN public.students student ON student.tenant_id = allocation.tenant_id AND student.id = allocation.student_id
      JOIN public.hostel_beds bed ON bed.tenant_id = allocation.tenant_id AND bed.id = allocation.bed_id
      JOIN public.hostel_rooms room ON room.tenant_id = bed.tenant_id AND room.id = bed.room_id
      JOIN public.hostel_blocks block ON block.tenant_id = room.tenant_id AND block.id = room.hostel_block_id
      WHERE clearance.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'terms', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', term.id, 'code', term.code, 'name', term.name,
        'start_date', term.start_date, 'end_date', term.end_date, 'is_current', term.is_current
      ) ORDER BY term.start_date DESC)
      FROM public.academic_terms term
      WHERE term.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'campuses', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', campus.id, 'code', campus.code, 'name', campus.name
      ) ORDER BY campus.name)
      FROM public.campuses campus
      WHERE campus.tenant_id = p_tenant_id
    ), '[]'::JSONB),
    'students', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', student.id, 'admission_number', student.admission_number,
        'first_name', student.first_name, 'last_name', student.last_name,
        'gender', student.gender
      ) ORDER BY student.admission_number)
      FROM public.students student
      WHERE student.tenant_id = p_tenant_id AND student.status = 'active'
    ), '[]'::JSONB),
    'staff', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', staff.id, 'staff_number', staff.staff_number,
        'first_name', staff.first_name, 'last_name', staff.last_name,
        'job_title', staff.job_title
      ) ORDER BY staff.first_name, staff.last_name)
      FROM public.staff_profiles staff
      WHERE staff.tenant_id = p_tenant_id AND staff.status IN ('active', 'on_leave')
    ), '[]'::JSONB)
  ) INTO v_dashboard;

  RETURN v_dashboard;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_hostel_block(
  p_tenant_id UUID,
  p_campus_id UUID,
  p_code TEXT,
  p_name TEXT,
  p_gender_restriction TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  IF nullif(trim(p_code), '') IS NULL OR nullif(trim(p_name), '') IS NULL
     OR p_gender_restriction NOT IN ('male', 'female', 'mixed') THEN
    RAISE EXCEPTION 'A block code, name, and valid gender restriction are required.';
  END IF;

  INSERT INTO public.hostel_blocks (tenant_id, campus_id, code, name, gender_restriction)
  VALUES (p_tenant_id, p_campus_id, upper(trim(p_code)), trim(p_name), p_gender_restriction)
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'hostel.block_created', 'hostel', 'hostel_block', v_id,
    jsonb_build_object('code', upper(trim(p_code)), 'name', trim(p_name)));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_hostel_room(
  p_tenant_id UUID,
  p_block_id UUID,
  p_room_number TEXT,
  p_floor_number INTEGER,
  p_bed_capacity INTEGER,
  p_term_fee_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  IF nullif(trim(p_room_number), '') IS NULL OR p_floor_number < 0
     OR p_bed_capacity NOT BETWEEN 1 AND 100
     OR p_term_fee_kes < 0 OR p_term_fee_kes > 10000000 THEN
    RAISE EXCEPTION 'Room number, floor, capacity, or accommodation fee is invalid.';
  END IF;

  INSERT INTO public.hostel_rooms (
    tenant_id, hostel_block_id, room_number, floor_number, bed_capacity, term_fee_kes
  ) VALUES (
    p_tenant_id, p_block_id, trim(p_room_number), p_floor_number, p_bed_capacity, p_term_fee_kes
  ) RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'hostel.room_created', 'hostel', 'hostel_room', v_id,
    jsonb_build_object('block_id', p_block_id, 'room_number', trim(p_room_number),
      'bed_capacity', p_bed_capacity, 'term_fee_kes', p_term_fee_kes));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_hostel_bed(
  p_tenant_id UUID,
  p_room_id UUID,
  p_bed_code TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room public.hostel_rooms%ROWTYPE;
  v_bed_count INTEGER;
  v_id UUID;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  SELECT * INTO v_room FROM public.hostel_rooms
  WHERE tenant_id = p_tenant_id AND id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found in this institution.'; END IF;
  IF v_room.status <> 'available' THEN RAISE EXCEPTION 'Beds cannot be added to a closed or maintenance room.'; END IF;
  IF nullif(trim(p_bed_code), '') IS NULL THEN RAISE EXCEPTION 'A bed code is required.'; END IF;

  SELECT count(*) INTO v_bed_count FROM public.hostel_beds
  WHERE tenant_id = p_tenant_id AND room_id = p_room_id;
  IF v_bed_count >= v_room.bed_capacity THEN RAISE EXCEPTION 'Room bed capacity has been reached.'; END IF;

  INSERT INTO public.hostel_beds (tenant_id, room_id, bed_code)
  VALUES (p_tenant_id, p_room_id, upper(trim(p_bed_code)))
  RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'hostel.bed_created', 'hostel', 'hostel_bed', v_id,
    jsonb_build_object('room_id', p_room_id, 'bed_code', upper(trim(p_bed_code))));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_hostel_room(
  p_tenant_id UUID,
  p_room_id UUID,
  p_status TEXT,
  p_term_fee_kes NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_room public.hostel_rooms%ROWTYPE;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  SELECT * INTO v_room FROM public.hostel_rooms
  WHERE tenant_id = p_tenant_id AND id = p_room_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Room not found in this institution.'; END IF;
  IF p_status NOT IN ('available', 'maintenance', 'closed')
     OR p_term_fee_kes < 0 OR p_term_fee_kes > 10000000 THEN
    RAISE EXCEPTION 'Select a valid room status and non-negative term fee.';
  END IF;
  IF p_status = 'closed' AND EXISTS (
    SELECT 1
    FROM public.hostel_beds bed
    JOIN public.hostel_allocations allocation
      ON allocation.tenant_id = bed.tenant_id AND allocation.bed_id = bed.id
    WHERE bed.tenant_id = p_tenant_id AND bed.room_id = p_room_id
      AND allocation.status IN ('approved', 'checked_in')
  ) THEN
    RAISE EXCEPTION 'A room with active allocations cannot be closed.';
  END IF;

  UPDATE public.hostel_rooms
  SET status = p_status, term_fee_kes = p_term_fee_kes
  WHERE tenant_id = p_tenant_id AND id = p_room_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'hostel.room_updated', 'hostel', 'hostel_room', p_room_id,
    jsonb_build_object('status', v_room.status, 'term_fee_kes', v_room.term_fee_kes),
    jsonb_build_object('status', p_status, 'term_fee_kes', p_term_fee_kes)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_hostel_application(
  p_tenant_id UUID,
  p_student_id UUID,
  p_term_id UUID,
  p_preferred_block_id UUID,
  p_applicant_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  PERFORM 1 FROM public.students
  WHERE tenant_id = p_tenant_id AND id = p_student_id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'An active student in this institution is required.'; END IF;

  INSERT INTO public.hostel_applications (
    tenant_id, student_id, academic_term_id, preferred_block_id, applicant_notes
  ) VALUES (
    p_tenant_id, p_student_id, p_term_id, p_preferred_block_id,
    nullif(trim(coalesce(p_applicant_notes, '')), '')
  ) RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access)
  VALUES (p_tenant_id, auth.uid(), 'hostel.application_submitted', 'hostel', 'hostel_application', v_id,
    jsonb_build_object('student_id', p_student_id, 'academic_term_id', p_term_id), true);
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_hostel_application(
  p_tenant_id UUID,
  p_application_id UUID,
  p_decision TEXT,
  p_bed_id UUID,
  p_decision_note TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_application public.hostel_applications%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_bed public.hostel_beds%ROWTYPE;
  v_room public.hostel_rooms%ROWTYPE;
  v_block public.hostel_blocks%ROWTYPE;
  v_allocation_id UUID;
  v_invoice_id UUID;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  IF p_decision NOT IN ('approved', 'rejected') THEN RAISE EXCEPTION 'Decision must be approved or rejected.'; END IF;
  SELECT * INTO v_application FROM public.hostel_applications
  WHERE tenant_id = p_tenant_id AND id = p_application_id FOR UPDATE;
  IF NOT FOUND OR v_application.status <> 'submitted' THEN
    RAISE EXCEPTION 'Only a submitted accommodation application can be decided.';
  END IF;

  IF p_decision = 'approved' THEN
    IF p_bed_id IS NULL THEN RAISE EXCEPTION 'Select an available bed before approving.'; END IF;
    SELECT * INTO v_student FROM public.students
    WHERE tenant_id = p_tenant_id AND id = v_application.student_id FOR UPDATE;
    IF v_student.status <> 'active' THEN
      RAISE EXCEPTION 'Only an active student can receive accommodation.';
    END IF;
    SELECT * INTO v_bed FROM public.hostel_beds
    WHERE tenant_id = p_tenant_id AND id = p_bed_id FOR UPDATE;
    IF NOT FOUND OR v_bed.is_occupied THEN RAISE EXCEPTION 'Selected bed is unavailable.'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.hostel_allocations active
      WHERE active.tenant_id = p_tenant_id AND active.bed_id = p_bed_id
        AND active.status IN ('approved', 'checked_in')
    ) THEN
      RAISE EXCEPTION 'Selected bed already has an active allocation.';
    END IF;
    SELECT * INTO v_room FROM public.hostel_rooms
    WHERE tenant_id = p_tenant_id AND id = v_bed.room_id;
    SELECT * INTO v_block FROM public.hostel_blocks
    WHERE tenant_id = p_tenant_id AND id = v_room.hostel_block_id;
    IF v_room.status <> 'available'
       OR (v_application.preferred_block_id IS NOT NULL AND v_block.id <> v_application.preferred_block_id)
       OR (v_block.gender_restriction <> 'mixed' AND v_block.gender_restriction <> v_student.gender) THEN
      RAISE EXCEPTION 'Selected bed does not meet room availability, preference, or gender requirements.';
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.hostel_allocations allocation
      WHERE allocation.tenant_id = p_tenant_id
        AND allocation.student_id = v_application.student_id
        AND allocation.academic_term_id = v_application.academic_term_id
        AND allocation.status IN ('approved', 'checked_in')
    ) THEN
      RAISE EXCEPTION 'Student already has an active accommodation allocation for this term.';
    END IF;

    INSERT INTO public.hostel_allocations (
      tenant_id, student_id, academic_term_id, bed_id, status, approved_by
    ) VALUES (
      p_tenant_id, v_application.student_id, v_application.academic_term_id, p_bed_id, 'approved', auth.uid()
    ) RETURNING id INTO v_allocation_id;
    UPDATE public.hostel_beds SET is_occupied = true
    WHERE tenant_id = p_tenant_id AND id = p_bed_id;
    v_invoice_id := app_security.create_hostel_invoice(
      p_tenant_id, v_application.student_id, v_application.academic_term_id, v_allocation_id,
      v_room.term_fee_kes, 'Accommodation: ' || v_block.name || ' / ' || v_room.room_number
    );
    UPDATE public.hostel_allocations SET hostel_invoice_id = v_invoice_id
    WHERE tenant_id = p_tenant_id AND id = v_allocation_id;
  END IF;

  UPDATE public.hostel_applications
  SET status = p_decision, decided_at = now(), decided_by = auth.uid(),
      decision_note = nullif(trim(coalesce(p_decision_note, '')), '')
  WHERE tenant_id = p_tenant_id AND id = p_application_id;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access)
  VALUES (p_tenant_id, auth.uid(), 'hostel.application_decided', 'hostel', 'hostel_application', p_application_id,
    jsonb_build_object('decision', p_decision, 'allocation_id', v_allocation_id,
    'bed_id', p_bed_id, 'hostel_invoice_id', v_invoice_id,
    'decision_note', nullif(trim(coalesce(p_decision_note, '')), '')), true);
  RETURN v_allocation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.check_in_hostel_allocation(
  p_tenant_id UUID,
  p_allocation_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allocation public.hostel_allocations%ROWTYPE;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  SELECT * INTO v_allocation FROM public.hostel_allocations
  WHERE tenant_id = p_tenant_id AND id = p_allocation_id FOR UPDATE;
  IF NOT FOUND OR v_allocation.status <> 'approved' THEN
    RAISE EXCEPTION 'Only an approved allocation can be checked in.';
  END IF;

  UPDATE public.hostel_allocations SET status = 'checked_in'
  WHERE tenant_id = p_tenant_id AND id = p_allocation_id;
  UPDATE public.hostel_beds SET is_occupied = true
  WHERE tenant_id = p_tenant_id AND id = v_allocation.bed_id;
  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access)
  VALUES (p_tenant_id, auth.uid(), 'hostel.student_checked_in', 'hostel', 'hostel_allocation', p_allocation_id,
    jsonb_build_object('status', 'checked_in'), true);
END;
$$;

CREATE OR REPLACE FUNCTION public.check_out_hostel_allocation(
  p_tenant_id UUID,
  p_allocation_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allocation public.hostel_allocations%ROWTYPE;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  SELECT * INTO v_allocation FROM public.hostel_allocations
  WHERE tenant_id = p_tenant_id AND id = p_allocation_id FOR UPDATE;
  IF NOT FOUND OR v_allocation.status NOT IN ('approved', 'checked_in') THEN
    RAISE EXCEPTION 'Only an active accommodation allocation can be checked out.';
  END IF;

  UPDATE public.hostel_allocations
  SET status = 'checked_out', checked_out_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_allocation_id;
  UPDATE public.hostel_beds SET is_occupied = false
  WHERE tenant_id = p_tenant_id AND id = v_allocation.bed_id;
  INSERT INTO public.hostel_clearances (tenant_id, allocation_id, status)
  VALUES (p_tenant_id, p_allocation_id, 'pending')
  ON CONFLICT (tenant_id, allocation_id) DO NOTHING;
  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access)
  VALUES (p_tenant_id, auth.uid(), 'hostel.student_checked_out', 'hostel', 'hostel_allocation', p_allocation_id,
    jsonb_build_object('status', 'checked_out', 'clearance_started', true), true);
END;
$$;

CREATE OR REPLACE FUNCTION public.request_hostel_transfer(
  p_tenant_id UUID,
  p_allocation_id UUID,
  p_target_bed_id UUID,
  p_reason TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_allocation public.hostel_allocations%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_target public.hostel_beds%ROWTYPE;
  v_room public.hostel_rooms%ROWTYPE;
  v_block public.hostel_blocks%ROWTYPE;
  v_id UUID;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  IF nullif(trim(coalesce(p_reason, '')), '') IS NULL THEN RAISE EXCEPTION 'A transfer reason is required.'; END IF;
  SELECT * INTO v_allocation FROM public.hostel_allocations
  WHERE tenant_id = p_tenant_id AND id = p_allocation_id FOR UPDATE;
  IF NOT FOUND OR v_allocation.status <> 'checked_in' THEN
    RAISE EXCEPTION 'Transfers can only be requested for a checked-in student.';
  END IF;
  SELECT * INTO v_target FROM public.hostel_beds
  WHERE tenant_id = p_tenant_id AND id = p_target_bed_id;
  IF NOT FOUND OR v_target.id = v_allocation.bed_id OR v_target.is_occupied THEN
    RAISE EXCEPTION 'Select a different available bed.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.hostel_allocations active
    WHERE active.tenant_id = p_tenant_id AND active.bed_id = p_target_bed_id
      AND active.status IN ('approved', 'checked_in')
  ) THEN
    RAISE EXCEPTION 'Selected bed already has an active allocation.';
  END IF;
  SELECT * INTO v_room FROM public.hostel_rooms
  WHERE tenant_id = p_tenant_id AND id = v_target.room_id;
  SELECT * INTO v_block FROM public.hostel_blocks
  WHERE tenant_id = p_tenant_id AND id = v_room.hostel_block_id;
  SELECT * INTO v_student FROM public.students
  WHERE tenant_id = p_tenant_id AND id = v_allocation.student_id;
  IF v_room.status <> 'available'
     OR (v_block.gender_restriction <> 'mixed' AND v_block.gender_restriction <> v_student.gender) THEN
    RAISE EXCEPTION 'Target bed is not eligible for this student.';
  END IF;

  INSERT INTO public.hostel_transfers (tenant_id, allocation_id, requested_bed_id, reason)
  VALUES (p_tenant_id, p_allocation_id, p_target_bed_id, trim(p_reason))
  RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access)
  VALUES (p_tenant_id, auth.uid(), 'hostel.transfer_requested', 'hostel', 'hostel_transfer', v_id,
    jsonb_build_object('allocation_id', p_allocation_id, 'target_bed_id', p_target_bed_id, 'reason', trim(p_reason)), true);
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.decide_hostel_transfer(
  p_tenant_id UUID,
  p_transfer_id UUID,
  p_approve BOOLEAN,
  p_decision_note TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_transfer public.hostel_transfers%ROWTYPE;
  v_allocation public.hostel_allocations%ROWTYPE;
  v_student public.students%ROWTYPE;
  v_target public.hostel_beds%ROWTYPE;
  v_room public.hostel_rooms%ROWTYPE;
  v_block public.hostel_blocks%ROWTYPE;
  v_new_allocation_id UUID;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  SELECT * INTO v_transfer FROM public.hostel_transfers
  WHERE tenant_id = p_tenant_id AND id = p_transfer_id FOR UPDATE;
  IF NOT FOUND OR v_transfer.status <> 'requested' THEN
    RAISE EXCEPTION 'Only a requested accommodation transfer can be decided.';
  END IF;

  SELECT * INTO v_allocation FROM public.hostel_allocations
  WHERE tenant_id = p_tenant_id AND id = v_transfer.allocation_id FOR UPDATE;
  IF NOT FOUND OR v_allocation.status <> 'checked_in' THEN
    RAISE EXCEPTION 'The original allocation is no longer active.';
  END IF;

  IF p_approve THEN
    SELECT * INTO v_student FROM public.students
    WHERE tenant_id = p_tenant_id AND id = v_allocation.student_id FOR UPDATE;
    SELECT * INTO v_target FROM public.hostel_beds
    WHERE tenant_id = p_tenant_id AND id = v_transfer.requested_bed_id FOR UPDATE;
    IF NOT FOUND OR v_target.is_occupied THEN RAISE EXCEPTION 'Target bed is no longer available.'; END IF;
    IF EXISTS (
      SELECT 1 FROM public.hostel_allocations active
      WHERE active.tenant_id = p_tenant_id AND active.bed_id = v_transfer.requested_bed_id
        AND active.status IN ('approved', 'checked_in')
    ) THEN
      RAISE EXCEPTION 'Target bed already has an active allocation.';
    END IF;
    SELECT * INTO v_room FROM public.hostel_rooms
    WHERE tenant_id = p_tenant_id AND id = v_target.room_id;
    SELECT * INTO v_block FROM public.hostel_blocks
    WHERE tenant_id = p_tenant_id AND id = v_room.hostel_block_id;
    IF v_room.status <> 'available'
       OR (v_block.gender_restriction <> 'mixed' AND v_block.gender_restriction <> v_student.gender) THEN
      RAISE EXCEPTION 'Target bed is no longer eligible for this student.';
    END IF;

    UPDATE public.hostel_allocations
    SET status = 'checked_out', checked_out_at = now()
    WHERE tenant_id = p_tenant_id AND id = v_allocation.id;
    UPDATE public.hostel_beds SET is_occupied = false
    WHERE tenant_id = p_tenant_id AND id = v_allocation.bed_id;
    INSERT INTO public.hostel_allocations (
      tenant_id, student_id, academic_term_id, bed_id, status, approved_by
    ) VALUES (
      p_tenant_id, v_allocation.student_id, v_allocation.academic_term_id,
      v_transfer.requested_bed_id, 'checked_in', auth.uid()
    ) RETURNING id INTO v_new_allocation_id;
    UPDATE public.hostel_beds SET is_occupied = true
    WHERE tenant_id = p_tenant_id AND id = v_transfer.requested_bed_id;
    INSERT INTO public.hostel_clearances (tenant_id, allocation_id, status, notes)
    VALUES (p_tenant_id, v_allocation.id, 'pending', 'Clearance required after transfer.')
    ON CONFLICT (tenant_id, allocation_id) DO NOTHING;
  END IF;

  UPDATE public.hostel_transfers
  SET status = CASE WHEN p_approve THEN 'completed' ELSE 'rejected' END,
      new_allocation_id = v_new_allocation_id,
      decision_note = nullif(trim(coalesce(p_decision_note, '')), ''),
      decided_by = auth.uid(), decided_at = now()
  WHERE tenant_id = p_tenant_id AND id = p_transfer_id;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values, is_sensitive_access)
  VALUES (p_tenant_id, auth.uid(), 'hostel.transfer_decided', 'hostel', 'hostel_transfer', p_transfer_id,
    jsonb_build_object('status', CASE WHEN p_approve THEN 'completed' ELSE 'rejected' END,
      'new_allocation_id', v_new_allocation_id, 'decision_note', nullif(trim(coalesce(p_decision_note, '')), '')), true);
  RETURN v_new_allocation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_hostel_maintenance_request(
  p_tenant_id UUID,
  p_room_id UUID,
  p_bed_id UUID,
  p_category TEXT,
  p_description TEXT,
  p_priority TEXT,
  p_estimated_cost_kes NUMERIC
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  IF (p_room_id IS NULL AND p_bed_id IS NULL)
     OR nullif(trim(coalesce(p_category, '')), '') IS NULL
     OR nullif(trim(coalesce(p_description, '')), '') IS NULL
     OR p_priority NOT IN ('low', 'normal', 'high', 'urgent')
     OR p_estimated_cost_kes < 0 THEN
    RAISE EXCEPTION 'A room or bed, category, description, priority, and valid estimate are required.';
  END IF;
  IF p_bed_id IS NOT NULL AND p_room_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.hostel_beds WHERE tenant_id = p_tenant_id AND id = p_bed_id AND room_id = p_room_id
  ) THEN
    RAISE EXCEPTION 'Selected bed does not belong to the selected room.';
  END IF;

  INSERT INTO public.hostel_maintenance_requests (
    tenant_id, room_id, bed_id, category, description, priority, estimated_cost_kes, created_by
  ) VALUES (
    p_tenant_id, p_room_id, p_bed_id, trim(p_category), trim(p_description),
    p_priority, p_estimated_cost_kes, auth.uid()
  ) RETURNING id INTO v_id;
  INSERT INTO public.audit_logs (tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values)
  VALUES (p_tenant_id, auth.uid(), 'hostel.maintenance_reported', 'hostel', 'hostel_maintenance_request', v_id,
    jsonb_build_object('category', trim(p_category), 'priority', p_priority, 'estimated_cost_kes', p_estimated_cost_kes));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_hostel_maintenance_request(
  p_tenant_id UUID,
  p_request_id UUID,
  p_status TEXT,
  p_assigned_staff_id UUID,
  p_actual_cost_kes NUMERIC,
  p_resolution_note TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request public.hostel_maintenance_requests%ROWTYPE;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  SELECT * INTO v_request FROM public.hostel_maintenance_requests
  WHERE tenant_id = p_tenant_id AND id = p_request_id FOR UPDATE;
  IF NOT FOUND OR v_request.status IN ('completed', 'cancelled') THEN
    RAISE EXCEPTION 'Maintenance request cannot be updated in its current state.';
  END IF;
  IF p_status NOT IN ('assigned', 'in_progress', 'completed', 'cancelled')
     OR (p_actual_cost_kes IS NOT NULL AND p_actual_cost_kes < 0)
     OR (p_status = 'completed' AND nullif(trim(coalesce(p_resolution_note, '')), '') IS NULL) THEN
    RAISE EXCEPTION 'Select a valid status, non-negative cost, and completion note when completing work.';
  END IF;

  UPDATE public.hostel_maintenance_requests
  SET status = p_status, assigned_staff_id = p_assigned_staff_id,
      actual_cost_kes = p_actual_cost_kes,
      resolution_note = nullif(trim(coalesce(p_resolution_note, '')), ''),
      completed_at = CASE WHEN p_status = 'completed' THEN now() ELSE NULL END
  WHERE tenant_id = p_tenant_id AND id = p_request_id;
  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values
  ) VALUES (
    p_tenant_id, auth.uid(), 'hostel.maintenance_updated', 'hostel', 'hostel_maintenance_request', p_request_id,
    jsonb_build_object('status', v_request.status, 'actual_cost_kes', v_request.actual_cost_kes),
    jsonb_build_object('status', p_status, 'actual_cost_kes', p_actual_cost_kes, 'assigned_staff_id', p_assigned_staff_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_hostel_clearance(
  p_tenant_id UUID,
  p_allocation_id UUID,
  p_room_inspected BOOLEAN,
  p_key_returned BOOLEAN,
  p_fees_cleared BOOLEAN,
  p_status TEXT,
  p_notes TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id UUID;
  v_old public.hostel_clearances%ROWTYPE;
  v_allocation public.hostel_allocations%ROWTYPE;
BEGIN
  PERFORM app_security.require_hostel_manager(p_tenant_id);
  IF p_status NOT IN ('pending', 'hold', 'cleared')
     OR (p_status = 'cleared' AND NOT (p_room_inspected AND p_key_returned AND p_fees_cleared)) THEN
    RAISE EXCEPTION 'Clearance can only be completed after inspection, key return, and fee confirmation.';
  END IF;
  SELECT * INTO v_allocation FROM public.hostel_allocations
  WHERE tenant_id = p_tenant_id AND id = p_allocation_id AND status = 'checked_out';
  IF NOT FOUND THEN RAISE EXCEPTION 'Clearance requires a checked-out accommodation allocation.'; END IF;
  IF p_fees_cleared AND EXISTS (
    SELECT 1 FROM public.student_invoices invoice
    WHERE invoice.tenant_id = p_tenant_id
      AND invoice.id = v_allocation.hostel_invoice_id
      AND invoice.status <> 'void'
      AND invoice.balance_kes > 0
  ) THEN
    RAISE EXCEPTION 'Outstanding accommodation invoice balance must be cleared in Finance first.';
  END IF;

  SELECT * INTO v_old FROM public.hostel_clearances
  WHERE tenant_id = p_tenant_id AND allocation_id = p_allocation_id FOR UPDATE;
  INSERT INTO public.hostel_clearances (
    tenant_id, allocation_id, room_inspected, key_returned, fees_cleared, status, notes, updated_by, updated_at
  ) VALUES (
    p_tenant_id, p_allocation_id, p_room_inspected, p_key_returned, p_fees_cleared,
    p_status, nullif(trim(coalesce(p_notes, '')), ''), auth.uid(), now()
  )
  ON CONFLICT (tenant_id, allocation_id) DO UPDATE SET
    room_inspected = EXCLUDED.room_inspected,
    key_returned = EXCLUDED.key_returned,
    fees_cleared = EXCLUDED.fees_cleared,
    status = EXCLUDED.status,
    notes = EXCLUDED.notes,
    updated_by = EXCLUDED.updated_by,
    updated_at = EXCLUDED.updated_at
  RETURNING id INTO v_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, old_values, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, auth.uid(), 'hostel.clearance_updated', 'hostel', 'hostel_clearance', v_id,
    CASE WHEN v_old.id IS NULL THEN NULL ELSE jsonb_build_object(
      'room_inspected', v_old.room_inspected, 'key_returned', v_old.key_returned,
      'fees_cleared', v_old.fees_cleared, 'status', v_old.status
    ) END,
    jsonb_build_object('room_inspected', p_room_inspected, 'key_returned', p_key_returned,
      'fees_cleared', p_fees_cleared, 'status', p_status), true
  );
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION app_security.require_hostel_manager(UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.create_hostel_invoice(UUID, UUID, UUID, UUID, NUMERIC, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_accommodation_dashboard(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_hostel_block(UUID, UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_hostel_room(UUID, UUID, TEXT, INTEGER, INTEGER, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_hostel_bed(UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_hostel_room(UUID, UUID, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_hostel_application(UUID, UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_hostel_application(UUID, UUID, TEXT, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_in_hostel_allocation(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.check_out_hostel_allocation(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.request_hostel_transfer(UUID, UUID, UUID, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.decide_hostel_transfer(UUID, UUID, BOOLEAN, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_hostel_maintenance_request(UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_hostel_maintenance_request(UUID, UUID, TEXT, UUID, NUMERIC, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_hostel_clearance(UUID, UUID, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_accommodation_dashboard(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_hostel_block(UUID, UUID, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_hostel_room(UUID, UUID, TEXT, INTEGER, INTEGER, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_hostel_bed(UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_hostel_room(UUID, UUID, TEXT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_hostel_application(UUID, UUID, UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_hostel_application(UUID, UUID, TEXT, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_in_hostel_allocation(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_out_hostel_allocation(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_hostel_transfer(UUID, UUID, UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.decide_hostel_transfer(UUID, UUID, BOOLEAN, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_hostel_maintenance_request(UUID, UUID, UUID, TEXT, TEXT, TEXT, NUMERIC) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_hostel_maintenance_request(UUID, UUID, TEXT, UUID, NUMERIC, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_hostel_clearance(UUID, UUID, BOOLEAN, BOOLEAN, BOOLEAN, TEXT, TEXT) TO authenticated;
