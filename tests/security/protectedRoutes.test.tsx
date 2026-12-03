import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import type { TenantMembership, UserSessionContext } from "../../src/core/tenancy/types";
import { useAuth } from "../../src/core/auth/AuthContext";
import { ProtectedRoute } from "../../src/core/auth/ProtectedRoute";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

function createSession(roleCode: string, isPlatformSuperAdmin = false): UserSessionContext {
  const membership: TenantMembership = {
    id: "membership-id",
    tenantId: "tenant-id",
    userId: "user-id",
    roleCode,
    roleName: roleCode,
    permissions: [],
    status: "active",
    isDefault: true,
    institution: {
      id: "tenant-id",
      code: "TEST",
      slug: "test",
      name: "Test Institution",
      shortName: "Test",
      educationModel: "tvet",
      status: "active",
      email: "test@example.com",
      phone: "000",
      county: "Nairobi",
      admissionNumberTemplate: "{INST_CODE}/{SEQ}",
      branding: {
        primaryColor: "#000000",
        secondaryColor: "#111111",
        accentColor: "#222222",
      },
    },
    enabledModules: [],
    subscriptionStatus: "active",
  };

  return {
    userId: "user-id",
    email: "user@example.com",
    fullName: "Test User",
    isPlatformSuperAdmin,
    memberships: [membership],
    activeTenantId: membership.tenantId,
    activeMembership: membership,
  };
}

function createPendingSession(): UserSessionContext {
  return {
    userId: "pending-user-id",
    email: "applicant@example.com",
    fullName: "Applicant",
    isPlatformSuperAdmin: false,
    pendingInstitutionAdminApproval: true,
    memberships: [],
    activeTenantId: null,
    activeMembership: null,
  };
}

function createPlatformSessionWithoutMembership(): UserSessionContext {
  return {
    userId: "platform-admin-id",
    email: "platform@example.com",
    fullName: "Platform Admin",
    isPlatformSuperAdmin: true,
    memberships: [],
    activeTenantId: null,
    activeMembership: null,
  };
}

function CurrentPath() {
  const location = useLocation();
  return <div>Current path: {location.pathname}</div>;
}

function renderProtectedPath(path: string, session: UserSessionContext | null) {
  vi.mocked(useAuth).mockReturnValue({
    session,
    isLoading: false,
    error: null,
    isConfigured: true,
    signIn: vi.fn(),
    signInStudent: vi.fn().mockResolvedValue(null),
    signUpStudent: vi.fn().mockResolvedValue({ needsEmailConfirmation: true }),
    signUp: vi.fn(),
    signOut: vi.fn(),
    switchInstitution: vi.fn(),
    can: () => false,
    moduleActive: () => false,
    reloadSession: vi.fn(),
  });

  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/super-admin"
          element={
            <ProtectedRoute redirectPath="/super-admin">
              <div>Super Admin Console</div>
            </ProtectedRoute>
          }
        />
        <Route
          path="/platform"
          element={
            <ProtectedRoute redirectPath="/platform">
              <div>Platform Console</div>
            </ProtectedRoute>
          }
        />
        <Route path="/app/dashboard" element={<ProtectedRoute><div>Institution App</div></ProtectedRoute>} />
        <Route path="/admin-login" element={<div>Approval status</div>} />
        <Route path="*" element={<CurrentPath />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("platform route authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects an authenticated student away from the Super Admin console", () => {
    renderProtectedPath("/super-admin", createSession("student"));
    expect(screen.queryByText("Super Admin Console")).not.toBeInTheDocument();
    expect(screen.getByText("Current path: /app/student-portal")).toBeInTheDocument();
  });

  it("redirects an authenticated student away from the legacy platform route", () => {
    renderProtectedPath("/platform", createSession("student"));
    expect(screen.queryByText("Platform Console")).not.toBeInTheDocument();
    expect(screen.getByText("Current path: /app/student-portal")).toBeInTheDocument();
  });

  it("allows only a verified platform super admin", () => {
    renderProtectedPath("/super-admin", createSession("student", true));
    expect(screen.getByText("Super Admin Console")).toBeInTheDocument();
  });

  it("sends unauthenticated users to the Super Admin login", () => {
    renderProtectedPath("/super-admin", null);
    expect(screen.getByText("Current path: /super-admin/login")).toBeInTheDocument();
  });

  it("keeps a pending first administrator out of protected app routes", () => {
    renderProtectedPath("/app/dashboard", createPendingSession());
    expect(screen.getByText("Approval status")).toBeInTheDocument();
  });

  it("routes platform admins without an institution membership to the platform console", () => {
    renderProtectedPath("/app/dashboard", createPlatformSessionWithoutMembership());
    expect(screen.getByText("Super Admin Console")).toBeInTheDocument();
  });
});
