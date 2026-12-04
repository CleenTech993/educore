import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";
import type { StudentImportRow } from "./studentCsv";

export type StudentStatus =
  | "applicant"
  | "admitted"
  | "active"
  | "deferred"
  | "suspended"
  | "withdrawn"
  | "completed"
  | "graduated";

export interface StudentRow {
  id: string;
  tenant_id: string;
  user_id: string | null;
  admission_number: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  gender: string;
  date_of_birth: string;
  national_id: string | null;
  photo_url: string | null;
  email: string;
  phone: string;
  county: string | null;
  physical_address?: string | null;
  guardian_name?: string | null;
  guardian_phone?: string | null;
  guardian_email?: string | null;
  guardian_relationship?: string | null;
  department_id: string;
  programme_id: string;
  curriculum_version_id: string;
  campus_id: string;
  intake_id: string;
  cohort_id: string | null;
  current_stage_number: number;
  status: StudentStatus;
  admission_date: string;
}

export interface StudentUnitRegistrationRow {
  id: string;
  tenant_id: string;
  student_id: string;
  term_registration_id: string;
  academic_term_id: string;
  unit_id: string;
  attempt_number: number;
  status: "registered" | "dropped" | "completed" | "retake";
  created_at: string;
}

export interface StudentProgressionCandidateRow {
  student_id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  current_stage_number: number;
  max_stage_number: number;
  current_cohort_id: string | null;
  required_mandatory_units: number;
  completed_mandatory_units: number;
  can_advance: boolean;
}

export interface StudentStatusHistoryRow {
  id: string;
  tenant_id: string;
  student_id: string;
  from_status: StudentStatus | null;
  to_status: StudentStatus;
  reason: string;
  effective_date: string;
  created_at: string;
}

export interface StudentClassHistoryRow {
  id: string;
  tenant_id: string;
  student_id: string;
  cohort_id: string;
  valid_from: string;
  valid_to: string | null;
  allocation_reason: string;
  created_at: string;
}

export type StudentLifecycleRequestType =
  | "course_change"
  | "campus_transfer"
  | "deferment"
  | "resumption"
  | "withdrawal";

export interface StudentLifecycleRequestRow {
  id: string;
  student_id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  request_type: StudentLifecycleRequestType;
  from_programme_id: string | null;
  to_programme_id: string | null;
  from_campus_id: string | null;
  to_campus_id: string | null;
  reason: string;
  status: "pending" | "hod_reviewed" | "approved" | "rejected";
  decision_notes: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface StudentLifecycleOptionRow {
  option_type: "programme" | "campus";
  id: string;
  code: string;
  name: string;
}

export const listStudents = (tenantId: string) =>
  fetchTenantRows<StudentRow>(tenantId, "students", "*", {
    column: "admission_date",
    ascending: false,
  });

export async function listStudentStatusHistory(
  tenantId: string,
  studentId: string
): Promise<StudentStatusHistoryRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("student_status_history")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("student_id", studentId)
    .order("effective_date", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentStatusHistoryRow[];
}

export async function listStudentClassHistory(
  tenantId: string,
  studentId: string
): Promise<StudentClassHistoryRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("student_class_memberships")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("student_id", studentId)
    .order("valid_from", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentClassHistoryRow[];
}

export async function listStudentLifecycleRequests(tenantId: string): Promise<StudentLifecycleRequestRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_student_lifecycle_requests", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentLifecycleRequestRow[];
}

export async function listStudentLifecycleOptions(tenantId: string): Promise<StudentLifecycleOptionRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_student_lifecycle_options", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentLifecycleOptionRow[];
}

export async function createStudentLifecycleRequest(input: {
  tenantId: string;
  studentId: string;
  requestType: StudentLifecycleRequestType;
  targetProgrammeId?: string | null;
  targetCampusId?: string | null;
  reason: string;
}): Promise<string> {
  assertTenantContext(input.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_student_lifecycle_request", {
    p_tenant_id: input.tenantId,
    p_student_id: input.studentId,
    p_request_type: input.requestType,
    p_to_programme_id: input.targetProgrammeId ?? null,
    p_to_campus_id: input.targetCampusId ?? null,
    p_reason: input.reason.trim(),
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The lifecycle request returned no record ID.");
  return data;
}

export async function decideStudentLifecycleRequest(input: {
  tenantId: string;
  requestId: string;
  approve: boolean;
  reason: string;
  effectiveDate?: string;
}): Promise<string> {
  assertTenantContext(input.tenantId);
  const { data, error } = await getSupabaseClient().rpc("decide_student_lifecycle_request", {
    p_tenant_id: input.tenantId,
    p_request_id: input.requestId,
    p_approve: input.approve,
    p_decision_reason: input.reason.trim(),
    p_effective_date: input.effectiveDate ?? new Date().toISOString().slice(0, 10),
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The lifecycle decision returned no record ID.");
  return data;
}

export async function listStudentUnitRegistrations(
  tenantId: string,
  studentId: string
): Promise<StudentUnitRegistrationRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("student_unit_registrations")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("student_id", studentId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentUnitRegistrationRow[];
}

export async function bulkImportStudents(
  tenantId: string,
  students: StudentImportRow[]
): Promise<{ importedCount: number; admissionNumbers: string[] }> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("bulk_import_students", {
    p_tenant_id: tenantId,
    p_students: students,
  });

  if (error) {
    throw new Error(
      error.message.includes("bulk_import_students")
        ? `Student import is not available until migration 0021_bulk_import_students.sql is applied. (${error.message})`
        : error.message
    );
  }

  const result = data as { imported_count?: number; admission_numbers?: string[] };
  return {
    importedCount: Number(result.imported_count ?? 0),
    admissionNumbers: result.admission_numbers ?? [],
  };
}

export async function transitionStudentStatus(params: {
  tenantId: string;
  studentId: string;
  fromStatus: StudentStatus;
  toStatus: StudentStatus;
  reason: string;
  effectiveDate?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("transition_student_status", {
    p_tenant_id: params.tenantId,
    p_student_id: params.studentId,
    p_from_status: params.fromStatus,
    p_to_status: params.toStatus,
    p_reason: params.reason,
    p_effective_date: params.effectiveDate ?? new Date().toISOString().slice(0, 10),
  });
  if (error) throw new Error(error.message);
}

export async function registerStudentForTermAndUnits(params: {
  tenantId: string;
  studentId: string;
  academicTermId: string;
  cohortId: string | null;
  unitIds: string[];
  reason?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("register_student_for_term_units", {
    p_tenant_id: params.tenantId,
    p_student_id: params.studentId,
    p_academic_term_id: params.academicTermId,
    p_cohort_id: params.cohortId,
    p_unit_ids: params.unitIds,
    p_reason: params.reason ?? "Student academic registration",
  });
  if (error) throw new Error(error.message);
}

export async function listStudentProgressionCandidates(tenantId: string): Promise<StudentProgressionCandidateRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_student_progression_candidates", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentProgressionCandidateRow[];
}

export async function advanceStudentAcademicStage(params: {
  tenantId: string;
  studentId: string;
  targetCohortId: string | null;
  reason: string;
  effectiveDate?: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("advance_student_academic_stage", {
    p_tenant_id: params.tenantId,
    p_student_id: params.studentId,
    p_target_cohort_id: params.targetCohortId,
    p_reason: params.reason.trim(),
    p_effective_date: params.effectiveDate ?? new Date().toISOString().slice(0, 10),
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The academic progression workflow returned no record ID.");
  return data;
}
