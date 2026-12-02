import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export interface StudentClearanceRow {
  id: string;
  tenant_id: string;
  student_id: string;
  academic_status: "pending" | "in_review" | "cleared" | "rejected";
  finance_status: "pending" | "in_review" | "cleared" | "rejected";
  library_status: "pending" | "in_review" | "cleared" | "rejected";
  hostel_status: "pending" | "in_review" | "cleared" | "rejected";
  department_status: "pending" | "in_review" | "cleared" | "rejected";
  registrar_final_status: "pending" | "in_review" | "cleared" | "rejected";
}

export interface AlumniProfileRow {
  id: string;
  tenant_id: string;
  student_id: string;
  graduation_year: number;
  programme_name: string;
  current_employer: string | null;
  employment_status: string;
}

export function isFullyClearedForGraduation(c: StudentClearanceRow): boolean {
  return (
    c.academic_status === "cleared" &&
    c.finance_status === "cleared" &&
    c.library_status === "cleared" &&
    c.hostel_status === "cleared" &&
    c.department_status === "cleared"
  );
}

export const listStudentClearances = (tenantId: string) =>
  fetchTenantRows<StudentClearanceRow>(tenantId, "student_clearances");

export const listAlumniProfiles = (tenantId: string) =>
  fetchTenantRows<AlumniProfileRow>(tenantId, "alumni_profiles", "*", { column: "graduation_year", ascending: false });

export async function finalizeGraduationAndConvertAlumni(params: {
  tenantId: string;
  clearance: StudentClearanceRow;
  programmeName: string;
  graduationYear: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  if (!isFullyClearedForGraduation(params.clearance)) {
    throw new Error("All five departmental clearances (Academic, Finance, Library, Hostel, Department) must be cleared first.");
  }

  const client = getSupabaseClient();
  await client
    .from("student_clearances")
    .update({ registrar_final_status: "cleared", updated_at: new Date().toISOString() })
    .eq("tenant_id", params.tenantId)
    .eq("id", params.clearance.id);

  await client
    .from("students")
    .update({ status: "graduated", actual_completion_date: new Date().toISOString().slice(0, 10) })
    .eq("tenant_id", params.tenantId)
    .eq("id", params.clearance.student_id);

  await client.from("alumni_profiles").upsert(
    {
      tenant_id: params.tenantId,
      student_id: params.clearance.student_id,
      graduation_year: params.graduationYear,
      programme_name: params.programmeName,
      employment_status: "seeking",
    },
    { onConflict: "tenant_id,student_id" }
  );
}
