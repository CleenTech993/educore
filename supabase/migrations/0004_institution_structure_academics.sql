-- ============================================================================
-- EduCore IMS — Migration 0004: Institution Structure & Academic Management
-- ============================================================================

-- 1. Campuses
CREATE TABLE public.campuses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(150) NOT NULL,
  county VARCHAR(80),
  address TEXT,
  phone VARCHAR(40),
  is_main BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

-- 2. Departments
CREATE TABLE public.departments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  campus_id UUID,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  hod_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, campus_id) REFERENCES public.campuses(tenant_id, id) ON DELETE SET NULL
);

-- 3. Facilities (Classrooms, Workshops, Laboratories, Exam Rooms)
CREATE TABLE public.facilities (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  campus_id UUID NOT NULL,
  department_id UUID,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(150) NOT NULL,
  facility_type VARCHAR(32) NOT NULL CHECK (facility_type IN ('classroom', 'workshop', 'laboratory', 'lecture_hall', 'exam_room', 'computer_lab')),
  capacity INTEGER NOT NULL CHECK (capacity > 0),
  equipment_summary TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, campus_id) REFERENCES public.campuses(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE SET NULL
);

-- 4. Institutional Policies & Governance Documents
CREATE TABLE public.institution_policies (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  category VARCHAR(64) NOT NULL,
  version VARCHAR(20) NOT NULL DEFAULT '1.0',
  document_path TEXT,
  effective_date DATE NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Academic Years, Terms/Semesters, Intakes
CREATE TABLE public.academic_years (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(100) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  CONSTRAINT chk_academic_year_dates CHECK (end_date > start_date)
);

CREATE TABLE public.academic_terms (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(100) NOT NULL,
  term_type VARCHAR(24) NOT NULL DEFAULT 'term' CHECK (term_type IN ('term', 'semester', 'trimester', 'module_block')),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT false,
  registration_open BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, academic_year_id) REFERENCES public.academic_years(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_term_dates CHECK (end_date > start_date)
);

CREATE TABLE public.intakes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  intake_month VARCHAR(20) NOT NULL,
  application_open_date DATE NOT NULL,
  application_close_date DATE NOT NULL,
  reporting_date DATE NOT NULL,
  is_open BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, academic_year_id) REFERENCES public.academic_years(tenant_id, id) ON DELETE RESTRICT
);

-- 6. Configurable Assessment & Examination Bodies (TVET CDACC, KNEC, NITA, Internal, etc.)
CREATE TABLE public.assessment_bodies (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(150) NOT NULL,
  framework_type VARCHAR(24) NOT NULL CHECK (framework_type IN ('CBET', 'SUMMATIVE', 'HYBRID')),
  cbet_outcomes JSONB NOT NULL DEFAULT '["not_assessed","in_progress","not_yet_competent","competent"]'::jsonb,
  grading_scale JSONB NOT NULL DEFAULT '[{"min":70,"max":100,"grade":"A","label":"Distinction","points":4.0},{"min":60,"max":69.99,"grade":"B","label":"Credit","points":3.0},{"min":50,"max":59.99,"grade":"C","label":"Pass","points":2.0},{"min":0,"max":49.99,"grade":"F","label":"Fail","points":0.0}]'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

-- 7. Programmes & Versioned Curricula
CREATE TABLE public.programmes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  assessment_body_id UUID,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(180) NOT NULL,
  level programme_level NOT NULL,
  duration_months INTEGER NOT NULL CHECK (duration_months > 0),
  total_terms INTEGER NOT NULL DEFAULT 3,
  min_kcse_grade VARCHAR(10),
  entry_requirements TEXT,
  application_fee_kes NUMERIC(10, 2) NOT NULL DEFAULT 500,
  is_cbet BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assessment_body_id) REFERENCES public.assessment_bodies(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE public.curriculum_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  programme_id UUID NOT NULL,
  version_code VARCHAR(32) NOT NULL,
  effective_from DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'archived')),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, programme_id, version_code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.units (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  department_id UUID NOT NULL,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(180) NOT NULL,
  unit_type VARCHAR(24) NOT NULL DEFAULT 'both' CHECK (unit_type IN ('theory', 'practical', 'both', 'attachment', 'project')),
  credit_hours NUMERIC(5, 2) NOT NULL DEFAULT 3.0,
  theory_hours INTEGER NOT NULL DEFAULT 30,
  practical_hours INTEGER NOT NULL DEFAULT 30,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.curriculum_units (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  curriculum_version_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  stage_number INTEGER NOT NULL DEFAULT 1,
  term_sequence INTEGER NOT NULL DEFAULT 1,
  is_mandatory BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, curriculum_version_id, unit_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, curriculum_version_id) REFERENCES public.curriculum_versions(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT
);

-- 8. Class Cohorts & Trainer Allocations
CREATE TABLE public.class_cohorts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  programme_id UUID NOT NULL,
  curriculum_version_id UUID NOT NULL,
  intake_id UUID NOT NULL,
  campus_id UUID NOT NULL,
  code VARCHAR(40) NOT NULL,
  name VARCHAR(150) NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 40,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, curriculum_version_id) REFERENCES public.curriculum_versions(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, intake_id) REFERENCES public.intakes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, campus_id) REFERENCES public.campuses(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_programmes_tenant ON public.programmes(tenant_id, is_active);
CREATE INDEX idx_units_tenant ON public.units(tenant_id, department_id);
