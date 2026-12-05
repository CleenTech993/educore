import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface UtilityProvider {
  id: string;
  provider_name: string;
  service_type: string;
  account_reference: string | null;
  is_active: boolean;
}

export interface UtilityMeter {
  id: string;
  provider_id: string;
  meter_number: string;
  unit: string;
  multiplier: number;
  is_active: boolean;
}

export interface UtilityReading {
  id: string;
  meter_id: string;
  reading_date: string;
  reading_value: number;
  consumption: number;
  notes: string | null;
}

export interface UtilityBill {
  id: string;
  provider_id: string;
  meter_id: string | null;
  bill_reference: string | null;
  period_start: string;
  period_end: string;
  amount_kes: number;
  billed_consumption: number | null;
  due_date: string | null;
  status: string;
}

export interface UtilityMonthlyConsumption {
  month: string;
  meter_id: string;
  consumption: number;
}

export interface UtilitiesDashboard {
  providers: UtilityProvider[];
  meters: UtilityMeter[];
  readings: UtilityReading[];
  bills: UtilityBill[];
  monthly_consumption: UtilityMonthlyConsumption[];
}

async function operation<T>(tenantId: string, name: string, args: Record<string, unknown> = {}): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(name, { p_tenant_id: tenantId, ...args });
  if (error) throw new Error(error.message);
  return data as T;
}

export async function getUtilitiesDashboard(tenantId: string): Promise<UtilitiesDashboard> {
  const result = await operation<UtilitiesDashboard>(tenantId, "get_utilities_dashboard");
  if (!result || !Array.isArray(result.providers) || !Array.isArray(result.meters)
      || !Array.isArray(result.readings) || !Array.isArray(result.bills)
      || !Array.isArray(result.monthly_consumption)) {
    throw new Error("Utilities dashboard returned an invalid response.");
  }
  return result;
}

export const createUtilityProvider = (tenantId: string, input: {
  providerName: string; serviceType: string; accountReference: string; contactDetails: string;
}) => operation<string>(tenantId, "create_utility_provider", {
  p_provider_name: input.providerName.trim(), p_service_type: input.serviceType,
  p_account_reference: input.accountReference.trim(), p_contact_details: input.contactDetails.trim(),
});

export const createUtilityMeter = (tenantId: string, input: {
  providerId: string; meterNumber: string; unit: string; multiplier: number;
}) => operation<string>(tenantId, "create_utility_meter", {
  p_provider_id: input.providerId, p_meter_number: input.meterNumber.trim(),
  p_unit: input.unit.trim(), p_multiplier: input.multiplier,
});

export const recordUtilityReading = (tenantId: string, input: {
  meterId: string; readingDate: string; readingValue: number; notes: string;
}) => operation<string>(tenantId, "record_utility_meter_reading", {
  p_meter_id: input.meterId, p_reading_date: input.readingDate,
  p_reading_value: input.readingValue, p_notes: input.notes.trim(),
});

export const recordUtilityBill = (tenantId: string, input: {
  providerId: string; meterId: string | null; billReference: string; periodStart: string;
  periodEnd: string; amountKes: number; billedConsumption: number | null; dueDate: string | null;
}) => operation<string>(tenantId, "record_utility_bill", {
  p_provider_id: input.providerId, p_meter_id: input.meterId,
  p_bill_reference: input.billReference.trim(), p_period_start: input.periodStart,
  p_period_end: input.periodEnd, p_amount_kes: input.amountKes,
  p_billed_consumption: input.billedConsumption, p_due_date: input.dueDate,
});
