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

export interface PurchaseRequisitionRow {
  id: string;
  tenant_id: string;
  requisition_number: string;
  estimated_total_kes: number;
  status: "pending" | "approved" | "ordered" | "received" | "rejected";
  created_at: string;
}

export const listInventoryItems = (tenantId: string) => fetchTenantRows<InventoryItemRow>(tenantId, "inventory_items");
export const listPurchaseRequisitions = (tenantId: string) =>
  fetchTenantRows<PurchaseRequisitionRow>(tenantId, "purchase_requisitions", "*", { column: "created_at", ascending: false });

export async function approvePurchaseRequisition(
  tenantId: string,
  requisitionId: string,
  approverUserId: string
): Promise<void> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { error } = await client
    .from("purchase_requisitions")
    .update({ status: "approved", approved_by: approverUserId })
    .eq("tenant_id", tenantId)
    .eq("id", requisitionId);
  if (error) throw new Error(error.message);
}
