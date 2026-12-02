import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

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
  status: ApplicationStatus;
  departmental_review_status: string | null;
  submitted_at: string;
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

export const listAdmissionApplications = (tenantId: string) =>
  fetchTenantRows<AdmissionApplicationRow>(tenantId, "admission_applications", "*", {
    column: "submitted_at",
    ascending: false,
  });

export async function submitOnlineApplication(
  instCode: string,
  input: SubmitApplicationInput
): Promise<AdmissionApplicationRow> {
  assertTenantContext(input.tenant_id);
  const client = getSupabaseClient();
  const application_number = generateApplicationNumber(instCode);

  const { data, error } = await client
    .from("admission_applications")
    .insert({
      ...input,
      application_number,
      status: "submitted",
    })
    .select()
    .single();

  if (error) {
    if (error.message.includes("idx_unique_applicant_intake_id")) {
      throw new Error("An active application already exists for this ID/Birth Certificate in the selected intake.");
    }
    throw new Error(error.message);
  }
  return data as AdmissionApplicationRow;
}

export async function updateApplicationWorkflowStatus(
  tenantId: string,
  applicationId: string,
  status: Exclude<ApplicationStatus, "enrolled">,
  notes?: string
): Promise<void> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { error } = await client
    .from("admission_applications")
    .update({
      status,
      verification_notes: notes ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("tenant_id", tenantId)
    .eq("id", applicationId);
  if (error) throw new Error(error.message);
}

export async function approveAndEnrollApplicant(params: {
  tenantId: string;
  applicationId: string;
  programmeId: string;
  campusId: string;
  cohortId?: string;
}): Promise<{
  student_id: string;
  admission_number: string;
  admission_letter_doc_id: string;
  reference_number: string;
}> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke("admission-approve", {
    body: {
      tenant_id: params.tenantId,
      application_id: params.applicationId,
      admitted_programme_id: params.programmeId,
      campus_id: params.campusId,
      cohort_id: params.cohortId ?? null,
    },
  });
  if (error) throw new Error(error.message);
  return data.enrollment;
}
