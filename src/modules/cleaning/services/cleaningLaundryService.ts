import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface CleaningZone {
  id: string;
  campus_id: string;
  campus_name: string;
  facility_id: string | null;
  facility_name: string | null;
  name: string;
  location_details: string | null;
  is_active: boolean;
}

export interface CleaningChecklistItem {
  id: string;
  position: number;
  item_text: string;
  is_done: boolean;
  note: string | null;
}

export interface CleaningSchedule {
  id: string;
  zone_id: string;
  zone_name: string;
  title: string;
  frequency: "daily" | "weekly" | "fortnightly" | "monthly" | "one_off";
  starts_on: string;
  due_time: string | null;
  is_active: boolean;
  checklist_items: CleaningChecklistItem[];
}

export interface CleaningAssignment {
  id: string;
  schedule_id: string;
  zone_id: string;
  zone_name: string;
  schedule_title: string;
  staff_id: string;
  staff_name: string;
  scheduled_for: string;
  status: "assigned" | "in_progress" | "completed" | "verified" | "missed";
  completion_note: string | null;
  verification_note: string | null;
  checklist_items: CleaningChecklistItem[];
}

export interface CleaningDashboard {
  campuses: Array<{ id: string; name: string }>;
  facilities: Array<{ id: string; name: string; campus_id: string }>;
  zones: CleaningZone[];
  schedules: CleaningSchedule[];
  assignments: CleaningAssignment[];
  staff: Array<{ id: string; staff_number: string; first_name: string; last_name: string }>;
  inventory_items: Array<{ id: string; item_code: string; name: string; unit_of_measure: string; quantity_on_hand?: number }>;
  supplies: Array<Record<string, unknown> & { id: string; item_code: string; item_name: string }>;
  waste_records: Array<Record<string, unknown> & { id: string; zone_name: string }>;
  inspections: Array<Record<string, unknown> & { id: string; zone_name: string }>;
}

export interface LaundryRequest {
  id: string;
  request_number: string;
  requester_name: string;
  requester_type: "student" | "staff" | "department" | "other";
  items_summary: string;
  quantity: number;
  due_date: string | null;
  charge_rate_id: string | null;
  charge_code: string | null;
  charge_amount_kes: number;
  status: "received" | "sorted" | "processing" | "ready" | "returned" | "cancelled";
  created_at: string;
}

export interface LaundryBatch {
  id: string;
  batch_number: string;
  batch_date: string;
  status: "open" | "processing" | "complete" | "cancelled";
  request_count: number;
}

export interface LaundryChargeRate {
  id: string;
  code: string;
  description: string;
  amount_kes: number;
  is_active: boolean;
}

export interface LaundryDashboard {
  requests: LaundryRequest[];
  batches: LaundryBatch[];
  movements: Array<Record<string, unknown> & { id: string; movement_type: "issue" | "return" | "damage" | "missing" }>;
  charge_rates: LaundryChargeRate[];
  inventory_items: Array<{ id: string; item_code: string; name: string; unit_of_measure: string }>;
}

async function rpc<T>(tenantId: string, name: string, params: Record<string, unknown> = {}): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(name, { p_tenant_id: tenantId, ...params });
  if (error) throw new Error(error.message);
  return data as T;
}

async function rpcId(tenantId: string, name: string, params: Record<string, unknown>): Promise<string> {
  const id = await rpc<unknown>(tenantId, name, params);
  if (typeof id !== "string") throw new Error(`${name} returned no record ID.`);
  return id;
}

export async function getCleaningDashboard(tenantId: string): Promise<CleaningDashboard> {
  const result = await rpc<CleaningDashboard>(tenantId, "get_cleaning_dashboard");
  if (!result || !Array.isArray(result.zones) || !Array.isArray(result.schedules)
      || !Array.isArray(result.assignments) || !Array.isArray(result.supplies)
      || !Array.isArray(result.waste_records) || !Array.isArray(result.inspections)) {
    throw new Error("Cleaning dashboard returned an invalid response.");
  }
  return result;
}

export const createCleaningZone = (tenantId: string, input: {
  campusId: string;
  facilityId: string | null;
  name: string;
  locationDetails: string;
}) => rpcId(tenantId, "create_cleaning_zone", {
  p_campus_id: input.campusId,
  p_facility_id: input.facilityId,
  p_name: input.name.trim(),
  p_location_details: input.locationDetails.trim() || null,
});

export const createCleaningSchedule = (tenantId: string, input: {
  zoneId: string;
  title: string;
  frequency: CleaningSchedule["frequency"];
  startsOn: string;
  dueTime: string | null;
  checklistItems: string[];
}) => rpcId(tenantId, "create_cleaning_schedule", {
  p_zone_id: input.zoneId,
  p_title: input.title.trim(),
  p_frequency: input.frequency,
  p_starts_on: input.startsOn,
  p_due_time: input.dueTime,
  p_checklist_items: input.checklistItems.map((item) => item.trim()).filter(Boolean),
});

export const assignCleaningSchedule = (tenantId: string, input: {
  scheduleId: string;
  staffId: string;
  scheduledFor: string;
}) => rpcId(tenantId, "assign_cleaning_schedule", {
  p_schedule_id: input.scheduleId,
  p_staff_id: input.staffId,
  p_scheduled_for: input.scheduledFor,
});

export const setCleaningAssignmentCheck = (tenantId: string, input: {
  assignmentId: string;
  checklistItemId: string;
  isDone: boolean;
  note: string;
}) => rpc<void>(tenantId, "set_cleaning_assignment_check", {
  p_assignment_id: input.assignmentId,
  p_checklist_item_id: input.checklistItemId,
  p_is_done: input.isDone,
  p_note: input.note.trim() || null,
});

export const completeCleaningAssignment = (tenantId: string, assignmentId: string, completionNote: string) =>
  rpc<void>(tenantId, "complete_cleaning_assignment", {
    p_assignment_id: assignmentId,
    p_completion_note: completionNote.trim(),
  });

export const verifyCleaningAssignment = (tenantId: string, assignmentId: string, verificationNote: string) =>
  rpc<void>(tenantId, "verify_cleaning_assignment", {
    p_assignment_id: assignmentId,
    p_verification_note: verificationNote.trim(),
  });

export const recordCleaningSupplyUsage = (tenantId: string, input: {
  assignmentId: string;
  inventoryItemId: string;
  quantity: number;
  note: string;
}) => rpcId(tenantId, "record_cleaning_supply_usage", {
  p_assignment_id: input.assignmentId,
  p_inventory_item_id: input.inventoryItemId,
  p_quantity: input.quantity,
  p_note: input.note.trim() || null,
});

export const recordCleaningWaste = (tenantId: string, input: {
  zoneId: string;
  assignmentId: string | null;
  wasteType: string;
  quantity: number;
  unit: string;
  disposalMethod: string;
  note: string;
}) => rpcId(tenantId, "record_cleaning_waste", {
  p_zone_id: input.zoneId,
  p_assignment_id: input.assignmentId,
  p_waste_type: input.wasteType,
  p_quantity: input.quantity,
  p_unit: input.unit.trim(),
  p_disposal_method: input.disposalMethod.trim(),
  p_note: input.note.trim() || null,
});

export const recordCleaningInspection = (tenantId: string, input: {
  zoneId: string;
  assignmentId: string | null;
  inspectorStaffId: string | null;
  score: number;
  findings: string;
  correctiveAction: string;
  followUpDate: string | null;
}) => rpcId(tenantId, "record_cleaning_inspection", {
  p_zone_id: input.zoneId,
  p_assignment_id: input.assignmentId,
  p_inspector_staff_id: input.inspectorStaffId,
  p_score: input.score,
  p_findings: input.findings.trim(),
  p_corrective_action: input.correctiveAction.trim() || null,
  p_follow_up_date: input.followUpDate || null,
});

export async function getLaundryDashboard(tenantId: string): Promise<LaundryDashboard> {
  const result = await rpc<LaundryDashboard>(tenantId, "get_laundry_dashboard");
  if (!result || !Array.isArray(result.requests) || !Array.isArray(result.batches)
      || !Array.isArray(result.movements) || !Array.isArray(result.charge_rates)) {
    throw new Error("Laundry dashboard returned an invalid response.");
  }
  return result;
}

export const setLaundryChargeRate = (tenantId: string, input: {
  rateId: string | null;
  code: string;
  description: string;
  amountKes: number;
  isActive: boolean;
}) => rpcId(tenantId, "set_laundry_charge_rate", {
  p_rate_id: input.rateId,
  p_code: input.code.trim(),
  p_description: input.description.trim(),
  p_amount_kes: input.amountKes,
  p_is_active: input.isActive,
});

export const createLaundryRequest = (tenantId: string, input: {
  requesterName: string;
  requesterType: LaundryRequest["requester_type"];
  itemsSummary: string;
  quantity: number;
  dueDate: string | null;
  chargeRateId: string | null;
}) => rpcId(tenantId, "create_laundry_request", {
  p_requester_name: input.requesterName.trim(),
  p_requester_type: input.requesterType,
  p_items_summary: input.itemsSummary.trim(),
  p_quantity: input.quantity,
  p_due_date: input.dueDate,
  p_charge_rate_id: input.chargeRateId,
});

export const updateLaundryRequestStatus = (tenantId: string, requestId: string, status: LaundryRequest["status"]) =>
  rpc<void>(tenantId, "update_laundry_request_status", { p_request_id: requestId, p_status: status });

export const createLaundryBatch = (tenantId: string, input: {
  requestIds: string[];
  batchDate: string;
  note: string;
}) => rpcId(tenantId, "create_laundry_batch", {
  p_request_ids: input.requestIds,
  p_batch_date: input.batchDate,
  p_note: input.note.trim() || null,
});

export const updateLaundryBatchStatus = (tenantId: string, batchId: string, status: LaundryBatch["status"]) =>
  rpc<void>(tenantId, "update_laundry_batch_status", { p_batch_id: batchId, p_status: status });

export const recordLaundryLinenMovement = (tenantId: string, input: {
  requestId: string | null;
  batchId: string | null;
  inventoryItemId: string | null;
  movementType: "issue" | "return" | "damage" | "missing";
  quantity: number;
  chargeRateId: string | null;
  note: string;
}) => rpcId(tenantId, "record_laundry_linen_movement", {
  p_request_id: input.requestId,
  p_batch_id: input.batchId,
  p_inventory_item_id: input.inventoryItemId,
  p_movement_type: input.movementType,
  p_quantity: input.quantity,
  p_charge_rate_id: input.chargeRateId,
  p_note: input.note.trim() || null,
});
