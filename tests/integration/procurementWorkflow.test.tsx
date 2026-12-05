import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { InventoryProcurementPage } from "../../src/modules/inventory/pages/InventoryProcurementPage";
import {
  createInventoryStore,
  listInventoryItems,
  listInventoryStoreBalances,
  listInventoryStoreBatches,
  listInventoryStoreMovements,
  listInventoryStores,
  listPurchaseRequisitions,
  submitInventoryStoreMovement,
  submitPurchaseRequisitionForApproval,
  updateInventoryItemTracking,
  updateInventoryStoreReorderLevel,
} from "../../src/modules/inventory/services/inventoryService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/inventory/services/inventoryService", () => ({
  listInventoryItems: vi.fn(),
  listInventoryStores: vi.fn(),
  listInventoryStoreBalances: vi.fn(),
  listInventoryStoreBatches: vi.fn(),
  listInventoryStoreMovements: vi.fn(),
  createInventoryStore: vi.fn(),
  submitInventoryStoreMovement: vi.fn(),
  updateInventoryItemTracking: vi.fn(),
  updateInventoryStoreReorderLevel: vi.fn(),
  submitInventoryStockMovement: vi.fn(),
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

const defaultStore = {
  id: "store-1",
  store_code: "MAIN",
  name: "Main Central Store",
  store_type: "main" as const,
  location: "Block A",
  is_primary: true,
  is_active: true,
};

const stockItem = {
  id: "item-1",
  tenant_id: "tenant-1",
  item_code: "LAB-001",
  name: "Safety gloves",
  category: "Lab supplies",
  unit_of_measure: "pairs",
  quantity_on_hand: 20,
  reorder_level: 5,
  is_fixed_asset: false,
};

const storeBalanceItem = {
  inventory_item_id: "item-1",
  item_code: "LAB-001",
  item_name: "Safety gloves",
  unit_of_measure: "pairs",
  quantity_on_hand: 20,
  reorder_level: 5,
  requires_batch: false,
  requires_expiry_date: false,
};

const pendingStockMovement = {
  id: "movement-1",
  inventory_item_id: "item-1",
  item_code: "LAB-001",
  item_name: "Safety gloves",
  store_name: "Main Central Store",
  batch_number: null,
  movement_type: "issue" as const,
  quantity_delta: -2,
  quantity_before: null,
  quantity_after: null,
  status: "pending" as const,
  reason: "Issue for practical class",
  reference_number: "STORE-100",
  created_at: "2026-12-03T08:00:00Z",
  workflow_request_status: "pending" as const,
  current_step_name: "Stores supervisor",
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
    vi.mocked(listInventoryStores).mockResolvedValue([defaultStore]);
    vi.mocked(listInventoryStoreBalances).mockResolvedValue([]);
    vi.mocked(listInventoryStoreBatches).mockResolvedValue([]);
    vi.mocked(listInventoryStoreMovements).mockResolvedValue([]);
    vi.mocked(listPurchaseRequisitions).mockResolvedValue([pendingRequisition]);
    vi.mocked(createInventoryStore).mockResolvedValue("store-2");
    vi.mocked(submitInventoryStoreMovement).mockResolvedValue("movement-1");
    vi.mocked(updateInventoryItemTracking).mockResolvedValue(null);
    vi.mocked(updateInventoryStoreReorderLevel).mockResolvedValue(null);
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

  it.each([
    ["receipt", "5", 5],
    ["issue", "2.5", 2.5],
    ["adjustment", "-1.5", -1.5],
  ] as const)("submits a %s stock movement for sequential approval", async (type, quantity, expectedQuantity) => {
    vi.mocked(listInventoryItems).mockResolvedValue([stockItem]);
    vi.mocked(listInventoryStoreBalances).mockResolvedValue([storeBalanceItem]);
    renderPage();

    await screen.findByRole("option", { name: "LAB-001 — Safety gloves" });
    fireEvent.change(await screen.findByLabelText("Inventory item"), { target: { value: "item-1" } });
    fireEvent.change(screen.getByLabelText("Movement type"), { target: { value: type } });
    fireEvent.change(
      screen.getByLabelText(type === "adjustment" ? "Signed adjustment quantity" : "Quantity"),
      { target: { value: quantity } }
    );
    fireEvent.change(screen.getByLabelText("Movement reason"), { target: { value: "Issue for practical class" } });
    fireEvent.change(screen.getByLabelText("Movement reference"), { target: { value: "STORE-100" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit movement for approval" }));

    await waitFor(() => {
      expect(submitInventoryStoreMovement).toHaveBeenCalledWith("tenant-1", {
        storeId: "store-1",
        inventoryItemId: "item-1",
        movementType: type,
        quantity: expectedQuantity,
        reason: "Issue for practical class",
        referenceNumber: "STORE-100",
        batchNumber: "",
        expiryDate: null,
        unitCostKes: null,
      });
    });
    expect(await screen.findByText(/Stock movement submitted for sequential approval/)).toBeInTheDocument();
  });

  it("shows pending movement approval and does not apply or expose direct stock decisions", async () => {
    vi.mocked(listInventoryStoreMovements).mockResolvedValue([pendingStockMovement]);
    renderPage();

    expect(await screen.findByText("Awaiting Stores supervisor")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
  });
});
