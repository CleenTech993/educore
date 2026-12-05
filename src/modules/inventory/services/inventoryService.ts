import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export interface InventoryItemRow {
  id: string;
  tenant_id: string;
  item_code: string;
  name: string;
  category: string;
  unit_of_measure: string;
  quantity_on_hand: number;
  reorder_level: number;
  is_fixed_asset: boolean;
}

export interface InventoryStockMovementRow {
  id: string;
  tenant_id: string;
  inventory_item_id: string;
  item_code: string;
  item_name: string;
  unit_of_measure: string;
  movement_type: "receipt" | "issue" | "adjustment";
  quantity_delta: number;
  quantity_before: number | null;
  quantity_after: number | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  reason: string;
  reference_number: string | null;
  submitted_by: string;
  decided_by: string | null;
  created_at: string;
  decided_at: string | null;
  workflow_request_status: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name: string | null;
}

export interface InventoryStoreRow {
  id: string;
  store_code: string;
  name: string;
  store_type: "main" | "departmental" | "kitchen" | "workshop" | "ict" | "maintenance" | "medical" | "other";
  location: string;
  is_primary: boolean;
  is_active: boolean;
}

export interface InventoryStoreBalanceRow {
  inventory_item_id: string;
  item_code: string;
  item_name: string;
  unit_of_measure: string;
  quantity_on_hand: number;
  reorder_level: number;
  requires_batch: boolean;
  requires_expiry_date: boolean;
}

export interface InventoryStoreBatchRow {
  id: string;
  inventory_item_id: string;
  item_code: string;
  item_name: string;
  batch_number: string;
  expiry_date: string | null;
  unit_cost_kes: number | null;
  quantity_on_hand: number;
}

export interface InventoryStoreMovementRow {
  id: string;
  inventory_item_id: string;
  item_code: string;
  item_name: string;
  store_name: string;
  batch_number: string | null;
  movement_type: "receipt" | "issue" | "adjustment";
  quantity_delta: number;
  quantity_before: number | null;
  quantity_after: number | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  reason: string;
  reference_number: string | null;
  created_at: string;
  workflow_request_status: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name: string | null;
}

export interface PurchaseRequisitionRow {
  id: string;
  tenant_id: string;
  requisition_number: string;
  estimated_total_kes: number;
  status: "pending" | "approved" | "ordered" | "received" | "rejected";
  created_at: string;
  workflow_request_status: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name: string | null;
}

export const listInventoryItems = (tenantId: string) => fetchTenantRows<InventoryItemRow>(tenantId, "inventory_items");

async function inventoryRpc<T>(
  tenantId: string,
  functionName: string,
  parameters: Record<string, unknown> = {}
): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    p_tenant_id: tenantId,
    ...parameters,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

export const listInventoryStores = (tenantId: string) =>
  inventoryRpc<InventoryStoreRow[]>(tenantId, "list_inventory_stores");

export const listInventoryStoreBalances = (tenantId: string, storeId: string) =>
  inventoryRpc<InventoryStoreBalanceRow[]>(tenantId, "list_inventory_store_balances", {
    p_store_id: storeId,
  });

export const listInventoryStoreBatches = (tenantId: string, storeId: string) =>
  inventoryRpc<InventoryStoreBatchRow[]>(tenantId, "list_inventory_store_batches", {
    p_store_id: storeId,
  });

export const listInventoryStoreMovements = (tenantId: string, storeId: string) =>
  inventoryRpc<InventoryStoreMovementRow[]>(tenantId, "list_inventory_store_movements", {
    p_store_id: storeId,
  });

export const createInventoryStore = (
  tenantId: string,
  input: { storeCode: string; name: string; storeType: InventoryStoreRow["store_type"]; location: string }
) =>
  inventoryRpc<string>(tenantId, "create_inventory_store", {
    p_store_code: input.storeCode,
    p_name: input.name,
    p_store_type: input.storeType,
    p_location: input.location,
  });

export const submitInventoryStoreMovement = (
  tenantId: string,
  input: {
    storeId: string;
    inventoryItemId: string;
    movementType: InventoryStockMovementRow["movement_type"];
    quantity: number;
    reason: string;
    referenceNumber: string;
    batchNumber: string;
    expiryDate: string | null;
    unitCostKes: number | null;
  }
) =>
  inventoryRpc<string>(tenantId, "submit_inventory_store_movement", {
    p_store_id: input.storeId,
    p_inventory_item_id: input.inventoryItemId,
    p_movement_type: input.movementType,
    p_quantity: input.quantity,
    p_reason: input.reason.trim(),
    p_reference_number: input.referenceNumber.trim() || null,
    p_batch_number: input.batchNumber.trim() || null,
    p_expiry_date: input.expiryDate,
    p_unit_cost_kes: input.unitCostKes,
  });

export const updateInventoryItemTracking = (
  tenantId: string,
  input: { inventoryItemId: string; requiresBatch: boolean; requiresExpiryDate: boolean }
) =>
  inventoryRpc<null>(tenantId, "update_inventory_item_tracking", {
    p_inventory_item_id: input.inventoryItemId,
    p_requires_batch: input.requiresBatch,
    p_requires_expiry_date: input.requiresExpiryDate,
  });

export const updateInventoryStoreReorderLevel = (
  tenantId: string,
  input: { storeId: string; inventoryItemId: string; reorderLevel: number }
) =>
  inventoryRpc<null>(tenantId, "update_inventory_store_reorder_level", {
    p_store_id: input.storeId,
    p_inventory_item_id: input.inventoryItemId,
    p_reorder_level: input.reorderLevel,
  });

export async function listInventoryStockMovements(tenantId: string): Promise<InventoryStockMovementRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_inventory_stock_movements", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as InventoryStockMovementRow[];
}

export async function submitInventoryStockMovement(params: {
  tenantId: string;
  inventoryItemId: string;
  movementType: InventoryStockMovementRow["movement_type"];
  quantity: number;
  reason: string;
  referenceNumber?: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_inventory_stock_movement", {
    p_tenant_id: params.tenantId,
    p_inventory_item_id: params.inventoryItemId,
    p_movement_type: params.movementType,
    p_quantity: params.quantity,
    p_reason: params.reason.trim(),
    p_reference_number: params.referenceNumber?.trim() || null,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The stock movement operation returned no movement ID.");
  return data;
}

export async function listPurchaseRequisitions(tenantId: string): Promise<PurchaseRequisitionRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_purchase_requisitions", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as PurchaseRequisitionRow[];
}

export async function submitPurchaseRequisitionForApproval(
  tenantId: string,
  requisitionId: string
): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_purchase_requisition_for_approval", {
    p_tenant_id: tenantId,
    p_requisition_id: requisitionId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The requisition approval request returned no request ID.");
  return data;
}
