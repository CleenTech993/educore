import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export interface TimetableSlotRow {
  id: string;
  tenant_id: string;
  academic_term_id: string;
  cohort_id: string;
  unit_id: string;
  trainer_staff_id: string;
  facility_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  session_type: "theory" | "practical" | "workshop" | "tutorial";
  is_published: boolean;
  conflict_override_reason: string | null;
  revision_number: number;
}

export interface ConflictDetectionResult {
  hasConflict: boolean;
  conflicts: Array<{
    slotId: string;
    conflictType: "facility_conflict" | "trainer_conflict" | "cohort_conflict";
  }>;
}

export interface TimetableTrainerRow {
  staff_id: string;
  user_id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  department_id: string | null;
}

export interface TrainerUnitAllocationRow {
  id: string;
  tenant_id: string;
  academic_term_id: string;
  staff_id: string;
  trainer_user_id: string;
  cohort_id: string;
  unit_id: string;
  weekly_hours: number;
  trainer_name: string;
  staff_number: string;
}

export function detectSlotConflictsLocally(
  existingSlots: TimetableSlotRow[],
  candidate: Omit<TimetableSlotRow, "id" | "is_published" | "conflict_override_reason" | "revision_number">
): ConflictDetectionResult {
  const conflicts: ConflictDetectionResult["conflicts"] = [];
  for (const s of existingSlots) {
    if (s.academic_term_id !== candidate.academic_term_id || s.day_of_week !== candidate.day_of_week) {
      continue;
    }
    const overlaps = s.start_time < candidate.end_time && s.end_time > candidate.start_time;
    if (!overlaps) continue;

    if (s.facility_id === candidate.facility_id) {
      conflicts.push({ slotId: s.id, conflictType: "facility_conflict" });
    }
    if (s.trainer_staff_id === candidate.trainer_staff_id) {
      conflicts.push({ slotId: s.id, conflictType: "trainer_conflict" });
    }
    if (s.cohort_id === candidate.cohort_id) {
      conflicts.push({ slotId: s.id, conflictType: "cohort_conflict" });
    }
  }
  return { hasConflict: conflicts.length > 0, conflicts };
}

export const listTimetableSlots = (tenantId: string) =>
  fetchTenantRows<TimetableSlotRow>(tenantId, "timetable_slots", "*", { column: "day_of_week", ascending: true });

export async function listTimetableTrainers(tenantId: string): Promise<TimetableTrainerRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_timetable_trainers", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as TimetableTrainerRow[];
}

export async function listTrainerUnitAllocations(tenantId: string): Promise<TrainerUnitAllocationRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_trainer_unit_allocations", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as TrainerUnitAllocationRow[];
}

export async function saveTrainerUnitAllocation(params: {
  tenantId: string;
  academicTermId: string;
  staffId: string;
  cohortId: string;
  unitId: string;
  weeklyHours: number;
  reason: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("save_trainer_unit_allocation", {
    p_tenant_id: params.tenantId,
    p_academic_term_id: params.academicTermId,
    p_staff_id: params.staffId,
    p_cohort_id: params.cohortId,
    p_unit_id: params.unitId,
    p_weekly_hours: params.weeklyHours,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("Trainer allocation returned no allocation identifier.");
  return data;
}

export async function scheduleTimetableSlot(params: {
  tenantId: string;
  slotId?: string;
  expectedRevision?: number;
  academicTermId: string;
  cohortId: string;
  unitId: string;
  trainerStaffId: string;
  facilityId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  sessionType: TimetableSlotRow["session_type"];
  isPublished?: boolean;
  overrideReason?: string;
}): Promise<TimetableSlotRow> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { data: slotId, error: saveError } = await client.rpc("save_timetable_slot", {
    p_tenant_id: params.tenantId,
    p_slot_id: params.slotId ?? null,
    p_expected_revision: params.expectedRevision ?? null,
    p_academic_term_id: params.academicTermId,
    p_cohort_id: params.cohortId,
    p_unit_id: params.unitId,
    p_trainer_staff_id: params.trainerStaffId,
    p_facility_id: params.facilityId,
    p_day_of_week: params.dayOfWeek,
    p_start_time: params.startTime,
    p_end_time: params.endTime,
    p_session_type: params.sessionType,
    p_is_published: params.isPublished ?? true,
    p_override_reason: params.overrideReason ?? null,
  });
  if (saveError) throw new Error(saveError.message);
  if (typeof slotId !== "string") throw new Error("Timetable save returned no slot identifier.");

  const { data, error } = await client
    .from("timetable_slots")
    .select("*")
    .eq("tenant_id", params.tenantId)
    .eq("id", slotId)
    .single();
  if (error) throw new Error(error.message);
  return data as TimetableSlotRow;
}
