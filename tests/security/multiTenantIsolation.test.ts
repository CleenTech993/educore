import { describe, expect, it } from "vitest";
import type { ModuleCode, TenantMembership, UserSessionContext } from "../../src/core/tenancy/types";
import {
  assertTenantAccess,
  isModuleEnabled,
  switchInstitutionSession,
  TenantSecurityError,
} from "../../src/core/tenancy/tenantService";
import {
  assertPermission,
  canPreventRoleEscalation,
  hasPermission,
  INSTITUTION_ROLE_TEMPLATES,
} from "../../src/core/permissions/permissions";

function makeMembership(
  tenantId: string,
  code: string,
  roleCode: string,
  enabledModules: ModuleCode[],
  overrides?: Partial<TenantMembership>
): TenantMembership {
  const role = INSTITUTION_ROLE_TEMPLATES[roleCode];
  return {
    id: `mem-${code}`,
    tenantId,
    userId: "user-1",
    roleCode,
    roleName: role?.name ?? roleCode,
    permissions: role?.permissions ?? [],
    status: "active",
    isDefault: true,
    enabledModules,
    subscriptionStatus: "active",
    institution: {
      id: tenantId,
      code,
      slug: code.toLowerCase(),
      name: `${code} Technical Institute`,
      shortName: code,
      educationModel: "tvet",
      status: "active",
      email: `info@${code.toLowerCase()}.ac.ke`,
      phone: "+254700000000",
      county: "Nairobi",
      admissionNumberTemplate: "{INST_CODE}/{PROG_CODE}/{YEAR}/{SEQ:4}",
      branding: { primaryColor: "#1E3A8A", secondaryColor: "#0F172A", accentColor: "#0284C7" },
    },
    ...overrides,
  };
}

const TENANT_A = "a0000000-0000-0000-0000-000000000001"; // NTTI
const TENANT_B = "b0000000-0000-0000-0000-000000000002"; // RVNP
const TENANT_C = "c0000000-0000-0000-0000-000000000003"; // CVTC

describe("Multi-Tenant Isolation & RBAC Security (3 Independent Tenants)", () => {
  it("prevents Tenant A user from accessing Tenant B or Tenant C records", () => {
    const memA = makeMembership(TENANT_A, "NTTI", "registrar", ["admissions", "students"]);
    const session: UserSessionContext = {
      userId: "user-1",
      email: "registrar@ntti.ac.ke",
      fullName: "Registrar A",
      isPlatformSuperAdmin: false,
      memberships: [memA],
      activeTenantId: TENANT_A,
      activeMembership: memA,
    };

    expect(() => assertTenantAccess(session, TENANT_A, "admissions")).not.toThrow();
    expect(() => assertTenantAccess(session, TENANT_B, "admissions")).toThrowError(TenantSecurityError);
    expect(() => assertTenantAccess(session, TENANT_C, "students")).toThrowError(/Access denied/);
  });

  it("blocks Tenant B user from accessing Tenant C even if both use TVET modules", () => {
    const memB = makeMembership(TENANT_B, "RVNP", "finance_officer", ["finance"]);
    const session: UserSessionContext = {
      userId: "user-2",
      email: "finance@rvnp.ac.ke",
      fullName: "Finance B",
      isPlatformSuperAdmin: false,
      memberships: [memB],
      activeTenantId: TENANT_B,
      activeMembership: memB,
    };

    expect(() => assertTenantAccess(session, TENANT_C, "finance")).toThrowError(TenantSecurityError);
  });

  it("blocks access to disabled modules and expired subscriptions without deleting data", () => {
    const memC = makeMembership(TENANT_C, "CVTC", "principal", ["admissions", "students"], {
      subscriptionStatus: "active",
    });
    expect(isModuleEnabled(memC, "admissions")).toBe(true);
    expect(isModuleEnabled(memC, "cbet")).toBe(false);

    const session: UserSessionContext = {
      userId: "user-3",
      email: "principal@cvtc.ac.ke",
      fullName: "Principal C",
      isPlatformSuperAdmin: false,
      memberships: [memC],
      activeTenantId: TENANT_C,
      activeMembership: memC,
    };
    expect(() => assertTenantAccess(session, TENANT_C, "cbet")).toThrowError(/Module 'cbet' is disabled/);

    const expiredMem = makeMembership(TENANT_C, "CVTC", "principal", ["admissions", "students"], {
      subscriptionStatus: "expired",
    });
    expect(isModuleEnabled(expiredMem, "admissions")).toBe(false);
  });

  it("enforces role permissions and blocks role privilege escalation", () => {
    const trainerMem = makeMembership(TENANT_A, "NTTI", "trainer", ["cbet", "attendance"]);
    expect(hasPermission(trainerMem, "cbet.assess")).toBe(true);
    expect(hasPermission(trainerMem, "finance.accounting.manage")).toBe(false);
    expect(hasPermission(trainerMem, "welfare.confidential.manage")).toBe(false);
    expect(() => assertPermission(trainerMem, "admissions.approve", "approve admissions")).toThrow();

    // Trainer (hierarchy 50) cannot assign Principal (hierarchy 100) or Registrar (hierarchy 80)
    expect(canPreventRoleEscalation(trainerMem, 100)).toBe(false);
    expect(canPreventRoleEscalation(trainerMem, 80)).toBe(false);
    expect(canPreventRoleEscalation(trainerMem, 50)).toBe(true);
  });

  it("supports secure institution switching for multi-tenant users and blocks suspended institutions", async () => {
    const memA = makeMembership(TENANT_A, "NTTI", "hod", ["cbet"]);
    const memB = makeMembership(TENANT_B, "RVNP", "trainer", ["cbet"]);
    const memSuspended = makeMembership(TENANT_C, "CVTC", "principal", ["cbet"], {
      institution: {
        ...makeMembership(TENANT_C, "CVTC", "principal", ["cbet"]).institution,
        status: "suspended",
      },
    });

    const session: UserSessionContext = {
      userId: "multi-user",
      email: "lecturer@kenyatvet.ac.ke",
      fullName: "Visiting Assessor",
      isPlatformSuperAdmin: false,
      memberships: [memA, memB, memSuspended],
      activeTenantId: TENANT_A,
      activeMembership: memA,
    };

    const switched = await switchInstitutionSession(session, TENANT_B);
    expect(switched.activeTenantId).toBe(TENANT_B);
    expect(switched.activeMembership?.roleCode).toBe("trainer");

    await expect(switchInstitutionSession(switched, TENANT_C)).rejects.toThrow(/suspended/);
  });
});
