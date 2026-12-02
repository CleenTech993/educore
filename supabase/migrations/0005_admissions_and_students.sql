-- ============================================================================
-- EduCore IMS — Migration 0005: Admissions & Student Lifecycle Management
-- ============================================================================

-- 1. Online Admission Applications
CREATE TABLE public.admission_applications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  intake_id UUID NOT NULL,
  applicant_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  application_number VARCHAR(50) NOT NULL,
  first_name VARCHAR(80) NOT NULL,
  middle_name VARCHAR(80),
  last_name VARCHAR(80) NOT NULL,
  gender VARCHAR(20) NOT NULL CHECK (gender IN ('male', 'female', 'other')),
  date_of_birth DATE NOT NULL,
  national_id_or_birth_cert VARCHAR(50) NOT NULL,
  email VARCHAR(180) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  county VARCHAR(80),
  sub_county VARCHAR(80),
  postal_address VARCHAR(160),
  guardian_name VARCHAR(150) NOT NULL,
  guardian_phone VARCHAR(40) NOT NULL,
  guardian_relationship VARCHAR(50) NOT NULL,
  previous_school VARCHAR(180),
  kcse_index_number VARCHAR(40),
  kcse_year INTEGER,
  kcse_mean_grade VARCHAR(10),
  qualifications_summary JSONB NOT NULL DEFAULT '[]'::jsonb,
  first_choice_programme_id UUID NOT NULL,
  second_choice_programme_id UUID,
  admitted_programme_id UUID,
  application_fee_kes NUMERIC(10, 2) NOT NULL DEFAULT 0,
  application_fee_paid BOOLEAN NOT NULL DEFAULT false,
  status application_status NOT NULL DEFAULT 'submitted',
  verification_notes TEXT,
  departmental_review_status VARCHAR(30) DEFAULT 'pending',
  departmental_review_notes TEXT,
  decision_reason TEXT,
  reviewed_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, application_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, intake_id) REFERENCES public.intakes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, first_choice_programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, second_choice_programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, admitted_programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE SET NULL
);

-- Prevent duplicate active applications per intake & national ID in same institution
CREATE UNIQUE INDEX idx_unique_applicant_intake_id
  ON public.admission_applications(tenant_id, intake_id, national_id_or_birth_cert)
  WHERE status NOT IN ('rejected', 'withdrawn');

CREATE TABLE public.application_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  application_id UUID NOT NULL,
  document_type VARCHAR(60) NOT NULL, -- 'kcse_slip', 'national_id', 'birth_certificate', 'passport_photo'
  file_name VARCHAR(200) NOT NULL,
  storage_path TEXT NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT false,
  verified_by UUID REFERENCES public.user_profiles(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, application_id) REFERENCES public.admission_applications(tenant_id, id) ON DELETE CASCADE
);

-- 2. Consolidated Digital Student Records
CREATE TABLE public.students (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  admission_application_id UUID,
  admission_number VARCHAR(64) NOT NULL,
  kuccps_or_nemis_number VARCHAR(64),
  first_name VARCHAR(80) NOT NULL,
  middle_name VARCHAR(80),
  last_name VARCHAR(80) NOT NULL,
  gender VARCHAR(20) NOT NULL,
  date_of_birth DATE NOT NULL,
  national_id VARCHAR(50),
  email VARCHAR(180) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  photo_url TEXT,
  county VARCHAR(80),
  physical_address TEXT,
  guardian_name VARCHAR(150),
  guardian_phone VARCHAR(40),
  guardian_email VARCHAR(180),
  guardian_relationship VARCHAR(50),
  previous_education JSONB NOT NULL DEFAULT '{}'::jsonb,
  department_id UUID NOT NULL,
  programme_id UUID NOT NULL,
  curriculum_version_id UUID NOT NULL,
  campus_id UUID NOT NULL,
  intake_id UUID NOT NULL,
  cohort_id UUID,
  status student_status NOT NULL DEFAULT 'admitted',
  admission_date DATE NOT NULL DEFAULT CURRENT_DATE,
  expected_completion_date DATE,
  actual_completion_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, admission_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, admission_application_id) REFERENCES public.admission_applications(tenant_id, id) ON DELETE SET NULL,
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, curriculum_version_id) REFERENCES public.curriculum_versions(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, campus_id) REFERENCES public.campuses(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, intake_id) REFERENCES public.intakes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE SET NULL
);

CREATE INDEX idx_students_tenant_status ON public.students(tenant_id, status);
CREATE INDEX idx_students_tenant_prog ON public.students(tenant_id, programme_id);
CREATE INDEX idx_students_user ON public.students(user_id);

-- 3. Student Status History & Lifecycle Requests (Transfers, Deferments, Resumptions, Withdrawals)
CREATE TABLE public.student_status_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  from_status student_status,
  to_status student_status NOT NULL,
  reason TEXT NOT NULL,
  effective_date DATE NOT NULL DEFAULT CURRENT_DATE,
  changed_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.student_lifecycle_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  request_type VARCHAR(32) NOT NULL CHECK (request_type IN ('course_change', 'campus_transfer', 'deferment', 'resumption', 'withdrawal')),
  from_programme_id UUID,
  to_programme_id UUID,
  from_campus_id UUID,
  to_campus_id UUID,
  reason TEXT NOT NULL,
  supporting_doc_path TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'hod_reviewed', 'approved', 'rejected')),
  decision_notes TEXT,
  decided_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE CASCADE
);

-- 4. Student Academic Period & Unit Registrations
CREATE TABLE public.student_term_registrations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  cohort_id UUID,
  registration_status VARCHAR(24) NOT NULL DEFAULT 'registered' CHECK (registration_status IN ('pending_fees', 'registered', 'cancelled')),
  registered_by UUID REFERENCES public.user_profiles(id),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, student_id, academic_term_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE public.student_unit_registrations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  term_registration_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  status VARCHAR(24) NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'dropped', 'completed', 'retake')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, student_id, academic_term_id, unit_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, term_registration_id) REFERENCES public.student_term_registrations(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT
);
