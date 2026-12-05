export type InstitutionStatus =
  | "pending_approval"
  | "onboarding"
  | "active"
  | "suspended"
  | "deactivated";

export type EducationModelType = "tvet" | "university" | "secondary" | "primary" | "mixed";

export type SubscriptionStatus =
  | "trial"
  | "active"
  | "grace_period"
  | "expired"
  | "suspended"
  | "cancelled";

export type ModuleCode =
  | "platform"
  | "institutions"
  | "admissions"
  | "students"
  | "academics"
  | "cbet"
  | "examinations"
  | "finance"
  | "hr"
  | "timetable"
  | "attendance"
  | "hostel"
  | "library"
  | "attachment"
  | "inventory"
  | "procurement"
  | "kitchen"
  | "events"
  | "utilities"
  | "printing"
  | "sports"
  | "farm"
  | "welfare"
  | "communication"
  | "graduation"
  | "alumni"
  | "reports"
  | "student-portal"
  | "trainer-portal"
  | "guardian-portal";

export interface InstitutionBranding {
  logoUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
}

export interface Institution {
  id: string;
  code: string;
  slug: string;
  name: string;
  shortName: string;
  educationModel: EducationModelType;
  status: InstitutionStatus;
  email: string;
  phone: string;
  county: string;
  physicalAddress?: string;
  postalAddress?: string;
  subdomain?: string;
  customDomain?: string;
  tvetCdaccCode?: string;
  knecCentreCode?: string;
  admissionNumberTemplate: string;
  branding: InstitutionBranding;
}

export interface TenantMembership {
  id: string;
  tenantId: string;
  userId: string;
  roleCode: string;
  roleName: string;
  roleCodes?: string[];
  roleNames?: string[];
  permissions: string[];
  status: "invited" | "active" | "suspended" | "revoked";
  isDefault: boolean;
  scopedCampusId?: string;
  scopedDepartmentId?: string;
  institution: Institution;
  enabledModules: ModuleCode[];
  subscriptionStatus: SubscriptionStatus;
}

export interface UserSessionContext {
  userId: string;
  email: string;
  fullName: string;
  isPlatformSuperAdmin: boolean;
  pendingInstitutionAdminApproval?: boolean;
  memberships: TenantMembership[];
  activeTenantId: string | null;
  activeMembership: TenantMembership | null;
}
