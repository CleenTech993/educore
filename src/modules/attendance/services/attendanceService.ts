import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export interface AttendanceSessionRow {
  id: string;
  tenant_id: string;
  cohort_id: string;
  unit_id: string;
  session_date: string;
  session_type: string;
  qr_token: string | null;
}

export interface AttendanceRecordRow {
  id: string;
  tenant_id: string;
  attendance_session_id: string;
  student_id: string;
  status: "present" | "absent" | "late" | "excused";
  capture_method: "manual" | "qr_code" | "biometric";
  marked_at: string;
}

export function computeAttendancePercentage(records: Array<{ status: AttendanceRecordRow["status"] }>): number {
  if (records.length === 0) return 100;
  const attended = records.filter((r) => r.status === "present" || r.status === "late" || r.status === "excused").length;
  return Math.round((attended / records.length) * 100);
}

export const listAttendanceSessions = (tenantId: string) =>
  fetchTenantRows<AttendanceSessionRow>(tenantId, "attendance_sessions", "*", { column: "session_date", ascending: false });

export const listAttendanceRecords = (tenantId: string) =>
  fetchTenantRows<AttendanceRecordRow>(tenantId, "attendance_records", "*", { column: "marked_at", ascending: false });

export async function markStudentAttendance(params: {
  tenantId: string;
  sessionId: string;
  studentId: string;
  status: AttendanceRecordRow["status"];
  method: AttendanceRecordRow["capture_method"];
  actorUserId: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client.from("attendance_records").upsert(
    {
      tenant_id: params.tenantId,
      attendance_session_id: params.sessionId,
      student_id: params.studentId,
      status: params.status,
      capture_method: params.method,
      marked_by: params.actorUserId,
      marked_at: new Date().toISOString(),
    },
    { onConflict: "tenant_id,attendance_session_id,student_id" }
  );
  if (error) throw new Error(error.message);
}
