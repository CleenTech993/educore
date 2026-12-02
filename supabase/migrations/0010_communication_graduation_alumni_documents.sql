-- ============================================================================
-- EduCore IMS — Migration 0010: Communication, Graduation, Alumni & Documents
-- ============================================================================

-- 1. Guardian-Student Explicit Links (No automatic welfare/discipline access!)
CREATE TABLE public.guardian_student_links (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  guardian_user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  relationship VARCHAR(50) NOT NULL,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  can_view_academics BOOLEAN NOT NULL DEFAULT true,
  can_view_finance BOOLEAN NOT NULL DEFAULT true,
  can_view_attendance BOOLEAN NOT NULL DEFAULT true,
  verified_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, guardian_user_id, student_id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE CASCADE
);

-- 2. Communication Engine: Announcements, Templates & Delivery Queue
CREATE TABLE public.announcements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  audience_scope VARCHAR(30) NOT NULL CHECK (audience_scope IN ('institution', 'department', 'cohort', 'students', 'trainers', 'guardians')),
  target_department_id UUID,
  target_cohort_id UUID,
  is_emergency BOOLEAN NOT NULL DEFAULT false,
  published_by UUID REFERENCES public.user_profiles(id),
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ
);

CREATE TABLE public.notification_templates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(60) NOT NULL,
  channel VARCHAR(20) NOT NULL CHECK (channel IN ('in_app', 'email', 'sms')),
  subject_template VARCHAR(200),
  body_template TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code, channel)
);

CREATE TABLE public.notifications_queue (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  recipient_user_id UUID REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  recipient_contact VARCHAR(180), -- email or phone
  channel VARCHAR(20) NOT NULL CHECK (channel IN ('in_app', 'email', 'sms')),
  subject VARCHAR(200),
  body TEXT NOT NULL,
  status notification_delivery_status NOT NULL DEFAULT 'queued',
  provider_name VARCHAR(50),
  provider_message_id VARCHAR(120),
  provider_confirmed_at TIMESTAMPTZ,
  retry_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_notifications_user_unread ON public.notifications_queue(tenant_id, recipient_user_id, read_at);

-- 3. Verifiable Generated Documents Registry (PDFs stored securely in Storage)
CREATE TABLE public.generated_documents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  document_type VARCHAR(50) NOT NULL, -- 'admission_letter', 'fee_receipt', 'transcript', 'student_id', 'attachment_letter', 'payslip', 'certificate'
  reference_number VARCHAR(80) NOT NULL,
  verification_hash VARCHAR(128) NOT NULL,
  entity_type VARCHAR(50) NOT NULL,
  entity_id UUID NOT NULL,
  storage_path TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  issued_by UUID REFERENCES public.user_profiles(id),
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  is_revoked BOOLEAN NOT NULL DEFAULT false,
  UNIQUE (tenant_id, reference_number),
  UNIQUE (verification_hash)
);

-- 4. Clearance, Graduation & Alumni
CREATE TABLE public.graduation_batches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  code VARCHAR(40) NOT NULL,
  title VARCHAR(180) NOT NULL,
  academic_year_id UUID NOT NULL,
  ceremony_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'preparation' CHECK (status IN ('preparation', 'clearance_open', 'senate_approved', 'conferred')),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, academic_year_id) REFERENCES public.academic_years(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.student_clearances (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL,
  graduation_batch_id UUID,
  academic_status clearance_status NOT NULL DEFAULT 'pending',
  finance_status clearance_status NOT NULL DEFAULT 'pending',
  library_status clearance_status NOT NULL DEFAULT 'pending',
  hostel_status clearance_status NOT NULL DEFAULT 'pending',
  department_status clearance_status NOT NULL DEFAULT 'pending',
  registrar_final_status clearance_status NOT NULL DEFAULT 'pending',
  notes JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, student_id, graduation_batch_id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, graduation_batch_id) REFERENCES public.graduation_batches(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE public.graduation_candidates (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  graduation_batch_id UUID NOT NULL,
  student_id UUID NOT NULL,
  programme_id UUID NOT NULL,
  award_classification VARCHAR(80) NOT NULL, -- 'Distinction', 'Credit', 'Pass', 'Competent'
  certificate_number VARCHAR(80),
  transcript_doc_id UUID REFERENCES public.generated_documents(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  conferred_at TIMESTAMPTZ,
  UNIQUE (tenant_id, graduation_batch_id, student_id),
  FOREIGN KEY (tenant_id, graduation_batch_id) REFERENCES public.graduation_batches(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.alumni_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL,
  graduation_year INTEGER NOT NULL,
  programme_name VARCHAR(180) NOT NULL,
  current_employer VARCHAR(180),
  job_role VARCHAR(150),
  employment_status VARCHAR(40) DEFAULT 'seeking',
  email VARCHAR(180),
  phone VARCHAR(40),
  converted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, student_id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT
);
