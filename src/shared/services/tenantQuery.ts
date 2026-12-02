import { getSupabaseClient } from "../../core/configuration/supabaseClient";
import type { ModuleCode } from "../../core/tenancy/types";
import { TenantSecurityError } from "../../core/tenancy/tenantService";

export interface TenantQueryContext {
  tenantId: string;
  enabledModules: ModuleCode[];
}

export function assertTenantContext(tenantId: string | null | undefined): string {
  if (!tenantId) {
    throw new TenantSecurityError("Active tenant context is required for this operation.", "UNAUTHORIZED");
  }
  return tenantId;
}

export async function fetchTenantRows<T>(
  tenantId: string,
  table: string,
  select = "*",
  orderBy?: { column: string; ascending?: boolean }
): Promise<T[]> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  let query = client.from(table).select(select).eq("tenant_id", tenantId);
  if (orderBy) {
    query = query.order(orderBy.column, { ascending: orderBy.ascending ?? false });
  }
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return (data ?? []) as T[];
}

export async function insertTenantRow<T>(
  tenantId: string,
  table: string,
  payload: Record<string, unknown>
): Promise<T> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client
    .from(table)
    .insert({ ...payload, tenant_id: tenantId })
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as T;
}

export async function updateTenantRow<T>(
  tenantId: string,
  table: string,
  id: string,
  payload: Record<string, unknown>
): Promise<T> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client
    .from(table)
    .update(payload)
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .select()
    .single();
  if (error) throw new Error(error.message);
  return data as T;
}
