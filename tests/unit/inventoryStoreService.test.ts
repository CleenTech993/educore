import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  listInventoryStores,
  submitInventoryStoreMovement,
} from "../../src/modules/inventory/services/inventoryService";
import { getSupabaseClient } from "../../src/core/configuration/supabaseClient";

vi.mock("../../src/core/configuration/supabaseClient", () => ({
  getSupabaseClient: vi.fn(),
}));

describe("inventory store service", () => {
  const rpc = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupabaseClient).mockReturnValue({ rpc } as never);
    rpc.mockResolvedValue({ data: [], error: null });
  });

  it("scopes store listing to the requested tenant", async () => {
    await listInventoryStores("tenant-inventory");

    expect(rpc).toHaveBeenCalledWith("list_inventory_stores", {
      p_tenant_id: "tenant-inventory",
    });
  });

  it("submits a trimmed, store-scoped movement", async () => {
    rpc.mockResolvedValueOnce({ data: "movement-1", error: null });

    await submitInventoryStoreMovement("tenant-inventory", {
      storeId: "store-1",
      inventoryItemId: "item-1",
      movementType: "receipt",
      quantity: 3,
      reason: "  New stock received  ",
      referenceNumber: " PO-19 ",
      batchNumber: " BATCH-1 ",
      expiryDate: "2027-01-15",
      unitCostKes: 250,
    });

    expect(rpc).toHaveBeenCalledWith("submit_inventory_store_movement", {
      p_tenant_id: "tenant-inventory",
      p_store_id: "store-1",
      p_inventory_item_id: "item-1",
      p_movement_type: "receipt",
      p_quantity: 3,
      p_reason: "New stock received",
      p_reference_number: "PO-19",
      p_batch_number: "BATCH-1",
      p_expiry_date: "2027-01-15",
      p_unit_cost_kes: 250,
    });
  });

  it("rejects missing tenant context before querying Supabase", async () => {
    await expect(listInventoryStores("")).rejects.toThrow("Active tenant context is required");
    expect(rpc).not.toHaveBeenCalled();
  });
});
