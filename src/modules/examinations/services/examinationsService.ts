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
