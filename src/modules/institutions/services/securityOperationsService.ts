import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface SecurityOperationsDashboard {
  staff: Array<Record<string, unknown> & { id: string; staff_name: string; duty_role: string; post_name: string | null }>;
  available_staff: Array<{ id: string; staff_number: string; name: string; job_title: string }>;
  posts: Array<Record<string, unknown> & { id: string; post_code: string; name: string; location: string }>;
  access_register: Array<Record<string, unknown> & { id: string; person_name: string; person_type: string; purpose: string; vehicle_registration: string | null; entered_at: string; exited_at: string | null }>;
  incidents: Array<Record<string, unknown> & { id: string; incident_type: string; severity: string; location: string; summary: string; status: string }>;
  lost_property: Array<Record<string, unknown> & { id: string; item_description: string; found_location: string; owner_name: string | null; status: string }>;
  keys: Array<Record<string, unknown> & { id: string; key_reference: string; secured_location: string; issued_to: string; returned_at: string | null }>;
  patrols: Array<Record<string, unknown> & { id: string; patrol_route: string; observations: string; exceptions: string | null; started_at: string }>;
  emergencies: Array<Record<string, unknown> & { id: string; emergency_type: string; location: string; response_summary: string; status: string }>;
}

async function securityRpc<T>(tenantId: string, functionName: string, params: Record<string, unknown> = {}): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, { p_tenant_id: tenantId, ...params });
  if (error) throw new Error(error.message);
  return data as T;
}

export async function getSecurityOperationsDashboard(tenantId: string): Promise<SecurityOperationsDashboard> {
  const data = await securityRpc<SecurityOperationsDashboard>(tenantId, "get_security_operations_dashboard");
  const keys: Array<keyof SecurityOperationsDashboard> = [
    "staff", "available_staff", "posts", "access_register", "incidents", "lost_property", "keys", "patrols", "emergencies",
  ];
  if (!data || keys.some((key) => !Array.isArray(data[key]))) {
    throw new Error("Security operations dashboard returned an invalid response.");
  }
  return data;
}

async function securityId(tenantId: string, functionName: string, params: Record<string, unknown>): Promise<string> {
  const data = await securityRpc<unknown>(tenantId, functionName, params);
  if (typeof data !== "string") throw new Error(`${functionName} returned no record ID.`);
  return data;
}

export const createSecurityPost = (tenantId: string, input: { postCode: string; name: string; location: string }) =>
  securityId(tenantId, "create_security_post", {
    p_post_code: input.postCode, p_name: input.name, p_location: input.location,
  });

export const createSecurityRosterEntry = (tenantId: string, input: { staffProfileId: string; dutyRole: string; postId: string | null }) =>
  securityId(tenantId, "create_security_roster_entry", {
    p_staff_profile_id: input.staffProfileId, p_duty_role: input.dutyRole, p_post_id: input.postId,
  });

export const createSecurityAccessRecord = (tenantId: string, input: { personName: string; personType: string; purpose: string; vehicleRegistration: string }) =>
  securityId(tenantId, "create_security_access_record", {
    p_person_name: input.personName, p_person_type: input.personType, p_purpose: input.purpose,
    p_vehicle_registration: input.vehicleRegistration || null,
  });

export const closeSecurityAccessRecord = (tenantId: string, recordId: string) =>
  securityRpc<void>(tenantId, "close_security_access_record", { p_record_id: recordId });

export const createSecurityIncident = (tenantId: string, input: {
  incidentType: string; severity: string; location: string; occurredAt: string; summary: string; restrictedDetail: string;
}) => securityId(tenantId, "create_security_incident", {
  p_incident_type: input.incidentType, p_severity: input.severity, p_location: input.location,
  p_occurred_at: input.occurredAt, p_summary: input.summary, p_restricted_detail: input.restrictedDetail || null,
});

export const createSecurityLostProperty = (tenantId: string, input: { itemDescription: string; foundLocation: string; ownerName: string }) =>
  securityId(tenantId, "create_security_lost_property", {
    p_item_description: input.itemDescription, p_found_location: input.foundLocation, p_owner_name: input.ownerName || null,
  });

export const createSecurityKeyRecord = (tenantId: string, input: { keyReference: string; securedLocation: string; issuedTo: string; dueBackAt: string | null }) =>
  securityId(tenantId, "create_security_key_record", {
    p_key_reference: input.keyReference, p_secured_location: input.securedLocation,
    p_issued_to: input.issuedTo, p_due_back_at: input.dueBackAt || null,
  });

export const returnSecurityKey = (tenantId: string, recordId: string) =>
  securityRpc<void>(tenantId, "return_security_key", { p_record_id: recordId });

export const createSecurityPatrolRecord = (tenantId: string, input: {
  patrolRoute: string; startedAt: string; completedAt: string | null; observations: string; exceptions: string;
}) => securityId(tenantId, "create_security_patrol_record", {
  p_patrol_route: input.patrolRoute, p_started_at: input.startedAt,
  p_completed_at: input.completedAt || null, p_observations: input.observations, p_exceptions: input.exceptions || null,
});

export const createSecurityEmergencyRecord = (tenantId: string, input: {
  emergencyType: string; location: string; occurredAt: string; responseSummary: string;
}) => securityId(tenantId, "create_security_emergency_record", {
  p_emergency_type: input.emergencyType, p_location: input.location,
  p_occurred_at: input.occurredAt, p_response_summary: input.responseSummary,
});
