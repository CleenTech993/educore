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
}

export interface ConflictDetectionResult {
  hasConflict: boolean;
  conflicts: Array<{
    slotId: string;
    conflictType: "facility_conflict" | "trainer_conflict" | "cohort_conflict";
  }>;
}

export function detectSlotConflictsLocally(
  existingSlots: TimetableSlotRow[],
  candidate: Omit<TimetableSlotRow, "id" | "is_published" | "conflict_override_reason">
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
    } else if (s.trainer_staff_id === candidate.trainer_staff_id) {
      conflicts.push({ slotId: s.id, conflictType: "trainer_conflict" });
    } else if (s.cohort_id === candidate.cohort_id) {
      conflicts.push({ slotId: s.id, conflictType: "cohort_conflict" });
    }
  }
  return { hasConflict: conflicts.length > 0, conflicts };
}

export const listTimetableSlots = (tenantId: string) =>
  fetchTenantRows<TimetableSlotRow>(tenantId, "timetable_slots", "*", { column: "day_of_week", ascending: true });

export async function scheduleTimetableSlot(params: {
  tenantId: string;
  academicTermId: string;
  cohortId: string;
  unitId: string;
  trainerStaffId: string;
  facilityId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  sessionType: TimetableSlotRow["session_type"];
  overrideReason?: string;
  actorUserId: string;
}): Promise<TimetableSlotRow> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();

  const { data: check, error: checkErr } = await client.rpc("check_timetable_conflicts", {
    p_tenant_id: params.tenantId,
    p_academic_term_id: params.academicTermId,
    p_cohort_id: params.cohortId,
    p_trainer_staff_id: params.trainerStaffId,
    p_facility_id: params.facilityId,
    p_day_of_week: params.dayOfWeek,
    p_start_time: params.startTime,
    p_end_time: params.endTime,
  });

  if (checkErr) throw new Error(checkErr.message);
  if (check?.has_conflict && !params.overrideReason?.trim()) {
    throw new Error("Timetable conflict detected (room, trainer, or cohort). Provide an authorized override reason to proceed.");
  }

  const { data, error } = await client
    .from("timetable_slots")
    .insert({
      tenant_id: params.tenantId,
      academic_term_id: params.academicTermId,
      cohort_id: params.cohortId,
      unit_id: params.unitId,
      trainer_staff_id: params.trainerStaffId,
      facility_id: params.facilityId,
      day_of_week: params.dayOfWeek,
      start_time: params.startTime,
      end_time: params.endTime,
      session_type: params.sessionType,
      conflict_override_reason: params.overrideReason ?? null,
      override_approved_by: params.overrideReason ? params.actorUserId : null,
      is_published: true,
    })
    .select()
    .single();

  if (error) throw new Error(error.message);
  return data as TimetableSlotRow;
}
