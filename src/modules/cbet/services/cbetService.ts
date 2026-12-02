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

export const listLearnerCompetencies = (tenantId: string) =>
  fetchTenantRows<LearnerCompetencyAssessmentRow>(tenantId, "cbet_learner_assessments", "*", {
    column: "updated_at",
    ascending: false,
  });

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
  trainerRemarks: string;
  assessorUserId: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client
    .from("cbet_learner_assessments")
    .update({
      outcome: params.outcome,
      trainer_remarks: params.trainerRemarks,
      assessed_by: params.assessorUserId,
      assessed_at: new Date().toISOString(),
      moderation_status: params.outcome === "competent" ? "pending" : "not_required",
    })
    .eq("tenant_id", params.tenantId)
    .eq("id", params.recordId);

  if (error) throw new Error(error.message);
}

export async function moderateCompetencyOutcome(params: {
  tenantId: string;
  recordId: string;
  status: "verified" | "returned";
  moderatorUserId: string;
  notes?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client
    .from("cbet_learner_assessments")
    .update({
      moderation_status: params.status,
      moderated_by: params.moderatorUserId,
      moderated_at: new Date().toISOString(),
      moderation_notes: params.notes ?? null,
    })
    .eq("tenant_id", params.tenantId)
    .eq("id", params.recordId);

  if (error) throw new Error(error.message);
}
