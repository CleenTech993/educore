import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface DepartmentWorkspaceRow {
  department_id: string;
  tenant_id: string;
  code: string;
  name: string;
  description: string | null;
  logo_url: string | null;
  location: string | null;
  official_email: string | null;
  telephone: string | null;
  established_on: string | null;
  mission: string | null;
  objectives: string[];
  responsibilities: string | null;
  is_active: boolean;
  category_id: string | null;
  category_name: string | null;
  campus_id: string | null;
  campus_name: string | null;
  hod_user_id: string | null;
  total_students: number;
  active_students: number;
  new_students_30_days: number;
  total_programmes: number;
  active_classes: number;
  staff_count: number;
}

export interface DepartmentCategoryRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
}

export interface DepartmentPositionRow {
  id: string;
  tenant_id: string;
  department_id: string | null;
  code: string;
  name: string;
  description: string | null;
  is_system: boolean;
  is_active: boolean;
}

export interface DepartmentStaffOptionRow {
  staff_id: string;
  user_id: string | null;
  staff_number: string;
  first_name: string;
  last_name: string;
  job_title: string;
  email: string;
  department_id: string | null;
}

export interface DepartmentStaffAssignmentRow {
  assignment_id: string;
  staff_id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  job_title: string;
  email: string;
  position_id: string;
  position_name: string;
  reports_to_assignment_id: string | null;
  responsibilities: string | null;
  starts_on: string;
  ends_on: string | null;
  is_acting: boolean;
}

export interface DepartmentHeadHistoryRow {
  id: string;
  department_id: string;
  previous_head_user_id: string | null;
  new_head_user_id: string | null;
  effective_date: string;
  reason: string;
  created_at: string;
}

export interface DepartmentPositionPermissionRow {
  position_id: string;
  position_name: string;
  permission_code: string | null;
}

async function rpcId(name: string, args: Record<string, unknown>, missingIdMessage: string) {
  const { data, error } = await getSupabaseClient().rpc(name, args);
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error(missingIdMessage);
  return data;
}

export async function listDepartmentWorkspaces(tenantId: string): Promise<DepartmentWorkspaceRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_department_workspaces", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentWorkspaceRow[];
}

export async function listDepartmentCategories(tenantId: string): Promise<DepartmentCategoryRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("department_categories")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("name");
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentCategoryRow[];
}

export async function listDepartmentPositions(tenantId: string, departmentId: string): Promise<DepartmentPositionRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("department_positions")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("name");
  if (error) throw new Error(error.message);
  return ((data ?? []) as DepartmentPositionRow[]).filter(
    (position) => position.department_id === null || position.department_id === departmentId
  );
}

export async function listDepartmentStaffOptions(
  tenantId: string,
  departmentId: string
): Promise<DepartmentStaffOptionRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_department_staff_options", {
    p_tenant_id: tenantId,
    p_department_id: departmentId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentStaffOptionRow[];
}

export async function listDepartmentStaffAssignments(
  tenantId: string,
  departmentId: string
): Promise<DepartmentStaffAssignmentRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_department_staff_assignments", {
    p_tenant_id: tenantId,
    p_department_id: departmentId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentStaffAssignmentRow[];
}

export async function listDepartmentHeadHistory(
  tenantId: string,
  departmentId: string
): Promise<DepartmentHeadHistoryRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("department_head_history")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("department_id", departmentId)
    .order("effective_date", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentHeadHistoryRow[];
}

export async function listDepartmentPositionPermissions(
  tenantId: string,
  departmentId: string
): Promise<DepartmentPositionPermissionRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_department_position_permissions", {
    p_tenant_id: tenantId,
    p_department_id: departmentId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentPositionPermissionRow[];
}

export async function setDepartmentPositionPermissions(input: {
  tenantId: string;
  departmentId: string;
  positionId: string;
  permissionCodes: string[];
}): Promise<void> {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().rpc("set_department_position_permissions", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_position_id: input.positionId,
    p_permission_codes: input.permissionCodes,
  });
  if (error) throw new Error(error.message);
}

export async function createDepartment(input: {
  tenantId: string;
  code: string;
  name: string;
  description: string;
  campusId: string | null;
  categoryId: string | null;
}): Promise<string> {
  assertTenantContext(input.tenantId);
  return rpcId("create_department", {
    p_tenant_id: input.tenantId,
    p_code: input.code,
    p_name: input.name,
    p_description: input.description,
    p_campus_id: input.campusId,
    p_category_id: input.categoryId,
  }, "Department creation returned no department ID.");
}

export async function updateDepartmentProfile(input: {
  tenantId: string;
  departmentId: string;
  name: string;
  description: string;
  categoryId: string | null;
  campusId: string | null;
  location: string;
  officialEmail: string;
  telephone: string;
  establishedOn: string | null;
  logoUrl: string;
  mission: string;
  objectives: string[];
  responsibilities: string;
}): Promise<void> {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().rpc("update_department_profile", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_name: input.name,
    p_description: input.description,
    p_category_id: input.categoryId,
    p_campus_id: input.campusId,
    p_location: input.location,
    p_official_email: input.officialEmail,
    p_telephone: input.telephone,
    p_established_on: input.establishedOn,
    p_logo_url: input.logoUrl,
    p_mission: input.mission,
    p_objectives: input.objectives,
    p_responsibilities: input.responsibilities,
  });
  if (error) throw new Error(error.message);
}

export async function createDepartmentCategory(input: {
  tenantId: string;
  code: string;
  name: string;
  description: string;
}): Promise<string> {
  assertTenantContext(input.tenantId);
  return rpcId("create_department_category", {
    p_tenant_id: input.tenantId,
    p_code: input.code,
    p_name: input.name,
    p_description: input.description,
  }, "Department category creation returned no category ID.");
}

export async function createDepartmentPosition(input: {
  tenantId: string;
  departmentId: string | null;
  code: string;
  name: string;
  description: string;
}): Promise<string> {
  assertTenantContext(input.tenantId);
  return rpcId("create_department_position", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_code: input.code,
    p_name: input.name,
    p_description: input.description,
  }, "Department position creation returned no position ID.");
}

export async function assignDepartmentStaff(input: {
  tenantId: string;
  departmentId: string;
  staffId: string;
  positionId: string;
  reportsToAssignmentId: string | null;
  responsibilities: string;
  startsOn: string;
  isActing: boolean;
}): Promise<string> {
  assertTenantContext(input.tenantId);
  return rpcId("assign_department_staff", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_staff_id: input.staffId,
    p_position_id: input.positionId,
    p_reports_to_assignment_id: input.reportsToAssignmentId,
    p_responsibilities: input.responsibilities,
    p_starts_on: input.startsOn,
    p_is_acting: input.isActing,
  }, "Staff assignment returned no assignment ID.");
}

export async function endDepartmentStaffAssignment(input: {
  tenantId: string;
  assignmentId: string;
  endsOn: string;
  reason: string;
}): Promise<void> {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().rpc("end_department_staff_assignment", {
    p_tenant_id: input.tenantId,
    p_assignment_id: input.assignmentId,
    p_ends_on: input.endsOn,
    p_reason: input.reason,
  });
  if (error) throw new Error(error.message);
}

export async function setDepartmentHead(input: {
  tenantId: string;
  departmentId: string;
  headUserId: string | null;
  effectiveDate: string;
  reason: string;
}): Promise<void> {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().rpc("set_department_head", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_head_user_id: input.headUserId,
    p_effective_date: input.effectiveDate,
    p_reason: input.reason,
  });
  if (error) throw new Error(error.message);
}
