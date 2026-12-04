import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, ClipboardCheck } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listCohorts, listUnits } from "../../academics/services/academicsService";
import { listTimetableSlots } from "../../timetable/services/timetableService";
import {
  computeAttendancePercentage,
  createAttendanceSession,
  listAttendanceRoster,
  listAttendanceSessions,
  markStudentAttendance,
  reviewAttendanceCorrection,
  type AttendanceRosterRow,
  type AttendanceRecordRow,
} from "../services/attendanceService";

const today = new Date();
const localToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

export function AttendancePage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [timetableSlotId, setTimetableSlotId] = useState("");
  const [sessionDate, setSessionDate] = useState(localToday);
  const [selectedStatuses, setSelectedStatuses] = useState<Record<string, AttendanceRecordRow["status"]>>({});
  const [correctionReasons, setCorrectionReasons] = useState<Record<string, string>>({});
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const sessionsQuery = useQuery({
    queryKey: ["att-sessions", tenantId],
    queryFn: () => listAttendanceSessions(tenantId),
    enabled: Boolean(tenantId),
  });
  const slotsQuery = useQuery({
    queryKey: ["timetable-slots", tenantId],
    queryFn: () => listTimetableSlots(tenantId),
    enabled: Boolean(tenantId),
  });
  const cohortsQuery = useQuery({ queryKey: ["cohorts", tenantId], queryFn: () => listCohorts(tenantId), enabled: Boolean(tenantId) });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });

  const activeSessionId = selectedSessionId || sessionsQuery.data?.[0]?.id || "";
  const rosterQuery = useQuery({
    queryKey: ["att-roster", tenantId, activeSessionId],
    queryFn: () => listAttendanceRoster(tenantId, activeSessionId),
    enabled: Boolean(tenantId && activeSessionId),
  });

  const refreshAttendance = () => {
    void queryClient.invalidateQueries({ queryKey: ["att-sessions", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["att-roster", tenantId, activeSessionId] });
  };
  const createSessionMutation = useMutation({
    mutationFn: () => createAttendanceSession({ tenantId, timetableSlotId, sessionDate }),
    onSuccess: (newSessionId) => {
      setSelectedSessionId(newSessionId);
      setFeedback("Attendance register opened for the scheduled class session.");
      void queryClient.invalidateQueries({ queryKey: ["att-sessions", tenantId] });
    },
  });
  const markMutation = useMutation({
    mutationFn: ({ student, status }: { student: AttendanceRosterRow; status: AttendanceRecordRow["status"] }) =>
      markStudentAttendance({
        tenantId,
        sessionId: activeSessionId,
        studentId: student.student_id,
        status,
        correctionReason: correctionReasons[student.student_id],
      }),
    onSuccess: () => {
      setFeedback("Attendance saved. Changes to an existing mark are sent for independent review.");
      refreshAttendance();
    },
  });
  const reviewMutation = useMutation({
    mutationFn: ({ recordId, approve, reason }: { recordId: string; approve: boolean; reason?: string }) =>
      reviewAttendanceCorrection({ tenantId, recordId, approve, reason }),
    onSuccess: (_result, variables) => {
      setFeedback(variables.approve ? "Attendance correction approved." : "Attendance correction rejected.");
      refreshAttendance();
    },
  });

  const sessions = sessionsQuery.data ?? [];
  const roster = rosterQuery.data ?? [];
  const recorded = roster.filter((row) => row.status !== null);
  const sessionDay = ((new Date(`${sessionDate}T00:00:00`).getDay() + 6) % 7) + 1;
  const scheduledSlots = (slotsQuery.data ?? []).filter((slot) => slot.is_published && slot.day_of_week === sessionDay);
  const sessionDetails = sessions.find((item) => item.id === activeSessionId);
  const sessionError = sessionsQuery.error ?? slotsQuery.error ?? cohortsQuery.error ?? unitsQuery.error ?? rosterQuery.error;
  const actionError = createSessionMutation.error ?? markMutation.error ?? reviewMutation.error;

  const slotLabel = (slotId: string) => {
    const slot = slotsQuery.data?.find((item) => item.id === slotId);
    if (!slot) return slotId;
    const cohort = cohortsQuery.data?.find((item) => item.id === slot.cohort_id);
    const unit = unitsQuery.data?.find((item) => item.id === slot.unit_id);
    return `${cohort?.name ?? slot.cohort_id} · ${unit?.code ?? slot.unit_id} · ${slot.start_time.slice(0, 5)}–${slot.end_time.slice(0, 5)}`;
  };

  return (
    <ModuleGate moduleCode="attendance" requiredPermission="attendance.mark" moduleTitle="Attendance Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Class, Workshop & QR Attendance</h1>
          <p className="text-xs text-slate-500">
            Open registers from published timetable sessions, record attendance, and submit audited corrections for independent review.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {sessionError instanceof Error && <ErrorState error={sessionError.message} />}
        {actionError instanceof Error && <ErrorState error={actionError.message} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Attendance Sessions" value={sessions.length} icon={<CheckSquare className="h-4 w-4" />} />
          <KpiCard title="Students Marked" value={`${recorded.length}/${roster.length}`} icon={<ClipboardCheck className="h-4 w-4" />} />
          <KpiCard
            title="Attendance Rate"
            value={recorded.length ? `${computeAttendancePercentage(recorded.map((row) => ({ status: row.status! })))}%` : "—"}
            subtitle="Present, late or excused"
          />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Open or select a class register</CardTitle>
            <CardDescription>Registers are tied to the actual published class timetable and the date of the scheduled session.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="attendance-date">Session date</Label>
              <Input id="attendance-date" type="date" value={sessionDate} onChange={(event) => setSessionDate(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="attendance-slot">Published timetable session</Label>
              <Select id="attendance-slot" value={timetableSlotId} onChange={(event) => setTimetableSlotId(event.target.value)}>
                <option value="">Select scheduled session...</option>
                {scheduledSlots.map((slot) => (
                  <option key={slot.id} value={slot.id}>{slotLabel(slot.id)}</option>
                ))}
              </Select>
            </div>
            <div className="flex items-end">
              <Button
                onClick={() => createSessionMutation.mutate()}
                disabled={!timetableSlotId || createSessionMutation.isPending}
              >
                {createSessionMutation.isPending ? "Opening register..." : "Open attendance register"}
              </Button>
            </div>
            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="existing-attendance-session">Existing register</Label>
              <Select
                id="existing-attendance-session"
                value={activeSessionId}
                onChange={(event) => {
                  setSelectedSessionId(event.target.value);
                  setSelectedStatuses({});
                  setCorrectionReasons({});
                  setReviewReasons({});
                  setFeedback(null);
                }}
              >
                <option value="">Select a register...</option>
                {sessions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.session_date} · {slotLabel(item.timetable_slot_id ?? "")}
                  </option>
                ))}
              </Select>
            </div>
          </CardContent>
        </Card>

        {activeSessionId && (
          <Card>
            <CardHeader>
              <CardTitle>Session attendance register</CardTitle>
              <CardDescription>
                {sessionDetails
                  ? `${sessionDetails.session_date} · ${slotLabel(sessionDetails.timetable_slot_id ?? "")}`
                  : "Loading selected register..."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {rosterQuery.isLoading ? (
                <LoadingState message="Loading enrolled learners..." />
              ) : roster.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">No active class members were enrolled on this session date.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead>
                      <tr className="border-b text-xs uppercase text-slate-500">
                        <th className="px-3 py-2">Student</th>
                        <th className="px-3 py-2">Current status</th>
                        <th className="px-3 py-2">Mark / request correction</th>
                        <th className="px-3 py-2">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {roster.map((student) => {
                        const selectedStatus = selectedStatuses[student.student_id] ?? student.status ?? "present";
                        const requiresReason = student.status !== null && selectedStatus !== student.status;
                        const rowIsPending = student.correction_state === "pending";
                        return (
                          <tr key={student.student_id} className="border-b last:border-0">
                            <td className="px-3 py-3">
                              <p className="font-medium">{student.first_name} {student.last_name}</p>
                              <p className="font-mono text-xs text-slate-500">{student.admission_number}</p>
                            </td>
                            <td className="px-3 py-3">
                              {student.status ? (
                                <div className="space-y-1">
                                  <Badge tone={student.status === "present" ? "success" : student.status === "absent" ? "danger" : "warning"}>{student.status}</Badge>
                                  {rowIsPending && (
                                    <p className="text-xs text-amber-700">
                                      Change to {student.correction_requested_status}; awaiting independent review.
                                    </p>
                                  )}
                                  {student.correction_state === "rejected" && <p className="text-xs text-red-600">Correction was rejected.</p>}
                                </div>
                              ) : (
                                <Badge tone="neutral">Not marked</Badge>
                              )}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex min-w-56 flex-col gap-2">
                                <Select
                                  aria-label={`Attendance status for ${student.first_name} ${student.last_name}`}
                                  value={selectedStatus}
                                  disabled={rowIsPending}
                                  onChange={(event) =>
                                    setSelectedStatuses((current) => ({
                                      ...current,
                                      [student.student_id]: event.target.value as AttendanceRecordRow["status"],
                                    }))
                                  }
                                >
                                  <option value="present">Present</option>
                                  <option value="absent">Absent</option>
                                  <option value="late">Late</option>
                                  <option value="excused">Excused</option>
                                </Select>
                                {requiresReason && (
                                  <Input
                                    aria-label={`Correction reason for ${student.first_name} ${student.last_name}`}
                                    value={correctionReasons[student.student_id] ?? ""}
                                    onChange={(event) =>
                                      setCorrectionReasons((current) => ({ ...current, [student.student_id]: event.target.value }))
                                    }
                                    placeholder="Explain correction (10+ characters)"
                                  />
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-3">
                              {rowIsPending && student.correction_requested_by === session?.userId ? (
                                <span className="text-xs text-amber-700">Awaiting a different authorized reviewer.</span>
                              ) : rowIsPending ? (
                                <div className="flex min-w-48 flex-col gap-2">
                                  <Input
                                    aria-label={`Review reason for ${student.first_name} ${student.last_name}`}
                                    value={reviewReasons[student.student_id] ?? ""}
                                    onChange={(event) =>
                                      setReviewReasons((current) => ({ ...current, [student.student_id]: event.target.value }))
                                    }
                                    placeholder="Rejection reason if declining"
                                  />
                                  <div className="flex gap-2">
                                  <Button
                                    size="sm"
                                    disabled={reviewMutation.isPending}
                                    onClick={() => student.record_id && reviewMutation.mutate({ recordId: student.record_id, approve: true })}
                                  >
                                    Approve
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    disabled={reviewMutation.isPending || (reviewReasons[student.student_id] ?? "").trim().length < 10}
                                    onClick={() => student.record_id && reviewMutation.mutate({
                                      recordId: student.record_id,
                                      approve: false,
                                      reason: reviewReasons[student.student_id],
                                    })}
                                  >
                                    Reject
                                  </Button>
                                  </div>
                                </div>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={
                                    markMutation.isPending
                                    || (student.status !== null && selectedStatus === student.status)
                                    || (requiresReason && (correctionReasons[student.student_id] ?? "").trim().length < 10)
                                  }
                                  onClick={() => markMutation.mutate({ student, status: selectedStatus })}
                                >
                                  {requiresReason ? "Request correction" : student.status ? "Save mark" : "Record mark"}
                                </Button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
