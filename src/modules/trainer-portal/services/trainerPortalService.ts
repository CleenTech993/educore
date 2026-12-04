import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface TrainerAllocationRow {
  id: string;
  tenant_id: string;
  academic_term_id: string;
  cohort_id: string;
  unit_id: string;
  weekly_hours: number;
}

export interface TrainerAssignmentRow {
  id: string;
  tenant_id: string;
  unit_id: string;
  cohort_id: string;
  academic_term_id: string;
  trainer_user_id: string;
  title: string;
  instructions: string;
  max_score: number;
  due_at: string;
}

export interface AssignmentSubmissionRow {
  id: string;
  tenant_id: string;
  assignment_id: string;
  student_id: string;
  submission_text: string | null;
  submitted_at: string;
  score: number | null;
  feedback: string | null;
}

export async function fetchTrainerAssignedUnits(tenantId: string, trainerUserId: string): Promise<TrainerAllocationRow[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("trainer_unit_allocations")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("trainer_user_id", trainerUserId);
  if (error) throw new Error(error.message);
  return (data ?? []) as TrainerAllocationRow[];
}

export async function listTrainerAssignments(tenantId: string): Promise<TrainerAssignmentRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("assignments")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("due_at", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as TrainerAssignmentRow[];
}

export async function listAssignmentSubmissions(tenantId: string): Promise<AssignmentSubmissionRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("assignment_submissions")
    .select("*")
    .eq("tenant_id", tenantId)
    .order("submitted_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AssignmentSubmissionRow[];
}

export async function createTrainerAssignment(params: {
  tenantId: string;
  allocation: TrainerAllocationRow;
  title: string;
  instructions: string;
  maxScore: number;
  dueAt: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_trainer_assignment", {
    p_tenant_id: params.tenantId,
    p_academic_term_id: params.allocation.academic_term_id,
    p_cohort_id: params.allocation.cohort_id,
    p_unit_id: params.allocation.unit_id,
    p_title: params.title,
    p_instructions: params.instructions,
    p_max_score: params.maxScore,
    p_due_at: params.dueAt,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("Assignment creation returned no assignment ID.");
  return data;
}

export async function gradeAssignmentSubmission(params: {
  tenantId: string;
  submissionId: string;
  score: number;
  feedback: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("grade_student_assignment", {
    p_tenant_id: params.tenantId,
    p_submission_id: params.submissionId,
    p_score: params.score,
    p_feedback: params.feedback,
  });
  if (error) throw new Error(error.message);
}

export async function publishLearningMaterial(params: {
  tenantId: string;
  unitId: string;
  cohortId?: string;
  title: string;
  materialType: "notes" | "slides" | "manual" | "video_link" | "past_paper";
  externalUrl?: string;
  file?: File;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  if (Boolean(params.externalUrl) === Boolean(params.file)) {
    throw new Error("Provide either an external resource URL or a file, but not both.");
  }
  if (params.file && !params.cohortId) {
    throw new Error("Select an allocated class before uploading learning material.");
  }
  let filePath: string | null = null;
  const client = getSupabaseClient();
  if (params.file) {
    const allowedTypes = new Set([
      "application/pdf",
      "image/jpeg",
      "image/png",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ]);
    if (!allowedTypes.has(params.file.type) || params.file.size < 1 || params.file.size > 20 * 1024 * 1024) {
      throw new Error("Choose a non-empty PDF, JPEG, PNG, DOCX, PPTX, or XLSX file no larger than 20 MB.");
    }
    const safeFileName = params.file.name.replace(/[^\w.-]+/g, "_").slice(-160);
    filePath = `${params.tenantId}/${params.cohortId}/${params.unitId}/${crypto.randomUUID()}_${safeFileName}`;
    const { error: uploadError } = await client.storage.from("learning-materials").upload(filePath, params.file, {
      contentType: params.file.type,
      upsert: false,
    });
    if (uploadError) throw new Error(uploadError.message);
  }

  const { error } = await client.rpc("publish_trainer_learning_material", {
    p_tenant_id: params.tenantId,
    p_unit_id: params.unitId,
    p_cohort_id: params.cohortId ?? null,
    p_title: params.title,
    p_material_type: params.materialType,
    p_external_url: params.externalUrl ?? null,
    p_file_path: filePath,
  });
  if (error) {
    if (filePath) {
      const { error: cleanupError } = await client.storage.from("learning-materials").remove([filePath]);
      if (cleanupError) {
        throw new Error(`${error.message} The uploaded learning material could not be removed: ${cleanupError.message}`);
      }
    }
    throw new Error(error.message);
  }
}
