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
