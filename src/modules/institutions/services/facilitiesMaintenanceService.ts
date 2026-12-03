import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface MaintenanceFacilityRow {
  id: string;
  code: string;
  name: string;
  facility_type: string;
  campus_id: string;
  campus_name: string;
  capacity: number;
  is_active: boolean;
}

export interface MaintenanceStaffRow {
  id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  job_title: string;
}

export interface MaintenanceInventoryItemRow {
  id: string;
  item_code: string;
  name: string;
  unit_of_measure: string;
  quantity_on_hand: number;
  facility_id: string | null;
}

export interface FacilityServiceRequestRow {
  id: string;
  facility_id: string;
  facility_name: string;
  facility_code: string;
  campus_name: string;
  request_type: "repair" | "inspection" | "preventive" | "safety" | "cleaning" | "other";
  priority: "low" | "normal" | "high" | "urgent";
  description: string;
  status: "reported" | "inspected" | "work_order_created" | "in_progress" | "completed" | "cancelled";
  reported_by: string;
  reported_at: string;
  updated_at: string;
  inspection_count: number;
  latest_inspection: {
    id: string;
    risk_level: "low" | "medium" | "high" | "critical";
    condition_summary: string;
    findings: string;
    recommendation: string;
    inspected_by_staff_id: string | null;
    inspected_at: string;
  } | null;
}

export interface FacilityInspectionRow {
  id: string;
  service_request_id: string;
  facility_name: string;
  facility_code: string;
  risk_level: "low" | "medium" | "high" | "critical";
  condition_summary: string;
  findings: string;
  recommendation: string;
  inspected_by_staff_id: string | null;
  inspected_by: string;
  inspected_at: string;
}

export interface FacilityWorkOrderRow {
  id: string;
  service_request_id: string;
  work_order_number: string;
  facility_id: string;
  facility_name: string;
  facility_code: string;
  request_type: string;
  request_description: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "open" | "assigned" | "in_progress" | "completed" | "cancelled";
  assigned_staff_id: string | null;
  assigned_staff_name: string;
  scheduled_for: string | null;
  estimated_cost_kes: number;
  actual_cost_kes: number | null;
  completion_report: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface FacilityWorkOrderHistoryRow {
  id: string;
  work_order_id: string;
  work_order_number: string;
  status: FacilityWorkOrderRow["status"];
  assigned_staff_id: string | null;
  assigned_staff_name: string;
  note: string;
  cost_kes: number | null;
  actor_user_id: string;
  created_at: string;
}

export interface FacilityWorkOrderMaterialRow {
  id: string;
  work_order_id: string;
  work_order_number: string;
  inventory_item_id: string;
  item_code: string;
  item_name: string;
  unit_of_measure: string;
  quantity_requested: number;
  quantity_issued: number | null;
  unit_cost_kes: number;
  material_cost_kes: number;
  status: "pending" | "issued" | "rejected" | "cancelled";
  stock_movement_id: string;
  recorded_at: string;
}

export interface FacilitiesMaintenanceDashboard {
  facilities: MaintenanceFacilityRow[];
  staff: MaintenanceStaffRow[];
  inventory_items: MaintenanceInventoryItemRow[];
  requests: FacilityServiceRequestRow[];
  inspections: FacilityInspectionRow[];
  work_orders: FacilityWorkOrderRow[];
  work_order_history: FacilityWorkOrderHistoryRow[];
  materials: FacilityWorkOrderMaterialRow[];
}

async function facilitiesMutation<T>(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    p_tenant_id: tenantId,
    ...params,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

async function facilitiesId(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown>
): Promise<string> {
  const id = await facilitiesMutation<unknown>(tenantId, functionName, params);
  if (typeof id !== "string") throw new Error(`${functionName} returned no record ID.`);
  return id;
}

export async function getFacilitiesMaintenanceDashboard(
  tenantId: string
): Promise<FacilitiesMaintenanceDashboard> {
  const result = await facilitiesMutation<FacilitiesMaintenanceDashboard>(
    tenantId,
    "get_facilities_maintenance_dashboard"
  );
  if (!result || !Array.isArray(result.facilities) || !Array.isArray(result.requests)
      || !Array.isArray(result.inspections) || !Array.isArray(result.work_orders)
      || !Array.isArray(result.work_order_history) || !Array.isArray(result.materials)
      || !Array.isArray(result.staff) || !Array.isArray(result.inventory_items)) {
    throw new Error("Facilities dashboard returned an invalid response.");
  }
  return result;
}

export const createFacilityServiceRequest = (
  tenantId: string,
  input: {
    facilityId: string;
    requestType: FacilityServiceRequestRow["request_type"];
    priority: FacilityServiceRequestRow["priority"];
    description: string;
  }
) => facilitiesId(tenantId, "create_facility_service_request", {
  p_facility_id: input.facilityId,
  p_request_type: input.requestType,
  p_priority: input.priority,
  p_description: input.description,
});

export const recordFacilityInspection = (
  tenantId: string,
  input: {
    serviceRequestId: string;
    riskLevel: FacilityInspectionRow["risk_level"];
    conditionSummary: string;
    findings: string;
    recommendation: string;
    inspectedByStaffId: string | null;
  }
) => facilitiesId(tenantId, "record_facility_inspection", {
  p_service_request_id: input.serviceRequestId,
  p_risk_level: input.riskLevel,
  p_condition_summary: input.conditionSummary,
  p_findings: input.findings,
  p_recommendation: input.recommendation,
  p_inspected_by_staff_id: input.inspectedByStaffId,
});

export const createFacilityWorkOrder = (
  tenantId: string,
  input: {
    serviceRequestId: string;
    assignedStaffId: string | null;
    scheduledFor: string | null;
    estimatedCostKes: number;
    openingNote: string;
  }
) => facilitiesId(tenantId, "create_facility_work_order", {
  p_service_request_id: input.serviceRequestId,
  p_assigned_staff_id: input.assignedStaffId,
  p_scheduled_for: input.scheduledFor,
  p_estimated_cost_kes: input.estimatedCostKes,
  p_opening_note: input.openingNote,
});

export const updateFacilityWorkOrder = (
  tenantId: string,
  input: {
    workOrderId: string;
    status: FacilityWorkOrderRow["status"];
    assignedStaffId: string | null;
    actualCostKes: number | null;
    note: string;
  }
) => facilitiesMutation<void>(tenantId, "update_facility_work_order", {
  p_work_order_id: input.workOrderId,
  p_status: input.status,
  p_assigned_staff_id: input.assignedStaffId,
  p_actual_cost_kes: input.actualCostKes,
  p_note: input.note,
});

export const submitFacilityMaterialIssue = (
  tenantId: string,
  input: {
    workOrderId: string;
    inventoryItemId: string;
    quantity: number;
    unitCostKes: number;
    reason: string;
  }
) => facilitiesId(tenantId, "submit_facility_material_issue", {
  p_work_order_id: input.workOrderId,
  p_inventory_item_id: input.inventoryItemId,
  p_quantity: input.quantity,
  p_unit_cost_kes: input.unitCostKes,
  p_reason: input.reason,
});
