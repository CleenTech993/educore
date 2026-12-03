# EduCore IMS — Database Schema & Row Level Security

## Migration Groups (`supabase/migrations/`)
1. `0001_extensions_and_enums.sql` — UUID/pgcrypto extensions, `app_security` schema, domain enums.
2. `0002_tenancy_rbac_audit.sql` — `institutions`, `user_profiles`, `platform_admins`, `platform_support_access_grants`, `tenant_roles`, `tenant_memberships`, immutable `audit_logs`.
3. `0003_subscriptions_and_platform.sql` — `subscription_plans`, `tenant_subscriptions`, `tenant_module_entitlements`, `subscription_invoices`, `self_hosted_licenses`, `support_tickets`.
4. `0004_institution_structure_academics.sql` — `campuses`, `departments`, `facilities`, `academic_years`, `academic_terms`, `intakes`, `assessment_bodies`, `programmes`, `curriculum_versions`, `units`, `class_cohorts`.
5. `0005_admissions_and_students.sql` — `admission_applications`, `students`, `student_status_history`, `student_term_registrations`, `student_unit_registrations`.
6. `0006_cbet_and_examinations.sql` — `cbet_occupational_standards`, `cbet_units_of_competency`, `cbet_elements`, `cbet_learner_assessments`, `exam_sessions`, `exam_results`, `exam_result_history`.
7. `0007_finance_mpesa_accounting.sql` — `fee_structures`, `student_invoices`, `payment_provider_configs`, `payment_transactions` (idempotent), `student_payments`, `chart_of_accounts`, `journal_entries`, `journal_lines`.
8. `0008_hr_timetable_attendance.sql` — `staff_profiles`, `trainer_unit_allocations`, `leave_requests`, `payroll_runs`, `payslips`, `timetable_slots`, `attendance_sessions`, `attendance_records`, `learning_materials`, `assignments`.
9. `0009_hostel_library_attachment_inventory_welfare.sql` — Hostels (unique active bed allocation index), Library, Industrial Attachment, Inventory/Procurement, Confidential Welfare Cases.
10. `0010_communication_graduation_alumni_documents.sql` — `guardian_student_links`, `announcements`, `notifications_queue`, `generated_documents`, `student_clearances`, `graduation_candidates`, `alumni_profiles`.
11. `0011_rls_and_security_policies.sql` — `SECURITY DEFINER` helpers and strict RLS across every tenant-owned table.
12. `0012_business_workflow_functions.sql` — Transactional PL/pgSQL RPCs for tenant switching, atomic enrollment, idempotent M-Pesa settlement, and timetable conflict checks.

## Recent Governance Extensions
- `0024_custom_tenant_roles.sql` and `0025_multiple_staff_roles.sql` — Permission-scoped custom roles and audited additional staff roles.
- `0026_organization_offices_and_reporting.sql` and `0027_acting_office_appointments.sql` — Tenant-scoped offices/reporting lines and temporary office coverage that does not change permissions.
- `0028_institution_approval_workflows.sql` — Versioned workflow definitions, snapshotted requests, sequential permission/office-gated approvals, decision history, and cancellation auditing.
- `0029_procurement_sequential_approvals.sql` — Connects purchase requisitions to the sequential workflow engine, adds server-validated list/submit RPCs, synchronizes final decisions to requisition status, and scopes inventory reads to authorized institution staff.
- `0030_staff_leave_sequential_approvals.sql` — Routes pending staff leave requests through sequential approvals, synchronizes final decisions to leave status, and exposes leave reasons only through the HR-authorized listing RPC.
- `0031_admissions_sequential_approvals.sql` — Routes applications through the admissions approval workflow, secures application listing/review behind tenant- and permission-checked RPCs, and requires workflow approval before enrollment.
- `0032_attachment_sequential_approvals.sql` — Routes industrial attachment placement decisions through sequential approval, adds tenant- and permission-scoped placement reads, blocks direct status updates, and preserves the evaluated-to-completed transition through a checked RPC.
- `0033_exam_results_sequential_approvals.sql` — Routes moderation, approval, and publication through sequential workflows, returns rejected results to submitted, provides tenant-checked result and score RPCs, and blocks direct authenticated result updates.
- `0034_cbet_moderation_sequential_approvals.sql` — Routes competent outcomes through sequential moderation, returns rejected outcomes for correction, adds tenant- and permission-checked listing/assessment/submission RPCs, and blocks direct authenticated assessment updates.
- `0035_graduation_conferment_sequential_approvals.sql` — Routes final graduation conferment through sequential approvals, atomically graduates the student and updates the alumni profile, exposes permission-checked clearance/alumni RPCs, and blocks direct conferment updates.
- `0036_payroll_run_sequential_approvals.sql` — Creates payroll snapshots and audited payslip adjustments through tenant- and permission-checked RPCs, routes runs through sequential approval, and removes direct payroll mutations and salary-column reads.
- `0037_inventory_stock_movement_sequential_approvals.sql` — Adds an immutable stock movement ledger, reserves pending decreases, applies receipt/issue/adjustment quantities only after final workflow approval, and blocks direct inventory quantity writes.
- `0038_payroll_manual_bank_disbursements.sql` — Adds a permission-checked, audited staff payout-account registry, approval-time bank-detail snapshots, protected bank-batch export, and per-payslip manual payment reconciliation and reversal records.
- `0039_library_circulation_and_reservations.sql` — Adds library loan/fine settings, reservation queues, copy condition management, permission-checked catalogue and circulation RPCs, and audited issue, return, reservation, and fine reconciliation operations.
- `0040_accommodation_operations.sql` — Adds tenant-scoped hostel applications and placement, room fees issued as student invoices, bed transfers, maintenance work orders, and checkout clearance through audited `hostel.manage` RPCs.
- `0041_facilities_maintenance_and_work_orders.sql` — Adds permission-checked facility service requests, inspection records, assigned work orders, completion history, and material issues linked to approved inventory stock movements.
- `0042_transport_fleet_trips_and_operations.sql` — Adds a tenant-scoped vehicle register, approved/cancellable trip assignments, dispatch/return odometer capture, fuel and maintenance records, and 30-day fleet utilization reporting through audited `institution.structure.manage` RPCs.
- `0043_ict_assets_helpdesk_and_licenses.sql` — Adds tenant-scoped ICT/network assets, software licenses, incident categories, helpdesk tickets, and immutable ticket/asset service histories; authenticated callers use permission-checked RPCs, with self-service ticket/dashboard data restricted to the caller's linked staff profile and tickets.
- `0044_student_welfare_and_affairs.sql` — Adds private student welfare requests, auditable confidential case and referral histories, and student club membership/leadership workflows; direct table access is revoked and role-checked RPCs enforce student-self and assigned-officer access.
