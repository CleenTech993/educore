-- ============================================================================
-- EduCore IMS — Migration 0009: Hostel, Library, Attachment, Inventory, Welfare
-- ============================================================================

-- 1. Accommodation & Hostel Management
CREATE TABLE public.hostel_blocks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  campus_id UUID NOT NULL,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(120) NOT NULL,
  gender_restriction VARCHAR(20) NOT NULL CHECK (gender_restriction IN ('male', 'female', 'mixed')),
  warden_staff_id UUID,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, campus_id) REFERENCES public.campuses(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.hostel_rooms (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  hostel_block_id UUID NOT NULL,
  room_number VARCHAR(24) NOT NULL,
  floor_number INTEGER NOT NULL DEFAULT 1,
  bed_capacity INTEGER NOT NULL CHECK (bed_capacity > 0),
  term_fee_kes NUMERIC(10, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'maintenance', 'closed')),
  UNIQUE (tenant_id, hostel_block_id, room_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, hostel_block_id) REFERENCES public.hostel_blocks(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.hostel_beds (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  room_id UUID NOT NULL,
  bed_code VARCHAR(24) NOT NULL,
  is_occupied BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (tenant_id, room_id, bed_code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, room_id) REFERENCES public.hostel_rooms(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.hostel_allocations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  bed_id UUID NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'checked_in', 'checked_out', 'rejected')),
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  checked_out_at TIMESTAMPTZ,
  approved_by UUID REFERENCES public.user_profiles(id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, bed_id) REFERENCES public.hostel_beds(tenant_id, id) ON DELETE RESTRICT
);

-- Enforce at DB level that an occupied bed cannot be double-allocated concurrently
CREATE UNIQUE INDEX idx_unique_active_bed_allocation
  ON public.hostel_allocations(tenant_id, bed_id)
  WHERE status IN ('approved', 'checked_in');

-- 2. Library Management
CREATE TABLE public.library_books (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  isbn VARCHAR(32),
  title VARCHAR(200) NOT NULL,
  author VARCHAR(180) NOT NULL,
  publisher VARCHAR(150),
  category VARCHAR(80) NOT NULL,
  publication_year INTEGER,
  is_digital BOOLEAN NOT NULL DEFAULT false,
  digital_file_path TEXT,
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.library_copies (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  book_id UUID NOT NULL,
  barcode VARCHAR(64) NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'borrowed', 'reserved', 'lost', 'damaged')),
  UNIQUE (tenant_id, barcode),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, book_id) REFERENCES public.library_books(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.library_loans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  copy_id UUID NOT NULL,
  borrower_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  student_id UUID,
  borrowed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  due_date DATE NOT NULL,
  returned_at TIMESTAMPTZ,
  fine_amount_kes NUMERIC(10, 2) NOT NULL DEFAULT 0,
  fine_paid BOOLEAN NOT NULL DEFAULT false,
  FOREIGN KEY (tenant_id, copy_id) REFERENCES public.library_copies(tenant_id, id) ON DELETE RESTRICT
);

-- 3. Industrial Attachment Management (Core Kenyan TVET workflow)
CREATE TABLE public.industry_partners (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  company_name VARCHAR(180) NOT NULL,
  industry_sector VARCHAR(100) NOT NULL,
  county VARCHAR(80),
  physical_address TEXT,
  contact_person VARCHAR(150) NOT NULL,
  contact_email VARCHAR(180) NOT NULL,
  contact_phone VARCHAR(40) NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.attachment_placements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  partner_id UUID NOT NULL,
  industry_supervisor_name VARCHAR(150),
  industry_supervisor_email VARCHAR(180),
  industry_supervisor_phone VARCHAR(40),
  assessor_staff_id UUID,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'applied' CHECK (status IN ('applied', 'approved', 'active', 'visited', 'evaluated', 'completed', 'cancelled')),
  placement_letter_doc_id UUID,
  external_portal_token_hash VARCHAR(128),
  final_score NUMERIC(5, 2),
  coordinator_approved_by UUID REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, partner_id) REFERENCES public.industry_partners(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.attachment_logbooks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  placement_id UUID NOT NULL,
  week_number INTEGER NOT NULL CHECK (week_number > 0),
  activities_summary TEXT NOT NULL,
  skills_learned TEXT,
  challenges TEXT,
  supervisor_verified BOOLEAN NOT NULL DEFAULT false,
  supervisor_remarks TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, placement_id, week_number),
  FOREIGN KEY (tenant_id, placement_id) REFERENCES public.attachment_placements(tenant_id, id) ON DELETE CASCADE
);

-- 4. Procurement, Inventory & Workshop/Lab Assets
CREATE TABLE public.suppliers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  name VARCHAR(180) NOT NULL,
  kra_pin VARCHAR(30),
  contact_person VARCHAR(150),
  email VARCHAR(180),
  phone VARCHAR(40),
  category VARCHAR(80),
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.inventory_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  item_code VARCHAR(40) NOT NULL,
  name VARCHAR(180) NOT NULL,
  category VARCHAR(80) NOT NULL,
  unit_of_measure VARCHAR(30) NOT NULL DEFAULT 'pcs',
  quantity_on_hand NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
  reorder_level NUMERIC(12, 2) NOT NULL DEFAULT 5,
  is_fixed_asset BOOLEAN NOT NULL DEFAULT false,
  facility_id UUID,
  UNIQUE (tenant_id, item_code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, facility_id) REFERENCES public.facilities(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE public.purchase_requisitions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  requisition_number VARCHAR(50) NOT NULL,
  department_id UUID NOT NULL,
  requested_by UUID NOT NULL REFERENCES public.user_profiles(id),
  items_json JSONB NOT NULL,
  estimated_total_kes NUMERIC(12, 2) NOT NULL CHECK (estimated_total_kes >= 0),
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'ordered', 'received', 'rejected')),
  approved_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, requisition_number),
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT
);

-- 5. Student Welfare, Counselling & Discipline (Strictly confidential access!)
CREATE TABLE public.welfare_cases (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  case_number VARCHAR(50) NOT NULL,
  case_category VARCHAR(32) NOT NULL CHECK (case_category IN ('counselling', 'welfare_support', 'disciplinary', 'complaint', 'medical_referral')),
  severity VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (severity IN ('low', 'normal', 'high', 'critical')),
  summary VARCHAR(200) NOT NULL,
  confidential_notes TEXT NOT NULL,
  assigned_officer_id UUID REFERENCES public.user_profiles(id),
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'hearing_scheduled', 'resolved', 'closed')),
  is_confidential BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, case_number),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.student_clubs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  category VARCHAR(60) NOT NULL,
  patron_staff_id UUID,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true
);
