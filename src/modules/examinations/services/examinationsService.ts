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

export const listExamResults = (tenantId: string) =>
  fetchTenantRows<ExamResultRow>(tenantId, "exam_results", "*", { column: "updated_at", ascending: false });

export async function updateExamScores(params: {
  tenantId: string;
  resultId: string;
  theoryScore: number | null;
  practicalScore: number | null;
  previousTotal: number | null;
  previousStatus: ResultApprovalStatus;
  reason: string;
  actorUserId: string;
  model: EducationModelType;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const computed = computeCombinedScore(params.theoryScore, params.practicalScore, params.model);

  const { error } = await client
    .from("exam_results")
    .update({
      theory_score: params.theoryScore,
      practical_score: params.practicalScore,
      total_score: computed.total,
      grade: computed.grade,
      points: computed.points,
      status: "submitted",
      entered_by: params.actorUserId,
      updated_at: new Date().toISOString(),
    })
    .eq("tenant_id", params.tenantId)
    .eq("id", params.resultId);

  if (error) throw new Error(error.message);

  await client.from("exam_result_history").insert({
    tenant_id: params.tenantId,
    exam_result_id: params.resultId,
    previous_total: params.previousTotal,
    new_total: computed.total,
    previous_status: params.previousStatus,
    new_status: "submitted",
    change_reason: params.reason,
    changed_by: params.actorUserId,
  });
}

export async function advanceResultApproval(params: {
  tenantId: string;
  resultId: string;
  fromStatus: ResultApprovalStatus;
  toStatus: Extract<ResultApprovalStatus, "moderated" | "approved" | "published">;
  actorUserId: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const patch: Record<string, unknown> = { status: params.toStatus, updated_at: new Date().toISOString() };
  if (params.toStatus === "moderated") patch.moderated_by = params.actorUserId;
  if (params.toStatus === "approved") patch.approved_by = params.actorUserId;
  if (params.toStatus === "published") patch.published_at = new Date().toISOString();

  const { error } = await client
    .from("exam_results")
    .update(patch)
    .eq("tenant_id", params.tenantId)
    .eq("id", params.resultId);

  if (error) throw new Error(error.message);

  await client.from("exam_result_history").insert({
    tenant_id: params.tenantId,
    exam_result_id: params.resultId,
    previous_status: params.fromStatus,
    new_status: params.toStatus,
    change_reason: `Workflow transition ${params.fromStatus} -> ${params.toStatus}`,
    changed_by: params.actorUserId,
  });
}
