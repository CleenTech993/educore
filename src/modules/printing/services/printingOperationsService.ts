import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export type PrintingServiceCode = "printing" | "photocopy" | "binding" | "stationery";
export type PrintingJobStatus = "submitted" | "queued" | "in_progress" | "completed" | "collected" | "cancelled";

export interface PrintingServiceRate {
  id: string;
  service_code: PrintingServiceCode;
  description: string;
  unit: string;
  rate_kes: number;
  inventory_item_id: string | null;
  stock_quantity_per_unit: number;
  is_active: boolean;
}

export interface PrintingJob {
  id: string;
  job_number: string;
  requester_name: string;
  department_name: string | null;
  status: PrintingJobStatus;
  total_amount_kes: number;
  submitted_at: string;
}

export interface PrintingJobLine {
  id: string;
  job_id: string;
  service_code: PrintingServiceCode;
  description: string;
  quantity: number;
  unit_rate_kes: number;
  line_total_kes: number;
  inventory_item_id: string | null;
  stock_quantity: number;
}

export interface PrintingStockRequest {
  id: string;
  job_id: string;
  inventory_item_id: string;
  quantity_requested: number;
  status: "requested" | "issued" | "cancelled";
  stock_movement_id: string | null;
}

export interface PrintingInventoryItem {
  id: string;
  item_code: string;
  name: string;
  unit_of_measure: string;
  quantity_on_hand: number;
}

export interface PrintingMonthlyJobs {
  month: string;
  job_count: number;
  operational_value_kes: number;
}

export interface PrintingDashboard {
  rates: PrintingServiceRate[];
  jobs: PrintingJob[];
  lines: PrintingJobLine[];
  stock_requests: PrintingStockRequest[];
  inventory_items: PrintingInventoryItem[];
  monthly_jobs: PrintingMonthlyJobs[];
}

async function operation<T>(tenantId: string, name: string, args: Record<string, unknown> = {}): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(name, { p_tenant_id: tenantId, ...args });
  if (error) throw new Error(error.message);
  return data as T;
}

export async function getPrintingDashboard(tenantId: string): Promise<PrintingDashboard> {
  const result = await operation<PrintingDashboard>(tenantId, "get_printing_dashboard");
  if (!result || !Array.isArray(result.rates) || !Array.isArray(result.jobs)
      || !Array.isArray(result.lines) || !Array.isArray(result.stock_requests)
      || !Array.isArray(result.inventory_items) || !Array.isArray(result.monthly_jobs)) {
    throw new Error("Printing dashboard returned an invalid response.");
  }
  return result;
}

export const createPrintingServiceRate = (tenantId: string, input: {
  serviceCode: PrintingServiceCode; description: string; unit: string; rateKes: number;
  inventoryItemId?: string | null; stockQuantityPerUnit?: number;
}) => operation<string>(tenantId, "create_printing_service_rate", {
  p_service_code: input.serviceCode, p_description: input.description.trim(),
  p_unit: input.unit.trim(), p_rate_kes: input.rateKes,
  p_inventory_item_id: input.inventoryItemId ?? null,
  p_stock_quantity_per_unit: input.stockQuantityPerUnit ?? 0,
});

export const updatePrintingServiceRate = (tenantId: string, input: {
  rateId: string; rateKes: number; inventoryItemId: string | null;
  stockQuantityPerUnit: number; isActive: boolean;
}) => operation<void>(tenantId, "update_printing_service_rate", {
  p_rate_id: input.rateId, p_rate_kes: input.rateKes,
  p_inventory_item_id: input.inventoryItemId,
  p_stock_quantity_per_unit: input.stockQuantityPerUnit,
  p_is_active: input.isActive,
});

export const createPrintingJob = (tenantId: string, input: {
  requesterName: string; requesterReference: string; departmentName: string;
  description: string; lines: Array<{ rate_id: string; quantity: number }>;
}) => operation<string>(tenantId, "create_printing_job", {
  p_requester_name: input.requesterName.trim(), p_requester_reference: input.requesterReference.trim(),
  p_department_name: input.departmentName.trim(), p_description: input.description.trim(),
  p_lines: input.lines,
});

export const updatePrintingJobStatus = (tenantId: string, jobId: string, status: PrintingJobStatus) =>
  operation<void>(tenantId, "update_printing_job_status", { p_job_id: jobId, p_status: status });

export const linkPrintingStockIssue = (tenantId: string, requestId: string, stockMovementId: string) =>
  operation<void>(tenantId, "link_printing_stock_issue", {
    p_request_id: requestId, p_stock_movement_id: stockMovementId,
  });
