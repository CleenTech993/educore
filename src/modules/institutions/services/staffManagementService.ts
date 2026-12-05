import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";
import { downloadCsv } from "../../../shared/utilities/cn";

export interface TenantRoleOption {
  id: string;
  code: string;
  name: string;
  hierarchy_level: number;
}

export interface TenantRoleDefinition extends TenantRoleOption {
  description: string | null;
  is_system: boolean;
  permission_codes: string[];
}

export interface RolePermissionOption {
  code: string;
  module_code: string;
  action: string;
  description: string;
  is_sensitive: boolean;
}

export interface TenantStaffRow {
  membership_id: string;
  user_id: string;
  email: string;
  full_name: string;
  role_id: string;
  role_code: string;
  role_name: string;
  role_names: string[];
  status: "active" | "invited" | "suspended" | "revoked";
}

export interface InstitutionAuditRow {
  id: string;
  actor_user_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  module_code: string;
  entity_type: string;
  entity_id: string | null;
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  reason: string | null;
  is_sensitive_access: boolean;
  created_at: string;
}

export interface InstitutionAdminOverview {
  institution: {
    id: string;
    name: string;
    code: string;
    logo_url: string | null;
    education_model: string;
  };
  academic_year: { name: string; code: string } | null;
  academic_term: { name: string; code: string } | null;
  counts: {
    registered_users: number;
    active_staff_accounts: number;
    active_student_accounts: number;
    suspended_accounts: number;
    pending_staff_invitations: number;
    users_awaiting_role_assignment: number | null;
    departments: number;
    active_programmes: number;
    active_campuses: number;
  };
  enabled_modules: string[];
  recent_administrative_activity: Array<{
    action: string;
    module_code: string;
    entity_type: string;
    entity_id: string | null;
    reason: string | null;
    is_sensitive_access: boolean;
    created_at: string;
    actor_name: string | null;
  }>;
  service_health: {
    database: "connected" | "unavailable";
    authentication: "authenticated" | "unavailable";
    file_storage: "not_exposed" | "connected" | "unavailable";
    notifications: "not_exposed" | "connected" | "unavailable";
    integrations: "not_monitored" | "healthy" | "unhealthy";
    background_jobs: "not_monitored" | "healthy" | "unhealthy";
    last_successful_backup: string | null;
    storage_usage: number | null;
  };
}

export interface UnlinkedStaffProfile {
  id: string;
  staff_number: string;
  full_name: string;
  email: string;
  job_title: string;
}

export async function listAssignableTenantRoles(tenantId: string): Promise<TenantRoleOption[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("tenant_roles")
    .select("id, code, name, hierarchy_level")
    .eq("tenant_id", tenantId)
    .order("hierarchy_level", { ascending: false });

  if (error) throw new Error(error.message);
  return ((data ?? []) as TenantRoleOption[]).filter(
    (role) =>
      !["institution_administrator", "principal", "deputy_principal", "student", "guardian"].includes(
        role.code
      )
  );
}

export async function listUnlinkedStaffProfiles(tenantId: string): Promise<UnlinkedStaffProfile[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("list_unlinked_staff_profiles", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as UnlinkedStaffProfile[];
}

export async function listManageableTenantRoles(tenantId: string): Promise<TenantRoleDefinition[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("list_custom_tenant_roles", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as TenantRoleDefinition[];
}

export async function listRolePermissionCatalog(tenantId: string): Promise<RolePermissionOption[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("list_role_permission_catalog", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as RolePermissionOption[];
}

export async function saveCustomTenantRole(params: {
  tenantId: string;
  roleId: string | null;
  name: string;
  description: string;
  hierarchyLevel: number;
  permissionCodes: string[];
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client.rpc("save_custom_tenant_role", {
    p_tenant_id: params.tenantId,
    p_role_id: params.roleId,
    p_name: params.name.trim(),
    p_description: params.description.trim() || null,
    p_hierarchy_level: params.hierarchyLevel,
    p_permission_codes: params.permissionCodes,
  });
  if (error) throw new Error(error.message);
}

export async function inviteStaffAccount(params: {
  tenantId: string;
  email: string;
  fullName: string;
  primaryRoleId: string;
  additionalRoleIds: string[];
  staffProfileId: string | null;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.functions.invoke("invite-staff", {
    body: {
      tenant_id: params.tenantId,
      email: params.email.trim().toLowerCase(),
      full_name: params.fullName.trim(),
      primary_role_id: params.primaryRoleId,
      additional_role_ids: params.additionalRoleIds,
      staff_profile_id: params.staffProfileId,
    },
  });
  if (error) throw new Error(error.message);
  if (data && typeof data === "object" && "error" in data && typeof data.error === "string") {
    throw new Error(data.error);
  }
}

export async function listTenantStaff(tenantId: string): Promise<TenantStaffRow[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("list_institution_staff_access", {
    p_tenant_id: tenantId,
  });

  if (error) throw new Error(error.message);
  return (data ?? []) as TenantStaffRow[];
}

export async function changeStaffAccountStatus(params: {
  tenantId: string;
  membershipId: string;
  status: "active" | "suspended" | "revoked";
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client.rpc("change_staff_account_status", {
    p_tenant_id: params.tenantId,
    p_membership_id: params.membershipId,
    p_new_status: params.status,
    p_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function listInstitutionAuditLogs(params: {
  tenantId: string;
  search?: string;
  moduleCode?: string;
  action?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
  export?: boolean;
}): Promise<InstitutionAuditRow[]> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("list_institution_audit_logs", {
    p_tenant_id: params.tenantId,
    p_search: params.search?.trim() || null,
    p_module_code: params.moduleCode || null,
    p_action: params.action?.trim() || null,
    p_from: params.from || null,
    p_to: params.to || null,
    p_limit: params.limit ?? 100,
    p_offset: params.offset ?? 0,
    p_export: params.export ?? false,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as InstitutionAuditRow[];
}

export async function fetchInstitutionAdminOverview(tenantId: string): Promise<InstitutionAdminOverview> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("get_institution_admin_overview", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object") {
    throw new Error("The institution administration overview returned no data.");
  }
  return data as InstitutionAdminOverview;
}

export async function exportInstitutionAuditLogs(params: {
  tenantId: string;
  search?: string;
  moduleCode?: string;
  action?: string;
  from?: string;
  to?: string;
}): Promise<InstitutionAuditRow[]> {
  const rows: InstitutionAuditRow[] = [];
  const pageSize = 1000;
  let offset = 0;
  while (true) {
    const page = await listInstitutionAuditLogs({
      ...params,
      limit: pageSize,
      offset,
      export: true,
    });
    rows.push(...page);
    if (page.length < pageSize) return rows;
    offset += pageSize;
    if (offset > 100000) {
      throw new Error("Audit export exceeded the maximum supported range. Narrow the date range and try again.");
    }
  }
}

export function downloadInstitutionAuditCsv(rows: InstitutionAuditRow[]): void {
  downloadCsv(
    "institution-audit-log.csv",
    ["Timestamp", "Actor", "Email", "Role", "Action", "Module", "Entity", "Entity ID", "Reason", "Sensitive", "Old values", "New values"],
    rows.map((row) => [
      row.created_at,
      row.actor_name ?? "",
      row.actor_email ?? "",
      row.actor_role ?? "",
      row.action,
      row.module_code,
      row.entity_type,
      row.entity_id ?? "",
      row.reason ?? "",
      row.is_sensitive_access ? "Yes" : "No",
      JSON.stringify(row.old_values ?? {}),
      JSON.stringify(row.new_values ?? {}),
    ])
  );
}

export async function assignExistingStaffRoles(params: {
  tenantId: string;
  email: string;
  primaryRoleId: string;
  additionalRoleIds: string[];
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client.rpc("assign_existing_staff_roles", {
    p_tenant_id: params.tenantId,
    p_email: params.email.trim().toLowerCase(),
    p_primary_role_id: params.primaryRoleId,
    p_additional_role_ids: params.additionalRoleIds,
  });

  if (error) throw new Error(error.message);
}
