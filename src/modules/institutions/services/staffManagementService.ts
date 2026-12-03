import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface TenantRoleOption {
  id: string;
  code: string;
  name: string;
  hierarchy_level: number;
}

export interface TenantStaffRow {
  membership_id: string;
  user_id: string;
  email: string;
  full_name: string;
  role_id: string;
  role_code: string;
  role_name: string;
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
    (role) => !["principal", "student", "guardian"].includes(role.code)
  );
}

export async function listTenantStaff(tenantId: string): Promise<TenantStaffRow[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("list_tenant_staff_for_admin", {
    p_tenant_id: tenantId,
  });

  if (error) throw new Error(error.message);
  return (data ?? []) as TenantStaffRow[];
}

export async function assignExistingStaffRole(params: {
  tenantId: string;
  email: string;
  roleId: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { error } = await client.rpc("assign_existing_staff_role", {
    p_tenant_id: params.tenantId,
    p_email: params.email.trim().toLowerCase(),
    p_role_id: params.roleId,
  });

  if (error) throw new Error(error.message);
}
