import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { InventoryProcurementPage } from "../../src/modules/inventory/pages/InventoryProcurementPage";
import {
  listInventoryItems,
  listPurchaseRequisitions,
  submitPurchaseRequisitionForApproval,
} from "../../src/modules/inventory/services/inventoryService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/inventory/services/inventoryService", () => ({
  listInventoryItems: vi.fn(),
  listPurchaseRequisitions: vi.fn(),
  submitPurchaseRequisitionForApproval: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "storekeeper",
  roleName: "Storekeeper",
  permissions: ["inventory.manage"],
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
  enabledModules: ["inventory"],
  subscriptionStatus: "active",
};

const pendingRequisition = {
  id: "requisition-1",
  tenant_id: "tenant-1",
  requisition_number: "REQ-001",
  estimated_total_kes: 12000,
  status: "pending" as const,
  created_at: "2026-12-03T08:00:00Z",
  workflow_request_status: null,
  current_step_name: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <InventoryProcurementPage />
    </QueryClientProvider>
  );
}

describe("procurement sequential approvals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "storekeeper@school.example",
        fullName: "Storekeeper",
        isPlatformSuperAdmin: false,
        memberships: [membership],
        activeTenantId: "tenant-1",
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
      can: (permission) => permission === "inventory.manage",
      moduleActive: (moduleCode) => moduleCode === "inventory",
      reloadSession: vi.fn(),
    });
    vi.mocked(listInventoryItems).mockResolvedValue([]);
    vi.mocked(listPurchaseRequisitions).mockResolvedValue([pendingRequisition]);
    vi.mocked(submitPurchaseRequisitionForApproval).mockResolvedValue("workflow-request-1");
  });

  it("submits a pending requisition to the configured approval workflow", async () => {
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      expect(submitPurchaseRequisitionForApproval).toHaveBeenCalledWith("tenant-1", "requisition-1");
    });
    expect(await screen.findByText("Purchase requisition submitted for approval.")).toBeInTheDocument();
  });

  it("shows the current workflow step and prevents direct approval", async () => {
    vi.mocked(listPurchaseRequisitions).mockResolvedValue([{
      ...pendingRequisition,
      workflow_request_status: "pending",
      current_step_name: "Finance review",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting Finance review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for approval" })).not.toBeInTheDocument();
  });

  it("shows configuration errors returned by the approval workflow", async () => {
    vi.mocked(submitPurchaseRequisitionForApproval).mockRejectedValue(
      new Error("Configure an active workflow with code purchase_requisition before submitting requisitions.")
    );
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    expect(
      await screen.findByText("Configure an active workflow with code purchase_requisition before submitting requisitions.")
    ).toBeInTheDocument();
  });
});
