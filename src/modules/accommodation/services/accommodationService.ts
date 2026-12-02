import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export interface HostelBlockRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  gender_restriction: "male" | "female" | "mixed";
}

export interface HostelBedRow {
  id: string;
  tenant_id: string;
  room_id: string;
  bed_code: string;
  is_occupied: boolean;
}

export interface HostelAllocationRow {
  id: string;
  tenant_id: string;
  student_id: string;
  academic_term_id: string;
  bed_id: string;
  status: "pending" | "approved" | "checked_in" | "checked_out" | "rejected";
  allocated_at: string;
}

export const listHostelBlocks = (tenantId: string) => fetchTenantRows<HostelBlockRow>(tenantId, "hostel_blocks");
export const listHostelBeds = (tenantId: string) => fetchTenantRows<HostelBedRow>(tenantId, "hostel_beds");
export const listHostelAllocations = (tenantId: string) =>
  fetchTenantRows<HostelAllocationRow>(tenantId, "hostel_allocations", "*", { column: "allocated_at", ascending: false });

export async function allocateAvailableBed(params: {
  tenantId: string;
  studentId: string;
  academicTermId: string;
  bedId: string;
  approverUserId: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();

  const { data: bed } = await client
    .from("hostel_beds")
    .select("id, is_occupied")
    .eq("tenant_id", params.tenantId)
    .eq("id", params.bedId)
    .single();

  if (!bed) throw new Error("Bed not found in institution.");
  if (bed.is_occupied) throw new Error("Selected bed is already occupied and cannot be allocated.");

  const { error } = await client.from("hostel_allocations").insert({
    tenant_id: params.tenantId,
    student_id: params.studentId,
    academic_term_id: params.academicTermId,
    bed_id: params.bedId,
    status: "checked_in",
    approved_by: params.approverUserId,
  });
  if (error) throw new Error(error.message);

  await client.from("hostel_beds").update({ is_occupied: true }).eq("id", params.bedId);
}
