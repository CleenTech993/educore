import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface HealthUnitDashboard {
  inventory_items: Array<{ id: string; item_code: string; name: string; unit_of_measure: string }>;
  visits: Array<Record<string, unknown> & { id: string; visitor_type: string; visitor_label: string; service_type: string; basic_service_note: string; visited_at: string; referred: boolean }>;
  stock: Array<Record<string, unknown> & { id: string; item_name: string; lot_reference: string; quantity: number; unit_of_measure: string; expires_on: string }>;
  referrals: Array<Record<string, unknown> & { id: string; person_label: string; destination: string; referral_reason: string; status: string }>;
  emergencies: Array<Record<string, unknown> & { id: string; person_label: string; emergency_type: string; response_summary: string; referred: boolean }>;
  metrics: {
    visits_today: number;
    open_referrals: number;
    emergencies_30d: number;
    stock_expiring_30d: number;
    stock_expired: number;
  };
}

async function healthRpc<T>(tenantId: string, functionName: string, params: Record<string, unknown> = {}): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, { p_tenant_id: tenantId, ...params });
  if (error) throw new Error(error.message);
  return data as T;
}

export async function getHealthUnitDashboard(tenantId: string): Promise<HealthUnitDashboard> {
  const data = await healthRpc<HealthUnitDashboard>(tenantId, "get_health_unit_dashboard");
  const collections: Array<keyof Pick<HealthUnitDashboard, "visits" | "stock" | "referrals" | "emergencies" | "inventory_items">> =
    ["visits", "stock", "referrals", "emergencies", "inventory_items"];
  if (!data || collections.some((key) => !Array.isArray(data[key])) || !data.metrics) {
    throw new Error("Health unit dashboard returned an invalid response.");
  }
  return data;
}

async function healthId(tenantId: string, functionName: string, params: Record<string, unknown>): Promise<string> {
  const data = await healthRpc<unknown>(tenantId, functionName, params);
  if (typeof data !== "string") throw new Error(`${functionName} returned no record ID.`);
  return data;
}

export const recordHealthUnitVisit = (tenantId: string, input: {
  visitorType: string; visitorLabel: string; serviceType: string; basicServiceNote: string; referred: boolean;
}) => healthId(tenantId, "record_health_unit_visit", {
  p_visitor_type: input.visitorType, p_visitor_label: input.visitorLabel,
  p_service_type: input.serviceType, p_basic_service_note: input.basicServiceNote, p_referred: input.referred,
});

export const recordHealthFirstAidStock = (tenantId: string, input: {
  inventoryItemId: string | null; itemName: string; lotReference: string; quantity: number;
  unitOfMeasure: string; expiresOn: string;
}) => healthId(tenantId, "record_health_first_aid_stock", {
  p_inventory_item_id: input.inventoryItemId, p_item_name: input.itemName, p_lot_reference: input.lotReference,
  p_quantity: input.quantity, p_unit_of_measure: input.unitOfMeasure, p_expires_on: input.expiresOn,
});

export const recordHealthReferral = (tenantId: string, input: { personLabel: string; destination: string; referralReason: string }) =>
  healthId(tenantId, "record_health_referral", {
    p_person_label: input.personLabel, p_destination: input.destination, p_referral_reason: input.referralReason,
  });

export const recordHealthEmergency = (tenantId: string, input: {
  personLabel: string; emergencyType: string; occurredAt: string; responseSummary: string; referred: boolean;
}) => healthId(tenantId, "record_health_emergency", {
  p_person_label: input.personLabel, p_emergency_type: input.emergencyType,
  p_occurred_at: input.occurredAt, p_response_summary: input.responseSummary, p_referred: input.referred,
});
