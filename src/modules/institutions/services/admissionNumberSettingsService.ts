import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface AdmissionNumberSettings {
  admission_fee_required: boolean;
  admission_fee_kes: number;
  admission_number_template: string;
  admission_sequence_start: number;
}

function isAdmissionNumberSettings(value: unknown): value is AdmissionNumberSettings {
  if (!value || typeof value !== "object") return false;
  const settings = value as Record<string, unknown>;
  return (
    typeof settings.admission_fee_required === "boolean" &&
    typeof settings.admission_fee_kes === "number" &&
    typeof settings.admission_number_template === "string" &&
    typeof settings.admission_sequence_start === "number"
  );
}

export async function fetchAdmissionNumberSettings(tenantId: string): Promise<AdmissionNumberSettings> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_admission_number_settings", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (!isAdmissionNumberSettings(data)) throw new Error("The admission settings response was invalid.");
  return data;
}

export async function saveAdmissionNumberSettings(params: {
  tenantId: string;
  admissionFeeRequired: boolean;
  admissionFeeKes: number;
  admissionNumberTemplate: string;
  admissionSequenceStart: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("update_admission_number_settings", {
    p_tenant_id: params.tenantId,
    p_admission_fee_required: params.admissionFeeRequired,
    p_admission_fee_kes: params.admissionFeeKes,
    p_admission_number_template: params.admissionNumberTemplate,
    p_admission_sequence_start: params.admissionSequenceStart,
  });
  if (error) throw new Error(error.message);
}
