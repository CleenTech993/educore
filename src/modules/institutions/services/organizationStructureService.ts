import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export type InstitutionOfficeType =
  | "executive"
  | "administration"
  | "academic"
  | "finance"
  | "human_resources"
  | "student_services"
  | "operations"
  | "other";

export interface InstitutionOffice {
  office_id: string;
  code: string;
  name: string;
  description: string | null;
  office_type: InstitutionOfficeType;
  parent_office_id: string | null;
  parent_office_name: string | null;
  campus_id: string | null;
  campus_name: string | null;
  is_active: boolean;
}

export interface InstitutionOrgMember {
  membership_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role_code: string;
  role_name: string;
  status: "active" | "invited";
  office_id: string | null;
  office_name: string | null;
  reports_to_membership_id: string | null;
  reports_to_name: string | null;
}

export interface InstitutionActingAppointment {
  appointment_id: string;
  office_id: string;
  office_name: string;
  substantive_membership_id: string | null;
  substantive_name: string | null;
  acting_membership_id: string;
  acting_name: string;
  starts_on: string;
  ends_on: string;
  reason: string;
  status: "scheduled" | "active" | "completed" | "cancelled";
}

export async function listInstitutionOffices(tenantId: string): Promise<InstitutionOffice[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_institution_offices", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as InstitutionOffice[];
}

export async function listTenantOrgMembers(tenantId: string): Promise<InstitutionOrgMember[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_tenant_org_members", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as InstitutionOrgMember[];
}

export async function saveInstitutionOffice(params: {
  tenantId: string;
  officeId: string | null;
  code: string;
  name: string;
  officeType: InstitutionOfficeType;
  description: string;
  parentOfficeId: string | null;
  campusId: string | null;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("save_institution_office", {
    p_tenant_id: params.tenantId,
    p_office_id: params.officeId,
    p_code: params.code.trim(),
    p_name: params.name.trim(),
    p_office_type: params.officeType,
    p_description: params.description.trim() || null,
    p_parent_office_id: params.parentOfficeId,
    p_campus_id: params.campusId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The office save operation returned no office ID.");
  return data;
}

export async function assignTenantMemberOrg(params: {
  tenantId: string;
  membershipId: string;
  officeId: string | null;
  reportsToMembershipId: string | null;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("assign_tenant_member_org", {
    p_tenant_id: params.tenantId,
    p_membership_id: params.membershipId,
    p_office_id: params.officeId,
    p_reports_to_membership_id: params.reportsToMembershipId,
  });
  if (error) throw new Error(error.message);
}

export async function listInstitutionActingAppointments(
  tenantId: string
): Promise<InstitutionActingAppointment[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_institution_acting_appointments", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as InstitutionActingAppointment[];
}

export async function createInstitutionActingAppointment(params: {
  tenantId: string;
  officeId: string;
  substantiveMembershipId: string | null;
  actingMembershipId: string;
  startsOn: string;
  endsOn: string;
  reason: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_institution_acting_appointment", {
    p_tenant_id: params.tenantId,
    p_office_id: params.officeId,
    p_substantive_membership_id: params.substantiveMembershipId,
    p_acting_membership_id: params.actingMembershipId,
    p_starts_on: params.startsOn,
    p_ends_on: params.endsOn,
    p_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The acting appointment operation returned no appointment ID.");
  return data;
}

export async function cancelInstitutionActingAppointment(params: {
  tenantId: string;
  appointmentId: string;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("cancel_institution_acting_appointment", {
    p_tenant_id: params.tenantId,
    p_appointment_id: params.appointmentId,
    p_cancellation_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
}
