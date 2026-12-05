import { describe, expect, it } from "vitest";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { hasPermission, INSTITUTION_ROLE_TEMPLATES } from "../../src/core/permissions/permissions";

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "principal",
  roleName: "Principal",
  permissions: ["*"],
  status: "active",
  isDefault: true,
  institution: {
    id: "tenant-1",
    code: "TEST",
    slug: "test",
    name: "Test Institution",
    shortName: "Test",
    educationModel: "tvet",
    status: "active",
    email: "office@example.test",
    phone: "0700000000",
    county: "Nairobi",
    admissionNumberTemplate: "{INST_CODE}/{SEQ:4}",
    branding: {
      primaryColor: "#1E3A8A",
      secondaryColor: "#0F172A",
      accentColor: "#0284C7",
    },
  },
  enabledModules: [],
  subscriptionStatus: "active",
};

describe("role permission checks", () => {
  it("does not treat a legacy wildcard as permission to access every module", () => {
    expect(hasPermission(membership, "students.manage")).toBe(false);
    expect(hasPermission(membership, "leadership.dashboard.view")).toBe(false);
  });

  it("grants only permissions explicitly assigned to the membership", () => {
    expect(hasPermission({
      ...membership,
      permissions: ["leadership.dashboard.view"],
    }, "leadership.dashboard.view")).toBe(true);
    expect(hasPermission({
      ...membership,
      permissions: ["leadership.dashboard.view"],
    }, "welfare.confidential.manage")).toBe(false);
  });

  it("uses the fixed least-privilege template for an institution administrator if permission rows fail to load", () => {
    const institutionAdmin = {
      ...membership,
      roleCode: "institution_administrator",
      permissions: [],
    };

    expect(hasPermission(institutionAdmin, "rbac.members.read")).toBe(true);
    expect(hasPermission(institutionAdmin, "institution.structure.manage")).toBe(true);
    expect(hasPermission(institutionAdmin, "finance.read")).toBe(false);
  });

  it("uses built-in staff role templates when no permission rows were hydrated", () => {
    const registrar = {
      ...membership,
      roleCode: "registrar",
      permissions: [],
    };
    const academicRegistrar = {
      ...membership,
      roleCode: "staff",
      roleCodes: ["staff", "academic_registrar"],
      permissions: [],
    };

    expect(hasPermission(registrar, "admissions.read")).toBe(true);
    expect(hasPermission(academicRegistrar, "academics.configure")).toBe(true);
    expect(hasPermission(academicRegistrar, "exams.results.read")).toBe(true);
    expect(hasPermission(academicRegistrar, "finance.read")).toBe(false);
  });

  it("does not replace a non-empty explicit permission set with the role template", () => {
    expect(hasPermission({
      ...membership,
      roleCode: "registrar",
      permissions: ["reports.read"],
    }, "admissions.read")).toBe(false);
  });

  it("keeps institutional leadership roles explicitly scoped", () => {
    const principalPermissions = INSTITUTION_ROLE_TEMPLATES.principal.permissions;
    const academicDeputyPermissions = INSTITUTION_ROLE_TEMPLATES.deputy_principal_academics.permissions;

    expect(principalPermissions).toContain("leadership.executive.view");
    expect(principalPermissions).not.toContain("*");
    expect(academicDeputyPermissions).toContain("leadership.academics.view");
    expect(academicDeputyPermissions).not.toContain("leadership.decisions.manage");
  });

  it("gives departmental secretaries department-scoped meeting access", () => {
    const secretaryPermissions = INSTITUTION_ROLE_TEMPLATES.departmental_secretary.permissions;

    expect(secretaryPermissions).toContain("departments.meetings.secretariat");
    expect(secretaryPermissions).not.toContain("departments.manage_meetings");
    expect(secretaryPermissions).not.toContain("leadership.meetings.secretariat");
  });
});
