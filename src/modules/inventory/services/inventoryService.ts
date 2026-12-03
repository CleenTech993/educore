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
  workflow_request_status: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name: string | null;
}

export const listInventoryItems = (tenantId: string) => fetchTenantRows<InventoryItemRow>(tenantId, "inventory_items");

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
