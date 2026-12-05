import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface DepartmentBudgetAllocation {
  id: string;
  financial_year_id: string;
  financial_year_name: string;
  account_id: string;
  account_code: string;
  account_name: string;
  allocated_amount_kes: number;
}

export interface DepartmentBudgetRequest {
  id: string;
  financial_year_id: string;
  financial_year_name: string;
  account_name: string;
  proposed_amount_kes: number;
  reason: string;
  status: string;
  decision_notes: string | null;
  created_at: string;
}

export interface DepartmentProcurementPlanLine {
  id: string;
  plan_name: string;
  category_name: string;
  description: string;
  quantity: number;
  estimated_unit_cost_kes: number;
  planned_delivery_date: string;
  progress_status: string;
  budget_line_id: string | null;
}

export interface DepartmentPurchaseRequisition {
  id: string;
  requisition_number: string;
  budget_line_id: string | null;
  required_delivery_date: string | null;
  justification: string;
  estimated_total_kes: number;
  status: string;
  created_at: string;
  approval_status: string | null;
  current_step_name: string | null;
  lines: Array<{
    description: string;
    specification: string | null;
    quantity: number;
    estimated_unit_cost_kes: number;
    justification: string;
  }>;
}

export interface DepartmentAsset {
  id: string;
  item_code: string;
  name: string;
  category: string;
  quantity_on_hand: number;
  is_fixed_asset: boolean;
}

export interface DepartmentAssetRequest {
  id: string;
  request_type: string;
  inventory_item_id: string | null;
  item_reference: string;
  details: string;
  quantity: number;
  priority: string;
  status: string;
  decision_notes: string | null;
  created_at: string;
}

export interface DepartmentReportWorkspace {
  department: { code: string; name: string };
  from_date: string;
  to_date: string;
  operations: {
    meetings_total: number;
    meetings_completed: number;
    actions_open: number;
    actions_overdue: number;
    work_plans_total: number;
    work_plans_active: number;
    tasks_total: number;
    tasks_completed: number;
    quality_reviews: number;
    quality_findings_open: number;
    quality_findings_overdue: number;
    documents_uploaded: number;
  };
  finance: {
    allocation_total_kes: number;
    actual_spend_kes: number;
    committed_total_kes: number;
    available_budget_kes: number;
    budget_requests: number;
    budget_requests_pending: number;
    budget_requests_amount_kes: number;
  } | null;
  procurement: {
    requisitions_total: number;
    requisitions_pending: number;
    requisition_value_kes: number;
  } | null;
  assets: {
    assigned_inventory_items: number;
    asset_requests_total: number;
    asset_requests_open: number;
  } | null;
}

export interface DepartmentResourceWorkspace {
  budget_allocations: DepartmentBudgetAllocation[];
  budget_requests: DepartmentBudgetRequest[];
  open_financial_years: Array<{ id: string; year_name: string }>;
  budget_accounts: Array<{ id: string; account_code: string; account_name: string }>;
  procurement_plan_lines: DepartmentProcurementPlanLine[];
  requisitions: DepartmentPurchaseRequisition[];
  department_assets: DepartmentAsset[];
  asset_requests: DepartmentAssetRequest[];
}

export async function getDepartmentReportWorkspace(input: {
  tenantId: string;
  departmentId: string;
  fromDate: string;
  toDate: string;
}): Promise<DepartmentReportWorkspace> {
  assertTenantContext(input.tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_department_report_workspace", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_from_date: input.fromDate,
    p_to_date: input.toDate,
  });
  if (error) throw new Error(error.message);
  if (!isDepartmentReportWorkspace(data)) {
    throw new Error("The department report returned an invalid response.");
  }
  return data;
}

function isDepartmentReportWorkspace(value: unknown): value is DepartmentReportWorkspace {
  if (!value || typeof value !== "object") return false;
  const report = value as Record<string, unknown>;
  const operations = report.operations;
  if (!operations || typeof operations !== "object") return false;
  const operationNumbers = [
    "meetings_total", "meetings_completed", "actions_open", "actions_overdue",
    "work_plans_total", "work_plans_active", "tasks_total", "tasks_completed",
    "quality_reviews", "quality_findings_open", "quality_findings_overdue", "documents_uploaded",
  ];
  return Boolean(
    report.department
    && typeof report.department === "object"
    && typeof (report.department as Record<string, unknown>).code === "string"
    && typeof (report.department as Record<string, unknown>).name === "string"
    && typeof report.from_date === "string"
    && typeof report.to_date === "string"
    && operationNumbers.every((key) => Number.isFinite(Number((operations as Record<string, unknown>)[key])))
    && ["finance", "procurement", "assets"].every((key) => {
      const section = report[key];
      return section === null || (
        Boolean(section)
        && typeof section === "object"
        && Object.values(section as Record<string, unknown>).every((item) => Number.isFinite(Number(item)))
      );
    })
  );
}

export interface DepartmentBudgetApprovalRequest {
  request_id: string;
  department_id: string;
  department_name: string;
  financial_year_name: string;
  account_code: string;
  account_name: string;
  proposed_amount_kes: number;
  reason: string;
  status: string;
  requested_by: string | null;
  requester_name: string | null;
  created_at: string;
}

export interface DepartmentAssetApprovalRequest {
  request_id: string;
  department_name: string;
  request_type: string;
  item_reference: string;
  details: string;
  quantity: number;
  priority: string;
  status: string;
  requested_by: string | null;
  requester_name: string | null;
  decision_notes: string | null;
  created_at: string;
}

export async function listDepartmentResourceWorkspace(
  tenantId: string,
  departmentId: string
): Promise<DepartmentResourceWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_department_resource_workspace", {
    p_tenant_id: tenantId,
    p_department_id: departmentId,
  });
  if (error) throw new Error(error.message);
  if (!isDepartmentResourceWorkspace(data)) {
    throw new Error("The department resource workspace returned an invalid response.");
  }
  return data;
}

function isDepartmentResourceWorkspace(value: unknown): value is DepartmentResourceWorkspace {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return [
    "budget_allocations",
    "budget_requests",
    "open_financial_years",
    "budget_accounts",
    "procurement_plan_lines",
    "requisitions",
    "department_assets",
    "asset_requests",
  ].every((key) => Array.isArray(record[key]));
}

export async function createDepartmentBudgetRequest(input: {
  tenantId: string;
  departmentId: string;
  financialYearId: string;
  accountId: string;
  amount: number;
  reason: string;
}) {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().from("department_budget_requests").insert({
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    financial_year_id: input.financialYearId,
    account_id: input.accountId,
    proposed_amount_kes: input.amount,
    reason: input.reason.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function decideDepartmentBudgetRequest(input: {
  tenantId: string;
  requestId: string;
  approve: boolean;
  notes: string;
}) {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().rpc("decide_department_budget_request", {
    p_tenant_id: input.tenantId,
    p_request_id: input.requestId,
    p_approve: input.approve,
    p_decision_notes: input.notes,
  });
  if (error) throw new Error(error.message);
}

export async function listDepartmentBudgetRequestsForApproval(
  tenantId: string
): Promise<DepartmentBudgetApprovalRequest[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_department_budget_requests_for_approval", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentBudgetApprovalRequest[];
}

export async function listDepartmentAssetRequestsForApproval(
  tenantId: string
): Promise<DepartmentAssetApprovalRequest[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_department_asset_requests_for_approval", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as DepartmentAssetApprovalRequest[];
}

export async function createDepartmentPurchaseRequisition(input: {
  tenantId: string;
  departmentId: string;
  budgetLineId: string;
  planLineId: string | null;
  deliveryDate: string;
  justification: string;
  lines: Array<{
    description: string;
    specification: string;
    quantity: number;
    estimated_unit_cost_kes: number;
    justification: string;
  }>;
}): Promise<string> {
  assertTenantContext(input.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_purchase_requisition", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_budget_line_id: input.budgetLineId,
    p_plan_line_id: input.planLineId,
    p_required_delivery_date: input.deliveryDate,
    p_justification: input.justification.trim(),
    p_lines: input.lines,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("Purchase requisition creation returned no requisition ID.");
  return data;
}

export async function submitDepartmentPurchaseRequisition(input: {
  tenantId: string;
  departmentId: string;
  requisitionId: string;
}): Promise<string> {
  assertTenantContext(input.tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_department_purchase_requisition", {
    p_tenant_id: input.tenantId,
    p_department_id: input.departmentId,
    p_requisition_id: input.requisitionId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The purchase requisition approval request returned no request ID.");
  return data;
}

export async function createDepartmentAssetRequest(input: {
  tenantId: string;
  departmentId: string;
  requestType: string;
  inventoryItemId: string | null;
  itemReference: string;
  details: string;
  quantity: number;
  priority: string;
}) {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().from("department_asset_requests").insert({
    tenant_id: input.tenantId,
    department_id: input.departmentId,
    request_type: input.requestType,
    inventory_item_id: input.inventoryItemId,
    item_reference: input.itemReference.trim(),
    details: input.details.trim(),
    quantity: input.quantity,
    priority: input.priority,
  });
  if (error) throw new Error(error.message);
}

export async function decideDepartmentAssetRequest(input: {
  tenantId: string;
  requestId: string;
  status: string;
  notes: string;
}) {
  assertTenantContext(input.tenantId);
  const { error } = await getSupabaseClient().rpc("decide_department_asset_request", {
    p_tenant_id: input.tenantId,
    p_request_id: input.requestId,
    p_status: input.status,
    p_decision_notes: input.notes,
  });
  if (error) throw new Error(error.message);
}
