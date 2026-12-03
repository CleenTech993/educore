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
  const client = getSupabaseClient();
  const application_number = generateApplicationNumber(instCode);
  const generatedId = crypto.randomUUID();

  // Insert without chaining .select() so anonymous applicants do not require SELECT RLS
  const { error } = await client.from("admission_applications").insert({
    id: generatedId,
    ...input,
    application_number,
    status: "submitted",
  });

  if (error) {
    if (error.message.includes("idx_unique_applicant_intake_id")) {
      throw new Error("An active application already exists for this ID/Birth Certificate in the selected intake.");
    }
    throw new Error(error.message);
  }

  return {
    id: generatedId,
    tenant_id: input.tenant_id,
    intake_id: input.intake_id,
    application_number,
    first_name: input.first_name,
    middle_name: input.middle_name ?? null,
    last_name: input.last_name,
    gender: input.gender,
    date_of_birth: input.date_of_birth,
    national_id_or_birth_cert: input.national_id_or_birth_cert,
    email: input.email,
    phone: input.phone,
    county: input.county,
    guardian_name: input.guardian_name,
    guardian_phone: input.guardian_phone,
    guardian_relationship: input.guardian_relationship,
    previous_school: input.previous_school ?? null,
    kcse_index_number: input.kcse_index_number ?? null,
    kcse_year: input.kcse_year ?? null,
    kcse_mean_grade: input.kcse_mean_grade ?? null,
    first_choice_programme_id: input.first_choice_programme_id,
    second_choice_programme_id: input.second_choice_programme_id ?? null,
    admitted_programme_id: null,
    application_fee_kes: 0,
    application_fee_paid: false,
    admission_fee_required: false,
    admission_fee_amount_kes: 0,
    admission_fee_paid: false,
    admission_fee_payment_method: null,
    admission_fee_paid_at: null,
    status: "submitted",
    departmental_review_status: "pending",
    submitted_at: new Date().toISOString(),
    workflow_request_status: null,
    current_step_name: null,
    student_admission_number: null,
  };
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
