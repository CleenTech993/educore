-- ============================================================================
-- EduCore IMS — Migration 0002: Multi-Tenancy, Identity, RBAC & Audit Logs
-- ============================================================================

-- 1. Institutions (Tenants)
CREATE TABLE public.institutions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code VARCHAR(24) NOT NULL UNIQUE,
  slug VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  short_name VARCHAR(64),
  registration_number VARCHAR(100),
  tvet_cdacc_code VARCHAR(64),
  knec_centre_code VARCHAR(64),
  education_model education_model_type NOT NULL DEFAULT 'tvet',
  status institution_status NOT NULL DEFAULT 'pending_approval',
  logo_url TEXT,
  primary_color VARCHAR(16) DEFAULT '#1E3A8A',
  secondary_color VARCHAR(16) DEFAULT '#0F172A',
  accent_color VARCHAR(16) DEFAULT '#0284C7',
  email VARCHAR(180) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  website TEXT,
  county VARCHAR(80),
  sub_county VARCHAR(80),
  physical_address TEXT,
  postal_address VARCHAR(160),
  custom_domain VARCHAR(180) UNIQUE,
  subdomain VARCHAR(80) UNIQUE,
  admission_number_template VARCHAR(80) NOT NULL DEFAULT '{INST_CODE}/{PROG_CODE}/{YEAR}/{SEQ:4}',
  admission_sequence_counter INTEGER NOT NULL DEFAULT 0,
  academic_config JSONB NOT NULL DEFAULT '{"grading_system":"tvet_cbet","pass_mark":50}'::jsonb,
  settings JSONB NOT NULL DEFAULT '{"currency":"KES","timezone":"Africa/Nairobi","dpa_2019_dpo_email":null}'::jsonb,
  approved_at TIMESTAMPTZ,
  approved_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_institutions_status ON public.institutions(status);
CREATE INDEX idx_institutions_slug ON public.institutions(slug);

-- 2. User Profiles (1:1 with auth.users)
CREATE TABLE public.user_profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email VARCHAR(180) NOT NULL UNIQUE,
  full_name VARCHAR(180) NOT NULL,
  phone VARCHAR(40),
  national_id VARCHAR(40),
  avatar_url TEXT,
  active_tenant_id UUID REFERENCES public.institutions(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  deactivated_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Platform Super Admins (completely separate from institution memberships)
CREATE TABLE public.platform_admins (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  role_title VARCHAR(80) NOT NULL DEFAULT 'platform_super_admin',
  can_provision_tenants BOOLEAN NOT NULL DEFAULT true,
  can_manage_billing BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Audited Exceptional Platform Support Access Grants
-- Platform Super Admins do NOT automatically read private student/finance records.
-- They require an explicit time-boxed, ticket-linked, audited grant.
CREATE TABLE public.platform_support_access_grants (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  platform_admin_user_id UUID NOT NULL REFERENCES public.platform_admins(user_id),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  support_ticket_ref VARCHAR(80) NOT NULL,
  reason TEXT NOT NULL,
  granted_by_user_id UUID NOT NULL REFERENCES public.user_profiles(id),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT chk_support_grant_expiry CHECK (expires_at > created_at)
);

CREATE INDEX idx_support_grants_lookup ON public.platform_support_access_grants(platform_admin_user_id, tenant_id, expires_at);

-- 5. Granular Permissions Catalog
CREATE TABLE public.permissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code VARCHAR(100) NOT NULL UNIQUE, -- e.g., 'admissions.approve', 'finance.mpesa.reconcile'
  module_code VARCHAR(50) NOT NULL,
  action VARCHAR(50) NOT NULL,
  description TEXT NOT NULL,
  is_sensitive BOOLEAN NOT NULL DEFAULT false
);

-- 6. Tenant Roles (includes system-seeded default roles + institution custom roles)
CREATE TABLE public.tenant_roles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(64) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT false,
  hierarchy_level INTEGER NOT NULL DEFAULT 50,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id) -- Supports composite tenant-aware FKs
);

CREATE TABLE public.tenant_role_permissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL,
  role_id UUID NOT NULL,
  permission_id UUID NOT NULL REFERENCES public.permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, role_id, permission_id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES public.tenant_roles(tenant_id, id) ON DELETE CASCADE
);

-- 7. Tenant Memberships (One user can belong to multiple institutions with distinct roles)
CREATE TABLE public.tenant_memberships (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  role_id UUID NOT NULL,
  status membership_status NOT NULL DEFAULT 'active',
  is_default BOOLEAN NOT NULL DEFAULT false,
  scoped_campus_id UUID,
  scoped_department_id UUID,
  invited_by UUID REFERENCES public.user_profiles(id),
  last_switched_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, role_id) REFERENCES public.tenant_roles(tenant_id, id)
);

CREATE INDEX idx_memberships_user ON public.tenant_memberships(user_id, status);
CREATE INDEX idx_memberships_tenant ON public.tenant_memberships(tenant_id, status);

-- 8. Immutable Audit Logs (Tenant & Platform scoped)
CREATE TABLE public.audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID REFERENCES public.institutions(id) ON DELETE RESTRICT,
  actor_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  actor_role VARCHAR(80),
  action VARCHAR(100) NOT NULL,
  module_code VARCHAR(50) NOT NULL,
  entity_type VARCHAR(80) NOT NULL,
  entity_id UUID,
  old_values JSONB,
  new_values JSONB,
  reason TEXT,
  ip_address INET,
  user_agent TEXT,
  is_sensitive_access BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_logs_tenant_time ON public.audit_logs(tenant_id, created_at DESC);
CREATE INDEX idx_audit_logs_entity ON public.audit_logs(entity_type, entity_id);

-- Prevent silent tampering or deletion of audit logs
CREATE OR REPLACE FUNCTION app_security.prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are append-only and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION app_security.prevent_audit_log_mutation();
