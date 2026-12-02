-- ============================================================================
-- EduCore IMS — Migration 0003: Subscriptions, Entitlements & Platform Ops
-- ============================================================================

-- 1. Subscription Plans
CREATE TABLE public.subscription_plans (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code VARCHAR(40) NOT NULL UNIQUE, -- starter, professional, enterprise, custom
  name VARCHAR(120) NOT NULL,
  description TEXT,
  max_students INTEGER NOT NULL,
  max_staff INTEGER NOT NULL,
  max_campuses INTEGER NOT NULL DEFAULT 1,
  storage_limit_mb INTEGER NOT NULL DEFAULT 5120,
  custom_domain_allowed BOOLEAN NOT NULL DEFAULT false,
  support_level VARCHAR(40) NOT NULL DEFAULT 'standard',
  price_monthly_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  price_annual_kes NUMERIC(12, 2) NOT NULL DEFAULT 0,
  included_modules TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. Tenant Subscriptions
CREATE TABLE public.tenant_subscriptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  plan_id UUID NOT NULL REFERENCES public.subscription_plans(id),
  status subscription_status NOT NULL DEFAULT 'trial',
  billing_cycle VARCHAR(20) NOT NULL DEFAULT 'annual' CHECK (billing_cycle IN ('monthly', 'annual', 'custom')),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL,
  grace_ends_at TIMESTAMPTZ,
  auto_renew BOOLEAN NOT NULL DEFAULT true,
  deployment_type VARCHAR(20) NOT NULL DEFAULT 'cloud' CHECK (deployment_type IN ('cloud', 'self_hosted')),
  self_hosted_license_key VARCHAR(128) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE INDEX idx_tenant_subscriptions_tenant ON public.tenant_subscriptions(tenant_id, status);

-- 3. Per-Institution Module Entitlements
-- Disabling a module blocks operational writes/reads in that module without deleting historical data.
CREATE TABLE public.tenant_module_entitlements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  module_code VARCHAR(50) NOT NULL,
  is_enabled BOOLEAN NOT NULL DEFAULT true,
  enabled_at TIMESTAMPTZ DEFAULT now(),
  disabled_at TIMESTAMPTZ,
  updated_by UUID REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, module_code)
);

-- 4. Platform Subscription Billing & Invoices
CREATE TABLE public.subscription_invoices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  subscription_id UUID NOT NULL,
  invoice_number VARCHAR(50) NOT NULL UNIQUE,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes >= 0),
  currency VARCHAR(10) NOT NULL DEFAULT 'KES',
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'overdue', 'void')),
  due_date DATE NOT NULL,
  paid_at TIMESTAMPTZ,
  payment_reference VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, subscription_id) REFERENCES public.tenant_subscriptions(tenant_id, id)
);

-- 5. Institution Onboarding Applications (Before tenant becomes active)
CREATE TABLE public.institution_applications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  institution_name VARCHAR(200) NOT NULL,
  proposed_code VARCHAR(24) NOT NULL,
  proposed_slug VARCHAR(64) NOT NULL,
  education_model education_model_type NOT NULL DEFAULT 'tvet',
  tvet_registration_no VARCHAR(100),
  county VARCHAR(80) NOT NULL,
  contact_name VARCHAR(150) NOT NULL,
  contact_email VARCHAR(180) NOT NULL,
  contact_phone VARCHAR(40) NOT NULL,
  requested_plan_code VARCHAR(40) NOT NULL DEFAULT 'professional',
  status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'approved', 'rejected')),
  review_notes TEXT,
  provisioned_institution_id UUID REFERENCES public.institutions(id),
  reviewed_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ
);

-- 6. Platform Announcements & Support Tickets
CREATE TABLE public.platform_announcements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical', 'maintenance')),
  target_tenant_ids UUID[], -- NULL means all tenants
  published_by UUID REFERENCES public.user_profiles(id),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE public.support_tickets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  ticket_number VARCHAR(32) NOT NULL UNIQUE,
  submitted_by UUID NOT NULL REFERENCES public.user_profiles(id),
  assigned_platform_admin UUID REFERENCES public.platform_admins(user_id),
  subject VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  priority VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  status VARCHAR(24) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'awaiting_tenant', 'resolved', 'closed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Tenant Usage Monitoring & Storage Snapshots
CREATE TABLE public.tenant_usage_metrics (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  recorded_date DATE NOT NULL DEFAULT CURRENT_DATE,
  active_students_count INTEGER NOT NULL DEFAULT 0,
  active_staff_count INTEGER NOT NULL DEFAULT 0,
  storage_used_mb NUMERIC(12, 2) NOT NULL DEFAULT 0,
  api_requests_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, recorded_date)
);

-- 8. Global Integrations & Self-Hosted License Registry
CREATE TABLE public.self_hosted_licenses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  license_key VARCHAR(128) NOT NULL UNIQUE,
  instance_fingerprint VARCHAR(200),
  max_students INTEGER NOT NULL,
  enabled_modules TEXT[] NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  is_revoked BOOLEAN NOT NULL DEFAULT false
);
