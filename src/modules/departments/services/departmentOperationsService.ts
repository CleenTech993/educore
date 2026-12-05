import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface DepartmentMeetingRow {
  id: string;
  tenant_id: string;
  department_id: string;
  meeting_number: string;
  title: string;
  meeting_type: string;
  scheduled_at: string;
  venue: string | null;
  agenda: string;
  minutes: string | null;
  status: string;
}

export interface DepartmentMeetingActionRow {
  id: string;
  meeting_id: string;
  assigned_assignment_id: string | null;
  title: string;
  details: string;
  due_date: string | null;
  status: string;
}

export interface DepartmentWorkPlanRow {
  id: string;
  title: string;
  objectives: string;
  starts_on: string;
  ends_on: string;
  status: string;
}

export interface DepartmentWorkPlanTaskRow {
  id: string;
  work_plan_id: string;
  assigned_assignment_id: string | null;
  title: string;
  details: string;
  priority: string;
  due_date: string | null;
  status: string;
  completion_notes: string | null;
}

export interface DepartmentWorkPlanStatusHistoryRow {
  id: string;
  work_plan_id: string;
  previous_status: string | null;
  new_status: string;
  reason: string;
  changed_at: string;
}

export interface DepartmentQualityReviewRow {
  id: string;
  title: string;
  review_type: string;
  review_date: string;
  standard_reference: string | null;
  summary: string;
  status: string;
}

export interface DepartmentQualityFindingRow {
  id: string;
  review_id: string;
  assigned_assignment_id: string | null;
  reference_code: string | null;
  severity: string;
  finding: string;
  corrective_action: string;
  due_date: string | null;
  status: string;
  verification_notes: string | null;
}

export interface DepartmentDocumentRow {
  id: string;
  tenant_id: string;
  department_id: string;
  document_group_id: string;
  version_number: number;
  previous_version_id: string | null;
  title: string;
  category: string;
  description: string;
  classification: "internal" | "restricted";
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  storage_path: string;
  is_current: boolean;
  uploaded_at: string;
}

export interface DepartmentCorrespondenceRow {
  id: string;
  reference_number: string;
  direction: "incoming" | "outgoing" | "internal";
  subject: string;
  counterparty: string;
  classification: "internal" | "restricted";
  correspondence_date: string;
  response_due_date: string | null;
  status: "open" | "responded" | "closed";
  summary: string;
  response_summary: string | null;
  linked_document_id: string | null;
  updated_at: string;
}

async function listDepartmentRows<T>(
  table: string,
  tenantId: string,
  departmentId: string,
  orderColumn: string
): Promise<T[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from(table)
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("department_id", departmentId)
    .order(orderColumn, { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

async function insertDepartmentRow(table: string, input: Record<string, unknown>) {
  const { error } = await getSupabaseClient().from(table).insert(input);
  if (error) throw new Error(error.message);
}

async function updateDepartmentRow(
  table: string,
  input: Record<string, unknown>,
  tenantId: string,
  departmentId: string,
  id: string
) {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from(table)
    .update(input)
    .eq("tenant_id", tenantId)
    .eq("department_id", departmentId)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("The requested departmental record is unavailable or you do not have permission to change it.");
}

export const listDepartmentMeetings = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentMeetingRow>("department_meetings", tenantId, departmentId, "scheduled_at");

export const listDepartmentMeetingActions = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentMeetingActionRow>("department_meeting_actions", tenantId, departmentId, "created_at");

export const listDepartmentWorkPlans = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentWorkPlanRow>("department_work_plans", tenantId, departmentId, "starts_on");

export const listDepartmentWorkPlanTasks = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentWorkPlanTaskRow>("department_work_plan_tasks", tenantId, departmentId, "created_at");

export const listDepartmentWorkPlanStatusHistory = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentWorkPlanStatusHistoryRow>("department_work_plan_status_history", tenantId, departmentId, "changed_at");

export const listDepartmentQualityReviews = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentQualityReviewRow>("department_quality_reviews", tenantId, departmentId, "review_date");

export const listDepartmentQualityFindings = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentQualityFindingRow>("department_quality_findings", tenantId, departmentId, "created_at");

export const listDepartmentDocuments = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentDocumentRow>("department_documents", tenantId, departmentId, "uploaded_at");

export const listDepartmentCorrespondence = (tenantId: string, departmentId: string) =>
  listDepartmentRows<DepartmentCorrespondenceRow>("department_correspondence", tenantId, departmentId, "correspondence_date");

export async function createDepartmentCorrespondence(input: {
  tenantId: string;
  departmentId: string;
  referenceNumber: string;
  direction: "incoming" | "outgoing" | "internal";
  subject: string;
  counterparty: string;
  classification: "internal" | "restricted";
  correspondenceDate: string;
  responseDueDate: string | null;
  summary: string;
  linkedDocumentId: string | null;
}) {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().from("department_correspondence").insert({
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    reference_number: input.referenceNumber.trim(),
    direction: input.direction,
    subject: input.subject.trim(),
    counterparty: input.counterparty.trim(),
    classification: input.classification,
    correspondence_date: input.correspondenceDate,
    response_due_date: input.responseDueDate,
    summary: input.summary.trim(),
    linked_document_id: input.linkedDocumentId,
  });
  if (error) throw new Error(error.message);
}

export async function updateDepartmentCorrespondence(input: {
  tenantId: string;
  departmentId: string;
  correspondenceId: string;
  status: "open" | "responded" | "closed";
  responseSummary: string;
}) {
  assertTenantContext(input.tenantId);
  const { data, error } = await getSupabaseClient()
    .from("department_correspondence")
    .update({
      status: input.status,
      response_summary: input.responseSummary.trim() || null,
    })
    .eq("tenant_id", input.tenantId)
    .eq("department_id", input.departmentId)
    .eq("id", input.correspondenceId)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("The correspondence record is unavailable or you do not have permission to change it.");
}

export function createDepartmentMeeting(input: {
  tenantId: string;
  departmentId: string;
  meetingNumber: string;
  title: string;
  meetingType: string;
  scheduledAt: string;
  venue: string;
  agenda: string;
  createdBy: string;
}) {
  assertTenantContext(input.tenantId);
  return insertDepartmentRow("department_meetings", {
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    meeting_number: input.meetingNumber.trim(),
    title: input.title.trim(),
    meeting_type: input.meetingType,
    scheduled_at: input.scheduledAt,
    venue: input.venue.trim() || null,
    agenda: input.agenda.trim(),
    created_by: input.createdBy,
  });
}

export function createDepartmentMeetingAction(input: {
  tenantId: string;
  departmentId: string;
  meetingId: string;
  assignedAssignmentId: string | null;
  title: string;
  details: string;
  dueDate: string | null;
  createdBy: string;
}) {
  assertTenantContext(input.tenantId);
  return insertDepartmentRow("department_meeting_actions", {
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    meeting_id: input.meetingId,
    assigned_assignment_id: input.assignedAssignmentId,
    title: input.title.trim(),
    details: input.details.trim(),
    due_date: input.dueDate || null,
    created_by: input.createdBy,
  });
}

export function updateDepartmentMeetingAction(
  tenantId: string,
  departmentId: string,
  id: string,
  status: string
) {
  return updateDepartmentRow(
    "department_meeting_actions",
    { status, completed_at: status === "completed" ? new Date().toISOString() : null },
    tenantId,
    departmentId,
    id
  );
}

export function updateDepartmentMeetingMinutes(
  tenantId: string,
  departmentId: string,
  id: string,
  minutes: string,
  status: string
) {
  return updateDepartmentRow(
    "department_meetings",
    { minutes: minutes.trim() || null, status, updated_at: new Date().toISOString() },
    tenantId,
    departmentId,
    id
  );
}

export function createDepartmentWorkPlan(input: {
  tenantId: string;
  departmentId: string;
  title: string;
  objectives: string;
  startsOn: string;
  endsOn: string;
  createdBy: string;
}) {
  assertTenantContext(input.tenantId);
  return insertDepartmentRow("department_work_plans", {
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    title: input.title.trim(),
    objectives: input.objectives.trim(),
    starts_on: input.startsOn,
    ends_on: input.endsOn,
    created_by: input.createdBy,
  });
}

export async function transitionDepartmentWorkPlan(input: {
  tenantId: string;
  departmentId: string;
  workPlanId: string;
  newStatus: string;
  reason: string;
}) {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().rpc("transition_department_work_plan", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_work_plan_id: input.workPlanId,
    p_new_status: input.newStatus,
    p_reason: input.reason,
  });
  if (error) throw new Error(error.message);
}

export function createDepartmentWorkPlanTask(input: {
  tenantId: string;
  departmentId: string;
  workPlanId: string;
  assignedAssignmentId: string | null;
  title: string;
  details: string;
  priority: string;
  dueDate: string | null;
  createdBy: string;
}) {
  assertTenantContext(input.tenantId);
  return insertDepartmentRow("department_work_plan_tasks", {
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    work_plan_id: input.workPlanId,
    assigned_assignment_id: input.assignedAssignmentId,
    title: input.title.trim(),
    details: input.details.trim(),
    priority: input.priority,
    due_date: input.dueDate || null,
    created_by: input.createdBy,
  });
}

export function updateDepartmentWorkPlanTask(
  tenantId: string,
  departmentId: string,
  id: string,
  status: string,
  completionNotes: string
) {
  return updateDepartmentRow(
    "department_work_plan_tasks",
    {
      status,
      completion_notes: completionNotes.trim() || null,
      completed_at: status === "completed" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    },
    tenantId,
    departmentId,
    id
  );
}

export function createDepartmentQualityReview(input: {
  tenantId: string;
  departmentId: string;
  title: string;
  reviewType: string;
  reviewDate: string;
  standardReference: string;
  summary: string;
  createdBy: string;
}) {
  assertTenantContext(input.tenantId);
  return insertDepartmentRow("department_quality_reviews", {
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    title: input.title.trim(),
    review_type: input.reviewType,
    review_date: input.reviewDate,
    standard_reference: input.standardReference.trim() || null,
    summary: input.summary.trim(),
    created_by: input.createdBy,
  });
}

export function updateDepartmentQualityReviewStatus(
  tenantId: string,
  departmentId: string,
  id: string,
  status: string
) {
  return updateDepartmentRow(
    "department_quality_reviews",
    { status, updated_at: new Date().toISOString() },
    tenantId,
    departmentId,
    id
  );
}

export function createDepartmentQualityFinding(input: {
  tenantId: string;
  departmentId: string;
  reviewId: string;
  assignedAssignmentId: string | null;
  referenceCode: string;
  severity: string;
  finding: string;
  correctiveAction: string;
  dueDate: string | null;
  createdBy: string;
}) {
  assertTenantContext(input.tenantId);
  return insertDepartmentRow("department_quality_findings", {
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    review_id: input.reviewId,
    assigned_assignment_id: input.assignedAssignmentId,
    reference_code: input.referenceCode.trim() || null,
    severity: input.severity,
    finding: input.finding.trim(),
    corrective_action: input.correctiveAction.trim(),
    due_date: input.dueDate || null,
    created_by: input.createdBy,
  });
}

export function updateDepartmentQualityFinding(
  tenantId: string,
  departmentId: string,
  id: string,
  status: string,
  verificationNotes: string
) {
  return updateDepartmentRow(
    "department_quality_findings",
    {
      status,
      verification_notes: verificationNotes.trim() || null,
      verified_at: status === "verified" || status === "closed" ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    },
    tenantId,
    departmentId,
    id
  );
}

export async function uploadDepartmentDocument(input: {
  tenantId: string;
  departmentId: string;
  title: string;
  category: string;
  description: string;
  classification: "internal" | "restricted";
  file: File;
  currentVersion?: DepartmentDocumentRow | null;
}) {
  assertTenantContext(input.tenantId);
  if (input.file.size < 1 || input.file.size > 25 * 1024 * 1024) {
    throw new Error("Department documents must be between 1 byte and 25 MB.");
  }
  const client = getSupabaseClient();
  const { data: userData, error: userError } = await client.auth.getUser();
  if (userError) throw new Error(userError.message);
  if (!userData.user) throw new Error("Sign in again before uploading a departmental document.");

  const groupId = input.currentVersion?.document_group_id ?? crypto.randomUUID();
  const { data: versions, error: versionsError } = await client
    .from("department_documents")
    .select("version_number")
    .eq("tenant_id", input.tenantId)
    .eq("department_id", input.departmentId)
    .eq("document_group_id", groupId)
    .order("version_number", { ascending: false })
    .limit(1);
  if (versionsError) throw new Error(versionsError.message);
  const versionNumber = (versions?.[0]?.version_number ?? 0) + 1;
  const fileName = input.file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-180) || "document";
  const storagePath = `${input.tenantId}/${input.departmentId}/${groupId}/${versionNumber}/${fileName}`;
  const { data: document, error: insertError } = await client
    .from("department_documents")
    .insert({
      tenant_id: input.tenantId,
      department_id: input.departmentId,
      document_group_id: groupId,
      version_number: versionNumber,
      previous_version_id: input.currentVersion?.id ?? null,
      title: input.title.trim(),
      category: input.category,
      description: input.description.trim(),
      classification: input.classification,
      file_name: input.file.name,
      mime_type: input.file.type || "application/octet-stream",
      file_size_bytes: input.file.size,
      storage_path: storagePath,
      is_current: false,
      uploaded_by: userData.user.id,
    })
    .select("*")
    .single();
  if (insertError) throw new Error(insertError.message);

  const { error: uploadError } = await client.storage
    .from("department-documents")
    .upload(storagePath, input.file, { contentType: input.file.type || "application/octet-stream" });
  if (uploadError) {
    const { error: cleanupError } = await client
      .from("department_documents")
      .delete()
      .eq("tenant_id", input.tenantId)
      .eq("department_id", input.departmentId)
      .eq("id", document.id);
    if (cleanupError) {
      throw new Error(`${uploadError.message} The incomplete document record could not be removed: ${cleanupError.message}`);
    }
    throw new Error(uploadError.message);
  }

  const { error: currentError } = await client.rpc("set_department_document_current", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_document_id: document.id,
  });
  if (currentError) {
    const { error: cleanupStorageError } = await client.storage
      .from("department-documents")
      .remove([storagePath]);
    if (cleanupStorageError) {
      throw new Error(
        `The file uploaded, but its version could not be activated: ${currentError.message}. `
        + `The incomplete file could not be removed: ${cleanupStorageError.message}`
      );
    }
    const { error: cleanupRecordError } = await client
      .from("department_documents")
      .delete()
      .eq("tenant_id", input.tenantId)
      .eq("department_id", input.departmentId)
      .eq("id", document.id);
    if (cleanupRecordError) {
      throw new Error(
        `The file was removed after activation failed: ${currentError.message}. `
        + `Its incomplete metadata record could not be removed: ${cleanupRecordError.message}`
      );
    }
    throw new Error(`The file could not be activated and was removed: ${currentError.message}`);
  }
}

export async function getDepartmentDocumentUrl(storagePath: string): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .storage
    .from("department-documents")
    .createSignedUrl(storagePath, 60);
  if (error) throw new Error(error.message);
  if (!data.signedUrl) throw new Error("The document download link could not be created.");
  return data.signedUrl;
}
