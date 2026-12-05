import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { InstitutionAuditLogsPage } from "../../src/modules/institutions/pages/InstitutionAuditLogsPage";
import {
  downloadInstitutionAuditCsv,
  exportInstitutionAuditLogs,
  listInstitutionAuditLogs,
} from "../../src/modules/institutions/services/staffManagementService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/staffManagementService", () => ({
  downloadInstitutionAuditCsv: vi.fn(),
  exportInstitutionAuditLogs: vi.fn(),
  listInstitutionAuditLogs: vi.fn(),
}));

const auditMembership: TenantMembership = {
  id: "membership-id",
  tenantId: "tenant-id",
  userId: "admin-id",
  roleCode: "institution_administrator",
  roleName: "Institution Administrator",
  permissions: ["audit.read", "audit.export"],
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
    memberships: [auditMembership],
    activeTenantId: "tenant-id",
    activeMembership: auditMembership,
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

describe("institution audit log", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext((permission) => permission === "audit.read" || permission === "audit.export")
    );
    vi.mocked(listInstitutionAuditLogs).mockResolvedValue([
      {
        id: "audit-id",
        actor_user_id: "admin-id",
        actor_name: "Institution Admin",
        actor_email: "admin@school.example",
        actor_role: "institution_administrator",
        action: "rbac.staff_roles_assigned",
        module_code: "core",
        entity_type: "tenant_membership",
        entity_id: "membership-id",
        old_values: null,
        new_values: { role_codes: ["trainer"] },
        reason: "Role assignment",
        is_sensitive_access: true,
        created_at: "2026-12-05T09:00:00.000Z",
      },
    ]);
    vi.mocked(exportInstitutionAuditLogs).mockResolvedValue([]);
  });

  it("shows tenant audit records and exports through the separately authorized RPC", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <InstitutionAuditLogsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText("rbac.staff_roles_assigned")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Export authorized audit records" }));

    await waitFor(() => {
      expect(exportInstitutionAuditLogs).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId: "tenant-id" })
      );
    });
    await waitFor(() => expect(downloadInstitutionAuditCsv).toHaveBeenCalledTimes(1));
  });

  it("does not fetch audit events without audit.read permission", async () => {
    vi.mocked(useAuth).mockReturnValue(mockAuthContext(() => false));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <InstitutionAuditLogsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByText("Access Restricted")).toBeInTheDocument();
    expect(listInstitutionAuditLogs).not.toHaveBeenCalled();
  });
});
