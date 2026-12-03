import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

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
  status: "active" | "invited";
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
    (role) => !["principal", "deputy_principal", "student", "guardian"].includes(role.code)
  );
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

export async function listTenantStaff(tenantId: string): Promise<TenantStaffRow[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("list_tenant_staff_roles", {
    p_tenant_id: tenantId,
  });

  if (error) throw new Error(error.message);
  return (data ?? []) as TenantStaffRow[];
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
