# EduCore IMS — System Architecture

## Modular Monolith & Multi-Tenant Design
EduCore IMS is structured as a modular monolith with strict domain boundaries under `src/modules/` backed by a shared PostgreSQL + Supabase database enforcing `tenant_id` isolation via Row Level Security (RLS) and composite tenant-aware foreign keys.

### Core Layers (`src/core/`)
- `configuration/`: Environment detection (`cloud` vs `self_hosted`) and Supabase client lifecycle.
- `tenancy/`: Multi-institution session management, `switchInstitutionSession()`, subscription entitlement checks (`isModuleEnabled`), and institution branding themes.
- `permissions/`: Granular RBAC matrix, custom role support, privilege-escalation guards (`canPreventRoleEscalation`), and 17 institutional role templates.
- `audit/`: Append-only `audit_logs` integration and Kenya Data Protection Act, 2019 (DPA 2019) Subject Access Export helpers.
- `integrations/`: Provider-adapter contracts for M-Pesa Daraja, Africa's Talking SMS, Resend Email, verifiable PDF generation (`jsPDF`), and advisory AI insights.

### Public Institution Websites
Each active institution has a public website at `/i/:slug`. School staff with `institution.settings.update` can customize the logo, theme colors, hero image and copy, mission and vision, and visibility of programmes, admissions calls-to-action, and public notices from Institution Setup. Public content is assembled from the institution's published programmes, departments, campuses, intakes, and announcements.

### Institutional Offices & Reporting
Institution structure managers maintain a tenant-scoped office hierarchy, optionally associated with campuses, and assign staff memberships to an office and direct supervisor. Database RPCs enforce same-institution references, reject office/reporting cycles, and append assignment changes to the audit log; the existing departments remain academic units.

Acting office appointments record date-bounded coverage, the acting staff member, an optional substantive office holder, and a reason. Overlapping coverage for an office is prevented, cancellation is audited, and acting appointments do not grant or alter role permissions.

Institution approval workflows use versioned definitions with ordered permission requirements and optional office restrictions. Requests snapshot their workflow steps on submission; database RPCs enforce distinct approvers, prevent requester self-approval, and audit decisions and cancellations. Purchase requisitions use this engine through a tenant-validated submission RPC and database trigger that applies only final workflow decisions to requisition status. Pending staff leave records use a similar HR-scoped flow; leave reasons are available only in the HR module and are excluded from the general workflow inbox. Existing admission, finance, and other domain approval RPCs remain authoritative until explicitly integrated.

### Education Model Abstraction (`src/education-models/`)
The core platform is decoupled from a single grading or academic calendar structure via `EDUCATION_MODEL_PROFILES`:
- `tvet` (default): Kenyan TVET / National Polytechnic / VTC (TVET CDACC & KNEC, Artisan/Craft/Certificate/Diploma, CBET Outcomes + Industrial Attachment).
- `university`: Semester credit-hour & GPA scale.
- `secondary` & `primary`: CBC competency bands (`EE`, `ME`, `AE`, `BE`).
