import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, CheckCircle2, MapPin, Users } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe, formatKes } from "../../../shared/utilities/cn";
import {
  createEventProposal,
  createEventVenue,
  decideEventProposal,
  getEventsOperationsDashboard,
  recordEventAttendance,
  setEventServiceNeeds,
  updateEventServiceNeed,
  type EventNeed,
  type EventProposal,
} from "../services/eventsOperationsService";

export interface EventsOperationsPageProps {
  tenantId: string;
  canManage: boolean;
}

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "The events operation failed.";
}

export function EventsOperationsPage({ tenantId, canManage }: EventsOperationsPageProps) {
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [venueName, setVenueName] = useState("");
  const [venueType, setVenueType] = useState("conference");
  const [venueLocation, setVenueLocation] = useState("");
  const [venueCapacity, setVenueCapacity] = useState("50");
  const [eventVenueId, setEventVenueId] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventType, setEventType] = useState("conference");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [attendanceCount, setAttendanceCount] = useState("1");
  const [audience, setAudience] = useState("");
  const [objectives, setObjectives] = useState("");
  const [eventId, setEventId] = useState("");
  const [needType, setNeedType] = useState<EventNeed["need_type"]>("equipment");
  const [needDescription, setNeedDescription] = useState("");
  const [attendeeName, setAttendeeName] = useState("");
  const [attendeeType, setAttendeeType] = useState<"student" | "staff" | "guest">("guest");
  const [attendeeReference, setAttendeeReference] = useState("");
  const [accountabilityNote, setAccountabilityNote] = useState("");
  const [attendeeStatus, setAttendeeStatus] = useState<"expected" | "present" | "absent" | "excused">("present");

  const dashboardQuery = useQuery({
    queryKey: ["events-operations-dashboard", tenantId],
    queryFn: () => getEventsOperationsDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const dashboard = dashboardQuery.data;
  const runAction = async (action: () => Promise<unknown>, message: string) => {
    setPending(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      await action();
      await dashboardQuery.refetch();
      setFeedback(message);
    } catch (error) {
      setErrorMessage(messageFromError(error));
    } finally {
      setPending(false);
    }
  };
  const venueNameFor = (id: string) => dashboard?.venues.find((venue) => venue.id === id)?.name ?? "Unknown venue";

  const eventColumns: ColumnDef<EventProposal>[] = [
    { key: "event", header: "Event", render: (row) => <span className="font-medium">{row.title}<span className="block text-xs text-slate-500">{row.event_type} · {venueNameFor(row.venue_id)}</span></span> },
    { key: "schedule", header: "Schedule", render: (row) => <span>{formatDateKe(row.starts_at)}<span className="block text-xs text-slate-500">to {formatDateKe(row.ends_at)}</span></span> },
    { key: "attendance", header: "Expected", render: (row) => row.expected_attendance },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "approved" ? "success" : row.status === "pending" ? "warning" : "neutral"}>{row.status}</Badge> },
    { key: "estimate", header: "Estimate", render: (row) => row.estimated_cost_kes === null ? "—" : formatKes(row.estimated_cost_kes) },
    { key: "decision", header: "Decision", render: (row) => canManage && row.status === "pending" ? <div className="flex gap-2"><Button size="sm" onClick={() => void runAction(() => decideEventProposal(tenantId, row.id, "approved"), "Proposal approved.")}>Approve</Button><Button size="sm" variant="outline" onClick={() => void runAction(() => decideEventProposal(tenantId, row.id, "rejected"), "Proposal declined.")}>Decline</Button></div> : "—" },
  ];

  return (
    <div className="space-y-6">
      <header><h1 className="text-xl font-bold">Events & Conference Facilities</h1>
        <p className="text-sm text-slate-500">Venue reservations, proposals and approvals, event service requirements, and attendee accountability.</p></header>
      {errorMessage && <ErrorState error={errorMessage} />}
      {feedback && <SuccessBanner message={feedback} />}
      {dashboardQuery.isError && <ErrorState error={messageFromError(dashboardQuery.error)} />}
      {dashboardQuery.isLoading ? <LoadingState message="Loading event operations..." /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard title="Active Venues" value={dashboard?.venues.filter((venue) => venue.is_active).length ?? 0} icon={<MapPin className="h-4 w-4" />} />
            <KpiCard title="Pending Proposals" value={dashboard?.proposals.filter((event) => event.status === "pending").length ?? 0} icon={<CalendarDays className="h-4 w-4" />} />
            <KpiCard title="Approved Events" value={dashboard?.proposals.filter((event) => event.status === "approved").length ?? 0} icon={<CheckCircle2 className="h-4 w-4" />} />
            <KpiCard title="Attendance Records" value={dashboard?.attendance.length ?? 0} icon={<Users className="h-4 w-4" />} />
          </div>

          {canManage && <Card>
            <CardHeader><CardTitle>Register a venue</CardTitle><CardDescription>Conference facilities are maintained separately from general campus facility records.</CardDescription></CardHeader>
            <CardContent><form className="grid gap-3 md:grid-cols-5" onSubmit={(event) => {
              event.preventDefault();
              void runAction(() => createEventVenue(tenantId, {
                name: venueName, venueType, location: venueLocation, capacity: Number(venueCapacity),
              }), "Venue registered.");
              setVenueName("");
            }}>
              <div className="space-y-1"><Label htmlFor="event-venue-name">Venue name</Label><Input id="event-venue-name" value={venueName} onChange={(e) => setVenueName(e.target.value)} required maxLength={160} /></div>
              <div className="space-y-1"><Label htmlFor="event-venue-type">Type</Label><Select id="event-venue-type" value={venueType} onChange={(e) => setVenueType(e.target.value)}><option value="conference">Conference</option><option value="auditorium">Auditorium</option><option value="classroom">Classroom</option><option value="outdoor">Outdoor</option><option value="other">Other</option></Select></div>
              <div className="space-y-1"><Label htmlFor="event-venue-location">Location</Label><Input id="event-venue-location" value={venueLocation} onChange={(e) => setVenueLocation(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="event-venue-capacity">Capacity</Label><Input id="event-venue-capacity" type="number" min="1" value={venueCapacity} onChange={(e) => setVenueCapacity(e.target.value)} required /></div>
              <Button className="self-end" disabled={pending}>Register venue</Button>
            </form></CardContent>
          </Card>}

          {canManage && <Card>
            <CardHeader><CardTitle>Submit an event proposal</CardTitle><CardDescription>Reservations overlapping a pending or approved booking are rejected server-side.</CardDescription></CardHeader>
            <CardContent><form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => {
              event.preventDefault();
              void runAction(() => createEventProposal(tenantId, {
                venueId: eventVenueId, title: eventTitle, eventType, startsAt: new Date(startsAt).toISOString(),
                endsAt: new Date(endsAt).toISOString(), expectedAttendance: Number(attendanceCount), audience, objectives,
                estimatedCostKes: null,
              }), "Event proposal submitted.");
              setEventTitle("");
            }}>
              <div className="space-y-1"><Label htmlFor="event-title">Event title</Label><Input id="event-title" value={eventTitle} onChange={(e) => setEventTitle(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="event-venue">Venue</Label><Select id="event-venue" value={eventVenueId} onChange={(e) => setEventVenueId(e.target.value)} required><option value="">Select venue</option>{(dashboard?.venues ?? []).filter((venue) => venue.is_active).map((venue) => <option key={venue.id} value={venue.id}>{venue.name} ({venue.capacity})</option>)}</Select></div>
              <div className="space-y-1"><Label htmlFor="event-kind">Event type</Label><Select id="event-kind" value={eventType} onChange={(e) => setEventType(e.target.value)}><option value="conference">Conference</option><option value="meeting">Meeting</option><option value="ceremony">Ceremony</option><option value="training">Training</option><option value="other">Other</option></Select></div>
              <div className="space-y-1"><Label htmlFor="event-start">Start</Label><Input id="event-start" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="event-end">End</Label><Input id="event-end" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="event-expected">Expected attendance</Label><Input id="event-expected" type="number" min="1" value={attendanceCount} onChange={(e) => setAttendanceCount(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="event-audience">Audience</Label><Input id="event-audience" value={audience} onChange={(e) => setAudience(e.target.value)} /></div>
              <div className="space-y-1 md:col-span-2"><Label htmlFor="event-objectives">Purpose / objectives</Label><Input id="event-objectives" value={objectives} onChange={(e) => setObjectives(e.target.value)} /></div>
              <Button className="md:col-span-3" disabled={pending || !dashboard?.venues.some((venue) => venue.is_active)}>Submit proposal</Button>
            </form></CardContent>
          </Card>}

          <Card><CardHeader><CardTitle>Venue register</CardTitle><CardDescription>Availability is checked against pending and approved proposals.</CardDescription></CardHeader>
            <CardContent><DataTable data={dashboard?.venues ?? []} columns={[
              { key: "name", header: "Venue", render: (venue) => <span>{venue.name}<span className="block text-xs text-slate-500">{venue.location ?? "Location not recorded"}</span></span> },
              { key: "type", header: "Type", render: (venue) => venue.venue_type },
              { key: "capacity", header: "Capacity", render: (venue) => venue.capacity },
              { key: "status", header: "Status", render: (venue) => venue.is_active ? "Active" : "Inactive" },
            ]} exportFilename="event-venues.csv" /></CardContent>
          </Card>

          <Card><CardHeader><CardTitle>Event proposals & bookings</CardTitle><CardDescription>Proposal estimates are operational planning data, not accounting postings.</CardDescription></CardHeader>
            <CardContent><DataTable data={dashboard?.proposals ?? []} columns={eventColumns} exportFilename="event-proposals.csv" /></CardContent>
          </Card>

          {canManage && <Card>
            <CardHeader><CardTitle>Event requirements & accountability</CardTitle><CardDescription>Record equipment, catering, transport, attendance and exceptions for approved events.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-4">
                <div className="space-y-1"><Label htmlFor="ops-event">Approved event</Label><Select id="ops-event" value={eventId} onChange={(e) => setEventId(e.target.value)}><option value="">Select event</option>{(dashboard?.proposals ?? []).filter((event) => event.status === "approved").map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}</Select></div>
                <div className="space-y-1"><Label htmlFor="event-need-type">Requirement</Label><Select id="event-need-type" value={needType} onChange={(e) => setNeedType(e.target.value as EventNeed["need_type"])}><option value="equipment">Equipment</option><option value="catering">Catering</option><option value="transport">Transport</option></Select></div>
                <div className="space-y-1"><Label htmlFor="event-need">Requirement details</Label><Input id="event-need" value={needDescription} onChange={(e) => setNeedDescription(e.target.value)} /></div>
                <Button className="self-end" disabled={pending || !eventId || !needDescription} onClick={() => void runAction(() => setEventServiceNeeds(tenantId, eventId, [{ need_type: needType, description: needDescription, quantity: 1 }]), "Event requirement recorded.")}>Add requirement</Button>
              </div>
              <div className="grid gap-3 md:grid-cols-6">
                <div className="space-y-1"><Label htmlFor="attendee-name">Attendee</Label><Input id="attendee-name" value={attendeeName} onChange={(e) => setAttendeeName(e.target.value)} /></div>
                <div className="space-y-1"><Label htmlFor="attendee-type">Category</Label><Select id="attendee-type" value={attendeeType} onChange={(e) => setAttendeeType(e.target.value as typeof attendeeType)}><option value="student">Student</option><option value="staff">Staff</option><option value="guest">Guest</option></Select></div>
                <div className="space-y-1"><Label htmlFor="attendee-reference">Reference</Label><Input id="attendee-reference" value={attendeeReference} onChange={(e) => setAttendeeReference(e.target.value)} /></div>
                <div className="space-y-1"><Label htmlFor="attendance-status">Attendance</Label><Select id="attendance-status" value={attendeeStatus} onChange={(e) => setAttendeeStatus(e.target.value as typeof attendeeStatus)}><option value="present">Present</option><option value="expected">Expected</option><option value="absent">Absent</option><option value="excused">Excused</option></Select></div>
                <div className="space-y-1"><Label htmlFor="attendance-accountability">Accountability note</Label><Input id="attendance-accountability" value={accountabilityNote} onChange={(e) => setAccountabilityNote(e.target.value)} /></div>
                <Button className="self-end" disabled={pending || !eventId || !attendeeName} onClick={() => void runAction(() => recordEventAttendance(tenantId, eventId, [{
                  attendee_type: attendeeType, attendee_reference: attendeeReference, attendee_name: attendeeName,
                  attendance_status: attendeeStatus, accountability_note: accountabilityNote,
                }]), "Attendance recorded.")}>Record attendance</Button>
              </div>
              <DataTable data={dashboard?.needs ?? []} columns={[
                { key: "need", header: "Requirement", render: (need) => <span className="capitalize">{need.need_type}<span className="block text-xs text-slate-500">{need.description}</span></span> },
                { key: "event", header: "Event", render: (need) => dashboard?.proposals.find((event) => event.id === need.event_id)?.title ?? "—" },
                { key: "status", header: "Fulfilment", render: (need) => need.fulfillment_status },
                { key: "action", header: "Update", render: (need) => need.fulfillment_status === "requested" ? <Button size="sm" onClick={() => void runAction(() => updateEventServiceNeed(tenantId, need.id, "confirmed"), "Requirement confirmed.")}>Confirm</Button> : need.fulfillment_status === "confirmed" ? <Button size="sm" onClick={() => void runAction(() => updateEventServiceNeed(tenantId, need.id, "fulfilled"), "Requirement marked fulfilled.")}>Fulfilled</Button> : "—" },
              ]} exportFilename="event-service-needs.csv" />
              <DataTable data={dashboard?.attendance ?? []} columns={[
                { key: "attendee", header: "Attendee", render: (record) => <span>{record.attendee_name}<span className="block text-xs text-slate-500">{record.attendee_type} · {record.attendee_reference ?? "No reference"}</span></span> },
                { key: "event", header: "Event", render: (record) => dashboard?.proposals.find((event) => event.id === record.event_id)?.title ?? "—" },
                { key: "status", header: "Attendance", render: (record) => record.attendance_status },
                { key: "note", header: "Accountability", render: (record) => record.accountability_note ?? "—" },
              ]} exportFilename="event-attendance.csv" />
            </CardContent>
          </Card>}
        </>
      )}
    </div>
  );
}
