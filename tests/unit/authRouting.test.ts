import { describe, expect, it } from "vitest";
import type { UserSessionContext } from "../../src/core/tenancy/types";
import { getAuthenticatedHomePath } from "../../src/core/auth/authRouting";

function session(roleCode: string, permissions: string[]): UserSessionContext {
  const activeMembership = {
    id: "membership-1",
    tenantId: "tenant-1",
    userId: "user-1",
    roleCode,
    roleName: roleCode,
    permissions,
    status: "active" as const,
    isDefault: true,
    institution: {
      id: "tenant-1",
      code: "TEST",
      slug: "test",
      name: "Test Institution",
      shortName: "Test",
      educationModel: "tvet" as const,
      status: "active" as const,
      email: "office@example.test",
      phone: "0700000000",
      county: "Nairobi",
      admissionNumberTemplate: "{INST_CODE}/{SEQ}",
      branding: {
        primaryColor: "#1E3A8A",
        secondaryColor: "#0F172A",
        accentColor: "#0284C7",
      },
    },
    enabledModules: ["institutions" as const],
    subscriptionStatus: "active" as const,
  };
  return {
    userId: "user-1",
    email: "admin@example.test",
    fullName: "Test Administrator",
    isPlatformSuperAdmin: false,
    memberships: [activeMembership],
    activeTenantId: "tenant-1",
    activeMembership,
  };
}

describe("authenticated home routing", () => {
  it("opens the administration overview for an administrator with its read permission", () => {
    expect(getAuthenticatedHomePath(session("institution_administrator", ["rbac.members.read"])))
      .toBe("/app/admin");
  });

  it("does not bypass missing administration permission when choosing the home page", () => {
    expect(getAuthenticatedHomePath(session("institution_administrator", [])))
      .toBe("/app/dashboard");
  });
});
