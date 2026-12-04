import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface AttendanceSessionRow {
  id: string;
  tenant_id: string;
  timetable_slot_id: string | null;
  cohort_id: string;
  unit_id: string;
  trainer_user_id: string;
  session_date: string;
  session_type: string;
  created_at: string;
}

export interface AttendanceRecordRow {
  id: string;
  tenant_id: string;
  attendance_session_id: string;
  student_id: string;
  status: "present" | "absent" | "late" | "excused";
  capture_method: "manual" | "qr_code" | "biometric";
  marked_at: string;
  correction_state: "none" | "pending" | "approved" | "rejected";
  correction_requested_status: AttendanceRecordRow["status"] | null;
  correction_reason: string | null;
}

export interface AttendanceRosterRow {
  record_id: string | null;
  student_id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  status: AttendanceRecordRow["status"] | null;
  marked_at: string | null;
  correction_state: AttendanceRecordRow["correction_state"];
  correction_requested_status: AttendanceRecordRow["status"] | null;
  correction_reason: string | null;
  correction_requested_by: string | null;
}

export function computeAttendancePercentage(records: Array<{ status: AttendanceRecordRow["status"] }>): number {
  if (records.length === 0) return 100;
  const attended = records.filter((r) => r.status === "present" || r.status === "late" || r.status === "excused").length;
  return Math.round((attended / records.length) * 100);
}

export async function listAttendanceSessions(tenantId: string): Promise<AttendanceSessionRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_attendance_sessions", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as AttendanceSessionRow[];
}

export async function listAttendanceRoster(tenantId: string, sessionId: string): Promise<AttendanceRosterRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_attendance_roster", {
    p_tenant_id: tenantId,
    p_session_id: sessionId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as AttendanceRosterRow[];
}

export async function createAttendanceSession(params: {
  tenantId: string;
  timetableSlotId: string;
  sessionDate: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_attendance_session", {
    p_tenant_id: params.tenantId,
    p_timetable_slot_id: params.timetableSlotId,
    p_session_date: params.sessionDate,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("Attendance session creation returned no session ID.");
  return data;
}

export async function markStudentAttendance(params: {
  tenantId: string;
  sessionId: string;
  studentId: string;
  status: AttendanceRecordRow["status"];
  correctionReason?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("mark_student_attendance", {
    p_tenant_id: params.tenantId,
    p_session_id: params.sessionId,
    p_student_id: params.studentId,
    p_status: params.status,
    p_correction_reason: params.correctionReason ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function reviewAttendanceCorrection(params: {
  tenantId: string;
  recordId: string;
  approve: boolean;
  reason?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("review_attendance_correction", {
    p_tenant_id: params.tenantId,
    p_record_id: params.recordId,
    p_approve: params.approve,
    p_reason: params.reason ?? null,
  });
  if (error) throw new Error(error.message);
}
