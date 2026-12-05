import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership, UserSessionContext } from "../../src/core/tenancy/types";
import { AppShell } from "../../src/shared/layouts/AppShell";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "staff",
  roleName: "Staff",
  permissions: [],
  status: "active",
  isDefault: true,
  institution: {
    id: "tenant-1",
    code: "TEST",
    slug: "test",
    name: "Test Institution",
    shortName: "Test Institution",
    educationModel: "tvet",
    status: "active",
    email: "office@school.example",
    phone: "000",
    county: "Nairobi",
    admissionNumberTemplate: "{INST_CODE}/{SEQ}",
    branding: { primaryColor: "#000000", secondaryColor: "#111111", accentColor: "#222222" },
  },
  enabledModules: ["institutions", "students", "admissions", "finance", "student-portal", "trainer-portal"],
  subscriptionStatus: "active",
};

function renderShell(
  permissions: string[],
  roleCode = "staff"
) {
  const activeMembership = { ...membership, roleCode, permissions };
  const session: UserSessionContext = {
    userId: "user-1",
    email: "staff@school.example",
    fullName: "Test Staff",
    isPlatformSuperAdmin: false,
    memberships: [activeMembership],
    activeTenantId: "tenant-1",
    activeMembership,
  };
  vi.mocked(useAuth).mockReturnValue({
    session,
    isLoading: false,
    error: null,
    isConfigured: true,
    signIn: vi.fn(),
    signInStudent: vi.fn(),
    signUpStudent: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    switchInstitution: vi.fn(),
    can: (permission) => permissions.includes(permission),
    moduleActive: () => true,
    reloadSession: vi.fn(),
  });

  return render(
    <MemoryRouter initialEntries={["/app/dashboard"]}>
      <Routes>
        <Route path="/app" element={<AppShell />}>
          <Route path="dashboard" element={<div>Dashboard content</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe("AppShell navigation permissions", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows only explicitly permitted tabs and does not treat structure management as a global bypass", () => {
    renderShell(["institution.structure.manage", "students.read"]);

    expect(screen.getByRole("link", { name: "Dashboard" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Students" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Facilities & Maintenance" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Admissions" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Finance & M-Pesa" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Staff & Roles" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Student Portal" })).toBeNull();
  });

  it("keeps self-service tabs available to their matching roles without staff permissions", () => {
    renderShell([], "student");

    expect(screen.getByRole("link", { name: "Student Portal" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Trainer Portal" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Admissions" })).toBeNull();
  });

  it("shows institution administration links only when the corresponding permissions are granted", () => {
    renderShell(
      ["rbac.members.read", "rbac.members.manage", "rbac.roles.manage", "audit.read"],
      "institution_administrator"
    );

    expect(screen.getByRole("link", { name: "Administration" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Staff & Roles" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Audit Log" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Finance & M-Pesa" })).toBeNull();
  });
});
