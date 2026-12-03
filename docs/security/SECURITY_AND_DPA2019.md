# EduCore IMS — Security Architecture & Kenya Data Protection Act (2019)

1. **Database-First Tenant Isolation**: Every institution-owned table enforces `tenant_id` and composite foreign keys `(tenant_id, id)`. PostgreSQL RLS is the primary enforcement authority.
2. **Platform Super Admin Separation**: `platform_admins` is isolated from `tenant_memberships`. Super Admins cannot read private student, welfare, or financial records unless granted a time-boxed, ticket-referenced `platform_support_access_grants` entry (logged to `audit_logs`).
3. **Role-Gated Platform Routes**: `/super-admin` and `/platform` require a verified active platform-admin session; authenticated tenant users are redirected to their role-specific portal. Student, guardian, and staff sign-ins are rejected when their selected login portal does not match their active membership.
4. **First Institution Administrator Approval**: The application contact's first Principal membership remains inactive until a Platform Super Admin approves it. Pending candidates are kept out of `/app`; approved institution administrators can assign only lower-privilege roles to verified existing accounts, with every assignment audited. These controls are installed by migration `0017_initial_admin_approval_and_staff_roles.sql`.
5. **Payment Security**: M-Pesa Daraja keys live exclusively in server-side Edge Function environment variables. Student fee balances only update inside `settle_verified_student_payment` after server callback verification and idempotency checks.
6. **Confidentiality**:
   - `welfare_cases` is strictly restricted to `welfare.confidential.manage` and assigned officers; guardian portals cannot query welfare or disciplinary records.
   - `payslips` are restricted to `hr.payroll.manage` and the owning staff member.
7. **DPA 2019 Compliance**: Supports subject access JSON exports (`buildDpa2019SubjectExport`), audit logging of sensitive data access, and non-destructive archival of statutory academic and accounting records.
