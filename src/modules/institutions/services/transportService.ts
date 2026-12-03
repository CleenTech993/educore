import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface TransportVehicleRow {
  id: string;
  registration_number: string;
  make: string;
  model: string;
  seat_capacity: number;
  odometer_km: number;
  status: "active" | "maintenance" | "retired";
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface TransportStaffRow {
  id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  job_title: string;
}

export interface TransportTripRow {
  id: string;
  requester_staff_id: string;
  requester_name: string;
  purpose: string;
  origin: string;
  destination: string;
  passenger_count: number;
  planned_departure_at: string;
  planned_return_at: string;
  status: "requested" | "approved" | "rejected" | "in_progress" | "completed" | "cancelled";
  decision_note: string | null;
  cancellation_note: string | null;
  cancelled_at: string | null;
  vehicle_id: string | null;
  registration_number: string | null;
  driver_staff_id: string | null;
  driver_name: string | null;
  departure_odometer_km: number | null;
  return_odometer_km: number | null;
  requested_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface TransportFuelRecordRow {
  id: string;
  vehicle_id: string;
  registration_number: string;
  trip_id: string | null;
  recorded_at: string;
  odometer_km: number;
  fuel_type: "petrol" | "diesel" | "electric_charge" | "other";
  quantity: number;
  total_cost_kes: number;
  vendor: string;
  receipt_reference: string;
  notes: string;
  recorded_by: string;
}

export interface TransportMaintenanceRow {
  id: string;
  vehicle_id: string;
  registration_number: string;
  service_date: string;
  service_type: string;
  odometer_km: number;
  cost_kes: number;
  vendor: string;
  notes: string;
  recorded_by: string;
  created_at: string;
}

export interface TransportUtilizationRow {
  vehicle_id: string;
  registration_number: string;
  completed_trips_30d: number;
  distance_km_30d: number;
  fuel_cost_kes_30d: number;
  active_trips: number;
}

export interface TransportDashboard {
  vehicles: TransportVehicleRow[];
  staff: TransportStaffRow[];
  trips: TransportTripRow[];
  fuel_records: TransportFuelRecordRow[];
  maintenance: TransportMaintenanceRow[];
  utilization: TransportUtilizationRow[];
}

async function transportMutation<T>(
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

async function transportId(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown>
): Promise<string> {
  const id = await transportMutation<unknown>(tenantId, functionName, params);
  if (typeof id !== "string") throw new Error(`${functionName} returned no record ID.`);
  return id;
}

export async function getTransportDashboard(tenantId: string): Promise<TransportDashboard> {
  const result = await transportMutation<TransportDashboard>(tenantId, "get_transport_dashboard");
  if (!result || !Array.isArray(result.vehicles) || !Array.isArray(result.staff)
      || !Array.isArray(result.trips) || !Array.isArray(result.fuel_records)
      || !Array.isArray(result.maintenance) || !Array.isArray(result.utilization)) {
    throw new Error("Transport dashboard returned an invalid response.");
  }
  return result;
}

export const createTransportVehicle = (
  tenantId: string,
  input: {
    registrationNumber: string;
    make: string;
    model: string;
    seatCapacity: number;
    odometerKm: number;
    notes: string;
  }
) => transportId(tenantId, "create_transport_vehicle", {
  p_registration_number: input.registrationNumber,
  p_make: input.make,
  p_model: input.model,
  p_seat_capacity: input.seatCapacity,
  p_odometer_km: input.odometerKm,
  p_notes: input.notes,
});

export const updateTransportVehicleStatus = (
  tenantId: string,
  input: { vehicleId: string; status: TransportVehicleRow["status"]; note: string }
) => transportMutation<void>(tenantId, "update_transport_vehicle_status", {
  p_vehicle_id: input.vehicleId,
  p_status: input.status,
  p_note: input.note,
});

export const createTransportTripRequest = (
  tenantId: string,
  input: {
    requesterStaffId: string;
    purpose: string;
    origin: string;
    destination: string;
    passengerCount: number;
    plannedDepartureAt: string;
    plannedReturnAt: string;
  }
) => transportId(tenantId, "create_transport_trip_request", {
  p_requester_staff_id: input.requesterStaffId,
  p_purpose: input.purpose,
  p_origin: input.origin,
  p_destination: input.destination,
  p_passenger_count: input.passengerCount,
  p_planned_departure_at: input.plannedDepartureAt,
  p_planned_return_at: input.plannedReturnAt,
});

export const decideTransportTrip = (
  tenantId: string,
  input: {
    tripId: string;
    approve: boolean;
    vehicleId: string | null;
    driverStaffId: string | null;
    decisionNote: string;
  }
) => transportMutation<void>(tenantId, "decide_transport_trip", {
  p_trip_id: input.tripId,
  p_approve: input.approve,
  p_vehicle_id: input.vehicleId,
  p_driver_staff_id: input.driverStaffId,
  p_decision_note: input.decisionNote,
});

export const startTransportTrip = (
  tenantId: string,
  input: { tripId: string; departureOdometerKm: number; note: string }
) => transportMutation<void>(tenantId, "start_transport_trip", {
  p_trip_id: input.tripId,
  p_departure_odometer_km: input.departureOdometerKm,
  p_note: input.note,
});

export const cancelTransportTrip = (
  tenantId: string,
  input: { tripId: string; cancellationNote: string }
) => transportMutation<void>(tenantId, "cancel_transport_trip", {
  p_trip_id: input.tripId,
  p_cancellation_note: input.cancellationNote,
});

export const completeTransportTrip = (
  tenantId: string,
  input: { tripId: string; returnOdometerKm: number; note: string }
) => transportMutation<void>(tenantId, "complete_transport_trip", {
  p_trip_id: input.tripId,
  p_return_odometer_km: input.returnOdometerKm,
  p_note: input.note,
});

export const recordTransportFuel = (
  tenantId: string,
  input: {
    vehicleId: string;
    tripId: string | null;
    recordedAt: string;
    odometerKm: number;
    fuelType: TransportFuelRecordRow["fuel_type"];
    quantity: number;
    totalCostKes: number;
    vendor: string;
    receiptReference: string;
    notes: string;
  }
) => transportId(tenantId, "record_transport_fuel", {
  p_vehicle_id: input.vehicleId,
  p_trip_id: input.tripId,
  p_recorded_at: input.recordedAt,
  p_odometer_km: input.odometerKm,
  p_fuel_type: input.fuelType,
  p_quantity: input.quantity,
  p_total_cost_kes: input.totalCostKes,
  p_vendor: input.vendor,
  p_receipt_reference: input.receiptReference,
  p_notes: input.notes,
});

export const recordTransportMaintenance = (
  tenantId: string,
  input: {
    vehicleId: string;
    serviceDate: string;
    serviceType: string;
    odometerKm: number;
    costKes: number;
    vendor: string;
    notes: string;
  }
) => transportId(tenantId, "record_transport_maintenance", {
  p_vehicle_id: input.vehicleId,
  p_service_date: input.serviceDate,
  p_service_type: input.serviceType,
  p_odometer_km: input.odometerKm,
  p_cost_kes: input.costKes,
  p_vendor: input.vendor,
  p_notes: input.notes,
});
