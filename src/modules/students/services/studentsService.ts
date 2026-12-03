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
  department_id: string;
  programme_id: string;
  curriculum_version_id: string;
  campus_id: string;
  intake_id: string;
  cohort_id: string | null;
  status: StudentStatus;
  admission_date: string;
}

export const listStudents = (tenantId: string) =>
  fetchTenantRows<StudentRow>(tenantId, "students", "*", {
    column: "admission_date",
    ascending: false,
  });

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
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error: updateErr } = await client
    .from("students")
    .update({ status: params.toStatus, updated_at: new Date().toISOString() })
    .eq("tenant_id", params.tenantId)
    .eq("id", params.studentId);
  if (updateErr) throw new Error(updateErr.message);

  const { error: histErr } = await client.from("student_status_history").insert({
    tenant_id: params.tenantId,
    student_id: params.studentId,
    from_status: params.fromStatus,
    to_status: params.toStatus,
    reason: params.reason,
  });
  if (histErr) throw new Error(histErr.message);
}

export async function registerStudentForTermAndUnits(params: {
  tenantId: string;
  studentId: string;
  academicTermId: string;
  cohortId: string | null;
  unitIds: string[];
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();

  const { data: termReg, error: regErr } = await client
    .from("student_term_registrations")
    .upsert(
      {
        tenant_id: params.tenantId,
        student_id: params.studentId,
        academic_term_id: params.academicTermId,
        cohort_id: params.cohortId,
        registration_status: "registered",
      },
      { onConflict: "tenant_id,student_id,academic_term_id" }
    )
    .select()
    .single();

  if (regErr) throw new Error(regErr.message);

  if (params.unitIds.length > 0) {
    const unitRows = params.unitIds.map((unitId) => ({
      tenant_id: params.tenantId,
      student_id: params.studentId,
      term_registration_id: termReg.id,
      academic_term_id: params.academicTermId,
      unit_id: unitId,
      status: "registered",
    }));
    const { error: unitErr } = await client
      .from("student_unit_registrations")
      .upsert(unitRows, { onConflict: "tenant_id,student_id,academic_term_id,unit_id" });
    if (unitErr) throw new Error(unitErr.message);
  }
}
