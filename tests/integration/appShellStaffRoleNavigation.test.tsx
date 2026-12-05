import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useAuth } from "../../src/core/auth/AuthContext";
import { hasPermission } from "../../src/core/permissions/permissions";
import type { ModuleCode, TenantMembership } from "../../src/core/tenancy/types";
import { AppShell } from "../../src/shared/layouts/AppShell";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

function renderForRole(
  roleCode: string,
  roleName: string,
  enabledModules: ModuleCode[]
) {
  const membership: TenantMembership = {
    id: "membership-1",
    tenantId: "tenant-1",
    userId: "staff-user",
    roleCode,
    roleName,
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
    enabledModules,
    subscriptionStatus: "active",
  };

  vi.mocked(useAuth).mockReturnValue({
    session: {
      userId: membership.userId,
      email: "staff@school.example",
      fullName: roleName,
      isPlatformSuperAdmin: false,
      memberships: [membership],
      activeTenantId: membership.tenantId,
      activeMembership: membership,
    },
    isLoading: false,
    error: null,
    isConfigured: true,
    signIn: vi.fn(),
    signInStudent: vi.fn(),
    signUpStudent: vi.fn(),
    signUp: vi.fn(),
    signOut: vi.fn(),
    switchInstitution: vi.fn(),
    can: (permission) => hasPermission(membership, permission),
    moduleActive: (moduleCode) => enabledModules.includes(moduleCode),
    reloadSession: vi.fn(),
  });

  return render(
    <MemoryRouter initialEntries={["/app/dashboard"]}>
      <Routes>
        <Route path="/app" element={<AppShell />}>
          <Route path="dashboard" element={<div>Dashboard route</div>} />
        </Route>
      </Routes>
    </MemoryRouter>
  );
}

describe("staff role sidebar navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows registrar workspaces when the database permission list is empty", () => {
    renderForRole("registrar", "Registrar", [
      "institutions",
      "admissions",
      "students",
      "graduation",
      "reports",
    ]);

    const navigation = within(screen.getByRole("navigation", { name: "Primary navigation" }));
    expect(navigation.getByRole("link", { name: "Admissions" })).toBeInTheDocument();
    expect(navigation.getByRole("link", { name: "Students" })).toBeInTheDocument();
    expect(navigation.getByRole("link", { name: "Graduation & Alumni" })).toBeInTheDocument();
  });

  it("shows academic registrar workspaces without exposing unrelated modules", () => {
    renderForRole("academic_registrar", "Academic Registrar", [
      "institutions",
      "academics",
      "cbet",
      "examinations",
      "timetable",
      "graduation",
      "reports",
    ]);

    const navigation = within(screen.getByRole("navigation", { name: "Primary navigation" }));
    expect(navigation.getByRole("link", { name: "Academics & Curriculum" })).toBeInTheDocument();
    expect(navigation.getByRole("link", { name: "Examinations" })).toBeInTheDocument();
    expect(navigation.getByRole("link", { name: "Timetable" })).toBeInTheDocument();
    expect(navigation.queryByRole("link", { name: "Finance & M-Pesa" })).not.toBeInTheDocument();
  });
});
