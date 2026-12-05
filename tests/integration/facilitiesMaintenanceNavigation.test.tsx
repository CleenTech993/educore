import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { FacilitiesMaintenancePage } from "../../src/modules/institutions/pages/FacilitiesMaintenancePage";
import {
  getFacilitiesMaintenanceDashboard,
  type FacilitiesMaintenanceDashboard,
} from "../../src/modules/institutions/services/facilitiesMaintenanceService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/facilitiesMaintenanceService", () => ({
  createFacilityServiceRequest: vi.fn(),
  createFacilityWorkOrder: vi.fn(),
  getFacilitiesMaintenanceDashboard: vi.fn(),
  recordFacilityInspection: vi.fn(),
  submitFacilityMaterialIssue: vi.fn(),
  updateFacilityWorkOrder: vi.fn(),
}));

const dashboard: FacilitiesMaintenanceDashboard = {
  facilities: [],
  staff: [],
  inventory_items: [],
  requests: [],
  inspections: [],
  work_orders: [],
  work_order_history: [],
  materials: [],
};

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "manager-1",
  roleCode: "structure_manager",
  roleName: "Institution Structure Manager",
  permissions: ["institution.structure.manage"],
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
  enabledModules: ["institutions"],
  subscriptionStatus: "active",
};

describe("facilities maintenance navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: membership.userId,
        email: "manager@school.example",
        fullName: "Facilities Manager",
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
      can: () => true,
      moduleActive: () => true,
      reloadSession: vi.fn(),
    });
    vi.mocked(getFacilitiesMaintenanceDashboard).mockResolvedValue(dashboard);
  });

  it("shows one workspace at a time and retains request drafts between tabs", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <FacilitiesMaintenancePage />
      </QueryClientProvider>
    );

    fireEvent.change(await screen.findByLabelText("Request details"), {
      target: { value: "Repair the workshop door" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Inspections" }));

    expect(await screen.findByRole("heading", { name: "Inspection records" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Service requests" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Service requests" }));
    expect(await screen.findByLabelText("Request details")).toHaveValue("Repair the workshop door");
  });
});
