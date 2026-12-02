-- ============================================================================
-- EduCore IMS — Migration 0006: TVET CBET Engine & Examinations Management
-- ============================================================================

-- 1. CBET Occupational Standards & Units of Competency
CREATE TABLE public.cbet_occupational_standards (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  assessment_body_id UUID NOT NULL,
  programme_id UUID NOT NULL,
  code VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  knqf_level INTEGER CHECK (knqf_level BETWEEN 1 AND 10),
  version VARCHAR(20) NOT NULL DEFAULT '1.0',
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code, version),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, assessment_body_id) REFERENCES public.assessment_bodies(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cbet_units_of_competency (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  occupational_standard_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  code VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  knowledge_requirements TEXT,
  practical_requirements TEXT,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, occupational_standard_id) REFERENCES public.cbet_occupational_standards(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cbet_elements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  unit_of_competency_id UUID NOT NULL,
  element_number INTEGER NOT NULL,
  title VARCHAR(200) NOT NULL,
  performance_criteria JSONB NOT NULL DEFAULT '[]'::jsonb,
  learning_outcomes JSONB NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (tenant_id, unit_of_competency_id, element_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, unit_of_competency_id) REFERENCES public.cbet_units_of_competency(tenant_id, id) ON DELETE CASCADE
);

-- 2. Training Plans (Theory, Practical & Workshop sessions)
CREATE TABLE public.cbet_training_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  cohort_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  trainer_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  theory_hours INTEGER NOT NULL DEFAULT 0,
  practical_hours INTEGER NOT NULL DEFAULT 0,
  workshop_hours INTEGER NOT NULL DEFAULT 0,
  sessions_plan JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT
);

-- 3. Competency Assessments & Learner Evidence Portfolios
CREATE TABLE public.cbet_assessments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  unit_of_competency_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  cohort_id UUID NOT NULL,
  trainer_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  title VARCHAR(180) NOT NULL,
  assessment_type VARCHAR(32) NOT NULL CHECK (assessment_type IN ('formative', 'summative', 'practical_demo', 'portfolio')),
  max_attempts INTEGER NOT NULL DEFAULT 3,
  scheduled_date DATE NOT NULL,
  moderation_required BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, unit_of_competency_id) REFERENCES public.cbet_units_of_competency(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, cohort_id) REFERENCES public.class_cohorts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.cbet_learner_assessments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  assessment_id UUID NOT NULL,
  student_id UUID NOT NULL,
  element_id UUID NOT NULL,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  evidence_description TEXT,
  evidence_file_path TEXT,
  outcome cbet_outcome NOT NULL DEFAULT 'not_assessed',
  trainer_remarks TEXT,
  assessed_by UUID REFERENCES public.user_profiles(id),
  assessed_at TIMESTAMPTZ,
  moderation_status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('not_required', 'pending', 'verified', 'returned')),
  moderated_by UUID REFERENCES public.user_profiles(id),
  moderated_at TIMESTAMPTZ,
  moderation_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, assessment_id, student_id, element_id, attempt_number),
  FOREIGN KEY (tenant_id, assessment_id) REFERENCES public.cbet_assessments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, element_id) REFERENCES public.cbet_elements(tenant_id, id) ON DELETE RESTRICT
);

-- 4. Examinations, Timetables, Results & Approval Audit
CREATE TABLE public.exam_sessions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_term_id UUID NOT NULL,
  assessment_body_id UUID,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(150) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'registration_open', 'in_progress', 'marking', 'published', 'archived')),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, assessment_body_id) REFERENCES public.assessment_bodies(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE public.exam_timetables (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_session_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  facility_id UUID NOT NULL,
  exam_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  paper_type VARCHAR(20) NOT NULL DEFAULT 'theory' CHECK (paper_type IN ('theory', 'practical')),
  invigilator_user_id UUID REFERENCES public.user_profiles(id),
  FOREIGN KEY (tenant_id, exam_session_id) REFERENCES public.exam_sessions(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, facility_id) REFERENCES public.facilities(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.exam_registrations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_session_id UUID NOT NULL,
  student_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  is_eligible BOOLEAN NOT NULL DEFAULT true,
  eligibility_notes TEXT,
  seat_number VARCHAR(24),
  attendance_status VARCHAR(20) NOT NULL DEFAULT 'registered' CHECK (attendance_status IN ('registered', 'present', 'absent', 'disqualified')),
  is_retake BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (tenant_id, exam_session_id, student_id, unit_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, exam_session_id) REFERENCES public.exam_sessions(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.exam_results (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  exam_registration_id UUID NOT NULL,
  student_id UUID NOT NULL,
  unit_id UUID NOT NULL,
  exam_session_id UUID NOT NULL,
  theory_score NUMERIC(5, 2) CHECK (theory_score BETWEEN 0 AND 100),
  practical_score NUMERIC(5, 2) CHECK (practical_score BETWEEN 0 AND 100),
  total_score NUMERIC(5, 2) CHECK (total_score BETWEEN 0 AND 100),
  grade VARCHAR(10),
  points NUMERIC(4, 2),
  status result_approval_status NOT NULL DEFAULT 'draft',
  entered_by UUID REFERENCES public.user_profiles(id),
  moderated_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  published_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, exam_registration_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, exam_registration_id) REFERENCES public.exam_registrations(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, unit_id) REFERENCES public.units(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, exam_session_id) REFERENCES public.exam_sessions(tenant_id, id) ON DELETE RESTRICT
);

-- Complete audit trail of every exam result modification
CREATE TABLE public.exam_result_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  exam_result_id UUID NOT NULL,
  previous_total NUMERIC(5, 2),
  new_total NUMERIC(5, 2),
  previous_status result_approval_status,
  new_status result_approval_status NOT NULL,
  change_reason TEXT NOT NULL,
  changed_by UUID REFERENCES public.user_profiles(id),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, exam_result_id) REFERENCES public.exam_results(tenant_id, id) ON DELETE RESTRICT
);
