import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bus, ClipboardCheck, Fuel, Gauge, Wrench } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  KpiCard,
  Label,
  Select,
} from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe, formatKes } from "../../../shared/utilities/cn";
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
  type TransportFuelRecordRow,
  type TransportMaintenanceRow,
  type TransportTripRow,
  type TransportUtilizationRow,
  type TransportVehicleRow,
} from "../services/transportService";

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "The transport operation failed.";
}

function localDateTime(hoursFromNow = 0): string {
  const date = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000)
    .toISOString()
    .slice(0, 16);
}

function formatDateTimeKe(value: string): string {
  return new Date(value).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" });
}

export function TransportPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const [activeWorkspace, setActiveWorkspace] = useState<
    "fleet" | "requests" | "approvals" | "dispatch" | "fuel" | "maintenance" | "utilization"
  >("fleet");
  const [pending, setPending] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [registrationNumber, setRegistrationNumber] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [seatCapacity, setSeatCapacity] = useState("14");
  const [initialOdometer, setInitialOdometer] = useState("0");
  const [vehicleNotes, setVehicleNotes] = useState("");

  const [requesterStaffId, setRequesterStaffId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [passengerCount, setPassengerCount] = useState("1");
  const [plannedDepartureAt, setPlannedDepartureAt] = useState(localDateTime(24));
  const [plannedReturnAt, setPlannedReturnAt] = useState(localDateTime(26));

  const [decisionTripId, setDecisionTripId] = useState("");
  const [decision, setDecision] = useState<"approve" | "reject">("approve");
  const [decisionVehicleId, setDecisionVehicleId] = useState("");
  const [decisionDriverId, setDecisionDriverId] = useState("");
  const [decisionNote, setDecisionNote] = useState("");

  const [cancelTripId, setCancelTripId] = useState("");
  const [cancellationNote, setCancellationNote] = useState("");

  const [selectedTripId, setSelectedTripId] = useState("");
  const [tripOdometer, setTripOdometer] = useState("");
  const [tripNote, setTripNote] = useState("");

  const [fuelVehicleId, setFuelVehicleId] = useState("");
  const [fuelTripId, setFuelTripId] = useState("");
  const [fuelRecordedAt, setFuelRecordedAt] = useState(localDateTime());
  const [fuelOdometer, setFuelOdometer] = useState("");
  const [fuelType, setFuelType] = useState<TransportFuelRecordRow["fuel_type"]>("diesel");
  const [fuelQuantity, setFuelQuantity] = useState("");
  const [fuelCost, setFuelCost] = useState("");
  const [fuelVendor, setFuelVendor] = useState("");
  const [fuelReceipt, setFuelReceipt] = useState("");
  const [fuelNotes, setFuelNotes] = useState("");

  const [maintenanceVehicleId, setMaintenanceVehicleId] = useState("");
  const [serviceDate, setServiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [serviceType, setServiceType] = useState("");
  const [maintenanceOdometer, setMaintenanceOdometer] = useState("");
  const [maintenanceCost, setMaintenanceCost] = useState("");
  const [maintenanceVendor, setMaintenanceVendor] = useState("");
  const [maintenanceNotes, setMaintenanceNotes] = useState("");

  const [statusVehicleId, setStatusVehicleId] = useState("");
  const [vehicleStatus, setVehicleStatus] = useState<TransportVehicleRow["status"]>("maintenance");
  const [statusNote, setStatusNote] = useState("");

  const dashboardQuery = useQuery({
    queryKey: ["transport-dashboard", tenantId],
    queryFn: () => getTransportDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const dashboard = dashboardQuery.data;
  const vehicles = dashboard?.vehicles ?? [];
  const trips = dashboard?.trips ?? [];
  const staff = dashboard?.staff ?? [];
  const activeVehicles = vehicles.filter((vehicle) => vehicle.status === "active").length;
  const pendingTrips = trips.filter((trip) => trip.status === "requested").length;
  const tripsInProgress = trips.filter((trip) => trip.status === "in_progress").length;
  const completedTrips30d = (dashboard?.utilization ?? []).reduce(
    (total, row) => total + row.completed_trips_30d,
    0
  );
  const selectedTrip = trips.find((trip) => trip.id === selectedTripId);
  const selectedTripCanStart = selectedTrip?.status === "approved";
  const selectedTripCanComplete = selectedTrip?.status === "in_progress";

  const runAction = async (action: () => Promise<unknown>, successMessage: string) => {
    if (pending) return;
    setPending(true);
    setOperationError(null);
    setFeedback(null);
    try {
      await action();
      await dashboardQuery.refetch();
      setFeedback(successMessage);
    } catch (actionError) {
      setOperationError(messageFromError(actionError));
    } finally {
      setPending(false);
    }
  };

  const vehicleColumns: ColumnDef<TransportVehicleRow>[] = [
    { key: "registration", header: "Registration", render: (row) => <span className="font-mono">{row.registration_number}</span> },
    { key: "vehicle", header: "Vehicle", render: (row) => `${row.make} ${row.model}` },
    { key: "seats", header: "Seats", render: (row) => row.seat_capacity },
    { key: "odometer", header: "Odometer (km)", render: (row) => row.odometer_km.toLocaleString() },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "active" ? "success" : row.status === "maintenance" ? "warning" : "neutral"}>{row.status}</Badge> },
  ];

  const tripColumns: ColumnDef<TransportTripRow>[] = [
    { key: "route", header: "Trip / Route", render: (row) => <span>{row.origin} to {row.destination}<span className="block text-xs text-slate-500">{row.purpose}</span></span> },
    { key: "requester", header: "Requester / Passengers", render: (row) => `${row.requester_name} · ${row.passenger_count}` },
    { key: "schedule", header: "Planned", render: (row) => <span>{formatDateTimeKe(row.planned_departure_at)}<span className="block text-xs text-slate-500">to {formatDateTimeKe(row.planned_return_at)}</span></span> },
    { key: "assignment", header: "Vehicle / Driver", render: (row) => row.registration_number ? <span>{row.registration_number}<span className="block text-xs text-slate-500">{row.driver_name}</span></span> : "Unassigned" },
    { key: "mileage", header: "Trip mileage", render: (row) => row.return_odometer_km === null || row.departure_odometer_km === null ? "—" : `${(row.return_odometer_km - row.departure_odometer_km).toLocaleString()} km` },
    { key: "status", header: "Status", render: (row) => <span><Badge tone={row.status === "completed" ? "success" : row.status === "rejected" ? "danger" : row.status === "cancelled" ? "neutral" : row.status === "in_progress" ? "info" : "warning"}>{row.status.replace(/_/g, " ")}</Badge>{row.cancellation_note && <span className="block text-xs text-slate-500">{row.cancellation_note}</span>}</span> },
  ];

  const fuelColumns: ColumnDef<TransportFuelRecordRow>[] = [
    { key: "date", header: "Recorded", render: (row) => formatDateKe(row.recorded_at) },
    { key: "vehicle", header: "Vehicle", render: (row) => row.registration_number },
    { key: "fuel", header: "Fuel / Quantity", render: (row) => `${row.fuel_type.replace(/_/g, " ")} · ${row.quantity}` },
    { key: "odometer", header: "Odometer", render: (row) => `${row.odometer_km.toLocaleString()} km` },
    { key: "cost", header: "Cost", render: (row) => formatKes(row.total_cost_kes) },
    { key: "receipt", header: "Vendor / Receipt", render: (row) => <span>{row.vendor || "—"}<span className="block text-xs text-slate-500">{row.receipt_reference || "No receipt reference"}</span></span> },
  ];

  const maintenanceColumns: ColumnDef<TransportMaintenanceRow>[] = [
    { key: "date", header: "Service date", render: (row) => formatDateKe(row.service_date) },
    { key: "vehicle", header: "Vehicle", render: (row) => row.registration_number },
    { key: "service", header: "Service", render: (row) => <span>{row.service_type}<span className="block text-xs text-slate-500">{row.notes}</span></span> },
    { key: "odometer", header: "Odometer", render: (row) => `${row.odometer_km.toLocaleString()} km` },
    { key: "vendor", header: "Vendor", render: (row) => row.vendor || "—" },
    { key: "cost", header: "Cost", render: (row) => formatKes(row.cost_kes) },
  ];

  const utilizationColumns = [
    { key: "vehicle", header: "Vehicle", render: (row: TransportUtilizationRow) => row.registration_number },
    { key: "trips", header: "Completed trips (30 days)", render: (row: TransportUtilizationRow) => row.completed_trips_30d },
    { key: "distance", header: "Distance (30 days)", render: (row: TransportUtilizationRow) => `${Number(row.distance_km_30d).toLocaleString()} km` },
    { key: "fuel", header: "Fuel cost (30 days)", render: (row: TransportUtilizationRow) => formatKes(row.fuel_cost_kes_30d) },
    { key: "active", header: "Current assignments", render: (row: TransportUtilizationRow) => row.active_trips },
  ];

  return (
    <ModuleGate moduleCode="institutions" requiredPermission="institution.structure.manage" moduleTitle="Transport">
      <div className="space-y-6">
        <header>
          <h1 className="text-xl font-bold">Transport</h1>
          <p className="text-xs text-slate-500">Manage the vehicle register, approve and assign trips, track mileage, record fuel and maintenance, and review fleet utilization.</p>
        </header>

        {operationError && <ErrorState error={operationError} />}
        {feedback && <SuccessBanner message={feedback} />}
        {dashboardQuery.isError && <ErrorState error={messageFromError(dashboardQuery.error)} />}
        {dashboardQuery.isLoading ? <LoadingState message="Loading transport records..." /> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard title="Active Vehicles" value={activeVehicles} icon={<Bus className="h-4 w-4" />} />
              <KpiCard title="Trips Awaiting Approval" value={pendingTrips} icon={<ClipboardCheck className="h-4 w-4" />} />
              <KpiCard title="Trips In Progress" value={tripsInProgress} icon={<Gauge className="h-4 w-4" />} />
              <KpiCard title="Completed (30 Days)" value={completedTrips30d} icon={<Fuel className="h-4 w-4" />} />
            </div>

            <div className="sticky top-14 z-10 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex min-w-max gap-2" role="group" aria-label="Transport workspaces">
                {([
                  ["fleet", "Fleet"],
                  ["requests", "Trip requests"],
                  ["approvals", "Approvals & allocation"],
                  ["dispatch", "Dispatch & returns"],
                  ["fuel", "Fuel"],
                  ["maintenance", "Maintenance"],
                  ["utilization", "Utilization"],
                ] as const).map(([workspace, label]) => (
                  <Button
                    key={workspace}
                    type="button"
                    size="sm"
                    variant={activeWorkspace === workspace ? "default" : "outline"}
                    aria-pressed={activeWorkspace === workspace}
                    onClick={() => setActiveWorkspace(workspace)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            <section hidden={activeWorkspace !== "fleet"}>
            <Card>
              <CardHeader><CardTitle>Vehicle register</CardTitle><CardDescription>Register fleet vehicles and capture their current odometer reading.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-6" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => createTransportVehicle(tenantId, {
                    registrationNumber, make, model, seatCapacity: Number(seatCapacity),
                    odometerKm: Number(initialOdometer), notes: vehicleNotes,
                  }), "Vehicle registered.");
                }}>
                  <div className="space-y-1"><Label htmlFor="transport-registration">Registration</Label><Input id="transport-registration" value={registrationNumber} onChange={(event) => setRegistrationNumber(event.target.value)} required maxLength={24} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-make">Make</Label><Input id="transport-make" value={make} onChange={(event) => setMake(event.target.value)} required maxLength={80} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-model">Model</Label><Input id="transport-model" value={model} onChange={(event) => setModel(event.target.value)} required maxLength={80} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-capacity">Seat capacity</Label><Input id="transport-capacity" type="number" min="1" max="100" step="1" value={seatCapacity} onChange={(event) => setSeatCapacity(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-initial-odometer">Odometer (km)</Label><Input id="transport-initial-odometer" type="number" min="0" step="0.1" value={initialOdometer} onChange={(event) => setInitialOdometer(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-vehicle-notes">Notes</Label><Input id="transport-vehicle-notes" value={vehicleNotes} onChange={(event) => setVehicleNotes(event.target.value)} maxLength={1500} /></div>
                  <Button type="submit" className="self-end" disabled={pending}>Register vehicle</Button>
                </form>
                <DataTable data={vehicles} columns={vehicleColumns} exportFilename="transport-vehicles.csv" />
                <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => updateTransportVehicleStatus(tenantId, {
                    vehicleId: statusVehicleId, status: vehicleStatus, note: statusNote,
                  }), "Vehicle status updated.");
                }}>
                  <div className="space-y-1"><Label htmlFor="transport-status-vehicle">Vehicle</Label><Select id="transport-status-vehicle" value={statusVehicleId} onChange={(event) => setStatusVehicleId(event.target.value)} required><option value="">Select vehicle</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.registration_number} · {vehicle.status}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-status">New status</Label><Select id="transport-status" value={vehicleStatus} onChange={(event) => setVehicleStatus(event.target.value as TransportVehicleRow["status"])}><option value="active">Active</option><option value="maintenance">Maintenance</option><option value="retired">Retired</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-status-note">Reason</Label><Input id="transport-status-note" value={statusNote} onChange={(event) => setStatusNote(event.target.value)} required minLength={3} maxLength={1000} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !statusVehicleId}>Update vehicle status</Button>
                </form>
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "requests"}>
            <Card>
              <CardHeader><CardTitle>Trip requests</CardTitle><CardDescription>Record a staff request with its route, passenger count, and planned departure/return times.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-4" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => createTransportTripRequest(tenantId, {
                    requesterStaffId, purpose, origin, destination, passengerCount: Number(passengerCount),
                    plannedDepartureAt: new Date(plannedDepartureAt).toISOString(),
                    plannedReturnAt: new Date(plannedReturnAt).toISOString(),
                  }), "Transport trip request submitted for approval.");
                }}>
                  <div className="space-y-1"><Label htmlFor="transport-requester">Requester</Label><Select id="transport-requester" value={requesterStaffId} onChange={(event) => setRequesterStaffId(event.target.value)} required><option value="">Select active staff</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.staff_number} · {person.first_name} {person.last_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-purpose">Purpose</Label><Input id="transport-purpose" value={purpose} onChange={(event) => setPurpose(event.target.value)} required minLength={3} maxLength={1500} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-origin">Origin</Label><Input id="transport-origin" value={origin} onChange={(event) => setOrigin(event.target.value)} required maxLength={200} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-destination">Destination</Label><Input id="transport-destination" value={destination} onChange={(event) => setDestination(event.target.value)} required maxLength={200} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-passengers">Passengers</Label><Input id="transport-passengers" type="number" min="1" max="100" step="1" value={passengerCount} onChange={(event) => setPassengerCount(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-departure">Planned departure</Label><Input id="transport-departure" type="datetime-local" value={plannedDepartureAt} onChange={(event) => setPlannedDepartureAt(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-return">Planned return</Label><Input id="transport-return" type="datetime-local" value={plannedReturnAt} onChange={(event) => setPlannedReturnAt(event.target.value)} required /></div>
                  <Button type="submit" className="self-end" disabled={pending || !staff.length}>Submit trip request</Button>
                </form>
                <DataTable data={trips} columns={tripColumns} exportFilename="transport-trip-requests.csv" />
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "approvals"}>
            <Card>
              <CardHeader><CardTitle>Trip approvals &amp; allocation</CardTitle><CardDescription>Approval reserves a compatible available vehicle and an active driver for the requested period; overlapping assignments are blocked.</CardDescription></CardHeader>
              <CardContent>
                <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-6" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => decideTransportTrip(tenantId, {
                    tripId: decisionTripId,
                    approve: decision === "approve",
                    vehicleId: decision === "approve" ? decisionVehicleId : null,
                    driverStaffId: decision === "approve" ? decisionDriverId : null,
                    decisionNote,
                  }), decision === "approve" ? "Trip approved and vehicle/driver allocated." : "Trip request rejected.");
                }}>
                  <div className="space-y-1"><Label htmlFor="transport-decision-trip">Pending request</Label><Select id="transport-decision-trip" value={decisionTripId} onChange={(event) => setDecisionTripId(event.target.value)} required><option value="">Select request</option>{trips.filter((trip) => trip.status === "requested").map((trip) => <option key={trip.id} value={trip.id}>{trip.origin} to {trip.destination} · {trip.requester_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-decision">Decision</Label><Select id="transport-decision" value={decision} onChange={(event) => setDecision(event.target.value as "approve" | "reject")}><option value="approve">Approve</option><option value="reject">Reject</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-approval-vehicle">Vehicle</Label><Select id="transport-approval-vehicle" value={decisionVehicleId} onChange={(event) => setDecisionVehicleId(event.target.value)} required={decision === "approve"} disabled={decision === "reject"}><option value="">Select active vehicle</option>{vehicles.filter((vehicle) => vehicle.status === "active").map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.registration_number} · {vehicle.seat_capacity} seats</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-approval-driver">Driver</Label><Select id="transport-approval-driver" value={decisionDriverId} onChange={(event) => setDecisionDriverId(event.target.value)} required={decision === "approve"} disabled={decision === "reject"}><option value="">Select active driver</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.staff_number} · {person.first_name} {person.last_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-decision-note">Decision note</Label><Input id="transport-decision-note" value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} required minLength={3} maxLength={1500} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !decisionTripId}>Save decision</Button>
                </form>
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "dispatch"} className="space-y-6">
            <Card>
              <CardHeader><CardTitle>Trip dispatch &amp; return</CardTitle><CardDescription>Record departure and return odometer readings to update the vehicle mileage and calculate trip distance.</CardDescription></CardHeader>
              <CardContent>
                <div className="grid gap-3 md:grid-cols-4">
                  <div className="space-y-1"><Label htmlFor="transport-active-trip">Approved / active trip</Label><Select id="transport-active-trip" value={selectedTripId} onChange={(event) => setSelectedTripId(event.target.value)}><option value="">Select trip</option>{trips.filter((trip) => ["approved", "in_progress"].includes(trip.status)).map((trip) => <option key={trip.id} value={trip.id}>{trip.registration_number} · {trip.origin} to {trip.destination} · {trip.status}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-trip-odometer">{selectedTripCanComplete ? "Return odometer (km)" : "Departure odometer (km)"}</Label><Input id="transport-trip-odometer" type="number" min="0" step="0.1" value={tripOdometer} onChange={(event) => setTripOdometer(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-trip-report">Dispatch / return note</Label><Input id="transport-trip-report" value={tripNote} onChange={(event) => setTripNote(event.target.value)} required minLength={3} maxLength={1500} /></div>
                  {selectedTripCanStart && <Button className="self-end" disabled={pending || !selectedTripId || !tripOdometer || tripNote.trim().length < 3} onClick={() => void runAction(
                    () => startTransportTrip(tenantId, {
                      tripId: selectedTripId, departureOdometerKm: Number(tripOdometer), note: tripNote,
                    }),
                    "Trip dispatched; departure mileage recorded."
                  )}>Start trip</Button>}
                  {selectedTripCanComplete && <Button className="self-end" disabled={pending || !selectedTripId || !tripOdometer || tripNote.trim().length < 3} onClick={() => void runAction(
                    () => completeTransportTrip(tenantId, {
                      tripId: selectedTripId, returnOdometerKm: Number(tripOdometer), note: tripNote,
                    }),
                    "Trip completed; return mileage recorded."
                  )}>Complete trip</Button>}
                  {!selectedTrip && <p className="self-end text-xs text-slate-500">Select an approved or in-progress trip to record dispatch or return.</p>}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Cancel an approved trip</CardTitle><CardDescription>Cancel before dispatch to release its vehicle and driver. Started trips must be completed with a return odometer reading.</CardDescription></CardHeader>
              <CardContent>
                <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => cancelTransportTrip(tenantId, {
                    tripId: cancelTripId,
                    cancellationNote,
                  }), "Approved trip cancelled; its vehicle and driver are available again.");
                }}>
                  <div className="space-y-1"><Label htmlFor="transport-cancel-trip">Approved trip</Label><Select id="transport-cancel-trip" value={cancelTripId} onChange={(event) => setCancelTripId(event.target.value)} required><option value="">Select approved trip</option>{trips.filter((trip) => trip.status === "approved").map((trip) => <option key={trip.id} value={trip.id}>{trip.registration_number} · {trip.origin} to {trip.destination}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-cancellation-note">Cancellation reason</Label><Input id="transport-cancellation-note" value={cancellationNote} onChange={(event) => setCancellationNote(event.target.value)} required minLength={3} maxLength={1500} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !cancelTripId}>Cancel trip</Button>
                </form>
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "fuel"}>
            <Card>
              <CardHeader><CardTitle>Fuel &amp; mileage records</CardTitle><CardDescription>Attach fuel purchases to an active trip when applicable. Each record captures receipt details and a non-decreasing odometer reading.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-6" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => recordTransportFuel(tenantId, {
                    vehicleId: fuelVehicleId,
                    tripId: fuelTripId || null,
                    recordedAt: new Date(fuelRecordedAt).toISOString(),
                    odometerKm: Number(fuelOdometer),
                    fuelType,
                    quantity: Number(fuelQuantity),
                    totalCostKes: Number(fuelCost),
                    vendor: fuelVendor,
                    receiptReference: fuelReceipt,
                    notes: fuelNotes,
                  }), "Fuel and mileage record saved.");
                }}>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-vehicle">Vehicle</Label><Select id="transport-fuel-vehicle" value={fuelVehicleId} onChange={(event) => setFuelVehicleId(event.target.value)} required><option value="">Select vehicle</option>{vehicles.filter((vehicle) => vehicle.status !== "retired").map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.registration_number}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-trip">Trip (optional)</Label><Select id="transport-fuel-trip" value={fuelTripId} onChange={(event) => setFuelTripId(event.target.value)}><option value="">Not trip-specific</option>{trips.filter((trip) => ["approved", "in_progress"].includes(trip.status)).map((trip) => <option key={trip.id} value={trip.id}>{trip.registration_number} · {trip.origin} to {trip.destination}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-date">Date and time</Label><Input id="transport-fuel-date" type="datetime-local" value={fuelRecordedAt} onChange={(event) => setFuelRecordedAt(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-odometer">Odometer (km)</Label><Input id="transport-fuel-odometer" type="number" min="0" step="0.1" value={fuelOdometer} onChange={(event) => setFuelOdometer(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-type">Fuel type</Label><Select id="transport-fuel-type" value={fuelType} onChange={(event) => setFuelType(event.target.value as TransportFuelRecordRow["fuel_type"])}><option value="petrol">Petrol</option><option value="diesel">Diesel</option><option value="electric_charge">Electric charge</option><option value="other">Other</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-quantity">Quantity / units</Label><Input id="transport-fuel-quantity" type="number" min="0.01" step="0.01" value={fuelQuantity} onChange={(event) => setFuelQuantity(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-cost">Total cost (KES)</Label><Input id="transport-fuel-cost" type="number" min="0" step="0.01" value={fuelCost} onChange={(event) => setFuelCost(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-vendor">Vendor</Label><Input id="transport-fuel-vendor" value={fuelVendor} onChange={(event) => setFuelVendor(event.target.value)} maxLength={160} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-receipt">Receipt reference</Label><Input id="transport-fuel-receipt" value={fuelReceipt} onChange={(event) => setFuelReceipt(event.target.value)} maxLength={120} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-fuel-notes">Notes</Label><Input id="transport-fuel-notes" value={fuelNotes} onChange={(event) => setFuelNotes(event.target.value)} maxLength={1500} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !fuelVehicleId}>Save fuel record</Button>
                </form>
                <DataTable data={dashboard?.fuel_records ?? []} columns={fuelColumns} exportFilename="transport-fuel-records.csv" />
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "maintenance"}>
            <Card>
              <CardHeader><CardTitle>Maintenance &amp; service history</CardTitle><CardDescription>Record service date, odometer, provider, work performed, and cost for each fleet vehicle.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-5" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => recordTransportMaintenance(tenantId, {
                    vehicleId: maintenanceVehicleId, serviceDate, serviceType,
                    odometerKm: Number(maintenanceOdometer), costKes: Number(maintenanceCost),
                    vendor: maintenanceVendor, notes: maintenanceNotes,
                  }), "Maintenance record saved.");
                }}>
                  <div className="space-y-1"><Label htmlFor="transport-maintenance-vehicle">Vehicle</Label><Select id="transport-maintenance-vehicle" value={maintenanceVehicleId} onChange={(event) => setMaintenanceVehicleId(event.target.value)} required><option value="">Select vehicle</option>{vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.registration_number}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="transport-service-date">Service date</Label><Input id="transport-service-date" type="date" value={serviceDate} onChange={(event) => setServiceDate(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-service-type">Service type</Label><Input id="transport-service-type" value={serviceType} onChange={(event) => setServiceType(event.target.value)} required maxLength={100} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-maintenance-odometer">Odometer (km)</Label><Input id="transport-maintenance-odometer" type="number" min="0" step="0.1" value={maintenanceOdometer} onChange={(event) => setMaintenanceOdometer(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-maintenance-cost">Service cost (KES)</Label><Input id="transport-maintenance-cost" type="number" min="0" step="0.01" value={maintenanceCost} onChange={(event) => setMaintenanceCost(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="transport-maintenance-vendor">Service provider</Label><Input id="transport-maintenance-vendor" value={maintenanceVendor} onChange={(event) => setMaintenanceVendor(event.target.value)} maxLength={160} /></div>
                  <div className="space-y-1"><Label htmlFor="transport-maintenance-notes">Service details</Label><Input id="transport-maintenance-notes" value={maintenanceNotes} onChange={(event) => setMaintenanceNotes(event.target.value)} required minLength={3} maxLength={2000} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !maintenanceVehicleId}>Save maintenance record</Button>
                </form>
                <DataTable data={dashboard?.maintenance ?? []} columns={maintenanceColumns} exportFilename="transport-maintenance-history.csv" />
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "utilization"}>
            <Card>
              <CardHeader><CardTitle>Fleet utilization (last 30 days)</CardTitle><CardDescription>Compare completed trips, recorded distance, fuel spend, and active reservations by vehicle.</CardDescription></CardHeader>
              <CardContent>
                <DataTable data={dashboard?.utilization ?? []} columns={utilizationColumns} exportFilename="transport-utilization-30-days.csv" />
              </CardContent>
            </Card>
            </section>

            <p hidden={activeWorkspace !== "fleet"} className="flex items-center gap-2 text-xs text-slate-500"><Wrench className="h-4 w-4" />Vehicle status changes are blocked while an approved or active trip is assigned to that vehicle.</p>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
