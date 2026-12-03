# EduCore IMS — Deployment & Integration Setup

## 1. Environment Variables
Copy `.env.example` to `.env` and populate:
- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (Public client keys)
- Server-side Edge Function secrets (via `supabase secrets set`):
  - `MPESA_ENVIRONMENT`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_CALLBACK_SECRET`
  - `AFRICASTALKING_API_KEY`, `AFRICASTALKING_USERNAME`
  - `RESEND_API_KEY`, `EMAIL_FROM`
  - `DOCUMENT_VERIFICATION_SECRET`

## 2. Authentication Email Delivery
Supabase's default email sender has strict rate limits. Repeated signup or confirmation-email attempts can return `email rate limit exceeded`. Wait before retrying and avoid creating the same account repeatedly. For production delivery, configure a verified custom SMTP provider in the Supabase project's Auth email settings; do not expose SMTP credentials in frontend `VITE_` variables. If an account was already created, confirm it from the original message rather than registering again.

## 3. Cloud SaaS Deployment (Supabase + Vercel)
1. Apply every migration in order from `supabase/migrations/0001` through the latest migration before deploying the frontend. The initial school administrator approval and staff-role management flows require migration `0017_initial_admin_approval_and_staff_roles.sql`. Migration `0018_backfill_initial_admin_approvals.sql` also queues application-contact principals provisioned before migration 0017 for approval. Migration `0019_update_institution_registration_details.sql` enables Platform Super Admins to correct registration details and synchronizes them to provisioned institutions. Migration `0020_institution_asset_storage.sql` provisions public school-branding image storage with tenant-scoped upload policies. Migration `0021_bulk_import_students.sql` adds the audited, tenant-scoped student CSV import RPC. Migration `0022_student_account_activation.sql` safely links a verified student account to its imported student record and student role. Migration `0023_reserved_institution_slugs.sql` prevents institution slugs from colliding with platform routes. Migration `0024_custom_tenant_roles.sql` enables audited, permission-scoped custom role creation and editing. Migration `0025_multiple_staff_roles.sql` enables audited primary/additional staff role assignments and combines their permissions; apply it before deploying the updated staff management frontend. It also disables the legacy single-role assignment RPC. Migration `0026_organization_offices_and_reporting.sql` adds institution offices, office hierarchy, and audited staff office/reporting assignments. Migration `0027_acting_office_appointments.sql` adds time-bounded, audited office coverage appointments; these do not transfer or modify role permissions. Migration `0028_institution_approval_workflows.sql` enables configurable sequential approval workflows and the `/app/workflows` inbox. Migration `0029_procurement_sequential_approvals.sql` connects requisitions to that engine and replaces direct requisition approval with validated submission and workflow-driven status updates.

   To enable procurement approvals, a workflow manager must configure an active workflow with code `purchase_requisition`, submission permission `inventory.manage`, and one or more approver steps. Staff with `inventory.manage` submit their own pending requisitions from Procurement; authorized approvers make decisions in `/app/workflows`. Final approval or rejection updates the linked requisition. Requisition approval is no longer a direct action in the Procurement table.
2. **Bulk Student CSV**: In Student Information Management, users with `students.manage` can download the CSV template or upload a local CSV / HTTPS link. Required data includes admission number, first and last names, gender, date of birth (`YYYY-MM-DD`), email, phone, programme code, campus code, and intake code. Curriculum version, cohort, county, status, and admission date are optional; referenced codes must exist in the institution. A batch is atomic and limited to 500 records. Existing DataTable CSV exports remain available and include only columns configured for export.
3. Seed development tenants if needed (`supabase/seed.sql` — never in production).
4. Deploy Edge Functions (`supabase/functions/*`), including `student-login`; student portal login resolves the admission number server-side and never exposes the registered email address to unauthenticated callers.
5. Deploy frontend to Vercel:
   - [vercel.json](../../vercel.json) is preconfigured for Vite (`npm run build`, output `dist/`) with SPA rewrites and security headers.
   - Set `VITE_DEPLOYMENT_MODE=cloud`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` in Vercel Project → Settings → Environment Variables.
   - Deploy via GitHub integration or `npx vercel --prod`.

### Student portal account activation
Students create an account using the email address already stored in their imported student record, confirm that address, and choose a private password (minimum 8 characters in the portal). They then sign in with their admission number and that password. The admission number is not used as a password. Configure Supabase Auth email confirmation and a verified custom SMTP sender for dependable activation emails. Keep the student-login Edge Function deployed with the Supabase-managed service-role secret; never place service-role credentials in frontend environment variables. The school website remains at `/i/<slug>`, student login at `/i/<slug>/student-login`, and staff login at `/<slug>/`. Platform-reserved names such as `app`, `apply`, `login`, `platform`, `student-login`, and `super-admin` cannot be used as institution slugs.

## 5. Self-Hosted Institutional Deployment (Docker)
Run `docker compose up -d` using `docker-compose.yml` (`VITE_DEPLOYMENT_MODE=self_hosted`). Migrations in `supabase/migrations/` initialize the PostgreSQL schema automatically on first boot.
