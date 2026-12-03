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
1. Apply every migration in order from `supabase/migrations/0001` through the latest migration before deploying the frontend. The initial school administrator approval and staff-role management flows require migration `0017_initial_admin_approval_and_staff_roles.sql`. Migration `0018_backfill_initial_admin_approvals.sql` also queues application-contact principals provisioned before migration 0017 for approval. Migration `0019_update_institution_registration_details.sql` enables Platform Super Admins to correct registration details and synchronizes them to provisioned institutions. Migration `0020_institution_asset_storage.sql` provisions public school-branding image storage with tenant-scoped upload policies. Migration `0021_bulk_import_students.sql` adds the audited, tenant-scoped student CSV import RPC.
2. **Bulk Student CSV**: In Student Information Management, users with `students.manage` can download the CSV template or upload a local CSV / HTTPS link. Required data includes admission number, first and last names, gender, date of birth (`YYYY-MM-DD`), email, phone, programme code, campus code, and intake code. Curriculum version, cohort, county, status, and admission date are optional; referenced codes must exist in the institution. A batch is atomic and limited to 500 records. Existing DataTable CSV exports remain available and include only columns configured for export.
3. Seed development tenants if needed (`supabase/seed.sql` — never in production).
4. Deploy Edge Functions (`supabase/functions/*`).
5. Deploy frontend to Vercel:
   - [vercel.json](../../vercel.json) is preconfigured for Vite (`npm run build`, output `dist/`) with SPA rewrites and security headers.
   - Set `VITE_DEPLOYMENT_MODE=cloud`, `VITE_SUPABASE_URL`, and `VITE_SUPABASE_ANON_KEY` in Vercel Project → Settings → Environment Variables.
   - Deploy via GitHub integration or `npx vercel --prod`.

## 5. Self-Hosted Institutional Deployment (Docker)
Run `docker compose up -d` using `docker-compose.yml` (`VITE_DEPLOYMENT_MODE=self_hosted`). Migrations in `supabase/migrations/` initialize the PostgreSQL schema automatically on first boot.
