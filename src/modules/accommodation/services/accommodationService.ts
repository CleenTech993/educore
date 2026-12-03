import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface HostelBlockRow {
  id: string;
  tenant_id: string;
  campus_id: string;
  campus_name: string;
  code: string;
  name: string;
  gender_restriction: "male" | "female" | "mixed";
}

export interface HostelRoomRow {
  id: string;
  hostel_block_id: string;
  block_name: string;
  block_code: string;
  room_number: string;
  floor_number: number;
  bed_capacity: number;
  term_fee_kes: number;
  status: "available" | "maintenance" | "closed";
}

export interface HostelBedRow {
  id: string;
  room_id: string;
  room_number: string;
  block_id: string;
  block_name: string;
  bed_code: string;
  is_occupied: boolean;
  is_available: boolean;
}

export interface HostelTermRow {
  id: string;
  code: string;
  name: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

export interface HostelCampusRow {
  id: string;
  code: string;
  name: string;
}

export interface HostelStaffRow {
  id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  job_title: string;
}

export interface HostelStudentRow {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  gender: string;
}

export interface HostelApplicationRow {
  id: string;
  student_id: string;
  student_name: string;
  admission_number: string;
  gender: string;
  academic_term_id: string;
  term_name: string;
  preferred_block_id: string | null;
  preferred_block_name: string | null;
  applicant_notes: string | null;
  status: "submitted" | "approved" | "rejected" | "withdrawn";
  submitted_at: string;
  decision_note: string | null;
}

export interface HostelAllocationRow {
  id: string;
  student_id: string;
  student_name: string;
  admission_number: string;
  gender: string;
  academic_term_id: string;
  term_name: string;
  bed_id: string;
  bed_code: string;
  room_id: string;
  room_number: string;
  block_name: string;
  status: "pending" | "approved" | "checked_in" | "checked_out" | "rejected";
  allocated_at: string;
  checked_out_at: string | null;
  hostel_invoice_id: string | null;
  invoice_number: string | null;
  invoice_amount_kes: number | null;
  invoice_balance_kes: number | null;
  invoice_status: "unpaid" | "partial" | "paid" | "void" | null;
}

export interface HostelTransferRow {
  id: string;
  allocation_id: string;
  student_name: string;
  admission_number: string;
  from_bed_code: string;
  from_room_number: string;
  to_bed_id: string;
  to_bed_code: string;
  to_room_number: string;
  to_block_name: string;
  status: "requested" | "completed" | "rejected" | "cancelled";
  reason: string;
  decision_note: string | null;
  requested_at: string;
}

export interface HostelMaintenanceRow {
  id: string;
  room_id: string | null;
  room_number: string | null;
  bed_id: string | null;
  bed_code: string | null;
  block_name: string | null;
  category: string;
  description: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "open" | "assigned" | "in_progress" | "completed" | "cancelled";
  assigned_staff_id: string | null;
  estimated_cost_kes: number;
  actual_cost_kes: number | null;
  resolution_note: string | null;
  reported_at: string;
  completed_at: string | null;
}

export interface HostelClearanceRow {
  id: string;
  allocation_id: string;
  student_name: string;
  admission_number: string;
  bed_code: string;
  room_number: string;
  block_name: string;
  room_inspected: boolean;
  key_returned: boolean;
  fees_cleared: boolean;
  status: "pending" | "hold" | "cleared";
  notes: string | null;
  updated_at: string;
}

export interface AccommodationDashboard {
  blocks: HostelBlockRow[];
  rooms: HostelRoomRow[];
  beds: HostelBedRow[];
  applications: HostelApplicationRow[];
  allocations: HostelAllocationRow[];
  transfers: HostelTransferRow[];
  maintenance: HostelMaintenanceRow[];
  clearances: HostelClearanceRow[];
  terms: HostelTermRow[];
  campuses: HostelCampusRow[];
  students: HostelStudentRow[];
  staff: HostelStaffRow[];
}

async function accommodationMutation<T>(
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

async function accommodationId(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown>
): Promise<string> {
  const id = await accommodationMutation<unknown>(tenantId, functionName, params);
  if (typeof id !== "string") throw new Error(`${functionName} returned no record ID.`);
  return id;
}

export async function getAccommodationDashboard(tenantId: string): Promise<AccommodationDashboard> {
  const result = await accommodationMutation<AccommodationDashboard>(
    tenantId,
    "get_accommodation_dashboard"
  );
  if (!result || !Array.isArray(result.blocks) || !Array.isArray(result.allocations)
      || !Array.isArray(result.rooms) || !Array.isArray(result.beds)
      || !Array.isArray(result.applications) || !Array.isArray(result.transfers)
      || !Array.isArray(result.maintenance) || !Array.isArray(result.clearances)
      || !Array.isArray(result.terms) || !Array.isArray(result.campuses)
      || !Array.isArray(result.students) || !Array.isArray(result.staff)) {
    throw new Error("Accommodation dashboard returned an invalid response.");
  }
  return result;
}

export const createHostelBlock = (
  tenantId: string,
  input: { campusId: string; code: string; name: string; genderRestriction: HostelBlockRow["gender_restriction"] }
) => accommodationId(tenantId, "create_hostel_block", {
  p_campus_id: input.campusId,
  p_code: input.code,
  p_name: input.name,
  p_gender_restriction: input.genderRestriction,
});

export const createHostelRoom = (
  tenantId: string,
  input: {
    blockId: string;
    roomNumber: string;
    floorNumber: number;
    bedCapacity: number;
    termFeeKes: number;
  }
) => accommodationId(tenantId, "create_hostel_room", {
  p_block_id: input.blockId,
  p_room_number: input.roomNumber,
  p_floor_number: input.floorNumber,
  p_bed_capacity: input.bedCapacity,
  p_term_fee_kes: input.termFeeKes,
});

export const createHostelBed = (tenantId: string, roomId: string, bedCode: string) =>
  accommodationId(tenantId, "create_hostel_bed", { p_room_id: roomId, p_bed_code: bedCode });

export const updateHostelRoom = (
  tenantId: string,
  input: { roomId: string; status: HostelRoomRow["status"]; termFeeKes: number }
) => accommodationMutation<void>(tenantId, "update_hostel_room", {
  p_room_id: input.roomId,
  p_status: input.status,
  p_term_fee_kes: input.termFeeKes,
});

export const submitHostelApplication = (
  tenantId: string,
  input: { studentId: string; termId: string; preferredBlockId: string | null; notes: string }
) => accommodationId(tenantId, "submit_hostel_application", {
  p_student_id: input.studentId,
  p_term_id: input.termId,
  p_preferred_block_id: input.preferredBlockId,
  p_applicant_notes: input.notes,
});

export const decideHostelApplication = (
  tenantId: string,
  input: { applicationId: string; decision: "approved" | "rejected"; bedId: string | null; note: string }
) => accommodationMutation<string | null>(tenantId, "decide_hostel_application", {
  p_application_id: input.applicationId,
  p_decision: input.decision,
  p_bed_id: input.bedId,
  p_decision_note: input.note,
});

export const checkInHostelAllocation = (tenantId: string, allocationId: string) =>
  accommodationMutation<void>(tenantId, "check_in_hostel_allocation", { p_allocation_id: allocationId });

export const checkOutHostelAllocation = (tenantId: string, allocationId: string) =>
  accommodationMutation<void>(tenantId, "check_out_hostel_allocation", { p_allocation_id: allocationId });

export const requestHostelTransfer = (
  tenantId: string,
  input: { allocationId: string; targetBedId: string; reason: string }
) => accommodationId(tenantId, "request_hostel_transfer", {
  p_allocation_id: input.allocationId,
  p_target_bed_id: input.targetBedId,
  p_reason: input.reason,
});

export const decideHostelTransfer = (
  tenantId: string,
  input: { transferId: string; approve: boolean; note: string }
) => accommodationMutation<string | null>(tenantId, "decide_hostel_transfer", {
  p_transfer_id: input.transferId,
  p_approve: input.approve,
  p_decision_note: input.note,
});

export const createHostelMaintenanceRequest = (
  tenantId: string,
  input: {
    roomId: string | null;
    bedId: string | null;
    category: string;
    description: string;
    priority: HostelMaintenanceRow["priority"];
    estimatedCostKes: number;
  }
) => accommodationId(tenantId, "create_hostel_maintenance_request", {
  p_room_id: input.roomId,
  p_bed_id: input.bedId,
  p_category: input.category,
  p_description: input.description,
  p_priority: input.priority,
  p_estimated_cost_kes: input.estimatedCostKes,
});

export const updateHostelMaintenanceRequest = (
  tenantId: string,
  input: {
    requestId: string;
    status: Exclude<HostelMaintenanceRow["status"], "open">;
    assignedStaffId: string | null;
    actualCostKes: number | null;
    resolutionNote: string;
  }
) => accommodationMutation<void>(tenantId, "update_hostel_maintenance_request", {
  p_request_id: input.requestId,
  p_status: input.status,
  p_assigned_staff_id: input.assignedStaffId,
  p_actual_cost_kes: input.actualCostKes,
  p_resolution_note: input.resolutionNote,
});

export const updateHostelClearance = (
  tenantId: string,
  input: {
    allocationId: string;
    roomInspected: boolean;
    keyReturned: boolean;
    feesCleared: boolean;
    status: HostelClearanceRow["status"];
    notes: string;
  }
) => accommodationId(tenantId, "update_hostel_clearance", {
  p_allocation_id: input.allocationId,
  p_room_inspected: input.roomInspected,
  p_key_returned: input.keyReturned,
  p_fees_cleared: input.feesCleared,
  p_status: input.status,
  p_notes: input.notes,
});
