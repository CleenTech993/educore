import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";
import { calculateStudentBalanceSummary } from "../../finance/services/financeService";
import { computeAttendancePercentage } from "../../attendance/services/attendanceService";

export interface LinkedGuardianStudent {
  linkId: string;
  studentId: string;
  admissionNumber: string;
  fullName: string;
  relationship: string;
  feeBalanceKes: number | null;
  attendancePct: number | null;
  publishedResultsCount: number | null;
}

/**
 * Fetches ONLY explicitly verified guardian links.
 * Explicitly enforces confidentiality: NEVER queries or returns welfare_cases,
 * counselling records, or confidential disciplinary files.
 */
export async function fetchVerifiedGuardianStudents(
  tenantId: string,
  guardianUserId: string
): Promise<LinkedGuardianStudent[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();

  const { data: links, error } = await client
    .from("guardian_student_links")
    .select("id, student_id, relationship, can_view_academics, can_view_finance, can_view_attendance, student:students(id, admission_number, first_name, last_name)")
    .eq("tenant_id", tenantId)
    .eq("guardian_user_id", guardianUserId)
    .eq("is_verified", true);

  if (error) throw new Error(error.message);

  const results: LinkedGuardianStudent[] = [];
  for (const link of links ?? []) {
    const st = link.student as unknown as { id: string; admission_number: string; first_name: string; last_name: string };
    let feeBalanceKes: number | null = null;
    let attendancePct: number | null = null;
    let publishedResultsCount: number | null = null;

    if (link.can_view_finance) {
      const [invRes, payRes] = await Promise.all([
        client.from("student_invoices").select("total_amount_kes, status").eq("tenant_id", tenantId).eq("student_id", st.id),
        client.from("student_payments").select("amount_kes, is_reversed").eq("tenant_id", tenantId).eq("student_id", st.id),
      ]);
      feeBalanceKes = calculateStudentBalanceSummary(invRes.data ?? [], payRes.data ?? []).balance;
    }

    if (link.can_view_attendance) {
      const attRes = await client.from("attendance_records").select("status").eq("tenant_id", tenantId).eq("student_id", st.id);
      attendancePct = computeAttendancePercentage((attRes.data ?? []) as Array<{ status: "present" | "absent" | "late" | "excused" }>);
    }

    if (link.can_view_academics) {
      const exRes = await client
        .from("exam_results")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("student_id", st.id)
        .eq("status", "published");
      publishedResultsCount = exRes.data?.length ?? 0;
    }

    results.push({
      linkId: String(link.id),
      studentId: st.id,
      admissionNumber: st.admission_number,
      fullName: `${st.first_name} ${st.last_name}`,
      relationship: String(link.relationship),
      feeBalanceKes,
      attendancePct,
      publishedResultsCount,
    });
  }
  return results;
}
