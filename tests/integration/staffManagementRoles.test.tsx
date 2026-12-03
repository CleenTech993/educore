import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { StaffManagementPage } from "../../src/modules/institutions/pages/StaffManagementPage";
import {
  assignExistingStaffRoles,
  listAssignableTenantRoles,
  listManageableTenantRoles,
  listRolePermissionCatalog,
  listTenantStaff,
  saveCustomTenantRole,
} from "../../src/modules/institutions/services/staffManagementService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/staffManagementService", () => ({
  assignExistingStaffRoles: vi.fn(),
  listAssignableTenantRoles: vi.fn(),
  listManageableTenantRoles: vi.fn(),
  listRolePermissionCatalog: vi.fn(),
  listTenantStaff: vi.fn(),
  saveCustomTenantRole: vi.fn(),
}));

const roleManagerMembership: TenantMembership = {
  id: "membership-id",
  tenantId: "tenant-id",
  userId: "principal-id",
  roleCode: "principal",
  roleName: "Principal",
  permissions: [],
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
    userId: "principal-id",
    email: "principal@school.example",
    fullName: "Principal",
    isPlatformSuperAdmin: false,
    memberships: [roleManagerMembership],
    activeTenantId: "tenant-id",
    activeMembership: roleManagerMembership,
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

describe("custom institutional role management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext((permission) => permission === "rbac.roles.manage")
    );
    vi.mocked(listManageableTenantRoles).mockResolvedValue([]);
    vi.mocked(listRolePermissionCatalog).mockResolvedValue([
      {
        code: "finance.read",
        module_code: "finance",
        action: "read",
        description: "View finance records",
        is_sensitive: false,
      },
    ]);
    vi.mocked(listTenantStaff).mockResolvedValue([]);
  });

  it("lets a role manager create a custom role with explicit permissions", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StaffManagementPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(await screen.findByLabelText("Role name"), {
      target: { value: "Student Finance Officer" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Create Custom Role" }));

    await waitFor(() => {
      expect(saveCustomTenantRole).toHaveBeenCalledWith({
        tenantId: "tenant-id",
        roleId: null,
        name: "Student Finance Officer",
        description: "",
        hierarchyLevel: 50,
        permissionCodes: ["finance.read"],
      });
    });
    expect(screen.queryByRole("button", { name: "Assign Role" })).not.toBeInTheDocument();
    expect(assignExistingStaffRoles).not.toHaveBeenCalled();
    expect(listAssignableTenantRoles).not.toHaveBeenCalled();
    expect(listTenantStaff).not.toHaveBeenCalled();
  });

  it("assigns primary and additional roles to a staff account", async () => {
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext((permission) => permission === "rbac.members.manage" || permission === "rbac.roles.manage")
    );
    vi.mocked(listAssignableTenantRoles).mockResolvedValue([
      { id: "role-finance", code: "finance_officer", name: "Finance Officer", hierarchy_level: 30 },
      { id: "role-library", code: "librarian", name: "Librarian", hierarchy_level: 20 },
    ]);
    vi.mocked(assignExistingStaffRoles).mockResolvedValue(undefined);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StaffManagementPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(await screen.findByLabelText("Staff account email"), {
      target: { value: "staff@school.example" },
    });
    fireEvent.change(screen.getByLabelText("Primary institution role"), {
      target: { value: "role-finance" },
    });
    const additionalRoles = screen.getByLabelText("Additional roles (optional)") as HTMLSelectElement;
    for (const option of additionalRoles.options) {
      option.selected = option.value === "role-library";
    }
    fireEvent.change(additionalRoles);
    fireEvent.click(screen.getByRole("button", { name: "Assign Roles" }));

    await waitFor(() => {
      expect(assignExistingStaffRoles).toHaveBeenCalledWith({
        tenantId: "tenant-id",
        email: "staff@school.example",
        primaryRoleId: "role-finance",
        additionalRoleIds: ["role-library"],
      });
    });
  });
});
