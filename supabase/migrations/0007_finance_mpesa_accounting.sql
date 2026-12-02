-- ============================================================================
-- EduCore IMS — Migration 0007: Finance, M-Pesa Provider Adapter & Accounting
-- ============================================================================

-- 1. Fee Categories & Programme Fee Structures
CREATE TABLE public.fee_categories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  code VARCHAR(32) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT,
  UNIQUE (tenant_id, code),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.fee_structures (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  programme_id UUID NOT NULL,
  academic_year_id UUID NOT NULL,
  academic_term_id UUID,
  stage_number INTEGER NOT NULL DEFAULT 1,
  name VARCHAR(150) NOT NULL,
  total_amount_kes NUMERIC(12, 2) NOT NULL CHECK (total_amount_kes >= 0),
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, programme_id) REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_year_id) REFERENCES public.academic_years(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE public.fee_structure_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  fee_structure_id UUID NOT NULL,
  fee_category_id UUID NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes >= 0),
  is_optional BOOLEAN NOT NULL DEFAULT false,
  FOREIGN KEY (tenant_id, fee_structure_id) REFERENCES public.fee_structures(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, fee_category_id) REFERENCES public.fee_categories(tenant_id, id) ON DELETE RESTRICT
);

-- 2. Student Invoices
CREATE TABLE public.student_invoices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  student_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  fee_structure_id UUID,
  invoice_number VARCHAR(50) NOT NULL,
  total_amount_kes NUMERIC(12, 2) NOT NULL CHECK (total_amount_kes >= 0),
  paid_amount_kes NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount_kes >= 0),
  balance_kes NUMERIC(12, 2) GENERATED ALWAYS AS (total_amount_kes - paid_amount_kes) STORED,
  status VARCHAR(24) NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid', 'void')),
  due_date DATE NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  issued_by UUID REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, invoice_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id) REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, fee_structure_id) REFERENCES public.fee_structures(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE public.student_invoice_items (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL,
  fee_category_id UUID NOT NULL,
  description VARCHAR(180) NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes >= 0),
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES public.student_invoices(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, fee_category_id) REFERENCES public.fee_categories(tenant_id, id) ON DELETE RESTRICT
);

-- 3. Payment Provider Configurations (Never store secrets in client-readable columns!)
CREATE TABLE public.payment_provider_configs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  provider VARCHAR(40) NOT NULL CHECK (provider IN ('mpesa_daraja', 'bank_kcb', 'bank_equity', 'bank_coop', 'pesaflow')),
  environment VARCHAR(20) NOT NULL DEFAULT 'sandbox' CHECK (environment IN ('sandbox', 'production')),
  business_shortcode VARCHAR(32) NOT NULL,
  account_reference_prefix VARCHAR(24),
  vault_secret_ref VARCHAR(150), -- Reference to Supabase Vault / KMS secret, never raw key
  c2b_validation_enabled BOOLEAN NOT NULL DEFAULT true,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, provider, business_shortcode)
);

-- 4. Payment Transactions (Idempotent server-verified callback store)
CREATE TABLE public.payment_transactions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  student_id UUID,
  provider VARCHAR(40) NOT NULL,
  transaction_channel VARCHAR(30) NOT NULL CHECK (transaction_channel IN ('stk_push', 'c2b', 'bank_deposit', 'helb', 'bursary', 'sponsor', 'cash_office')),
  checkout_request_id VARCHAR(120),
  merchant_request_id VARCHAR(120),
  external_receipt_number VARCHAR(80), -- e.g., MpesaReceiptNumber
  idempotency_key VARCHAR(150) NOT NULL,
  payer_phone VARCHAR(40),
  account_reference VARCHAR(80),
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  status payment_tx_status NOT NULL DEFAULT 'initiated',
  callback_payload_hash VARCHAR(128),
  raw_result_desc TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key),
  UNIQUE (tenant_id, provider, external_receipt_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT
);

CREATE INDEX idx_payment_tx_checkout ON public.payment_transactions(checkout_request_id);

-- 5. Student Payments, Allocations, Scholarships & HELB
CREATE TABLE public.student_payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  student_id UUID NOT NULL,
  transaction_id UUID,
  receipt_number VARCHAR(50) NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  funding_source VARCHAR(30) NOT NULL DEFAULT 'self' CHECK (funding_source IN ('self', 'mpesa', 'helb', 'cdf_bursary', 'scholarship', 'sponsor', 'bank')),
  sponsor_name VARCHAR(150),
  is_reversed BOOLEAN NOT NULL DEFAULT false,
  reversal_reason TEXT,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  recorded_by UUID REFERENCES public.user_profiles(id),
  UNIQUE (tenant_id, receipt_number),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, student_id) REFERENCES public.students(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, transaction_id) REFERENCES public.payment_transactions(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.payment_allocations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL,
  invoice_id UUID NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  allocated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, payment_id) REFERENCES public.student_payments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, invoice_id) REFERENCES public.student_invoices(tenant_id, id) ON DELETE RESTRICT
);

-- 6. General Accounting: Chart of Accounts, Bank Accounts, General Ledger & Budgets
CREATE TABLE public.chart_of_accounts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  account_code VARCHAR(24) NOT NULL,
  account_name VARCHAR(150) NOT NULL,
  account_type VARCHAR(24) NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'income', 'expense')),
  is_system BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, account_code),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.bank_accounts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  gl_account_id UUID NOT NULL,
  bank_name VARCHAR(120) NOT NULL,
  branch_name VARCHAR(120),
  account_number VARCHAR(64) NOT NULL,
  account_name VARCHAR(150) NOT NULL,
  current_balance_kes NUMERIC(14, 2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tenant_id, account_number),
  FOREIGN KEY (tenant_id, gl_account_id) REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT
);

CREATE TABLE public.journal_entries (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  entry_number VARCHAR(50) NOT NULL,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  description TEXT NOT NULL,
  source_module VARCHAR(40) NOT NULL,
  source_record_id UUID,
  is_posted BOOLEAN NOT NULL DEFAULT true,
  posted_by UUID REFERENCES public.user_profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, entry_number),
  UNIQUE (tenant_id, id)
);

CREATE TABLE public.journal_lines (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  journal_entry_id UUID NOT NULL,
  account_id UUID NOT NULL,
  debit_kes NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (debit_kes >= 0),
  credit_kes NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (credit_kes >= 0),
  memo TEXT,
  FOREIGN KEY (tenant_id, journal_entry_id) REFERENCES public.journal_entries(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, account_id) REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_debit_or_credit CHECK ((debit_kes > 0 AND credit_kes = 0) OR (credit_kes > 0 AND debit_kes = 0))
);

CREATE TABLE public.expenses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  expense_number VARCHAR(50) NOT NULL,
  expense_account_id UUID NOT NULL,
  department_id UUID,
  payee_name VARCHAR(150) NOT NULL,
  description TEXT NOT NULL,
  amount_kes NUMERIC(12, 2) NOT NULL CHECK (amount_kes > 0),
  status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  requested_by UUID REFERENCES public.user_profiles(id),
  approved_by UUID REFERENCES public.user_profiles(id),
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (tenant_id, expense_number),
  FOREIGN KEY (tenant_id, expense_account_id) REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE SET NULL
);

CREATE TABLE public.budgets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  account_id UUID NOT NULL,
  department_id UUID,
  allocated_amount_kes NUMERIC(14, 2) NOT NULL CHECK (allocated_amount_kes >= 0),
  utilized_amount_kes NUMERIC(14, 2) NOT NULL DEFAULT 0,
  FOREIGN KEY (tenant_id, academic_year_id) REFERENCES public.academic_years(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, account_id) REFERENCES public.chart_of_accounts(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id) REFERENCES public.departments(tenant_id, id) ON DELETE SET NULL
);
