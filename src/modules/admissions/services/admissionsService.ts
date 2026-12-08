import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export type ApplicationStatus =
  | "draft"
  | "submitted"
  | "under_verification"
  | "departmental_review"
  | "waitlisted"
  | "approved"
  | "rejected"
  | "enrolled"
  | "withdrawn";

export interface AdmissionApplicationRow {
  id: string;
  tenant_id: string;
  intake_id: string;
  application_number: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  gender: "male" | "female" | "other";
  date_of_birth: string;
  national_id_or_birth_cert: string;
  email: string;
  phone: string;
  county: string | null;
  guardian_name: string;
  guardian_phone: string;
  guardian_relationship: string;
  previous_school: string | null;
  kcse_index_number: string | null;
  kcse_year: number | null;
  kcse_mean_grade: string | null;
  first_choice_programme_id: string;
  second_choice_programme_id: string | null;
  admitted_programme_id: string | null;
  application_fee_kes: number;
  application_fee_paid: boolean;
  admission_fee_required: boolean;
  admission_fee_amount_kes: number;
  admission_fee_paid: boolean;
  admission_fee_payment_method: "mpesa_stk" | "bank_deposit" | "helb" | "bursary" | "sponsor" | null;
  admission_fee_paid_at: string | null;
  status: ApplicationStatus;
  departmental_review_status: string | null;
  submitted_at: string;
  workflow_request_status: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name: string | null;
  student_admission_number: string | null;
  application_channel?: "ONLINE" | "WALK_IN";
  captured_by?: string | null;
  admissions_office_id?: string | null;
  campus_id?: string | null;
  application_date?: string;
}

export interface MyAdmissionApplicationRow {
  id: string;
  tenant_id: string;
  intake_id: string;
  application_number: string;
  first_name: string;
  last_name: string;
  first_choice_programme_id: string;
  status: ApplicationStatus;
  submitted_at: string;
  decision_reason: string | null;
}

export interface AdmissionApplicationDocumentRow {
  id: string;
  tenant_id: string;
  application_id: string;
  document_type: string;
  file_name: string;
  storage_path: string;
  verified: boolean;
  verified_by: string | null;
  verified_at: string | null;
  rejection_reason: string | null;
  uploaded_at: string;
}

export interface AdmissionOfferRow {
  id: string;
  tenant_id: string;
  application_id: string;
  programme_id: string;
  offer_number: string;
  status: "pending" | "accepted" | "declined" | "expired" | "cancelled";
  issued_at: string;
  expires_at: string;
  responded_at: string | null;
  response_reason: string | null;
}

export interface MyAdmissionOfferRow extends AdmissionOfferRow {
  application_number: string;
  programme_name: string;
  admission_number: string | null;
}

export interface AdmissionSelectionRecordRow {
  id: string;
  tenant_id: string;
  application_id: string;
  recommended_programme_id: string;
  recommendation: "offer" | "waitlist" | "reject";
  merit_score: number | null;
  rationale: string;
  committee_members: string[];
  conflict_declarations: string[];
  recorded_by: string | null;
  created_at: string;
}

export interface SubmitApplicationInput {
  tenant_id: string;
  intake_id: string;
  first_name: string;
  middle_name?: string;
  last_name: string;
  gender: "male" | "female" | "other";
  date_of_birth: string;
  national_id_or_birth_cert: string;
  email: string;
  phone: string;
  county: string;
  guardian_name: string;
  guardian_phone: string;
  guardian_relationship: string;
  previous_school?: string;
  kcse_index_number?: string;
  kcse_year?: number;
  kcse_mean_grade?: string;
  first_choice_programme_id: string;
  second_choice_programme_id?: string;
}

export function generateApplicationNumber(instCode: string): string {
  const year = new Date().getFullYear();
  const suffix = Math.floor(10000 + Math.random() * 90000);
  return `${instCode}/APP/${year}/${suffix}`;
}

export async function listAdmissionApplications(tenantId: string): Promise<AdmissionApplicationRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_admission_applications", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as AdmissionApplicationRow[];
}

export async function submitOnlineApplication(
  instCode: string,
  input: SubmitApplicationInput
): Promise<AdmissionApplicationRow> {
  assertTenantContext(input.tenant_id);
  void instCode;
  const { data, error } = await getSupabaseClient().rpc("submit_walk_in_admission_application", {
    p_tenant_id: input.tenant_id,
    p_application: { ...input, submit: true, acknowledged: false, acknowledgement_method: "staff_capture" },
  });
  if (error) throw new Error(error.message);
  const result = data as { id?: unknown; application_number?: unknown; status?: unknown } | null;
  if (typeof result?.id !== "string" || typeof result.application_number !== "string") {
    throw new Error("The walk-in admissions service returned an incomplete reference.");
  }
  return {
    ...input,
    id: result.id,
    application_number: result.application_number,
    middle_name: input.middle_name ?? null,
    previous_school: input.previous_school ?? null,
    kcse_index_number: input.kcse_index_number ?? null,
    kcse_year: input.kcse_year ?? null,
    kcse_mean_grade: input.kcse_mean_grade ?? null,
    second_choice_programme_id: input.second_choice_programme_id ?? null,
    admitted_programme_id: null,
    application_fee_kes: 0,
    application_fee_paid: false,
    admission_fee_required: false,
    admission_fee_amount_kes: 0,
    admission_fee_paid: false,
    admission_fee_payment_method: null,
    admission_fee_paid_at: null,
    status: result.status === "draft" ? "draft" : "submitted",
    departmental_review_status: "pending",
    submitted_at: new Date().toISOString(),
    workflow_request_status: null,
    current_step_name: null,
    student_admission_number: null,
    application_channel: "WALK_IN",
  };
}

  export async function submitPublicAdmissionApplication(
    input: SubmitApplicationInput
  ): Promise<{ id: string; application_number: string; status: ApplicationStatus }> {
    assertTenantContext(input.tenant_id);
    const client = getSupabaseClient();
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError) throw new Error(userError.message);
    if (!userData.user?.email || userData.user.email.toLowerCase() !== input.email.trim().toLowerCase()) {
      throw new Error("The application email must match the signed-in, verified applicant account.");
    }

    const { data, error } = await client.rpc("submit_public_admission_application", {
      p_tenant_id: input.tenant_id,
      p_application: input,
    });
    if (error) throw new Error(error.message);
    const result = data as { id?: unknown; application_number?: unknown; status?: unknown } | null;
    if (
      typeof result?.id !== "string"
      || typeof result.application_number !== "string"
      || result.status !== "submitted"
    ) {
      throw new Error("The admission portal returned an incomplete application reference.");
    }
    return {
      id: result.id,
      application_number: result.application_number,
      status: "submitted",
    };
  }

  export async function listMyAdmissionApplications(tenantId: string): Promise<MyAdmissionApplicationRow[]> {
    assertTenantContext(tenantId);
    const { data, error } = await getSupabaseClient().rpc("list_my_admission_applications", {
      p_tenant_id: tenantId,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as MyAdmissionApplicationRow[];
  }

  export async function listApplicationDocuments(
    tenantId: string,
    applicationId: string
  ): Promise<AdmissionApplicationDocumentRow[]> {
    assertTenantContext(tenantId);
    const { data, error } = await getSupabaseClient()
      .from("application_documents")
      .select("id, tenant_id, application_id, document_type, file_name, storage_path, verified, verified_by, verified_at, rejection_reason, uploaded_at")
      .eq("tenant_id", tenantId)
      .eq("application_id", applicationId)
      .order("uploaded_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as AdmissionApplicationDocumentRow[];
  }

  export async function uploadApplicationDocument(params: {
    tenantId: string;
    applicationId: string;
    documentType: string;
    file: File;
  }): Promise<void> {
    assertTenantContext(params.tenantId);
    const allowedTypes = new Set(["application/pdf", "image/jpeg", "image/png"]);
    if (!allowedTypes.has(params.file.type) || params.file.size < 1 || params.file.size > 10 * 1024 * 1024) {
      throw new Error("Choose a non-empty PDF, JPEG, or PNG file no larger than 10 MB.");
    }
    const client = getSupabaseClient();
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError) throw new Error(userError.message);
    if (!userData.user) throw new Error("Sign in to your applicant account before uploading documents.");

    const safeFileName = params.file.name.replace(/[^\w.-]+/g, "_").slice(-160);
    const storagePath = `${params.tenantId}/${params.applicationId}/${crypto.randomUUID()}_${safeFileName}`;
    const { error: uploadError } = await client.storage.from("admission-documents").upload(storagePath, params.file, {
      contentType: params.file.type,
      upsert: false,
    });
    if (uploadError) throw new Error(uploadError.message);

    const { error: registerError } = await client.from("application_documents").insert({
      tenant_id: params.tenantId,
      application_id: params.applicationId,
      document_type: params.documentType,
      file_name: params.file.name,
      storage_path: storagePath,
      uploaded_by: userData.user.id,
      content_type: params.file.type,
      size_bytes: params.file.size,
    });
    if (registerError) {
      const { error: cleanupError } = await client.storage.from("admission-documents").remove([storagePath]);
      if (cleanupError) {
        throw new Error(`${registerError.message} The uploaded document could not be removed: ${cleanupError.message}`);
      }
      throw new Error(registerError.message);
    }
  }

  export async function getApplicationDocumentUrl(tenantId: string, storagePath: string): Promise<string> {
    assertTenantContext(tenantId);
    if (!storagePath.startsWith(`${tenantId}/`)) {
      throw new Error("The document does not belong to the active institution.");
    }
    const { data, error } = await getSupabaseClient()
      .storage.from("admission-documents")
      .createSignedUrl(storagePath, 60);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  }

  export async function reviewApplicationDocument(params: {
    tenantId: string;
    documentId: string;
    verified: boolean;
    rejectionReason?: string;
  }): Promise<void> {
    assertTenantContext(params.tenantId);
    const client = getSupabaseClient();
    const { data: userData, error: userError } = await client.auth.getUser();
    if (userError) throw new Error(userError.message);
    if (!userData.user) throw new Error("Sign in before reviewing an application document.");
    if (!params.verified && !params.rejectionReason?.trim()) {
      throw new Error("Provide a reason when rejecting an application document.");
    }

    const { error } = await client
      .from("application_documents")
      .update({
        verified: params.verified,
        verified_by: userData.user.id,
        verified_at: new Date().toISOString(),
        rejection_reason: params.verified ? null : params.rejectionReason!.trim(),
      })
      .eq("tenant_id", params.tenantId)
      .eq("id", params.documentId);
    if (error) throw new Error(error.message);
  }

export async function recordAdmissionFeePayment(params: {
  tenantId: string;
  applicationId: string;
  paymentMethod: "bank_deposit" | "helb" | "bursary" | "sponsor";
  externalReference: string;
}): Promise<{ paymentId: string; admissionNumber: string | null; enrolled: boolean }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("record_admission_fee_payment", {
    p_tenant_id: params.tenantId,
    p_application_id: params.applicationId,
    p_payment_method: params.paymentMethod,
    p_external_reference: params.externalReference,
  });
  if (error) throw new Error(error.message);
  if (!data?.payment_id) throw new Error("The admission fee payment was not recorded.");
  return {
    paymentId: data.payment_id,
    admissionNumber: data.admission_number ?? null,
    enrolled: Boolean(data.enrolled),
  };
}

export async function updateApplicationWorkflowStatus(
  tenantId: string,
  applicationId: string,
  status: "under_verification" | "departmental_review" | "waitlisted",
  notes?: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("update_admission_application_review_status", {
    p_tenant_id: tenantId,
    p_application_id: applicationId,
    p_status: status,
    p_notes: notes ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function submitAdmissionApplicationForApproval(
  tenantId: string,
  applicationId: string
): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_admission_application_for_approval", {
    p_tenant_id: tenantId,
    p_application_id: applicationId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The admission approval request returned no request ID.");
  return data;
}

export async function recordAdmissionSelection(params: {
  tenantId: string;
  applicationId: string;
  programmeId: string;
  recommendation: "offer" | "waitlist" | "reject";
  meritScore: number | null;
  rationale: string;
  committeeMembers: string[];
  conflictDeclarations: string[];
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("record_admission_selection", {
    p_tenant_id: params.tenantId,
    p_application_id: params.applicationId,
    p_programme_id: params.programmeId,
    p_recommendation: params.recommendation,
    p_merit_score: params.meritScore,
    p_rationale: params.rationale,
    p_committee_members: params.committeeMembers,
    p_conflict_declarations: params.conflictDeclarations,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The admission selection record returned no identifier.");
  return data;
}

export async function listAdmissionSelectionRecords(
  tenantId: string,
  applicationId: string
): Promise<AdmissionSelectionRecordRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("admission_selection_records")
    .select("id, tenant_id, application_id, recommended_programme_id, recommendation, merit_score, rationale, committee_members, conflict_declarations, recorded_by, created_at")
    .eq("tenant_id", tenantId)
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as AdmissionSelectionRecordRow[];
}

export interface AdmissionDuplicateRow {
  application_id: string;
  application_number: string;
  first_name: string;
  last_name: string;
  matched_on: string[];
}

export async function detectAdmissionDuplicates(params: {
  tenantId: string;
  nationalId?: string;
  phone?: string;
  email?: string;
  kcseIndex?: string;
}): Promise<AdmissionDuplicateRow[]> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("detect_admission_duplicates", {
    p_tenant_id: params.tenantId,
    p_national_id: params.nationalId ?? null,
    p_phone: params.phone ?? null,
    p_email: params.email ?? null,
    p_kcse_index: params.kcseIndex ?? null,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as AdmissionDuplicateRow[];
}

export async function listAdmissionOffers(tenantId: string): Promise<AdmissionOfferRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_admission_offers", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as AdmissionOfferRow[];
}

export async function listMyAdmissionOffers(tenantId: string): Promise<MyAdmissionOfferRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_my_admission_offers", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as MyAdmissionOfferRow[];
}

export async function respondToAdmissionOffer(params: {
  tenantId: string;
  offerId: string;
  accept: boolean;
  reason?: string;
}): Promise<{ status: "accepted" | "declined" | "expired"; admissionNumber: string | null }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("respond_to_admission_offer", {
    p_tenant_id: params.tenantId,
    p_offer_id: params.offerId,
    p_accept: params.accept,
    p_reason: params.reason ?? null,
  });
  if (error) throw new Error(error.message);
  const result = data as { status?: unknown; admission_number?: unknown } | null;
  if (
    result?.status !== "accepted"
    && result?.status !== "declined"
    && result?.status !== "expired"
  ) {
    throw new Error("The admission offer response returned an invalid status.");
  }
  if (result.admission_number !== null && typeof result.admission_number !== "string") {
    throw new Error("The admission offer response returned an invalid admission number.");
  }
  return {
    status: result.status,
    admissionNumber: typeof result.admission_number === "string" ? result.admission_number : null,
  };
}
