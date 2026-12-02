import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface TrainerAllocationRow {
  id: string;
  tenant_id: string;
  academic_term_id: string;
  cohort_id: string;
  unit_id: string;
  weekly_hours: number;
}

export async function fetchTrainerAssignedUnits(tenantId: string, trainerUserId: string): Promise<TrainerAllocationRow[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("trainer_unit_allocations")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("trainer_user_id", trainerUserId);
  if (error) throw new Error(error.message);
  return (data ?? []) as TrainerAllocationRow[];
}

export async function publishLearningMaterial(params: {
  tenantId: string;
  unitId: string;
  cohortId?: string;
  trainerUserId: string;
  title: string;
  materialType: "notes" | "slides" | "manual" | "video_link" | "past_paper";
  externalUrl?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client.from("learning_materials").insert({
    tenant_id: params.tenantId,
    unit_id: params.unitId,
    cohort_id: params.cohortId ?? null,
    trainer_user_id: params.trainerUserId,
    title: params.title,
    material_type: params.materialType,
    external_url: params.externalUrl ?? null,
  });
  if (error) throw new Error(error.message);
}
