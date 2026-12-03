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
