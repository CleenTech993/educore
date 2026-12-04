import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows, insertTenantRow } from "../../../shared/services/tenantQuery";

export type CbetOutcome = "not_assessed" | "in_progress" | "not_yet_competent" | "competent";

export interface OccupationalStandardRow {
  id: string;
  tenant_id: string;
  assessment_body_id: string;
  programme_id: string;
  code: string;
  title: string;
  knqf_level: number | null;
  version: string;
}

export interface UnitOfCompetencyRow {
  id: string;
  tenant_id: string;
  occupational_standard_id: string;
  unit_id: string;
  code: string;
  title: string;
  knowledge_requirements: string | null;
  practical_requirements: string | null;
}

export interface LearnerCompetencyAssessmentRow {
  id: string;
  tenant_id: string;
  assessment_id: string;
  student_id: string;
  element_id: string;
  attempt_number: number;
  evidence_description: string | null;
  outcome: CbetOutcome;
  trainer_remarks: string | null;
  moderation_status: "not_required" | "pending" | "verified" | "returned";
  assessed_at: string | null;
  moderated_by?: string | null;
  moderated_at?: string | null;
  moderation_notes?: string | null;
  workflow_request_status?: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name?: string | null;
}

export function computeCompetencyProgress(records: Array<{ outcome: CbetOutcome }>) {
  const total = records.length;
  const competent = records.filter((r) => r.outcome === "competent").length;
  const notYetCompetent = records.filter((r) => r.outcome === "not_yet_competent").length;
  const inProgress = records.filter((r) => r.outcome === "in_progress").length;
  const notAssessed = records.filter((r) => r.outcome === "not_assessed").length;
  return {
    total,
    competent,
    notYetCompetent,
    inProgress,
    notAssessed,
    completionPct: total > 0 ? Math.round((competent / total) * 100) : 0,
  };
}

export const listOccupationalStandards = (tenantId: string) =>
  fetchTenantRows<OccupationalStandardRow>(tenantId, "cbet_occupational_standards");

export const listUnitsOfCompetency = (tenantId: string) =>
  fetchTenantRows<UnitOfCompetencyRow>(tenantId, "cbet_units_of_competency");

export async function listLearnerCompetencies(tenantId: string): Promise<LearnerCompetencyAssessmentRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_cbet_learner_competencies", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as LearnerCompetencyAssessmentRow[];
}

export const createOccupationalStandard = (
  tenantId: string,
  input: {
    assessment_body_id: string;
    programme_id: string;
    code: string;
    title: string;
    knqf_level: number;
    version: string;
  }
) => insertTenantRow<OccupationalStandardRow>(tenantId, "cbet_occupational_standards", input);

export async function recordCompetencyOutcome(params: {
  tenantId: string;
  recordId: string;
  outcome: CbetOutcome;
  evidenceDescription: string;
  trainerRemarks: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("record_cbet_outcome_with_evidence", {
    p_tenant_id: params.tenantId,
    p_record_id: params.recordId,
    p_outcome: params.outcome,
    p_evidence_description: params.evidenceDescription.trim(),
    p_trainer_remarks: params.trainerRemarks.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function submitCompetencyForModeration(tenantId: string, recordId: string): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_cbet_assessment_for_moderation", {
    p_tenant_id: tenantId,
    p_record_id: recordId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The CBET moderation request returned no request ID.");
  return data;
}
