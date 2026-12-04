import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { EDUCATION_MODEL_PROFILES, resolveGrade } from "../../../education-models/common/educationModelRegistry";
import type { EducationModelType } from "../../../core/tenancy/types";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export type ResultApprovalStatus = "draft" | "submitted" | "moderated" | "approved" | "published" | "archived";

export interface ExamSessionRow {
  id: string;
  tenant_id: string;
  academic_term_id: string;
  code: string;
  name: string;
  start_date: string;
  end_date: string;
  status: string;
}

export interface ExamRegistrationRow {
  id: string;
  tenant_id: string;
  exam_session_id: string;
  student_id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  unit_id: string;
  is_eligible: boolean;
  eligibility_notes: string | null;
  seat_number: string | null;
  attendance_status: string;
  is_retake: boolean;
}

export interface ExamTimetableRow {
  id: string;
  exam_session_id: string;
  unit_id: string;
  unit_code: string;
  unit_name: string;
  facility_id: string;
  facility_name: string;
  facility_capacity: number;
  exam_date: string;
  start_time: string;
  end_time: string;
  paper_type: "theory" | "practical";
  invigilator_user_id: string;
  invigilator_name: string;
}

export interface ExamInvigilatorRow {
  user_id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
}

export interface ExamFacilityRow {
  id: string;
  code: string;
  name: string;
  facility_type: string;
  capacity: number;
}

export interface ExamResultRow {
  id: string;
  tenant_id: string;
  exam_session_id: string;
  student_id: string;
  unit_id: string;
  theory_score: number | null;
  practical_score: number | null;
  total_score: number | null;
  grade: string | null;
  points: number | null;
  status: ResultApprovalStatus;
  workflow_request_status?: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name?: string | null;
}

export function computeCombinedScore(
  theory: number | null,
  practical: number | null,
  model: EducationModelType = "tvet"
): { total: number; grade: string; points: number } {
  const t = theory ?? 0;
  const p = practical ?? 0;
  const total = theory !== null && practical !== null ? Math.round((t * 0.4 + p * 0.6) * 100) / 100 : theory ?? practical ?? 0;
  const band = resolveGrade(total, EDUCATION_MODEL_PROFILES[model].gradingBands);
  return { total, grade: band.grade, points: band.points };
}

export const listExamSessions = (tenantId: string) =>
  fetchTenantRows<ExamSessionRow>(tenantId, "exam_sessions", "*", { column: "start_date", ascending: false });

export async function createExamSession(
  tenantId: string,
  input: {
    academicTermId: string;
    code: string;
    name: string;
    startDate: string;
    endDate: string;
  }
): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_exam_session", {
    p_tenant_id: tenantId,
    p_academic_term_id: input.academicTermId,
    p_code: input.code.trim(),
    p_name: input.name.trim(),
    p_start_date: input.startDate,
    p_end_date: input.endDate,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The exam session was not created.");
  return data;
}

export async function registerExamCandidates(
  tenantId: string,
  examSessionId: string,
  unitId: string
): Promise<number> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("register_exam_candidates", {
    p_tenant_id: tenantId,
    p_exam_session_id: examSessionId,
    p_unit_id: unitId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "number" || !Number.isInteger(data) || data < 0) {
    throw new Error("The exam registration workflow returned an invalid candidate count.");
  }
  return data;
}

export async function listExamRegistrations(
  tenantId: string,
  examSessionId: string
): Promise<ExamRegistrationRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_exam_registrations", {
    p_tenant_id: tenantId,
    p_exam_session_id: examSessionId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as ExamRegistrationRow[];
}

export async function listExamTimetable(tenantId: string, examSessionId: string): Promise<ExamTimetableRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_exam_timetable", {
    p_tenant_id: tenantId,
    p_exam_session_id: examSessionId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as ExamTimetableRow[];
}

export async function listExamInvigilators(tenantId: string): Promise<ExamInvigilatorRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_exam_invigilators", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as ExamInvigilatorRow[];
}

export async function listExamFacilities(tenantId: string): Promise<ExamFacilityRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("facilities")
    .select("id, code, name, facility_type, capacity")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("name", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as ExamFacilityRow[];
}

export async function createExamTimetableSlot(
  tenantId: string,
  input: {
    examSessionId: string;
    unitId: string;
    facilityId: string;
    examDate: string;
    startTime: string;
    endTime: string;
    paperType: "theory" | "practical";
    invigilatorUserId: string;
  }
): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_exam_timetable_slot", {
    p_tenant_id: tenantId,
    p_exam_session_id: input.examSessionId,
    p_unit_id: input.unitId,
    p_facility_id: input.facilityId,
    p_exam_date: input.examDate,
    p_start_time: input.startTime,
    p_end_time: input.endTime,
    p_paper_type: input.paperType,
    p_invigilator_user_id: input.invigilatorUserId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The exam timetable slot was not created.");
  return data;
}

export async function listExamResults(tenantId: string): Promise<ExamResultRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_exam_results", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as ExamResultRow[];
}

export async function updateExamScores(params: {
  tenantId: string;
  resultId: string;
  theoryScore: number | null;
  practicalScore: number | null;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("update_exam_result_scores", {
    p_tenant_id: params.tenantId,
    p_result_id: params.resultId,
    p_theory_score: params.theoryScore,
    p_practical_score: params.practicalScore,
    p_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function submitExamResultForApproval(tenantId: string, resultId: string): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_exam_result_for_approval", {
    p_tenant_id: tenantId,
    p_result_id: resultId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The exam result approval request returned no request ID.");
  return data;
}
