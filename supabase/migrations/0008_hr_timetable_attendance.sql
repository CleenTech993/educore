-- ============================================================================
-- EduCore IMS — Migration 0008: HR, Payroll, Timetable & Attendance
-- ============================================================================

-- 1. Staff Profiles & Employment
CREATE TABLE public.staff_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  staff_number VARCHAR(50) NOT NULL,
  department_id UUID,
  campus_id UUID NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  last_name VARCHAR(80) NOT NULL,
  email VARCHAR(180) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  photo_url TEXT,
  job_title VARCHAR(120) NOT NULL,
  employment_type VARCHAR(30) NOT NULL CHECK (employment_type IN ('permanent', 'contract', 'part_time', 'visiting')),
  hire_date DATE NOT NULL,
  national_id VARCHAR(40),
  kra_pin VARCHAR(30),
  nssf_number VARCHAR(40),
  sha_nhif_number VARCHAR(40),
  qualifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_trainer BOOLEAN NOT NULL DEFAULT false,
  basic_salary_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_leave', 'suspended', 'terminated', 'retired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, staff_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, campus_id) REFERENCES public.campuses(tenant_id, id) ON DELETE RESTRICT
);

-- 2. Trainer Workload Allocations (links trainers to cohorts & units for RBAC)
CREATE TABLE public.trainer_unit_allocations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_term_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  trainer_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  cohort_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  weekly_hours INTEGER NOT NULL DEFAULT 4,
  UNIQUE (tenant_id, academic_term_id, cohort_id, unit_id),
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, staff_id) REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT
);

-- 3. Leave Management & Payroll
CREATE TABLE public.leave_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  staff_id UUID NOT NULL,
  leave_type VARCHAR(30) NOT NULL CHECK (leave_type IN ('annual', 'sick', 'maternity', 'paternity', 'study', 'compassionate', 'unpaid')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  days_count INTEGER NOT NULL CHECK (days_count > 0),
  reason TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  approved_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, staff_id) REFERENCES public.staff_profiles(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.payroll_runs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  payroll_month DATE NOT NULL, -- first day of month
  status VARCHAR(24) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'paid')),
  total_gross_kes NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_net_kes NUMERIC(14, 2) NOT NULL DEFAULT 0,
  approved_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, payroll_month),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.payslips (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  payroll_run_id UUID NOT NULL,
  staff_id UUID NOT NULL,
  basic_salary_kes NUMERIC(12, 2) NOT NULL,
  allowances_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  paye_tax_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  nssf_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  sha_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  housing_levy_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  other_deductions_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  net_pay_kes NUMERIC(12, 2) NOT NULL,
  UNIQUE (tenant_id, payroll_run_id, staff_id),
  FOREIGN KEY (tenant_id, payroll_run_id) REFERENCES public.payroll_runs(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, staff_id) REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT
);

-- 4. Timetable Management (with conflict prevention & documented override)
CREATE TABLE public.timetable_slots (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_term_id UUID NOT NULL,
  cohort_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  trainer_staff_id UUID NOT NULL,
  facility_id UUID NOT NULL,
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  session_type VARCHAR(24) NOT NULL DEFAULT 'theory' CHECK (session_type IN ('theory', 'practical', 'workshop', 'tutorial')),
  is_published BOOLEAN NOT NULL DEFAULT false,
  conflict_override_reason TEXT,
  override_approved_by UUID REFERENCES public.user_profiles(id),
  revision_number INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, trainer_staff_id) REFERENCES public.staff_profiles(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, facility_id) REFERENCES public.facilities(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_slot_times CHECK (end_time > start_time)
);

-- 5. Attendance Management (Class, Practical, Workshop, QR, Biometric Foundation)
CREATE TABLE public.attendance_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_term_id UUID NOT NULL,
  timetable_slot_id UUID REFERENCES public.timetable_slots(id) ON DELETE SET NULL,
  cohort_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  trainer_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  session_date DATE NOT NULL DEFAULT CURRENT_DATE,
  session_type VARCHAR(24) NOT NULL DEFAULT 'theory',
  qr_token VARCHAR(128),
  qr_expires_at TIMESTAMPTZ,
  biometric_device_id VARCHAR(80),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.attendance_records (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  attendance_session_id UUID NOT NULL,
  student_id UUID NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('present', 'absent', 'late', 'excused')),
  capture_method VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (capture_method IN ('manual', 'qr_code', 'biometric')),
  marked_by UUID REFERENCES public.user_profiles(id),
  marked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  correction_requested_status VARCHAR(20),
  correction_reason TEXT,
  correction_approved_by UUID REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, attendance_session_id, student_id),
  FOREIGN KEY (tenant_id, attendance_session_id) REFERENCES public.attendance_sessions(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT
);

-- 6. Learning Materials & Assignments (Trainer <-> Student Portal)
CREATE TABLE public.learning_materials (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL,
  cohort_id UUID,
  trainer_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  title VARCHAR(200) NOT NULL,
  description TEXT,
  material_type VARCHAR(30) NOT NULL DEFAULT 'notes' CHECK (material_type IN ('notes', 'slides', 'manual', 'video_link', 'past_paper')),
  file_path TEXT,
  external_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE public.assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  unit_id UUID NOT NULL,
  cohort_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  trainer_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  title VARCHAR(200) NOT NULL,
  instructions TEXT NOT NULL,
  max_score NUMERIC(5, 2) NOT NULL DEFAULT 100,
  due_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.assignment_submissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL,
  student_id UUID NOT NULL,
  submission_text TEXT,
  file_path TEXT,
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  score NUMERIC(5, 2),
  feedback TEXT,
  graded_by UUID REFERENCES public.user_profiles(id),
  graded_at TIMESTAMPTZ,
  UNIQUE (tenant_id, assignment_id, student_id),
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES public.assignments(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE CASCADE
);
