import type { ModuleCode, TenantMembership } from "../tenancy/types";

export type PermissionCode =
  | "institution.settings.update"
  | "institution.structure.manage"
  | "institution.workflows.manage"
  | "leadership.dashboard.view"
  | "leadership.executive.view"
  | "leadership.administration.view"
  | "leadership.academics.view"
  | "leadership.student_affairs.view"
  | "leadership.decisions.manage"
  | "leadership.directives.manage"
  | "leadership.meetings.view"
  | "leadership.meetings.manage"
  | "leadership.meetings.secretariat"
  | "leadership.meetings.approve"
  | "leadership.correspondence.manage"
  | "leadership.secretariat.manage"
  | "leadership.reports.view"
  | "departments.view"
  | "departments.create"
  | "departments.update"
  | "departments.archive"
  | "departments.assign_staff"
  | "departments.assign_head"
  | "departments.manage_programmes"
  | "departments.view_students"
  | "departments.manage_classes"
  | "departments.assign_trainers"
  | "departments.view_attendance"
  | "departments.view_results"
  | "departments.review_results"
  | "departments.manage_workplans"
  | "departments.approve_workplans"
  | "departments.meetings.secretariat"
  | "departments.manage_meetings"
  | "departments.manage_documents"
  | "departments.view_quality"
  | "departments.manage_quality"
  | "departments.submit_budget"
  | "departments.view_budget"
  | "departments.submit_requisitions"
  | "departments.approve_requisitions"
  | "departments.view_assets"
  | "departments.request_asset_transfer"
  | "departments.manage_reports"
  | "rbac.members.read"
  | "rbac.members.manage"
  | "rbac.roles.manage"
  | "audit.read"
  | "audit.export"
  | "admissions.configure"
  | "admissions.read"
  | "admissions.create"
  | "admissions.review"
  | "admissions.approve"
  | "students.read"
  | "students.manage"
  | "academics.configure"
  | "academics.programmes.manage"
  | "academics.curriculum.manage"
  | "academics.cohorts.manage"
  | "cbet.assess"
  | "cbet.moderate"
  | "exams.results.read"
  | "exams.marks.enter"
  | "exams.results.approve"
  | "finance.read"
  | "finance.invoices.manage"
  | "finance.mpesa.reconcile"
  | "finance.accounting.manage"
  | "hr.staff.read"
  | "hr.payroll.manage"
  | "timetable.manage"
  | "attendance.mark"
  | "hostel.manage"
  | "library.manage"
  | "library.metadata.search"
  | "library.metadata.import"
  | "attachment.manage"
  | "inventory.manage"
  | "kitchen.view"
  | "kitchen.manage"
  | "events.view"
  | "events.proposals.submit"
  | "events.proposals.approve"
  | "events.venues.manage"
  | "events.operations.manage"
  | "events.reports.view"
  | "utilities.view"
  | "utilities.manage"
  | "utilities.readings.record"
  | "utilities.reports.view"
  | "printing.view"
  | "printing.jobs.manage"
  | "printing.rates.manage"
  | "printing.reports.view"
  | "sports.view"
  | "sports.manage"
  | "farm.view"
  | "farm.manage"
  | "support_services.manage"
  | "cleaning.manage"
  | "laundry.manage"
  | "security.operations.manage"
  | "health.records.manage"
  | "welfare.confidential.manage"
  | "communication.manage"
  | "graduation.manage"
  | "documents.read"
  | "reports.read";

export interface RoleTemplate {
  code: string;
  name: string;
  hierarchyLevel: number;
  permissions: PermissionCode[];
  dashboardRoute: string;
}

export const INSTITUTION_ROLE_TEMPLATES: Record<string, RoleTemplate> = {
  institution_administrator: {
    code: "institution_administrator",
    name: "Institution Administrator",
    hierarchyLevel: 95,
    permissions: [
      "rbac.members.read",
      "rbac.members.manage",
      "rbac.roles.manage",
      "institution.settings.update",
      "institution.structure.manage",
      "audit.read",
      "audit.export",
    ],
    dashboardRoute: "/app/dashboard",
  },
  principal: {
    code: "principal",
    name: "Principal",
    hierarchyLevel: 100,
    permissions: [
      "leadership.dashboard.view",
      "leadership.executive.view",
      "leadership.decisions.manage",
      "leadership.directives.manage",
      "leadership.meetings.manage",
      "leadership.meetings.approve",
      "leadership.correspondence.manage",
      "leadership.reports.view",
    ],
    dashboardRoute: "/app/leadership",
  },
  deputy_principal: {
    code: "deputy_principal",
    name: "Deputy Principal",
    hierarchyLevel: 90,
    permissions: [
      "leadership.dashboard.view",
      "leadership.reports.view",
    ],
    dashboardRoute: "/app/leadership",
  },
  deputy_principal_administration: {
    code: "deputy_principal_administration",
    name: "Deputy Principal – Administration",
    hierarchyLevel: 85,
    permissions: [
      "leadership.dashboard.view",
      "leadership.administration.view",
      "leadership.reports.view",
    ],
    dashboardRoute: "/app/leadership",
  },
  deputy_principal_academics: {
    code: "deputy_principal_academics",
    name: "Deputy Principal – Academics",
    hierarchyLevel: 85,
    permissions: [
      "leadership.dashboard.view",
      "leadership.academics.view",
      "leadership.reports.view",
    ],
    dashboardRoute: "/app/leadership",
  },
  dean_of_students: {
    code: "dean_of_students",
    name: "Dean of Students",
    hierarchyLevel: 80,
    permissions: [
      "leadership.dashboard.view",
      "leadership.student_affairs.view",
      "leadership.reports.view",
    ],
    dashboardRoute: "/app/leadership",
  },
  principal_secretary: {
    code: "principal_secretary",
    name: "Principal's Secretary",
    hierarchyLevel: 60,
    permissions: [
      "leadership.secretariat.manage",
      "leadership.meetings.secretariat",
      "leadership.correspondence.manage",
    ],
    dashboardRoute: "/app/leadership",
  },
  administrative_secretary: {
    code: "administrative_secretary",
    name: "Administrative Secretary",
    hierarchyLevel: 55,
    permissions: [
      "leadership.secretariat.manage",
      "leadership.meetings.secretariat",
      "leadership.correspondence.manage",
    ],
    dashboardRoute: "/app/leadership",
  },
  academic_secretary: {
    code: "academic_secretary",
    name: "Academic Secretary",
    hierarchyLevel: 55,
    permissions: [
      "leadership.secretariat.manage",
      "leadership.meetings.secretariat",
      "leadership.correspondence.manage",
      "leadership.academics.view",
    ],
    dashboardRoute: "/app/leadership",
  },
  departmental_secretary: {
    code: "departmental_secretary",
    name: "Departmental Secretary",
    hierarchyLevel: 50,
    permissions: ["departments.view", "departments.meetings.secretariat", "departments.manage_documents"],
    dashboardRoute: "/app/departments",
  },
  registrar: {
    code: "registrar",
    name: "Registrar",
    hierarchyLevel: 80,
    permissions: [
      "admissions.configure",
      "admissions.read",
      "admissions.create",
      "admissions.review",
      "admissions.approve",
      "students.read",
      "students.manage",
      "graduation.manage",
      "documents.read",
      "reports.read",
    ],
    dashboardRoute: "/app/admissions",
  },
  academic_registrar: {
    code: "academic_registrar",
    name: "Academic Registrar",
    hierarchyLevel: 80,
    permissions: [
      "academics.configure",
      "academics.programmes.manage",
      "academics.curriculum.manage",
      "academics.cohorts.manage",
      "cbet.moderate",
      "exams.results.read",
      "exams.results.approve",
      "timetable.manage",
      "graduation.manage",
      "reports.read",
    ],
    dashboardRoute: "/app/academics",
  },
  hod: {
    code: "hod",
    name: "Head of Department (HOD)",
    hierarchyLevel: 70,
    permissions: [
      "admissions.read",
      "admissions.review",
      "students.read",
      "academics.curriculum.manage",
      "cbet.assess",
      "cbet.moderate",
      "exams.results.read",
      "timetable.manage",
      "attendance.mark",
      "reports.read",
      "departments.view",
      "departments.assign_staff",
      "departments.manage_programmes",
      "departments.view_students",
      "departments.manage_classes",
      "departments.assign_trainers",
      "departments.view_attendance",
      "departments.view_results",
      "departments.review_results",
      "departments.manage_workplans",
      "departments.manage_meetings",
      "departments.manage_documents",
      "departments.view_quality",
      "departments.manage_quality",
      "departments.submit_budget",
      "departments.view_budget",
      "departments.submit_requisitions",
      "departments.view_assets",
      "departments.request_asset_transfer",
      "departments.manage_reports",
    ],
    dashboardRoute: "/app/cbet",
  },
  trainer: {
    code: "trainer",
    name: "Trainer / Lecturer",
    hierarchyLevel: 50,
    permissions: ["students.read", "cbet.assess", "exams.marks.enter", "attendance.mark"],
    dashboardRoute: "/app/trainer-portal",
  },
  finance_officer: {
    code: "finance_officer",
    name: "Finance Officer",
    hierarchyLevel: 75,
    permissions: [
      "students.read",
      "finance.read",
      "finance.invoices.manage",
      "finance.mpesa.reconcile",
      "finance.accounting.manage",
      "documents.read",
      "reports.read",
    ],
    dashboardRoute: "/app/finance",
  },
  accountant: {
    code: "accountant",
    name: "Accountant",
    hierarchyLevel: 65,
    permissions: ["students.read", "finance.read", "finance.accounting.manage", "reports.read"],
    dashboardRoute: "/app/finance",
  },
  hr_officer: {
    code: "hr_officer",
    name: "HR Officer",
    hierarchyLevel: 70,
    permissions: ["hr.staff.read", "hr.payroll.manage", "reports.read"],
    dashboardRoute: "/app/hr",
  },
  librarian: {
    code: "librarian",
    name: "Librarian",
    hierarchyLevel: 50,
    permissions: ["students.read", "library.manage", "library.metadata.search", "library.metadata.import"],
    dashboardRoute: "/app/library",
  },
  hostel_manager: {
    code: "hostel_manager",
    name: "Hostel Manager",
    hierarchyLevel: 50,
    permissions: ["students.read", "hostel.manage"],
    dashboardRoute: "/app/hostel",
  },
  attachment_coordinator: {
    code: "attachment_coordinator",
    name: "Attachment Coordinator",
    hierarchyLevel: 55,
    permissions: ["students.read", "attachment.manage", "reports.read"],
    dashboardRoute: "/app/attachment",
  },
  storekeeper: {
    code: "storekeeper",
    name: "Storekeeper / Procurement",
    hierarchyLevel: 50,
    permissions: ["inventory.manage"],
    dashboardRoute: "/app/inventory",
  },
  kitchen_manager: {
    code: "kitchen_manager",
    name: "Kitchen & Catering Manager",
    hierarchyLevel: 50,
    permissions: ["kitchen.view", "kitchen.manage", "inventory.manage"],
    dashboardRoute: "/app/kitchen",
  },
  cleaning_supervisor: {
    code: "cleaning_supervisor",
    name: "Cleaning Supervisor",
    hierarchyLevel: 45,
    permissions: ["cleaning.manage"],
    dashboardRoute: "/app/cleaning",
  },
  laundry_manager: {
    code: "laundry_manager",
    name: "Laundry Manager",
    hierarchyLevel: 45,
    permissions: ["laundry.manage"],
    dashboardRoute: "/app/laundry",
  },
  security_officer: {
    code: "security_officer",
    name: "Security Operations Officer",
    hierarchyLevel: 45,
    permissions: ["security.operations.manage"],
    dashboardRoute: "/app/security",
  },
  health_unit_officer: {
    code: "health_unit_officer",
    name: "Health Unit Officer",
    hierarchyLevel: 45,
    permissions: ["health.records.manage"],
    dashboardRoute: "/app/health",
  },
  events_coordinator: {
    code: "events_coordinator",
    name: "Events & Conference Coordinator",
    hierarchyLevel: 55,
    permissions: [
      "events.view",
      "events.proposals.submit",
      "events.venues.manage",
      "events.operations.manage",
      "events.reports.view",
    ],
    dashboardRoute: "/app/events",
  },
  utilities_manager: {
    code: "utilities_manager",
    name: "Utilities Manager",
    hierarchyLevel: 55,
    permissions: ["utilities.view", "utilities.manage", "utilities.readings.record", "utilities.reports.view"],
    dashboardRoute: "/app/utilities",
  },
  printing_officer: {
    code: "printing_officer",
    name: "Printing & Reprographics Officer",
    hierarchyLevel: 50,
    permissions: ["printing.view", "printing.jobs.manage", "printing.reports.view"],
    dashboardRoute: "/app/printing",
  },
  sports_coordinator: {
    code: "sports_coordinator",
    name: "Sports & Recreation Coordinator",
    hierarchyLevel: 45,
    permissions: ["sports.view", "sports.manage"],
    dashboardRoute: "/app/sports",
  },
  farm_manager: {
    code: "farm_manager",
    name: "Institutional Farm Manager",
    hierarchyLevel: 45,
    permissions: ["farm.view", "farm.manage", "inventory.manage"],
    dashboardRoute: "/app/farm",
  },
  support_services_admin: {
    code: "support_services_admin",
    name: "Support Services Administrator",
    hierarchyLevel: 60,
    permissions: ["support_services.manage"],
    dashboardRoute: "/app/support-services",
  },
  welfare_officer: {
    code: "welfare_officer",
    name: "Welfare Officer",
    hierarchyLevel: 60,
    permissions: ["students.read", "welfare.confidential.manage"],
    dashboardRoute: "/app/welfare",
  },
  student: {
    code: "student",
    name: "Student",
    hierarchyLevel: 10,
    permissions: [],
    dashboardRoute: "/app/student-portal",
  },
  guardian: {
    code: "guardian",
    name: "Parent / Guardian",
    hierarchyLevel: 10,
    permissions: [],
    dashboardRoute: "/app/guardian-portal",
  },
};

export function hasPermission(membership: TenantMembership | null, permission: PermissionCode): boolean {
  if (!membership || membership.status !== "active") return false;
  if (membership.permissions.includes(permission)) return true;

  if (
    membership.roleCode === "institution_administrator"
    && INSTITUTION_ROLE_TEMPLATES.institution_administrator.permissions.includes(permission)
  ) {
    return true;
  }

  if (membership.permissions.length > 0) return false;

  const roleCodes = new Set([membership.roleCode, ...(membership.roleCodes ?? [])]);
  return [...roleCodes].some((roleCode) =>
    INSTITUTION_ROLE_TEMPLATES[roleCode]?.permissions.includes(permission) ?? false
  );
}

export function assertPermission(
  membership: TenantMembership | null,
  permission: PermissionCode,
  actionDescription?: string
): void {
  if (!hasPermission(membership, permission)) {
    throw new Error(
      `Permission denied: missing '${permission}'${actionDescription ? ` required to ${actionDescription}` : ""}.`
    );
  }
}

export function canPreventRoleEscalation(
  actorMembership: TenantMembership,
  targetRoleHierarchy: number
): boolean {
  const actorRole = INSTITUTION_ROLE_TEMPLATES[actorMembership.roleCode];
  const actorLevel = actorRole?.hierarchyLevel ?? 50;
  return actorLevel >= targetRoleHierarchy;
}

export const MODULE_METADATA: Record<ModuleCode, { label: string; requiredPermissions: PermissionCode[] }> = {
  platform: { label: "Platform Super Admin", requiredPermissions: [] },
  institutions: { label: "Institution Setup", requiredPermissions: ["institution.settings.update", "institution.structure.manage"] },
  admissions: { label: "Admissions", requiredPermissions: ["admissions.read"] },
  students: { label: "Students", requiredPermissions: ["students.read"] },
  academics: { label: "Academics", requiredPermissions: ["academics.configure", "academics.programmes.manage", "academics.curriculum.manage"] },
  cbet: { label: "TVET & CBET", requiredPermissions: ["cbet.assess", "cbet.moderate"] },
  examinations: { label: "Examinations", requiredPermissions: ["exams.results.read", "exams.marks.enter", "exams.results.approve"] },
  finance: { label: "Finance & M-Pesa", requiredPermissions: ["finance.read"] },
  hr: { label: "HR & Payroll", requiredPermissions: ["hr.staff.read", "hr.payroll.manage"] },
  timetable: { label: "Timetable", requiredPermissions: ["timetable.manage"] },
  attendance: { label: "Attendance", requiredPermissions: ["attendance.mark"] },
  hostel: { label: "Accommodation", requiredPermissions: ["hostel.manage"] },
  library: { label: "Library", requiredPermissions: ["library.manage"] },
  attachment: { label: "Industrial Attachment", requiredPermissions: ["attachment.manage"] },
  inventory: { label: "Inventory", requiredPermissions: ["inventory.manage"] },
  procurement: { label: "Procurement", requiredPermissions: ["inventory.manage"] },
  kitchen: { label: "Kitchen & Catering", requiredPermissions: ["kitchen.view", "kitchen.manage"] },
  events: { label: "Events & Conference", requiredPermissions: ["events.view", "events.proposals.submit"] },
  utilities: { label: "Utilities", requiredPermissions: ["utilities.view", "utilities.manage", "utilities.readings.record"] },
  printing: { label: "Printing & Reprographics", requiredPermissions: ["printing.view", "printing.jobs.manage"] },
  sports: { label: "Sports & Recreation", requiredPermissions: ["sports.view", "sports.manage"] },
  farm: { label: "Institutional Farm", requiredPermissions: ["farm.view", "farm.manage"] },
  welfare: { label: "Welfare & Discipline", requiredPermissions: ["welfare.confidential.manage"] },
  communication: { label: "Communication", requiredPermissions: ["communication.manage"] },
  graduation: { label: "Graduation", requiredPermissions: ["graduation.manage"] },
  alumni: { label: "Alumni", requiredPermissions: ["graduation.manage"] },
  reports: { label: "Reports & Analytics", requiredPermissions: ["reports.read"] },
  "student-portal": { label: "Student Portal", requiredPermissions: [] },
  "trainer-portal": { label: "Trainer Portal", requiredPermissions: ["cbet.assess", "attendance.mark"] },
  "guardian-portal": { label: "Guardian Portal", requiredPermissions: [] },
};
