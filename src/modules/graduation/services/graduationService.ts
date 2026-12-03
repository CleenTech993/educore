import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface StudentClearanceRow {
  id: string;
  tenant_id: string;
  student_id: string;
  admission_number: string;
  academic_status: "pending" | "in_review" | "cleared" | "rejected";
  finance_status: "pending" | "in_review" | "cleared" | "rejected";
  library_status: "pending" | "in_review" | "cleared" | "rejected";
  hostel_status: "pending" | "in_review" | "cleared" | "rejected";
  department_status: "pending" | "in_review" | "cleared" | "rejected";
  registrar_final_status: "pending" | "in_review" | "cleared" | "rejected";
  workflow_request_status?: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name?: string | null;
}

export interface AlumniProfileRow {
  id: string;
  tenant_id: string;
  student_id: string;
  graduation_year: number;
  programme_name: string;
  current_employer: string | null;
  employment_status: string | null;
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

export async function listStudentClearances(tenantId: string): Promise<StudentClearanceRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_graduation_clearances", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentClearanceRow[];
}

export async function listAlumniProfiles(tenantId: string): Promise<AlumniProfileRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_graduation_alumni_profiles", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as AlumniProfileRow[];
}

export async function submitGraduationForApproval(tenantId: string, clearanceId: string): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_graduation_conferment", {
    p_tenant_id: tenantId,
    p_clearance_id: clearanceId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The graduation approval request returned no request ID.");
  return data;
}
