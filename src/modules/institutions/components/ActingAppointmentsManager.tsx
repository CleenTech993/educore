import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  cancelInstitutionActingAppointment,
  createInstitutionActingAppointment,
  listInstitutionActingAppointments,
  type InstitutionOffice,
  type InstitutionActingAppointment,
  type InstitutionOrgMember,
} from "../services/organizationStructureService";

function localDateValue(): string {
  const date = new Date();
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
  return date.toISOString().slice(0, 10);
}

function statusTone(status: InstitutionActingAppointment["status"]) {
  if (status === "active") return "success";
  if (status === "scheduled") return "info";
  if (status === "cancelled") return "danger";
  return "neutral";
}

export function ActingAppointmentsManager({
  tenantId,
  offices,
  members,
}: {
  tenantId: string;
  offices: InstitutionOffice[];
  members: InstitutionOrgMember[];
}) {
  const queryClient = useQueryClient();
  const today = localDateValue();
  const [officeId, setOfficeId] = useState("");
  const [substantiveMembershipId, setSubstantiveMembershipId] = useState("");
  const [actingMembershipId, setActingMembershipId] = useState("");
  const [startsOn, setStartsOn] = useState(today);
  const [endsOn, setEndsOn] = useState(today);
  const [reason, setReason] = useState("");
  const [cancellationReason, setCancellationReason] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const appointmentsQuery = useQuery({
    queryKey: ["institution-acting-appointments", tenantId],
    queryFn: () => listInstitutionActingAppointments(tenantId),
    enabled: Boolean(tenantId),
  });

  const actingMutation = useMutation({
    mutationFn: () =>
      createInstitutionActingAppointment({
        tenantId,
        officeId,
        substantiveMembershipId: substantiveMembershipId || null,
        actingMembershipId,
        startsOn,
        endsOn,
        reason,
      }),
    onSuccess: async () => {
      setFeedback("Acting office coverage was recorded. No role permissions were transferred.");
      setReason("");
      setSubstantiveMembershipId("");
      setActingMembershipId("");
      await queryClient.invalidateQueries({ queryKey: ["institution-acting-appointments", tenantId] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (appointmentId: string) =>
      cancelInstitutionActingAppointment({
        tenantId,
        appointmentId,
        reason: cancellationReason,
      }),
    onSuccess: async () => {
      setFeedback("Acting appointment cancelled.");
      setCancellationReason("");
      await queryClient.invalidateQueries({ queryKey: ["institution-acting-appointments", tenantId] });
    },
  });

  const officeMembers = members.filter(
    (member) => member.status === "active" && member.office_id === officeId
  );
  const activeStaff = members.filter((member) => member.status === "active");

  const appointmentColumns: ColumnDef<InstitutionActingAppointment>[] = [
    { key: "office", header: "Office", render: (appointment) => appointment.office_name },
    {
      key: "coverage",
      header: "Acting / office holder",
      render: (appointment) => `${appointment.acting_name} / ${appointment.substantive_name ?? "Vacant"}`,
    },
    {
      key: "dates",
      header: "Dates",
      render: (appointment) => `${appointment.starts_on} to ${appointment.ends_on}`,
    },
    { key: "reason", header: "Reason", render: (appointment) => appointment.reason },
    {
      key: "status",
      header: "Status",
      render: (appointment) => (
        <Badge tone={statusTone(appointment.status)}>{appointment.status}</Badge>
      ),
    },
    {
      key: "action",
      header: "Action",
      render: (appointment) =>
        appointment.status === "active" || appointment.status === "scheduled" ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={cancellationReason.trim().length < 5 || cancelMutation.isPending}
            onClick={() => cancelMutation.mutate(appointment.appointment_id)}
          >
            Cancel
          </Button>
        ) : null,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CalendarClock className="h-4 w-4" /> Acting office appointments</CardTitle>
        <CardDescription>
          Record temporary office coverage with a reason and date range. This does not grant, copy, or change any role permissions.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {feedback && <SuccessBanner message={feedback} />}
        {appointmentsQuery.error && (
          <ErrorState
            error={appointmentsQuery.error instanceof Error ? appointmentsQuery.error.message : "Could not load acting appointments."}
          />
        )}
        {(actingMutation.error || cancelMutation.error) && (
          <ErrorState
            error={
              actingMutation.error instanceof Error
                ? actingMutation.error.message
                : cancelMutation.error instanceof Error
                  ? cancelMutation.error.message
                  : "Could not save the acting appointment."
            }
          />
        )}

        <form
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            setFeedback(null);
            actingMutation.mutate();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="acting-office">Office</Label>
            <Select id="acting-office" required value={officeId} onChange={(event) => {
              setOfficeId(event.target.value);
              setSubstantiveMembershipId("");
            }}>
              <option value="">Select an office</option>
              {offices.filter((office) => office.is_active).map((office) => (
                <option key={office.office_id} value={office.office_id}>{office.name}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="acting-holder">Substantive office holder (optional)</Label>
            <Select
              id="acting-holder"
              value={substantiveMembershipId}
              onChange={(event) => setSubstantiveMembershipId(event.target.value)}
              disabled={!officeId}
            >
              <option value="">Vacant / not specified</option>
              {officeMembers.map((member) => (
                <option key={member.membership_id} value={member.membership_id}>{member.full_name}</option>
              ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="acting-member">Acting staff member</Label>
            <Select id="acting-member" required value={actingMembershipId} onChange={(event) => setActingMembershipId(event.target.value)}>
              <option value="">Select active staff</option>
              {activeStaff
                .filter((member) => member.membership_id !== substantiveMembershipId)
                .map((member) => (
                  <option key={member.membership_id} value={member.membership_id}>{member.full_name} — {member.role_name}</option>
                ))}
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="acting-start-date">Starts on</Label>
            <Input
              id="acting-start-date"
              type="date"
              min={today}
              required
              value={startsOn}
              onChange={(event) => {
                const nextStart = event.target.value;
                setStartsOn(nextStart);
                if (endsOn < nextStart) setEndsOn(nextStart);
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="acting-end-date">Ends on</Label>
            <Input id="acting-end-date" type="date" min={startsOn || today} required value={endsOn} onChange={(event) => setEndsOn(event.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="acting-reason">Reason for coverage</Label>
            <Input id="acting-reason" required minLength={5} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <Button type="submit" disabled={!officeId || !actingMembershipId || actingMutation.isPending}>
              {actingMutation.isPending ? "Recording..." : "Record Acting Appointment"}
            </Button>
          </div>
        </form>

        <div className="space-y-1 sm:max-w-md">
          <Label htmlFor="acting-cancellation-reason">Cancellation reason (required to cancel)</Label>
          <Input
            id="acting-cancellation-reason"
            minLength={5}
            maxLength={1000}
            value={cancellationReason}
            onChange={(event) => setCancellationReason(event.target.value)}
            placeholder="For example, the office holder has returned"
          />
        </div>

        {appointmentsQuery.isLoading ? (
          <LoadingState message="Loading acting appointments..." />
        ) : (
          <DataTable
            data={appointmentsQuery.data ?? []}
            columns={appointmentColumns}
            searchPlaceholder="Search acting appointments..."
            searchFilter={(appointment, query) =>
              `${appointment.office_name} ${appointment.acting_name} ${appointment.substantive_name ?? ""} ${appointment.reason}`
                .toLowerCase()
                .includes(query)
            }
            emptyMessage="No acting office appointments have been recorded."
          />
        )}
      </CardContent>
    </Card>
  );
}
