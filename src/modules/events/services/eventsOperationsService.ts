import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface EventVenue {
  id: string;
  name: string;
  venue_type: string;
  location: string | null;
  capacity: number;
  is_active: boolean;
}

export interface EventProposal {
  id: string;
  venue_id: string;
  title: string;
  event_type: string;
  starts_at: string;
  ends_at: string;
  expected_attendance: number;
  status: "pending" | "approved" | "rejected" | "cancelled";
  decision_note: string | null;
  estimated_cost_kes: number | null;
}

export interface EventNeed {
  id: string;
  event_id: string;
  need_type: "equipment" | "catering" | "transport";
  description: string;
  quantity: number;
  fulfillment_status: string;
}

export interface EventAttendance {
  id: string;
  event_id: string;
  attendee_type: "student" | "staff" | "guest";
  attendee_name: string;
  attendee_reference: string | null;
  attendance_status: "expected" | "present" | "absent" | "excused";
  checked_in_at: string | null;
  accountability_note: string | null;
}

export interface EventsOperationsDashboard {
  venues: EventVenue[];
  proposals: EventProposal[];
  needs: EventNeed[];
  attendance: EventAttendance[];
}

async function operation<T>(tenantId: string, name: string, args: Record<string, unknown> = {}): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(name, { p_tenant_id: tenantId, ...args });
  if (error) throw new Error(error.message);
  return data as T;
}

export async function getEventsOperationsDashboard(tenantId: string): Promise<EventsOperationsDashboard> {
  const result = await operation<EventsOperationsDashboard>(tenantId, "get_events_operations_dashboard");
  if (!result || !Array.isArray(result.venues) || !Array.isArray(result.proposals)
      || !Array.isArray(result.needs) || !Array.isArray(result.attendance)) {
    throw new Error("Events operations dashboard returned an invalid response.");
  }
  return result;
}

export const createEventVenue = (tenantId: string, input: {
  name: string; venueType: string; location: string; capacity: number;
}) => operation<string>(tenantId, "create_event_venue", {
  p_name: input.name.trim(), p_venue_type: input.venueType, p_location: input.location.trim(),
  p_capacity: input.capacity,
});

export const createEventProposal = (tenantId: string, input: {
  venueId: string; title: string; eventType: string; startsAt: string; endsAt: string;
  expectedAttendance: number; audience: string; objectives: string; estimatedCostKes: number | null;
}) => operation<string>(tenantId, "create_event_proposal", {
  p_venue_id: input.venueId, p_title: input.title.trim(), p_event_type: input.eventType,
  p_starts_at: input.startsAt, p_ends_at: input.endsAt, p_expected_attendance: input.expectedAttendance,
  p_audience: input.audience.trim(), p_objectives: input.objectives.trim(),
  p_estimated_cost_kes: input.estimatedCostKes,
});

export const decideEventProposal = (tenantId: string, eventId: string, decision: "approved" | "rejected", note = "") =>
  operation<void>(tenantId, "decide_event_proposal", {
    p_event_id: eventId, p_decision: decision, p_note: note.trim(),
  });

export const setEventServiceNeeds = (tenantId: string, eventId: string, needs: Array<{
  need_type: EventNeed["need_type"]; description: string; quantity: number; unit?: string;
  estimated_cost_kes?: number | null; notes?: string;
}>) => operation<number>(tenantId, "set_event_service_needs", { p_event_id: eventId, p_needs: needs });

export const updateEventServiceNeed = (
  tenantId: string, needId: string, status: "confirmed" | "fulfilled" | "cancelled", notes = ""
) => operation<void>(tenantId, "update_event_service_need", {
  p_need_id: needId, p_status: status, p_notes: notes.trim(),
});

export const recordEventAttendance = (tenantId: string, eventId: string, attendees: Array<{
  attendee_type: EventAttendance["attendee_type"]; attendee_reference?: string;
  attendee_name: string; attendance_status: EventAttendance["attendance_status"];
  accountability_note?: string;
}>) => operation<number>(tenantId, "record_event_attendance", { p_event_id: eventId, p_attendees: attendees });

export const checkEventVenueAvailability = (
  tenantId: string, venueId: string, startsAt: string, endsAt: string
) => operation<boolean>(tenantId, "get_event_venue_availability", {
  p_venue_id: venueId, p_starts_at: startsAt, p_ends_at: endsAt,
});
