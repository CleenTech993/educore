import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  bookSportsFacility,
  createSportsFacility,
  decideSportsFacilityBooking,
  getSportsOperationsDashboard,
  type SportsBooking,
  type SportsBookingDecision,
  type SportsFacility,
} from "../services/supportOperationsService";

export interface SportsRecreationPageProps {
  tenantId: string;
  canManage: boolean;
}

export function SportsRecreationPage({ tenantId, canManage }: SportsRecreationPageProps) {
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [facilityCode, setFacilityCode] = useState("");
  const [facilityName, setFacilityName] = useState("");
  const [sportType, setSportType] = useState("");
  const [location, setLocation] = useState("");
  const [capacity, setCapacity] = useState("30");
  const [facilityId, setFacilityId] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventType, setEventType] = useState("training");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [participants, setParticipants] = useState("1");
  const [organizer, setOrganizer] = useState("");
  const query = useQuery({
    queryKey: ["sports-operations-dashboard", tenantId],
    queryFn: () => getSportsOperationsDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const refresh = async () => queryClient.invalidateQueries({ queryKey: ["sports-operations-dashboard", tenantId] });
  const facilityMutation = useMutation({
    mutationFn: () => createSportsFacility(tenantId, {
      facilityCode, name: facilityName, sportType, location, capacity: Number(capacity),
    }),
    onSuccess: async () => {
      setFeedback("Sports facility added.");
      setFacilityCode("");
      setFacilityName("");
      setSportType("");
      setLocation("");
      await refresh();
    },
  });
  const bookingMutation = useMutation({
    mutationFn: () => bookSportsFacility(tenantId, {
      facilityId,
      title: eventTitle,
      eventType,
      startsAt: new Date(startsAt).toISOString(),
      endsAt: new Date(endsAt).toISOString(),
      expectedParticipants: Number(participants),
      organizer,
    }),
    onSuccess: async () => {
      setFeedback("Facility booking submitted.");
      setEventTitle("");
      setStartsAt("");
      setEndsAt("");
      setOrganizer("");
      await refresh();
    },
  });
  const decisionMutation = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: SportsBookingDecision }) =>
      decideSportsFacilityBooking(tenantId, id, decision, ""),
    onSuccess: async () => {
      setFeedback("Sports booking status updated.");
      await refresh();
    },
  });
  const dashboard = query.data;
  const errors = [query.error, facilityMutation.error, bookingMutation.error, decisionMutation.error]
    .filter((error): error is Error => error instanceof Error);
  const facilityColumns: ColumnDef<SportsFacility>[] = [
    { key: "code", header: "Code", render: (facility) => facility.facility_code },
    { key: "name", header: "Facility", render: (facility) => facility.name },
    { key: "sport", header: "Sport", render: (facility) => facility.sport_type },
    { key: "location", header: "Location", render: (facility) => facility.location },
    { key: "capacity", header: "Capacity", render: (facility) => facility.capacity },
  ];
  const bookingColumns: ColumnDef<SportsBooking>[] = [
    { key: "event", header: "Event", render: (booking) => <div>{booking.title}<p className="text-xs text-slate-500">{booking.facility_name} · {booking.event_type}</p></div> },
    { key: "schedule", header: "Schedule", render: (booking) => `${new Date(booking.starts_at).toLocaleString()} – ${new Date(booking.ends_at).toLocaleString()}` },
    { key: "participants", header: "Participants", render: (booking) => `${booking.expected_participants} · ${booking.organizer}` },
    { key: "status", header: "Status", render: (booking) => <Badge tone={booking.status === "approved" || booking.status === "completed" ? "success" : booking.status === "rejected" || booking.status === "cancelled" ? "danger" : "warning"}>{booking.status}</Badge> },
    {
      key: "decision",
      header: "Decision",
      render: (booking) => booking.status === "requested" && canManage ? (
        <div className="flex gap-2">
          <Button size="sm" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ id: booking.id, decision: "approved" })}>Approve</Button>
          <Button size="sm" variant="outline" disabled={decisionMutation.isPending} onClick={() => decisionMutation.mutate({ id: booking.id, decision: "rejected" })}>Decline</Button>
        </div>
      ) : "—",
    },
  ];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold">Sports & Recreation</h1>
        <p className="text-sm text-slate-600">Manage recreation facilities, prevent overlapping bookings, and track approved events.</p>
      </header>
      {feedback && <SuccessBanner message={feedback} />}
      {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}
      {query.isLoading ? <LoadingState /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">Facilities</p><p className="text-2xl font-semibold">{dashboard?.facilities.length ?? 0}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">Upcoming requests</p><p className="text-2xl font-semibold">{dashboard?.bookings.filter((booking) => ["requested", "approved"].includes(booking.status)).length ?? 0}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">Capacity recorded</p><p className="text-2xl font-semibold">{dashboard?.facilities.reduce((total, facility) => total + facility.capacity, 0) ?? 0}</p></CardContent></Card>
          </div>
          {canManage && (
            <div className="grid gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader><CardTitle>Register a facility</CardTitle><CardDescription>Use a unique code for each sports ground, court or recreation space.</CardDescription></CardHeader>
                <CardContent>
                  <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); facilityMutation.mutate(); }}>
                    <label className="grid gap-1 text-sm">Facility code<Input required maxLength={32} value={facilityCode} onChange={(event) => setFacilityCode(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Name<Input required maxLength={120} value={facilityName} onChange={(event) => setFacilityName(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Sport / type<Input required maxLength={60} value={sportType} onChange={(event) => setSportType(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Location<Input maxLength={180} value={location} onChange={(event) => setLocation(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Capacity<Input required type="number" min="1" step="1" value={capacity} onChange={(event) => setCapacity(event.target.value)} /></label>
                    <div className="flex items-end"><Button type="submit" disabled={facilityMutation.isPending}>Add facility</Button></div>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Request a booking</CardTitle><CardDescription>Conflicting requested or approved bookings are rejected by the database.</CardDescription></CardHeader>
                <CardContent>
                  <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); bookingMutation.mutate(); }}>
                    <label className="grid gap-1 text-sm">Facility<select className="rounded border px-3 py-2" required value={facilityId} onChange={(event) => setFacilityId(event.target.value)}><option value="">Select facility</option>{dashboard?.facilities.filter((facility) => facility.is_active).map((facility) => <option key={facility.id} value={facility.id}>{facility.name} · {facility.sport_type}</option>)}</select></label>
                    <label className="grid gap-1 text-sm">Event type<Input required maxLength={60} value={eventType} onChange={(event) => setEventType(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm sm:col-span-2">Title<Input required maxLength={180} value={eventTitle} onChange={(event) => setEventTitle(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Starts<input className="rounded border px-3 py-2" type="datetime-local" required value={startsAt} onChange={(event) => setStartsAt(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Ends<input className="rounded border px-3 py-2" type="datetime-local" required value={endsAt} onChange={(event) => setEndsAt(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Expected participants<Input type="number" min="1" step="1" required value={participants} onChange={(event) => setParticipants(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Organizer<Input required maxLength={160} value={organizer} onChange={(event) => setOrganizer(event.target.value)} /></label>
                    <div className="sm:col-span-2"><Button type="submit" disabled={bookingMutation.isPending || !facilityId || !startsAt || !endsAt}>Submit booking</Button></div>
                  </form>
                </CardContent>
              </Card>
            </div>
          )}
          <Card><CardHeader><CardTitle>Registered facilities</CardTitle></CardHeader><CardContent><DataTable data={dashboard?.facilities ?? []} columns={facilityColumns} emptyMessage="No sports facilities have been registered." /></CardContent></Card>
          <Card><CardHeader><CardTitle>Bookings and events</CardTitle></CardHeader><CardContent><DataTable data={dashboard?.bookings ?? []} columns={bookingColumns} emptyMessage="No sports facility bookings have been submitted." /></CardContent></Card>
        </>
      )}
    </div>
  );
}
