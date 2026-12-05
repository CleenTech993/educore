import type { ModuleCode, TenantMembership } from "../tenancy/types";

export type PermissionCode =
  | "*"
  | "institution.settings.update"
  | "institution.structure.manage"
  | "institution.workflows.manage"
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
  | "attachment.manage"
  | "inventory.manage"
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
  principal: {
    code: "principal",
    name: "Principal",
    hierarchyLevel: 100,
    permissions: ["*"],
    dashboardRoute: "/app/dashboard",
  },
  deputy_principal: {
    code: "deputy_principal",
    name: "Deputy Principal",
    hierarchyLevel: 90,
    permissions: ["*"],
    dashboardRoute: "/app/dashboard",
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
    permissions: ["students.read", "library.manage"],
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
  if (membership.permissions.includes("*")) return true;
  return membership.permissions.includes(permission);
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
  welfare: { label: "Welfare & Discipline", requiredPermissions: ["welfare.confidential.manage"] },
  communication: { label: "Communication", requiredPermissions: ["communication.manage"] },
  graduation: { label: "Graduation", requiredPermissions: ["graduation.manage"] },
  alumni: { label: "Alumni", requiredPermissions: ["graduation.manage"] },
  reports: { label: "Reports & Analytics", requiredPermissions: ["reports.read"] },
  "student-portal": { label: "Student Portal", requiredPermissions: [] },
  "trainer-portal": { label: "Trainer Portal", requiredPermissions: ["cbet.assess", "attendance.mark"] },
  "guardian-portal": { label: "Guardian Portal", requiredPermissions: [] },
};
