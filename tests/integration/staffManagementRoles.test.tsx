import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { StaffManagementPage } from "../../src/modules/institutions/pages/StaffManagementPage";
import {
  assignExistingStaffRoles,
  changeStaffAccountStatus,
  inviteStaffAccount,
  listAssignableTenantRoles,
  listManageableTenantRoles,
  listRolePermissionCatalog,
  listTenantStaff,
  listUnlinkedStaffProfiles,
  saveCustomTenantRole,
} from "../../src/modules/institutions/services/staffManagementService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/staffManagementService", () => ({
  assignExistingStaffRoles: vi.fn(),
  changeStaffAccountStatus: vi.fn(),
  inviteStaffAccount: vi.fn(),
  listAssignableTenantRoles: vi.fn(),
  listManageableTenantRoles: vi.fn(),
  listRolePermissionCatalog: vi.fn(),
  listTenantStaff: vi.fn(),
  listUnlinkedStaffProfiles: vi.fn(),
  saveCustomTenantRole: vi.fn(),
}));

const roleManagerMembership: TenantMembership = {
  id: "membership-id",
  tenantId: "tenant-id",
  userId: "principal-id",
  roleCode: "principal",
  roleName: "Principal",
  permissions: ["rbac.roles.manage", "finance.read"],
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
    vi.mocked(listUnlinkedStaffProfiles).mockResolvedValue([]);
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

  it("does not let a role manager grant permissions they do not hold", async () => {
    const auth = mockAuthContext((permission) => permission === "rbac.roles.manage");
    auth.session.activeMembership = {
      ...roleManagerMembership,
      permissions: ["rbac.roles.manage"],
    };
    vi.mocked(useAuth).mockReturnValue(auth);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StaffManagementPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const financePermission = await screen.findByRole("checkbox");
    expect(financePermission).toBeDisabled();
    expect(saveCustomTenantRole).not.toHaveBeenCalled();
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

    fireEvent.change(await screen.findByLabelText("Staff email"), {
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
    fireEvent.click(screen.getByRole("button", { name: "Assign Existing Account" }));

    await waitFor(() => {
      expect(assignExistingStaffRoles).toHaveBeenCalledWith({
        tenantId: "tenant-id",
        email: "staff@school.example",
        primaryRoleId: "role-finance",
        additionalRoleIds: ["role-library"],
      });
    });
  });

  it("invites a new staff account and links an existing HR record", async () => {
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext((permission) => permission === "rbac.members.manage")
    );
    vi.mocked(listAssignableTenantRoles).mockResolvedValue([
      { id: "role-trainer", code: "trainer", name: "Trainer", hierarchy_level: 20 },
    ]);
    vi.mocked(listUnlinkedStaffProfiles).mockResolvedValue([
      {
        id: "staff-profile-id",
        staff_number: "STAFF-001",
        full_name: "New Trainer",
        email: "trainer@school.example",
        job_title: "Trainer",
      },
    ]);
    vi.mocked(inviteStaffAccount).mockResolvedValue(undefined);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StaffManagementPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(await screen.findByLabelText("Staff email"), {
      target: { value: "trainer@school.example" },
    });
    fireEvent.change(screen.getByLabelText("Full name (required for invitations)"), {
      target: { value: "New Trainer" },
    });
    fireEvent.change(screen.getByLabelText("Link existing HR staff record (optional)"), {
      target: { value: "staff-profile-id" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Invite New Staff" }));

    await waitFor(() => {
      expect(inviteStaffAccount).toHaveBeenCalledWith({
        tenantId: "tenant-id",
        email: "trainer@school.example",
        fullName: "New Trainer",
        primaryRoleId: "role-trainer",
        additionalRoleIds: [],
        staffProfileId: "staff-profile-id",
      });
    });
  });

  it("keeps staff assignment and account management in separate views", async () => {
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext((permission) => permission === "rbac.members.manage" || permission === "rbac.roles.manage")
    );
    vi.mocked(listAssignableTenantRoles).mockResolvedValue([]);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StaffManagementPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByLabelText("Staff email")).toBeInTheDocument();
    expect(screen.queryByLabelText("Reason for access changes")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Staff directory/ }));

    expect(await screen.findByLabelText("Reason for access changes")).toBeInTheDocument();
    expect(screen.queryByLabelText("Staff email")).not.toBeInTheDocument();
  });

  it("suspends staff access with a required reason", async () => {
    vi.mocked(useAuth).mockReturnValue(
      mockAuthContext((permission) => permission === "rbac.members.manage")
    );
    vi.mocked(listTenantStaff).mockResolvedValue([
      {
        membership_id: "staff-membership-id",
        user_id: "staff-user-id",
        email: "staff@school.example",
        full_name: "School Staff",
        role_id: "role-trainer",
        role_code: "trainer",
        role_name: "Trainer",
        role_names: ["Trainer"],
        status: "active",
      },
    ]);
    vi.mocked(changeStaffAccountStatus).mockResolvedValue(undefined);

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <StaffManagementPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /Staff directory/ }));
    const suspendButton = await screen.findByRole("button", { name: "Suspend" });
    expect(suspendButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Reason for access changes"), {
      target: { value: "Employment temporarily suspended" },
    });
    fireEvent.click(suspendButton);

    await waitFor(() => {
      expect(changeStaffAccountStatus).toHaveBeenCalledWith({
        tenantId: "tenant-id",
        membershipId: "staff-membership-id",
        status: "suspended",
        reason: "Employment temporarily suspended",
      });
    });
  });
});
