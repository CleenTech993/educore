import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export type InstitutionalDocumentCategory =
  | "correspondence"
  | "minutes"
  | "directive"
  | "decision"
  | "policy"
  | "report"
  | "committee"
  | "other";

export type InstitutionalClassification = "internal" | "confidential" | "restricted";

export interface InstitutionalDocumentRow {
  id: string;
  tenant_id: string;
  office_id: string | null;
  document_group_id: string;
  version_number: number;
  title: string;
  category: InstitutionalDocumentCategory;
  description: string;
  classification: InstitutionalClassification;
  document_date: string;
  file_name: string;
  mime_type: string;
  file_size_bytes: number;
  storage_path: string;
  upload_status: "pending_upload" | "active";
  is_current: boolean;
}

export interface InstitutionalCorrespondenceRow {
  id: string;
  tenant_id: string;
  office_id: string | null;
  reference_number: string;
  direction: "incoming" | "outgoing" | "internal";
  subject: string;
  counterparty: string;
  classification: InstitutionalClassification;
  correspondence_date: string;
  response_due_date: string | null;
  assigned_office_id: string | null;
  assigned_membership_id: string | null;
  status: "open" | "responded" | "closed";
  summary: string;
  response_summary: string | null;
  linked_document_id: string | null;
}

async function cancelPendingUpload(tenantId: string, documentId: string, storagePath: string): Promise<void> {
  const client = getSupabaseClient();
  const { error: removeError } = await client.storage.from("institutional-records").remove([storagePath]);
  if (removeError) throw new Error(`Could not remove the failed upload: ${removeError.message}`);
  const { error: cancelError } = await client.rpc("cancel_institutional_document_upload", {
    p_tenant_id: tenantId,
    p_document_id: documentId,
  });
  if (cancelError) throw new Error(`Could not remove the pending document record: ${cancelError.message}`);
}

export async function uploadInstitutionalDocument(params: {
  tenantId: string;
  officeId: string | null;
  currentVersion?: InstitutionalDocumentRow | null;
  title: string;
  category: InstitutionalDocumentCategory;
  description: string;
  classification: InstitutionalClassification;
  documentDate: string;
  file: File;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  if (params.file.size < 1 || params.file.size > 25 * 1024 * 1024) {
    throw new Error("Institutional documents must be between 1 byte and 25 MB.");
  }
  if (!params.file.type) throw new Error("The selected file type could not be verified.");

  const client = getSupabaseClient();
  const { data: uploadRows, error: createError } = await client.rpc("create_institutional_document_upload", {
    p_tenant_id: params.tenantId,
    p_office_id: params.officeId,
    p_document_group_id: params.currentVersion?.document_group_id ?? null,
    p_title: params.title.trim(),
    p_category: params.category,
    p_description: params.description.trim(),
    p_classification: params.classification,
    p_document_date: params.documentDate,
    p_file_name: params.file.name,
    p_mime_type: params.file.type,
    p_file_size_bytes: params.file.size,
  });
  if (createError) throw new Error(createError.message);
  const upload = (uploadRows as Array<{ document_id: string; storage_path: string }> | null)?.[0];
  if (!upload) throw new Error("The document upload could not be initialized.");

  const { error: storageError } = await client.storage
    .from("institutional-records")
    .upload(upload.storage_path, params.file, { contentType: params.file.type, upsert: false });
  if (storageError) {
    await cancelPendingUpload(params.tenantId, upload.document_id, upload.storage_path);
    throw new Error(`The file upload failed: ${storageError.message}`);
  }

  const { error: completeError } = await client.rpc("complete_institutional_document_upload", {
    p_tenant_id: params.tenantId,
    p_document_id: upload.document_id,
  });
  if (completeError) {
    await cancelPendingUpload(params.tenantId, upload.document_id, upload.storage_path);
    throw new Error(`The file was uploaded but could not be finalized: ${completeError.message}`);
  }
}

export const listInstitutionalDocuments = (tenantId: string) =>
  fetchTenantRows<InstitutionalDocumentRow>(tenantId, "institutional_documents", "*", {
    column: "document_date",
  });

export const listInstitutionalCorrespondence = (tenantId: string) =>
  fetchTenantRows<InstitutionalCorrespondenceRow>(tenantId, "institutional_correspondence", "*", {
    column: "correspondence_date",
  });

export async function createInstitutionalCorrespondence(params: {
  tenantId: string;
  officeId: string | null;
  direction: InstitutionalCorrespondenceRow["direction"];
  subject: string;
  counterparty: string;
  classification: InstitutionalClassification;
  correspondenceDate: string;
  responseDueDate: string | null;
  assignedOfficeId: string | null;
  assignedMembershipId: string | null;
  summary: string;
  linkedDocumentId: string | null;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_institutional_correspondence", {
    p_tenant_id: params.tenantId,
    p_office_id: params.officeId,
    p_direction: params.direction,
    p_subject: params.subject.trim(),
    p_counterparty: params.counterparty.trim(),
    p_classification: params.classification,
    p_correspondence_date: params.correspondenceDate,
    p_response_due_date: params.responseDueDate,
    p_assigned_office_id: params.assignedOfficeId,
    p_assigned_membership_id: params.assignedMembershipId,
    p_summary: params.summary.trim(),
    p_linked_document_id: params.linkedDocumentId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The correspondence register returned no reference ID.");
  return data;
}

export async function updateInstitutionalCorrespondence(params: {
  tenantId: string;
  correspondenceId: string;
  status: InstitutionalCorrespondenceRow["status"];
  responseSummary: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("update_institutional_correspondence", {
    p_tenant_id: params.tenantId,
    p_correspondence_id: params.correspondenceId,
    p_new_status: params.status,
    p_response_summary: params.responseSummary.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function getInstitutionalDocumentUrl(tenantId: string, document: InstitutionalDocumentRow): Promise<string> {
  assertTenantContext(tenantId);
  if (document.tenant_id !== tenantId || document.upload_status !== "active") {
    throw new Error("This document is unavailable in the active institution.");
  }
  const { data, error } = await getSupabaseClient()
    .storage.from("institutional-records")
    .createSignedUrl(document.storage_path, 60);
  if (error) throw new Error(error.message);
  if (!data?.signedUrl) throw new Error("The document download link could not be created.");
  return data.signedUrl;
}
