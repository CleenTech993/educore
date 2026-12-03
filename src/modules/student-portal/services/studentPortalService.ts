import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";
import { calculateStudentBalanceSummary, type StudentInvoiceRow, type StudentPaymentRow } from "../../finance/services/financeService";
import { computeCompetencyProgress, type LearnerCompetencyAssessmentRow } from "../../cbet/services/cbetService";
import { computeAttendancePercentage, type AttendanceRecordRow } from "../../attendance/services/attendanceService";
import type { ExamResultRow } from "../../examinations/services/examinationsService";
import type { StudentRow } from "../../students/services/studentsService";

export interface StudentPortalBundle {
  student: StudentRow | null;
  invoices: StudentInvoiceRow[];
  invoiceItems: Array<{ invoice_id: string; description: string; amount_kes: number }>;
  payments: StudentPaymentRow[];
  balanceSummary: { totalInvoiced: number; totalPaid: number; balance: number };
  competencyProgress: ReturnType<typeof computeCompetencyProgress>;
  publishedResults: ExamResultRow[];
  attendanceRatePct: number;
}

export async function fetchStudentPortalBundle(tenantId: string, userId: string): Promise<StudentPortalBundle> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();

  const { data: student, error: studentErr } = await client
    .from("students")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("user_id", userId)
    .maybeSingle();

  if (studentErr) throw new Error(studentErr.message);
  if (!student) {
    return {
      student: null,
      invoices: [],
      invoiceItems: [],
      payments: [],
      balanceSummary: { totalInvoiced: 0, totalPaid: 0, balance: 0 },
      competencyProgress: computeCompetencyProgress([]),
      publishedResults: [],
      attendanceRatePct: 100,
    };
  }

  const [invRes, invoiceItemsRes, payRes, cbetRes, examRes, attRes] = await Promise.all([
    client.from("student_invoices").select("*").eq("tenant_id", tenantId).eq("student_id", student.id),
    client.from("student_invoice_items").select("invoice_id, description, amount_kes").eq("tenant_id", tenantId),
    client.from("student_payments").select("*").eq("tenant_id", tenantId).eq("student_id", student.id),
    client.from("cbet_learner_assessments").select("*").eq("tenant_id", tenantId).eq("student_id", student.id),
    client
      .from("exam_results")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("student_id", student.id)
      .eq("status", "published"),
    client.from("attendance_records").select("*").eq("tenant_id", tenantId).eq("student_id", student.id),
  ]);

  if (invoiceItemsRes.error) throw new Error(invoiceItemsRes.error.message);

  const invoices = (invRes.data ?? []) as StudentInvoiceRow[];
  const payments = (payRes.data ?? []) as StudentPaymentRow[];
  const cbet = (cbetRes.data ?? []) as LearnerCompetencyAssessmentRow[];
  const results = (examRes.data ?? []) as ExamResultRow[];
  const attendance = (attRes.data ?? []) as AttendanceRecordRow[];

  return {
    student: student as StudentRow,
    invoices,
    invoiceItems: (invoiceItemsRes.data ?? []) as Array<{ invoice_id: string; description: string; amount_kes: number }>,
    payments,
    balanceSummary: calculateStudentBalanceSummary(invoices, payments),
    competencyProgress: computeCompetencyProgress(cbet),
    publishedResults: results,
    attendanceRatePct: computeAttendancePercentage(attendance),
  };
}
