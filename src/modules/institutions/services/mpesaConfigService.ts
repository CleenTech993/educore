import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export type MpesaPaymentMethod = "paybill" | "buygoods";
export type MpesaEnvironment = "sandbox" | "production";

export interface MpesaProfileStatus {
  payment_method: MpesaPaymentMethod;
  environment: MpesaEnvironment;
  business_shortcode: string;
  configured: boolean;
}

export async function fetchMpesaProfileStatus(tenantId: string): Promise<MpesaProfileStatus[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().functions.invoke("mpesa-configure", {
    body: { action: "status", tenant_id: tenantId },
  });
  if (error) throw new Error(error.message);
  return data.profiles as MpesaProfileStatus[];
}

export async function saveMpesaProfile(params: {
  tenantId: string;
  paymentMethod: MpesaPaymentMethod;
  environment: MpesaEnvironment;
  businessShortcode: string;
  consumerKey: string;
  consumerSecret: string;
  passkey: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().functions.invoke("mpesa-configure", {
    body: {
      action: "save",
      tenant_id: params.tenantId,
      payment_method: params.paymentMethod,
      environment: params.environment,
      business_shortcode: params.businessShortcode,
      consumer_key: params.consumerKey,
      consumer_secret: params.consumerSecret,
      passkey: params.passkey,
    },
  });
  if (error) throw new Error(error.message);
  if (!data.saved) throw new Error("The M-Pesa profile was not saved.");
}
