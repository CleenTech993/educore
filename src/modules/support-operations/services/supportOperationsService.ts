import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface SportsFacility {
  id: string;
  facility_code: string;
  name: string;
  sport_type: string;
  location: string;
  capacity: number;
  is_active: boolean;
}

export interface SportsBooking {
  id: string;
  facility_id: string;
  facility_name: string;
  title: string;
  event_type: string;
  starts_at: string;
  ends_at: string;
  expected_participants: number;
  organizer: string;
  status: "requested" | "approved" | "rejected" | "cancelled" | "completed";
  decision_note: string | null;
  created_at: string;
}

export interface SportsDashboard {
  facilities: SportsFacility[];
  bookings: SportsBooking[];
}

export type SportsBookingDecision = Exclude<SportsBooking["status"], "requested">;

export interface FarmPlot {
  id: string;
  plot_code: string;
  name: string;
  area_size: number;
  area_unit: string;
  location: string;
  is_active: boolean;
}

export interface FarmCropCycle {
  id: string;
  plot_id: string;
  plot_name: string;
  crop_name: string;
  variety: string | null;
  planted_on: string;
  expected_harvest_on: string | null;
  status: "planned" | "planted" | "growing" | "harvested" | "closed" | "cancelled";
  created_at: string;
}

export interface FarmActivity {
  id: string;
  crop_cycle_id: string;
  crop_name: string;
  activity_type: string;
  activity_date: string;
  notes: string;
  quantity: number | null;
  quantity_unit: string | null;
  recorded_cost_kes: number | null;
  created_at: string;
}

export interface FarmDashboard {
  plots: FarmPlot[];
  cycles: FarmCropCycle[];
  activities: FarmActivity[];
}

export interface SupportServiceDefinition {
  id: string;
  service_code: string;
  name: string;
  description: string;
  is_enabled: boolean;
  configuration: Record<string, unknown>;
  created_at: string;
}

export interface SupportServiceRecord {
  id: string;
  service_id: string;
  record_type: string;
  title: string;
  description: string;
  status: "open" | "in_progress" | "completed" | "cancelled";
  priority: "low" | "normal" | "high" | "urgent";
  due_date: string | null;
  assigned_staff_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

export interface SupportServicesDashboard {
  services: SupportServiceDefinition[];
  records: SupportServiceRecord[];
}

async function operation<T>(
  tenantId: string,
  functionName: string,
  parameters: Record<string, unknown> = {}
): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    p_tenant_id: tenantId,
    ...parameters,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

export async function getSportsOperationsDashboard(tenantId: string): Promise<SportsDashboard> {
  const dashboard = await operation<SportsDashboard>(tenantId, "get_sports_operations_dashboard");
  if (!dashboard || !Array.isArray(dashboard.facilities) || !Array.isArray(dashboard.bookings)) {
    throw new Error("Sports operations returned an invalid response.");
  }
  return dashboard;
}

export const createSportsFacility = (tenantId: string, input: {
  facilityCode: string;
  name: string;
  sportType: string;
  location: string;
  capacity: number;
}) => operation<string>(tenantId, "create_sports_facility", {
  p_facility_code: input.facilityCode.trim(),
  p_name: input.name.trim(),
  p_sport_type: input.sportType.trim(),
  p_location: input.location.trim(),
  p_capacity: input.capacity,
});

export const bookSportsFacility = (tenantId: string, input: {
  facilityId: string;
  title: string;
  eventType: string;
  startsAt: string;
  endsAt: string;
  expectedParticipants: number;
  organizer: string;
}) => operation<string>(tenantId, "book_sports_facility", {
  p_facility_id: input.facilityId,
  p_title: input.title.trim(),
  p_event_type: input.eventType.trim(),
  p_starts_at: input.startsAt,
  p_ends_at: input.endsAt,
  p_expected_participants: input.expectedParticipants,
  p_organizer: input.organizer.trim(),
});

export const decideSportsFacilityBooking = (
  tenantId: string,
  bookingId: string,
  decision: SportsBookingDecision,
  note: string
) => operation<null>(tenantId, "decide_sports_facility_booking", {
  p_booking_id: bookingId,
  p_decision: decision,
  p_note: note.trim() || null,
});

export async function getFarmOperationsDashboard(tenantId: string): Promise<FarmDashboard> {
  const dashboard = await operation<FarmDashboard>(tenantId, "get_farm_operations_dashboard");
  if (!dashboard || !Array.isArray(dashboard.plots) || !Array.isArray(dashboard.cycles) || !Array.isArray(dashboard.activities)) {
    throw new Error("Farm operations returned an invalid response.");
  }
  return dashboard;
}

export const createFarmPlot = (tenantId: string, input: {
  plotCode: string;
  name: string;
  areaSize: number;
  areaUnit: string;
  location: string;
}) => operation<string>(tenantId, "create_farm_plot", {
  p_plot_code: input.plotCode.trim(),
  p_name: input.name.trim(),
  p_area_size: input.areaSize,
  p_area_unit: input.areaUnit.trim(),
  p_location: input.location.trim(),
});

export const createFarmCropCycle = (tenantId: string, input: {
  plotId: string;
  cropName: string;
  variety: string;
  plantedOn: string;
  expectedHarvestOn: string | null;
}) => operation<string>(tenantId, "create_farm_crop_cycle", {
  p_plot_id: input.plotId,
  p_crop_name: input.cropName.trim(),
  p_variety: input.variety.trim() || null,
  p_planted_on: input.plantedOn,
  p_expected_harvest_on: input.expectedHarvestOn,
});

export const recordFarmActivity = (tenantId: string, input: {
  cropCycleId: string;
  activityType: string;
  activityDate: string;
  notes: string;
  quantity: number | null;
  quantityUnit: string;
  recordedCostKes: number | null;
}) => operation<string>(tenantId, "record_farm_activity", {
  p_crop_cycle_id: input.cropCycleId,
  p_activity_type: input.activityType,
  p_activity_date: input.activityDate,
  p_notes: input.notes.trim(),
  p_quantity: input.quantity,
  p_quantity_unit: input.quantityUnit.trim() || null,
  p_recorded_cost_kes: input.recordedCostKes,
});

export async function getSupportServicesDashboard(tenantId: string): Promise<SupportServicesDashboard> {
  const dashboard = await operation<SupportServicesDashboard>(tenantId, "get_institution_support_services");
  if (!dashboard || !Array.isArray(dashboard.services) || !Array.isArray(dashboard.records)) {
    throw new Error("Support services returned an invalid response.");
  }
  return dashboard;
}

export const createSupportService = (tenantId: string, input: {
  code: string;
  name: string;
  description: string;
  configuration: Record<string, unknown>;
}) => operation<string>(tenantId, "create_institution_support_service", {
  p_service_code: input.code.trim(),
  p_name: input.name.trim(),
  p_description: input.description.trim(),
  p_configuration: input.configuration,
});

export const createSupportServiceRecord = (tenantId: string, input: {
  serviceId: string;
  recordType: string;
  title: string;
  description: string;
  priority: SupportServiceRecord["priority"];
  dueDate: string | null;
  assignedStaffId: string | null;
  details: Record<string, unknown>;
}) => operation<string>(tenantId, "create_institution_support_service_record", {
  p_service_id: input.serviceId,
  p_record_type: input.recordType.trim(),
  p_title: input.title.trim(),
  p_description: input.description.trim(),
  p_priority: input.priority,
  p_due_date: input.dueDate,
  p_assigned_staff_id: input.assignedStaffId,
  p_details: input.details,
});

export const updateSupportServiceRecord = (tenantId: string, record: SupportServiceRecord) =>
  operation<null>(tenantId, "update_institution_support_service_record", {
    p_record_id: record.id,
    p_status: record.status,
    p_priority: record.priority,
    p_due_date: record.due_date,
    p_assigned_staff_id: record.assigned_staff_id,
    p_details: record.details,
  });
