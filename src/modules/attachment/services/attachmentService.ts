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
  status: "applied" | "approved" | "active" | "visited" | "evaluated" | "completed" | "cancelled";
  final_score: number | null;
}

export const listIndustryPartners = (tenantId: string) => fetchTenantRows<IndustryPartnerRow>(tenantId, "industry_partners");
export const listAttachmentPlacements = (tenantId: string) =>
  fetchTenantRows<AttachmentPlacementRow>(tenantId, "attachment_placements", "*", { column: "start_date", ascending: false });

export async function advanceAttachmentStatus(params: {
  tenantId: string;
  placementId: string;
  status: AttachmentPlacementRow["status"];
  approverUserId: string;
  finalScore?: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client
    .from("attachment_placements")
    .update({
      status: params.status,
      coordinator_approved_by: params.approverUserId,
      ...(params.finalScore !== undefined ? { final_score: params.finalScore } : {}),
    })
    .eq("tenant_id", params.tenantId)
    .eq("id", params.placementId);
  if (error) throw new Error(error.message);
}
