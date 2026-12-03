import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export interface IndustryPartnerRow {
  id: string;
  tenant_id: string;
  company_name: string;
  industry_sector: string;
  county: string | null;
  contact_person: string;
  contact_phone: string;
}

export interface AttachmentPlacementRow {
  id: string;
  tenant_id: string;
  student_id: string;
  partner_id: string;
  industry_supervisor_name: string | null;
  start_date: string;
  end_date: string;
  status: "applied" | "approved" | "rejected" | "active" | "visited" | "evaluated" | "completed" | "cancelled";
  final_score: number | null;
  workflow_request_status: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name: string | null;
}

export const listIndustryPartners = (tenantId: string) => fetchTenantRows<IndustryPartnerRow>(tenantId, "industry_partners");

export async function listAttachmentPlacements(tenantId: string): Promise<AttachmentPlacementRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_attachment_placements", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as AttachmentPlacementRow[];
}

export async function submitAttachmentPlacementForApproval(
  tenantId: string,
  placementId: string
): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_attachment_placement_for_approval", {
    p_tenant_id: tenantId,
    p_placement_id: placementId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The attachment approval request returned no request ID.");
  return data;
}

export async function completeAttachmentPlacement(tenantId: string, placementId: string): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("complete_attachment_placement", {
    p_tenant_id: tenantId,
    p_placement_id: placementId,
  });
  if (error) throw new Error(error.message);
}
