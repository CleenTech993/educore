import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { InstitutionAdminDashboardPage } from "../../src/modules/institutions/pages/InstitutionAdminDashboardPage";
import { fetchInstitutionAdminOverview } from "../../src/modules/institutions/services/staffManagementService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/staffManagementService", () => ({
  fetchInstitutionAdminOverview: vi.fn(),
}));

const adminMembership: TenantMembership = {
  id: "membership-id",
  tenantId: "tenant-id",
  userId: "admin-id",
  roleCode: "institution_administrator",
  roleName: "Institution Administrator",
  permissions: ["rbac.members.read"],
  status: "active",
  isDefault: true,
  institution: {
    id: "tenant-id",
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
    branding: {
      primaryColor: "#000000",
      secondaryColor: "#111111",
      accentColor: "#222222",
    },
  },
  enabledModules: ["institutions"],
  subscriptionStatus: "active",
};

const mockAuthContext = (can: (permission: string) => boolean) => ({
  session: {
    userId: "admin-id",
    email: "admin@school.example",
    fullName: "Institution Admin",
    isPlatformSuperAdmin: false,
    memberships: [adminMembership],
    activeTenantId: "tenant-id",
    activeMembership: adminMembership,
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
  can,
  moduleActive: () => true,
  reloadSession: vi.fn(),
});

describe("institution administration dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext((permission) => permission === "rbac.members.read")
    );
    vi.mocked(fetchInstitutionAdminOverview).mockResolvedValue({
      institution: {
        id: "tenant-id",
        name: "Test Institution",
        code: "TEST",
        logo_url: null,
        education_model: "tvet",
      },
      academic_year: { name: "2026", code: "2026" },
      academic_term: null,
      counts: {
        registered_users: 14,
        active_staff_accounts: 4,
        active_student_accounts: 9,
        suspended_accounts: 1,
        pending_staff_invitations: 2,
        users_awaiting_role_assignment: null,
        departments: 3,
        active_programmes: 5,
        active_campuses: 1,
      },
      enabled_modules: ["institutions", "academics"],
      recent_administrative_activity: [],
      service_health: {
        database: "connected",
        authentication: "authenticated",
        file_storage: "not_exposed",
        notifications: "not_exposed",
        integrations: "not_monitored",
        background_jobs: "not_monitored",
        last_successful_backup: null,
        storage_usage: null,
      },
    });
  });

  it("shows measured account metrics and labels unavailable provider data", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <InstitutionAdminDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("Test Institution administration")).toBeInTheDocument();
    expect(screen.getAllByText("Not exposed by hosting provider")).toHaveLength(4);
    expect(screen.getAllByText("Monitoring not configured")).toHaveLength(2);
    expect(screen.getByText("Not tracked")).toBeInTheDocument();
  });
});
