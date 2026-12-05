import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { TransportPage } from "../../src/modules/institutions/pages/TransportPage";
import {
  cancelTransportTrip,
  completeTransportTrip,
  createTransportTripRequest,
  createTransportVehicle,
  decideTransportTrip,
  getTransportDashboard,
  recordTransportFuel,
  recordTransportMaintenance,
  startTransportTrip,
  updateTransportVehicleStatus,
  type TransportDashboard,
} from "../../src/modules/institutions/services/transportService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/transportService", () => ({
  completeTransportTrip: vi.fn(),
  cancelTransportTrip: vi.fn(),
  createTransportTripRequest: vi.fn(),
  createTransportVehicle: vi.fn(),
  decideTransportTrip: vi.fn(),
  getTransportDashboard: vi.fn(),
  recordTransportFuel: vi.fn(),
  recordTransportMaintenance: vi.fn(),
  startTransportTrip: vi.fn(),
  updateTransportVehicleStatus: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "manager-1",
  roleCode: "structure_manager",
  roleName: "Institution Structure Manager",
  permissions: ["institution.structure.manage"],
  status: "active",
  isDefault: true,
  institution: {
    id: "tenant-1",
    code: "TEST",
    slug: "test",
    name: "Test Institution",
    shortName: "Test Institution",
    educationModel: "tvet",
    status: "active",
    email: "office@school.example",
    phone: "000",
    county: "Nairobi",
    admissionNumberTemplate: "{INST_CODE}/{SEQ}",
    branding: { primaryColor: "#000000", secondaryColor: "#111111", accentColor: "#222222" },
  },
  enabledModules: ["institutions"],
  subscriptionStatus: "active",
};

const dashboard: TransportDashboard = {
  vehicles: [{
    id: "vehicle-1",
    registration_number: "KAA 123A",
    make: "Toyota",
    model: "Hiace",
    seat_capacity: 14,
    odometer_km: 1200,
    status: "active",
    notes: "",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  }],
  staff: [{
    id: "staff-1",
    staff_number: "STAFF/001",
    first_name: "Sam",
    last_name: "Driver",
    job_title: "Driver",
  }, {
    id: "staff-2",
    staff_number: "STAFF/002",
    first_name: "Alex",
    last_name: "Requester",
    job_title: "Trainer",
  }],
  trips: [{
    id: "trip-pending",
    requester_staff_id: "staff-2",
    requester_name: "Alex Requester",
    purpose: "Training visit",
    origin: "Main Campus",
    destination: "Nairobi",
    passenger_count: 8,
    planned_departure_at: "2026-12-10T06:00:00Z",
    planned_return_at: "2026-12-10T14:00:00Z",
    status: "requested",
    decision_note: null,
    cancellation_note: null,
    cancelled_at: null,
    vehicle_id: null,
    registration_number: null,
    driver_staff_id: null,
    driver_name: null,
    departure_odometer_km: null,
    return_odometer_km: null,
    requested_at: "2026-12-01T10:00:00Z",
    started_at: null,
    completed_at: null,
  }, {
    id: "trip-approved",
    requester_staff_id: "staff-2",
    requester_name: "Alex Requester",
    purpose: "Training visit",
    origin: "Main Campus",
    destination: "Nairobi",
    passenger_count: 8,
    planned_departure_at: "2026-12-10T06:00:00Z",
    planned_return_at: "2026-12-10T14:00:00Z",
    status: "approved",
    decision_note: "Approved",
    cancellation_note: null,
    cancelled_at: null,
    vehicle_id: "vehicle-1",
    registration_number: "KAA 123A",
    driver_staff_id: "staff-1",
    driver_name: "Sam Driver",
    departure_odometer_km: null,
    return_odometer_km: null,
    requested_at: "2026-12-01T10:00:00Z",
    started_at: null,
    completed_at: null,
  }, {
    id: "trip-active",
    requester_staff_id: "staff-2",
    requester_name: "Alex Requester",
    purpose: "Training visit",
    origin: "Main Campus",
    destination: "Nairobi",
    passenger_count: 8,
    planned_departure_at: "2026-12-10T06:00:00Z",
    planned_return_at: "2026-12-10T14:00:00Z",
    status: "in_progress",
    decision_note: "Approved",
    cancellation_note: null,
    cancelled_at: null,
    vehicle_id: "vehicle-1",
    registration_number: "KAA 123A",
    driver_staff_id: "staff-1",
    driver_name: "Sam Driver",
    departure_odometer_km: 1200,
    return_odometer_km: null,
    requested_at: "2026-12-01T10:00:00Z",
    started_at: "2026-12-10T06:00:00Z",
    completed_at: null,
  }],
  fuel_records: [],
  maintenance: [],
  utilization: [{
    vehicle_id: "vehicle-1",
    registration_number: "KAA 123A",
    completed_trips_30d: 2,
    distance_km_30d: 240,
    fuel_cost_kes_30d: 18000,
    active_trips: 2,
  }],
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <TransportPage />
    </QueryClientProvider>
  );
}

describe("transport operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "manager-1",
        email: "transport@school.example",
        fullName: "Transport Manager",
        isPlatformSuperAdmin: false,
        memberships: [membership],
        activeTenantId: "tenant-1",
        activeMembership: membership,
      },
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signInStudent: vi.fn(),
      signUpStudent: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: (permission) => membership.permissions.includes(permission),
      moduleActive: (moduleCode) => moduleCode === "institutions",
      reloadSession: vi.fn(),
    });
    vi.mocked(getTransportDashboard).mockResolvedValue(dashboard);
    vi.mocked(createTransportVehicle).mockResolvedValue("vehicle-2");
    vi.mocked(createTransportTripRequest).mockResolvedValue("trip-2");
    vi.mocked(decideTransportTrip).mockResolvedValue(undefined);
    vi.mocked(cancelTransportTrip).mockResolvedValue(undefined);
    vi.mocked(startTransportTrip).mockResolvedValue(undefined);
    vi.mocked(completeTransportTrip).mockResolvedValue(undefined);
    vi.mocked(recordTransportFuel).mockResolvedValue("fuel-1");
    vi.mocked(recordTransportMaintenance).mockResolvedValue("maintenance-1");
    vi.mocked(updateTransportVehicleStatus).mockResolvedValue(undefined);
  });

  it("registers a vehicle with its fleet identity and current odometer", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Registration"), { target: { value: "KBB 456C" } });
    fireEvent.change(screen.getByLabelText("Make"), { target: { value: "Isuzu" } });
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "NQR" } });
    fireEvent.change(screen.getByLabelText("Seat capacity"), { target: { value: "25" } });
    fireEvent.change(document.getElementById("transport-initial-odometer")!, { target: { value: "72000" } });
    fireEvent.click(screen.getByRole("button", { name: "Register vehicle" }));

    await waitFor(() => {
      expect(createTransportVehicle).toHaveBeenCalledWith("tenant-1", {
        registrationNumber: "KBB 456C",
        make: "Isuzu",
        model: "NQR",
        seatCapacity: 25,
        odometerKm: 72000,
        notes: "",
      });
    });
    expect(await screen.findByText("Vehicle registered.")).toBeTruthy();
  });

  it("submits a scheduled trip request for an active staff requester", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Trip requests" }));
    fireEvent.change(await screen.findByLabelText("Requester"), { target: { value: "staff-2" } });
    fireEvent.change(screen.getByLabelText("Purpose"), { target: { value: "Regional training visit" } });
    fireEvent.change(screen.getByLabelText("Origin"), { target: { value: "Main Campus" } });
    fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "Nairobi" } });
    fireEvent.change(screen.getByLabelText("Passengers"), { target: { value: "8" } });
    fireEvent.change(screen.getByLabelText("Planned departure"), { target: { value: "2026-12-10T09:00" } });
    fireEvent.change(screen.getByLabelText("Planned return"), { target: { value: "2026-12-10T14:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit trip request" }));

    await waitFor(() => {
      expect(createTransportTripRequest).toHaveBeenCalledWith("tenant-1", {
        requesterStaffId: "staff-2",
        purpose: "Regional training visit",
        origin: "Main Campus",
        destination: "Nairobi",
        passengerCount: 8,
        plannedDepartureAt: new Date("2026-12-10T09:00").toISOString(),
        plannedReturnAt: new Date("2026-12-10T14:00").toISOString(),
      });
    });
    expect(await screen.findByText("Transport trip request submitted for approval.")).toBeTruthy();
  });

  it("approves a pending request with an assigned vehicle and driver", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Approvals & allocation" }));
    fireEvent.change(await screen.findByLabelText("Pending request"), { target: { value: "trip-pending" } });
    fireEvent.change(document.getElementById("transport-approval-vehicle")!, { target: { value: "vehicle-1" } });
    fireEvent.change(screen.getByLabelText("Driver"), { target: { value: "staff-1" } });
    fireEvent.change(screen.getByLabelText("Decision note"), { target: { value: "Approved for training" } });
    fireEvent.click(screen.getByRole("button", { name: "Save decision" }));

    await waitFor(() => {
      expect(decideTransportTrip).toHaveBeenCalledWith("tenant-1", {
        tripId: "trip-pending",
        approve: true,
        vehicleId: "vehicle-1",
        driverStaffId: "staff-1",
        decisionNote: "Approved for training",
      });
    });
    expect(await screen.findByText("Trip approved and vehicle/driver allocated.")).toBeTruthy();
  });

  it("records departure and return odometer values for trip mileage", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch & returns" }));
    fireEvent.change(await screen.findByLabelText("Approved / active trip"), { target: { value: "trip-approved" } });
    fireEvent.change(screen.getByLabelText("Departure odometer (km)"), { target: { value: "1210" } });
    fireEvent.change(screen.getByLabelText("Dispatch / return note"), { target: { value: "Vehicle checked and dispatched" } });
    fireEvent.click(screen.getByRole("button", { name: "Start trip" }));

    await waitFor(() => {
      expect(startTransportTrip).toHaveBeenCalledWith("tenant-1", {
        tripId: "trip-approved",
        departureOdometerKm: 1210,
        note: "Vehicle checked and dispatched",
      });
    });
    expect(await screen.findByText("Trip dispatched; departure mileage recorded.")).toBeTruthy();
  });

  it("completes an active trip using a return odometer reading", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch & returns" }));
    fireEvent.change(await screen.findByLabelText("Approved / active trip"), { target: { value: "trip-active" } });
    fireEvent.change(screen.getByLabelText("Return odometer (km)"), { target: { value: "1325" } });
    fireEvent.change(screen.getByLabelText("Dispatch / return note"), { target: { value: "Returned to campus" } });
    fireEvent.click(screen.getByRole("button", { name: "Complete trip" }));

    await waitFor(() => {
      expect(completeTransportTrip).toHaveBeenCalledWith("tenant-1", {
        tripId: "trip-active",
        returnOdometerKm: 1325,
        note: "Returned to campus",
      });
    });
    expect(await screen.findByText("Trip completed; return mileage recorded.")).toBeTruthy();
  });

  it("cancels an approved trip with a reason", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Dispatch & returns" }));
    fireEvent.change(await screen.findByLabelText("Approved trip"), { target: { value: "trip-approved" } });
    fireEvent.change(screen.getByLabelText("Cancellation reason"), { target: { value: "The visit was rescheduled" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel trip" }));

    await waitFor(() => {
      expect(cancelTransportTrip).toHaveBeenCalledWith("tenant-1", {
        tripId: "trip-approved",
        cancellationNote: "The visit was rescheduled",
      });
    });
    expect(await screen.findByText("Approved trip cancelled; its vehicle and driver are available again.")).toBeTruthy();
  });

  it("records a vehicle fuel purchase with odometer and receipt details", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Fuel" }));
    const recordedDate = new Date(Date.now() - 60 * 60 * 1000);
    const recordedAt = new Date(recordedDate.getTime() - recordedDate.getTimezoneOffset() * 60 * 1000)
      .toISOString()
      .slice(0, 16);
    await screen.findByLabelText("Date and time");
    fireEvent.change(document.getElementById("transport-fuel-vehicle")!, { target: { value: "vehicle-1" } });
    fireEvent.change(screen.getByLabelText("Date and time"), { target: { value: recordedAt } });
    fireEvent.change(document.getElementById("transport-fuel-odometer")!, { target: { value: "1200" } });
    fireEvent.change(screen.getByLabelText("Quantity / units"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Total cost (KES)"), { target: { value: "9000" } });
    fireEvent.change(screen.getByLabelText("Vendor"), { target: { value: "Town fuel station" } });
    fireEvent.change(screen.getByLabelText("Receipt reference"), { target: { value: "RCPT-421" } });
    fireEvent.click(screen.getByRole("button", { name: "Save fuel record" }));

    await waitFor(() => {
      expect(recordTransportFuel).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
        vehicleId: "vehicle-1",
        tripId: null,
        recordedAt: new Date(recordedAt).toISOString(),
        odometerKm: 1200,
        fuelType: "diesel",
        quantity: 50,
        totalCostKes: 9000,
        vendor: "Town fuel station",
        receiptReference: "RCPT-421",
      }));
    });
    expect(await screen.findByText("Fuel and mileage record saved.")).toBeTruthy();
  });

  it("records a vehicle maintenance service and cost", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Maintenance" }));
    fireEvent.change(await screen.findByLabelText("Service type"), { target: { value: "Brake service" } });
    fireEvent.change(document.getElementById("transport-maintenance-vehicle")!, { target: { value: "vehicle-1" } });
    fireEvent.change(document.getElementById("transport-maintenance-odometer")!, { target: { value: "1200" } });
    fireEvent.change(screen.getByLabelText("Service cost (KES)"), { target: { value: "8500" } });
    fireEvent.change(screen.getByLabelText("Service details"), { target: { value: "Replaced brake pads" } });
    fireEvent.click(screen.getByRole("button", { name: "Save maintenance record" }));

    await waitFor(() => {
      expect(recordTransportMaintenance).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
        vehicleId: "vehicle-1",
        serviceType: "Brake service",
        odometerKm: 1200,
        costKes: 8500,
        notes: "Replaced brake pads",
      }));
    });
    expect(await screen.findByText("Maintenance record saved.")).toBeTruthy();
  });

  it("keeps fleet form drafts when switching workspaces", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Registration"), { target: { value: "KCC 789D" } });

    fireEvent.click(screen.getByRole("button", { name: "Trip requests" }));
    expect(await screen.findByRole("heading", { name: "Trip requests" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Vehicle register" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Fleet" }));
    expect(await screen.findByLabelText("Registration")).toHaveValue("KCC 789D");
  });
});
