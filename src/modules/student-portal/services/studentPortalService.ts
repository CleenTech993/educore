import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";
import { calculateStudentBalanceSummary, type StudentInvoiceRow, type StudentPaymentRow } from "../../finance/services/financeService";
import { computeCompetencyProgress, type LearnerCompetencyAssessmentRow } from "../../cbet/services/cbetService";
import { computeAttendancePercentage, type AttendanceRecordRow } from "../../attendance/services/attendanceService";
import type { ExamResultRow } from "../../examinations/services/examinationsService";
import type { StudentRow } from "../../students/services/studentsService";
import type {
  StudentLifecycleOptionRow,
  StudentLifecycleRequestRow,
} from "../../students/services/studentsService";

export interface StudentPortalBundle {
  student: StudentRow | null;
  invoices: StudentInvoiceRow[];
  invoiceItems: Array<{ invoice_id: string; description: string; amount_kes: number }>;
  payments: StudentPaymentRow[];
  balanceSummary: { totalInvoiced: number; totalPaid: number; balance: number };
  competencyProgress: ReturnType<typeof computeCompetencyProgress>;
  publishedResults: ExamResultRow[];
  attendanceRatePct: number;
  assignments: StudentAssignmentRow[];
  assignmentSubmissions: StudentAssignmentSubmissionRow[];
  learningMaterials: StudentLearningMaterialRow[];
  lifecycleRequests: StudentLifecycleRequestRow[];
  lifecycleOptions: StudentLifecycleOptionRow[];
}

export interface StudentAssignmentRow {
  id: string;
  unit_id: string;
  title: string;
  instructions: string;
  max_score: number;
  due_at: string;
}

export interface StudentAssignmentSubmissionRow {
  id: string;
  assignment_id: string;
  student_id: string;
  submission_text: string | null;
  submitted_at: string;
  score: number | null;
  feedback: string | null;
}

export interface StudentLearningMaterialRow {
  id: string;
  unit_id: string;
  title: string;
  description: string | null;
  material_type: string;
  external_url: string | null;
  file_path: string | null;
  download_url: string | null;
  created_at: string;
}

export async function submitStudentAssignment(params: {
  tenantId: string;
  assignmentId: string;
  submissionText: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_student_assignment", {
    p_tenant_id: params.tenantId,
    p_assignment_id: params.assignmentId,
    p_submission_text: params.submissionText,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("Assignment submission returned no submission ID.");
  return data;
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
      assignments: [],
      assignmentSubmissions: [],
      learningMaterials: [],
      lifecycleRequests: [],
      lifecycleOptions: [],
    };
  }

  const [lifecycleRequestsRes, lifecycleOptionsRes] = await Promise.all([
    client.rpc("list_student_lifecycle_requests", { p_tenant_id: tenantId }),
    client.rpc("list_student_lifecycle_options", { p_tenant_id: tenantId }),
  ]);
  if (lifecycleRequestsRes.error) throw new Error(lifecycleRequestsRes.error.message);
  if (lifecycleOptionsRes.error) throw new Error(lifecycleOptionsRes.error.message);

  const [invRes, invoiceItemsRes, payRes, cbetRes, examRes, attRes, assignmentsRes, submissionsRes, materialsRes] = await Promise.all([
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
    client.from("assignments").select("*").eq("tenant_id", tenantId).order("due_at", { ascending: true }),
    client.from("assignment_submissions").select("*").eq("tenant_id", tenantId).eq("student_id", student.id),
    client.from("learning_materials").select("*").eq("tenant_id", tenantId).order("created_at", { ascending: false }),
  ]);

  const queryError = [invRes.error, invoiceItemsRes.error, payRes.error, cbetRes.error, examRes.error, attRes.error, assignmentsRes.error, submissionsRes.error, materialsRes.error]
    .find((error) => error !== null);
  if (queryError) throw new Error(queryError.message);

  const invoices = (invRes.data ?? []) as StudentInvoiceRow[];
  const payments = (payRes.data ?? []) as StudentPaymentRow[];
  const cbet = (cbetRes.data ?? []) as LearnerCompetencyAssessmentRow[];
  const results = (examRes.data ?? []) as ExamResultRow[];
  const attendance = (attRes.data ?? []) as AttendanceRecordRow[];
  const learningMaterials = await Promise.all(
    ((materialsRes.data ?? []) as StudentLearningMaterialRow[]).map(async (material) => {
      if (!material.file_path) return { ...material, download_url: null };
      if (!material.file_path.startsWith(`${tenantId}/`)) {
        throw new Error("A learning material file does not belong to the active institution.");
      }
      const { data: signedUrl, error: signedUrlError } = await client
        .storage.from("learning-materials")
        .createSignedUrl(material.file_path, 300);
      if (signedUrlError) throw new Error(signedUrlError.message);
      return { ...material, download_url: signedUrl.signedUrl };
    })
  );

  return {
    student: student as StudentRow,
    invoices,
    invoiceItems: (invoiceItemsRes.data ?? []) as Array<{ invoice_id: string; description: string; amount_kes: number }>,
    payments,
    balanceSummary: calculateStudentBalanceSummary(invoices, payments),
    competencyProgress: computeCompetencyProgress(cbet),
    publishedResults: results,
    attendanceRatePct: computeAttendancePercentage(attendance),
    assignments: (assignmentsRes.data ?? []) as StudentAssignmentRow[],
    assignmentSubmissions: (submissionsRes.data ?? []) as StudentAssignmentSubmissionRow[],
    learningMaterials,
    lifecycleRequests: (lifecycleRequestsRes.data ?? []) as StudentLifecycleRequestRow[],
    lifecycleOptions: (lifecycleOptionsRes.data ?? []) as StudentLifecycleOptionRow[],
  };
}
