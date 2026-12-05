import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, CalendarDays, ClipboardList, Download, FileDown, Landmark, Printer, Users } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, PermissionDeniedState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import { downloadExcelXml, downloadPdf, openPrintView, type ExportCell } from "../../../shared/utilities/tableExports";
import { InstitutionalSecretariatPanel } from "../components/InstitutionalSecretariatPanel";
import {
  cancelInstitutionalMeeting,
  createInstitutionalDecision,
  createInstitutionalDirective,
  createInstitutionalMeeting,
  createInstitutionalMeetingResolution,
  getLeadershipDashboard,
  listInstitutionalDecisions,
  listInstitutionalDirectives,
  listInstitutionalMeetingAttendees,
  listInstitutionalMeetings,
  listLeadershipOfficeAssignments,
  listInstitutionalResolutions,
  listMyInstitutionOfficeAssignments,
  recordInstitutionalMeetingAttendance,
  saveInstitutionalMeetingMinutes,
  updateInstitutionalDirectiveProgress,
  updateInstitutionalResolutionProgress,
  verifyInstitutionalDirective,
  verifyInstitutionalMeetingResolution,
  type InstitutionalDirectiveRow,
  type InstitutionalMeetingRow,
} from "../services/leadershipService";

const dateTimeInput = () => {
  const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
};

const textAreaClass = "min-h-24 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950";
const fieldClass = "space-y-1.5";

export function LeadershipWorkspacePage() {
  const { session, can } = useAuth();
  const queryClient = useQueryClient();
  const tenantId = session?.activeMembership?.tenantId ?? "";
  const userId = session?.userId ?? "";
  const [feedback, setFeedback] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [meetingDraft, setMeetingDraft] = useState({
    meetingType: "executive_management",
    title: "",
    scheduledAt: dateTimeInput(),
    venue: "",
    chairMembershipId: "",
    secretaryMembershipId: session?.activeMembership?.id ?? "",
    agenda: "",
    attendeeMembershipIds: [] as string[],
  });
  const myAssignmentsQuery = useQuery({
    queryKey: ["leadership", tenantId, "my-office-assignments"],
    queryFn: () => listMyInstitutionOfficeAssignments(tenantId),
    enabled: Boolean(tenantId),
  });
  const [minutesDrafts, setMinutesDrafts] = useState<Record<string, string>>({});
  const [directiveDraft, setDirectiveDraft] = useState({
    title: "",
    directive: "",
    priority: "normal" as InstitutionalDirectiveRow["priority"],
    assignedOfficeId: "",
    assignedMembershipId: "",
    dueDate: "",
  });
  const [directiveProgress, setDirectiveProgress] = useState<Record<string, string>>({});
  const [resolutionDraft, setResolutionDraft] = useState({
    meetingId: "",
    resolution: "",
    assignedOfficeId: "",
    assignedMembershipId: "",
    dueDate: "",
  });
  const [resolutionProgress, setResolutionProgress] = useState<Record<string, string>>({});
  const [decisionDraft, setDecisionDraft] = useState({
    title: "",
    recommendation: "",
    financialImplicationsKes: "0",
    outcome: "recommendation" as "recommendation" | "approved" | "rejected" | "referred" | "noted",
    outcomeNotes: "",
    meetingId: "",
    workflowRequestId: "",
  });

  const canManageMeetings = can("leadership.meetings.manage") || can("leadership.meetings.secretariat");
  const canManageAllMeetings = can("leadership.meetings.manage");
  const canReadMeetings =
    canManageMeetings ||
    can("leadership.meetings.approve") ||
    can("leadership.executive.view") ||
    can("leadership.academics.view") ||
    can("leadership.administration.view") ||
    can("leadership.student_affairs.view") ||
    can("leadership.meetings.view");
  const canManageDirectives = can("leadership.directives.manage");
  const canManageDecisions = can("leadership.decisions.manage");
  const canReadDecisions = canManageDecisions || can("leadership.executive.view");

  const dashboardQuery = useQuery({
    queryKey: ["leadership", tenantId, "dashboard"],
    queryFn: () => getLeadershipDashboard(tenantId),
    enabled: Boolean(tenantId && can("leadership.dashboard.view")),
  });
  const meetingsQuery = useQuery({
    queryKey: ["leadership", tenantId, "meetings"],
    queryFn: () => listInstitutionalMeetings(tenantId),
    enabled: Boolean(tenantId && canReadMeetings),
  });
  const attendeesQuery = useQuery({
    queryKey: ["leadership", tenantId, "attendees"],
    queryFn: () => listInstitutionalMeetingAttendees(tenantId),
    enabled: Boolean(tenantId && canReadMeetings),
  });
  const directivesQuery = useQuery({
    queryKey: ["leadership", tenantId, "directives"],
    queryFn: () => listInstitutionalDirectives(tenantId),
    enabled: Boolean(tenantId),
  });
  const resolutionsQuery = useQuery({
    queryKey: ["leadership", tenantId, "resolutions"],
    queryFn: () => listInstitutionalResolutions(tenantId),
    enabled: Boolean(tenantId && canReadMeetings),
  });
  const decisionsQuery = useQuery({
    queryKey: ["leadership", tenantId, "decisions"],
    queryFn: () => listInstitutionalDecisions(tenantId),
    enabled: Boolean(tenantId && canReadDecisions),
  });
  const assignmentsQuery = useQuery({
    queryKey: ["leadership", tenantId, "office-assignments"],
    queryFn: () => listLeadershipOfficeAssignments(tenantId),
    enabled: Boolean(
      tenantId &&
      (canManageMeetings || canManageDirectives || can("leadership.correspondence.manage") || can("leadership.executive.view"))
    ),
  });

  const refresh = async (message: string) => {
    setErrorMessage("");
    setFeedback(message);
    await queryClient.invalidateQueries({ queryKey: ["leadership", tenantId] });
  };
  const onMutationError = (error: Error) => {
    setFeedback("");
    setErrorMessage(error.message);
  };
  const createMeetingMutation = useMutation({
    mutationFn: () => createInstitutionalMeeting({
      tenantId,
      meetingType: meetingDraft.meetingType,
      title: meetingDraft.title,
      scheduledAt: new Date(meetingDraft.scheduledAt).toISOString(),
      venue: meetingDraft.venue,
      chairMembershipId: meetingDraft.chairMembershipId || null,
      secretaryMembershipId: meetingDraft.secretaryMembershipId || null,
      agenda: meetingDraft.agenda,
      attendeeMembershipIds: meetingDraft.attendeeMembershipIds,
    }),
    onSuccess: () => {
      setMeetingDraft({
        meetingType: "executive_management",
        title: "",
        scheduledAt: dateTimeInput(),
        venue: "",
        chairMembershipId: "",
        secretaryMembershipId: session?.activeMembership?.id ?? "",
        agenda: "",
        attendeeMembershipIds: [],
      });
      return refresh("Institutional meeting scheduled.");
    },
    onError: onMutationError,
  });
  const meetingMinutesMutation = useMutation({
    mutationFn: ({ meeting, action }: { meeting: InstitutionalMeetingRow; action: "draft" | "submit" | "approve" }) =>
      saveInstitutionalMeetingMinutes({
        tenantId,
        meetingId: meeting.id,
        minutes: action === "approve" ? meeting.minutes ?? "" : minutesDrafts[meeting.id] ?? meeting.minutes ?? "",
        action,
      }),
    onSuccess: (_data, variables) =>
      refresh(variables.action === "approve" ? "Meeting minutes approved." : `Meeting minutes ${variables.action === "submit" ? "submitted" : "saved"}.`),
    onError: onMutationError,
  });
  const attendanceMutation = useMutation({
    mutationFn: ({ meetingId, membershipId, status }: { meetingId: string; membershipId: string; status: "invited" | "present" | "absent" | "apology" }) =>
      recordInstitutionalMeetingAttendance({ tenantId, meetingId, membershipId, attendanceStatus: status, note: "" }),
    onSuccess: () => refresh("Meeting attendance updated."),
    onError: onMutationError,
  });
  const cancelMeetingMutation = useMutation({
    mutationFn: ({ meetingId, reason }: { meetingId: string; reason: string }) =>
      cancelInstitutionalMeeting({ tenantId, meetingId, reason }),
    onSuccess: () => refresh("Meeting cancelled."),
    onError: onMutationError,
  });
  const createDirectiveMutation = useMutation({
    mutationFn: () => createInstitutionalDirective({
      tenantId,
      ...directiveDraft,
      assignedOfficeId: directiveDraft.assignedOfficeId || null,
      assignedMembershipId: directiveDraft.assignedMembershipId || null,
      dueDate: directiveDraft.dueDate || null,
    }),
    onSuccess: () => {
      setDirectiveDraft({
        title: "",
        directive: "",
        priority: "normal",
        assignedOfficeId: "",
        assignedMembershipId: "",
        dueDate: "",
      });
      return refresh("Institutional directive issued.");
    },
    onError: onMutationError,
  });
  const directiveProgressMutation = useMutation({
    mutationFn: ({ directiveId, status }: { directiveId: string; status: "acknowledged" | "in_progress" | "submitted_for_review" }) =>
      updateInstitutionalDirectiveProgress({
        tenantId,
        directiveId,
        newStatus: status,
        progressSummary: directiveProgress[directiveId] ?? "",
      }),
    onSuccess: () => refresh("Directive progress recorded."),
    onError: onMutationError,
  });
  const verifyDirectiveMutation = useMutation({
    mutationFn: ({ directiveId, complete }: { directiveId: string; complete: boolean }) =>
      verifyInstitutionalDirective({
        tenantId,
        directiveId,
        complete,
        reviewNote: directiveProgress[directiveId] ?? "",
      }),
    onSuccess: () => refresh("Directive review recorded."),
    onError: onMutationError,
  });
  const createResolutionMutation = useMutation({
    mutationFn: () => createInstitutionalMeetingResolution({
      tenantId,
      meetingId: resolutionDraft.meetingId,
      resolution: resolutionDraft.resolution,
      assignedOfficeId: resolutionDraft.assignedOfficeId || null,
      assignedMembershipId: resolutionDraft.assignedMembershipId || null,
      dueDate: resolutionDraft.dueDate || null,
    }),
    onSuccess: () => {
      setResolutionDraft({ meetingId: "", resolution: "", assignedOfficeId: "", assignedMembershipId: "", dueDate: "" });
      return refresh("Meeting resolution recorded.");
    },
    onError: onMutationError,
  });
  const resolutionProgressMutation = useMutation({
    mutationFn: ({ resolutionId, status }: { resolutionId: string; status: "in_progress" | "submitted_for_review" }) =>
      updateInstitutionalResolutionProgress({
        tenantId,
        resolutionId,
        newStatus: status,
        progressSummary: resolutionProgress[resolutionId] ?? "",
      }),
    onSuccess: () => refresh("Resolution progress recorded."),
    onError: onMutationError,
  });
  const verifyResolutionMutation = useMutation({
    mutationFn: ({ resolutionId, complete }: { resolutionId: string; complete: boolean }) =>
      verifyInstitutionalMeetingResolution({
        tenantId,
        resolutionId,
        complete,
        reviewNote: resolutionProgress[resolutionId] ?? "",
      }),
    onSuccess: () => refresh("Resolution review recorded."),
    onError: onMutationError,
  });
  const createDecisionMutation = useMutation({
    mutationFn: () => createInstitutionalDecision({
      tenantId,
      title: decisionDraft.title,
      recommendation: decisionDraft.recommendation,
      financialImplicationsKes: Number(decisionDraft.financialImplicationsKes),
      outcome: decisionDraft.outcome,
      outcomeNotes: decisionDraft.outcomeNotes,
      meetingId: decisionDraft.meetingId || null,
      workflowRequestId: decisionDraft.workflowRequestId || null,
    }),
    onSuccess: () => {
      setDecisionDraft({
        title: "",
        recommendation: "",
        financialImplicationsKes: "0",
        outcome: "recommendation",
        outcomeNotes: "",
        meetingId: "",
        workflowRequestId: "",
      });
      return refresh("Institutional decision recorded.");
    },
    onError: onMutationError,
  });

  const assignments = useMemo(() => assignmentsQuery.data ?? [], [assignmentsQuery.data]);
  const members = useMemo(
    () => assignments.filter((assignment) => assignment.membership_id),
    [assignments]
  );
  const myOfficeIds = new Set(
    (myAssignmentsQuery.data ?? [])
      .map((assignment) => assignment.office_id)
      .filter((officeId): officeId is string => typeof officeId === "string")
  );
  const memberName = (membershipId: string | null) =>
    members.find((member) => member.membership_id === membershipId)?.member_name ?? membershipId ?? "Unassigned";
  const visibleMeetings = useMemo(
    () => [...(meetingsQuery.data ?? [])].sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)),
    [meetingsQuery.data]
  );
  const hasLeadershipAccess =
    can("leadership.dashboard.view") ||
    can("leadership.executive.view") ||
    can("leadership.administration.view") ||
    can("leadership.academics.view") ||
    can("leadership.student_affairs.view") ||
    can("leadership.meetings.view") ||
    can("leadership.meetings.manage") ||
    can("leadership.meetings.secretariat") ||
    can("leadership.meetings.approve") ||
    can("leadership.directives.manage") ||
    can("leadership.decisions.manage") ||
    can("leadership.secretariat.manage") ||
    can("leadership.correspondence.manage");

  if (!session?.activeMembership) {
    return <PermissionDeniedState moduleName="institutional leadership" />;
  }
  if (!hasLeadershipAccess && !directivesQuery.data?.length) {
    return <PermissionDeniedState moduleName="institutional leadership" />;
  }
  if (dashboardQuery.isLoading || meetingsQuery.isLoading || directivesQuery.isLoading) {
    return <LoadingState message="Loading authorized leadership records..." />;
  }

  const metrics = dashboardQuery.data;
  const attendees = attendeesQuery.data ?? [];
  const directives = directivesQuery.data ?? [];
  const resolutions = resolutionsQuery.data ?? [];
  const decisions = decisionsQuery.data ?? [];
  const approvedMeetings = visibleMeetings.filter((meeting) => meeting.status === "approved");
  const reportRows: ExportCell[][] = [
    ["Institution", session.activeMembership.institution.name, "", "", "", "", ""],
    ["Generated", new Date().toLocaleString(), "", "", "", "", ""],
  ];
  if (metrics) {
    reportRows.push(
      ["Students", metrics.total_students, "", "", "", "", ""],
      ["Programmes", metrics.active_programmes, "", "", "", "", ""],
      ["Departments", metrics.active_departments, "", "", "", "", ""],
      ["Approvals assigned to my roles", metrics.pending_approvals, "", "", "", "", ""]
    );
    if (can("leadership.executive.view") || can("leadership.administration.view")) {
      reportRows.push(["Staff", metrics.total_staff, "", "", "", "", ""]);
    }
    if (can("leadership.executive.view") || can("leadership.administration.view") || can("leadership.academics.view")) {
      reportRows.push(["Pending admissions", metrics.pending_admissions, "", "", "", "", ""]);
    }
    if (can("leadership.executive.view") || can("leadership.administration.view")) {
      reportRows.push(["Pending procurement requisitions", metrics.pending_procurement_requisitions, "", "", "", "", ""]);
    }
    if (can("leadership.executive.view")) {
      reportRows.push(
        ["Total billed (KES)", metrics.total_billed_kes, "", "", "", "", ""],
        ["Total collected (KES)", metrics.total_collected_kes, "", "", "", "", ""]
      );
    }
    if (can("leadership.executive.view") || can("leadership.academics.view")) {
      reportRows.push(["CBET competent rate (%)", metrics.cbet_competent_rate_pct, "", "", "", "", ""]);
    }
    if (can("leadership.executive.view") || can("leadership.student_affairs.view")) {
      reportRows.push(
        ["Open student welfare cases (count only)", metrics.open_welfare_cases, "", "", "", "", ""],
        ["Pending student welfare requests (count only)", metrics.pending_welfare_requests, "", "", "", "", ""],
        ["Active student clubs", metrics.active_student_clubs, "", "", "", "", ""]
      );
    }
  }
  for (const meeting of visibleMeetings) {
    reportRows.push(["Meeting", meeting.reference_number, meeting.title, meeting.status, meeting.scheduled_at, meeting.meeting_type, meeting.venue ?? ""]);
  }
  for (const directive of directives) {
    reportRows.push(["Directive", directive.reference_number, directive.title, directive.status, "", directive.priority, directive.due_date ?? ""]);
  }
  for (const decision of decisions) {
    reportRows.push(["Decision", decision.reference_number, decision.title, decision.outcome, decision.recorded_at, "", ""]);
  }
  const exportLeadershipReport = (format: "excel" | "pdf" | "print") => {
    const title = `${session.activeMembership!.institution.name} — Leadership Report`;
    const headers = ["Category", "Reference / metric", "Title / value", "Status", "Date", "Type / priority", "Venue / due date"];
    const filename = `${session.activeMembership!.institution.code}-leadership-report`;
    if (format === "excel") {
      downloadExcelXml(`${filename}.xls`, title, headers, reportRows);
    } else if (format === "pdf") {
      downloadPdf(`${filename}.pdf`, title, headers, reportRows);
    } else if (!openPrintView(title, headers, reportRows)) {
      setErrorMessage("The print view could not open. Allow pop-ups and try again.");
    }
  };

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">Leadership & Governance</h1>
          <p className="mt-1 text-sm text-slate-500">
            {session.activeMembership.institution.name} · {session.activeMembership.roleName}
          </p>
        </div>
        <Badge tone="info">Permission-scoped institutional records</Badge>
      </header>
      {(can("leadership.reports.view") || can("leadership.executive.view")) && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => exportLeadershipReport("print")}><Printer className="h-4 w-4" />Print report</Button>
          <Button type="button" variant="outline" size="sm" onClick={() => exportLeadershipReport("excel")}><Download className="h-4 w-4" />Export Excel</Button>
          <Button type="button" size="sm" onClick={() => exportLeadershipReport("pdf")}><FileDown className="h-4 w-4" />Download PDF</Button>
        </div>
      )}

      {feedback && <SuccessBanner message={feedback} />}
      {errorMessage && <ErrorState title="Leadership action failed" error={errorMessage} />}
      {[dashboardQuery, meetingsQuery, attendeesQuery, directivesQuery, resolutionsQuery, decisionsQuery, assignmentsQuery, myAssignmentsQuery]
        .filter((query) => query.isError)
        .map((query, index) => (
          <ErrorState key={index} error={query.error instanceof Error ? query.error.message : "Unable to load an authorized leadership record."} />
        ))}

      {metrics && (
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard title="Students" value={metrics.total_students} icon={<Users className="h-4 w-4" />} />
          <KpiCard title="Staff" value={metrics.total_staff} icon={<Users className="h-4 w-4" />} />
          <KpiCard title="Programmes & departments" value={`${metrics.active_programmes} / ${metrics.active_departments}`} icon={<BookOpen className="h-4 w-4" />} />
          <KpiCard title="Pending approvals" value={metrics.pending_approvals} icon={<ClipboardList className="h-4 w-4" />} />
          {can("leadership.administration.view") || can("leadership.executive.view") ? (
            <KpiCard title="Pending admissions" value={metrics.pending_admissions} icon={<Users className="h-4 w-4" />} />
          ) : null}
          {can("leadership.administration.view") || can("leadership.executive.view") ? (
            <KpiCard title="Pending procurement" value={metrics.pending_procurement_requisitions} icon={<ClipboardList className="h-4 w-4" />} />
          ) : null}
          {can("leadership.executive.view") ? (
            <>
              <KpiCard title="Billed" value={formatKes(metrics.total_billed_kes)} icon={<Landmark className="h-4 w-4" />} />
              <KpiCard title="Collected" value={formatKes(metrics.total_collected_kes)} icon={<Landmark className="h-4 w-4" />} />
            </>
          ) : null}
          {can("leadership.academics.view") || can("leadership.executive.view") ? (
            <KpiCard title="CBET competent rate" value={`${metrics.cbet_competent_rate_pct}%`} icon={<BookOpen className="h-4 w-4" />} />
          ) : null}
          {(can("leadership.student_affairs.view") || can("leadership.executive.view")) && (
            <>
              <KpiCard title="Open welfare cases · count only" value={metrics.open_welfare_cases} icon={<Users className="h-4 w-4" />} />
              <KpiCard title="Pending welfare requests · count only" value={metrics.pending_welfare_requests} icon={<ClipboardList className="h-4 w-4" />} />
              <KpiCard title="Active student clubs" value={metrics.active_student_clubs} icon={<Users className="h-4 w-4" />} />
            </>
          )}
          {(canManageDirectives || can("leadership.executive.view")) && (
            <KpiCard title="Open / overdue directives" value={`${metrics.open_directives} / ${metrics.overdue_directives}`} icon={<ClipboardList className="h-4 w-4" />} />
          )}
          {canReadMeetings && <KpiCard title="Upcoming meetings" value={metrics.upcoming_meetings} icon={<CalendarDays className="h-4 w-4" />} />}
        </section>
      )}

      {canManageMeetings && (
        <Card>
          <CardHeader>
            <CardTitle>Schedule institutional meeting</CardTitle>
            <CardDescription>Create an agenda-led meeting and invite active institutional members.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4 md:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault();
                createMeetingMutation.mutate();
              }}
            >
              <div className={fieldClass}>
                <Label>Meeting type</Label>
                <Select value={meetingDraft.meetingType} onChange={(event) => setMeetingDraft({ ...meetingDraft, meetingType: event.target.value })}>
                  <option value="executive_management">Executive management</option>
                  <option value="academic_board">Academic board</option>
                  <option value="student_affairs">Student affairs</option>
                  <option value="finance_procurement">Finance & procurement</option>
                  <option value="committee">Committee</option>
                  <option value="special">Special</option>
                  <option value="emergency">Emergency</option>
                  <option value="other">Other</option>
                </Select>
              </div>
              <div className={fieldClass}>
                <Label>Title</Label>
                <Input required minLength={3} maxLength={200} value={meetingDraft.title} onChange={(event) => setMeetingDraft({ ...meetingDraft, title: event.target.value })} />
              </div>
              <div className={fieldClass}>
                <Label>Date and time</Label>
                <Input required type="datetime-local" value={meetingDraft.scheduledAt} onChange={(event) => setMeetingDraft({ ...meetingDraft, scheduledAt: event.target.value })} />
              </div>
              <div className={fieldClass}>
                <Label>Venue</Label>
                <Input maxLength={250} value={meetingDraft.venue} onChange={(event) => setMeetingDraft({ ...meetingDraft, venue: event.target.value })} />
              </div>
              <div className={fieldClass}>
                <Label>Chair</Label>
                <Select value={meetingDraft.chairMembershipId} onChange={(event) => setMeetingDraft({ ...meetingDraft, chairMembershipId: event.target.value })}>
                  <option value="">Select chair</option>
                  {members.map((member) => <option key={member.membership_id} value={member.membership_id!}>{member.member_name} · {member.role_name}</option>)}
                </Select>
              </div>
              <div className={fieldClass}>
                <Label>Secretary</Label>
                <Select
                  disabled={!canManageAllMeetings}
                  value={meetingDraft.secretaryMembershipId}
                  onChange={(event) => setMeetingDraft({ ...meetingDraft, secretaryMembershipId: event.target.value })}
                >
                  {canManageAllMeetings && <option value="">Select secretary</option>}
                  {!canManageAllMeetings && session?.activeMembership && (
                    <option value={session.activeMembership.id}>{session.fullName} (you)</option>
                  )}
                  {canManageAllMeetings && members.map((member) => <option key={member.membership_id} value={member.membership_id!}>{member.member_name} · {member.role_name}</option>)}
                </Select>
              </div>
              <div className={`${fieldClass} md:col-span-2`}>
                <Label>Agenda</Label>
                <textarea required maxLength={8000} className={textAreaClass} value={meetingDraft.agenda} onChange={(event) => setMeetingDraft({ ...meetingDraft, agenda: event.target.value })} />
              </div>
              <div className={`${fieldClass} md:col-span-2`}>
                <Label>Invite attendees</Label>
                <Select
                  multiple
                  className="h-32"
                  value={meetingDraft.attendeeMembershipIds}
                  onChange={(event) => setMeetingDraft({
                    ...meetingDraft,
                    attendeeMembershipIds: Array.from(event.target.selectedOptions, (option) => option.value),
                  })}
                >
                  {members.map((member) => <option key={member.membership_id} value={member.membership_id!}>{member.member_name} · {member.office_name ?? member.role_name}</option>)}
                </Select>
              </div>
              <div className="md:col-span-2">
                <Button type="submit" disabled={createMeetingMutation.isPending || assignmentsQuery.isLoading}>Schedule meeting</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {canReadMeetings && (
        <Card>
          <CardHeader>
            <CardTitle>Institutional meetings</CardTitle>
            <CardDescription>Meeting access is restricted by role and meeting category; approvals require a separate reviewer.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {visibleMeetings.length === 0 ? <p className="text-sm text-slate-500">No meeting records are available to your role.</p> : visibleMeetings.map((meeting) => {
              const meetingAttendees = attendees.filter((attendee) => attendee.meeting_id === meeting.id);
              return (
                <article key={meeting.id} className="rounded-md border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{meeting.title}</p>
                      <p className="text-xs text-slate-500">{meeting.reference_number} · {meeting.meeting_type.replace(/_/g, " ")} · {new Date(meeting.scheduled_at).toLocaleString()}</p>
                      {meeting.venue && <p className="mt-1 text-xs text-slate-500">Venue: {meeting.venue}</p>}
                    </div>
                    <Badge tone={meeting.status === "approved" ? "success" : meeting.status === "cancelled" ? "danger" : meeting.status === "submitted" ? "warning" : "neutral"}>{meeting.status.replace(/_/g, " ")}</Badge>
                  </div>
                  <div className="mt-3 grid gap-3 text-sm md:grid-cols-2">
                    <div><p className="text-xs font-semibold uppercase text-slate-500">Agenda</p><p className="whitespace-pre-wrap">{meeting.agenda || "No agenda recorded."}</p></div>
                    <div><p className="text-xs font-semibold uppercase text-slate-500">Minutes</p><p className="whitespace-pre-wrap">{meeting.minutes || "Minutes not submitted."}</p></div>
                  </div>
                  {meetingAttendees.length > 0 && (
                    <div className="mt-3">
                      <p className="text-xs font-semibold uppercase text-slate-500">Attendance</p>
                      <div className="mt-1 flex flex-wrap gap-2">
                        {meetingAttendees.map((attendee) => (
                          <label key={attendee.membership_id} className="flex items-center gap-1.5 text-xs">
                            <span>{memberName(attendee.membership_id)}</span>
                            {canManageMeetings && meeting.status !== "cancelled" ? (
                              <Select
                                aria-label={`Attendance for ${memberName(attendee.membership_id)}`}
                                className="h-7 w-32"
                                value={attendee.attendance_status}
                                onChange={(event) => attendanceMutation.mutate({
                                  meetingId: meeting.id,
                                  membershipId: attendee.membership_id,
                                  status: event.target.value as "invited" | "present" | "absent" | "apology",
                                })}
                              >
                                <option value="invited">Invited</option>
                                <option value="present">Present</option>
                                <option value="absent">Absent</option>
                                <option value="apology">Apology</option>
                              </Select>
                            ) : <Badge>{attendee.attendance_status}</Badge>}
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                  {canManageMeetings && !["approved", "cancelled"].includes(meeting.status) && (
                    <div className="mt-4 space-y-2">
                      <Label htmlFor={`minutes-${meeting.id}`}>Edit minutes</Label>
                      <textarea
                        id={`minutes-${meeting.id}`}
                        maxLength={12000}
                        className={textAreaClass}
                        value={minutesDrafts[meeting.id] ?? meeting.minutes ?? ""}
                        onChange={(event) => setMinutesDrafts({ ...minutesDrafts, [meeting.id]: event.target.value })}
                      />
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={meetingMinutesMutation.isPending} onClick={() => meetingMinutesMutation.mutate({ meeting, action: "draft" })}>Save draft</Button>
                        <Button type="button" size="sm" disabled={meetingMinutesMutation.isPending} onClick={() => meetingMinutesMutation.mutate({ meeting, action: "submit" })}>Submit for approval</Button>
                        {can("leadership.meetings.manage") && meeting.status === "scheduled" && (
                          <Button type="button" variant="destructive" size="sm" disabled={cancelMeetingMutation.isPending} onClick={() => {
                            const reason = window.prompt("Why is this meeting being cancelled?") ?? "";
                            if (reason.trim()) cancelMeetingMutation.mutate({ meetingId: meeting.id, reason });
                          }}>Cancel meeting</Button>
                        )}
                      </div>
                    </div>
                  )}
                  {can("leadership.meetings.approve") && meeting.status === "submitted" && meeting.created_by !== userId && (
                    <Button className="mt-3" size="sm" disabled={meetingMinutesMutation.isPending} onClick={() => meetingMinutesMutation.mutate({ meeting, action: "approve" })}>Approve minutes</Button>
                  )}
                  {can("leadership.meetings.manage") && meeting.status === "approved" && (
                    <div className="mt-4 rounded-md bg-slate-50 p-3 dark:bg-slate-950">
                      <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => {
                        event.preventDefault();
                        createResolutionMutation.mutate();
                      }}>
                        <p className="text-sm font-semibold md:col-span-2">Record a resolution</p>
                        <textarea required minLength={5} maxLength={4000} className={`${textAreaClass} md:col-span-2`} placeholder="Resolution and required action" value={resolutionDraft.meetingId === meeting.id ? resolutionDraft.resolution : ""} onChange={(event) => setResolutionDraft({ ...resolutionDraft, meetingId: meeting.id, resolution: event.target.value })} />
                        <Select value={resolutionDraft.meetingId === meeting.id ? resolutionDraft.assignedOfficeId : ""} onChange={(event) => setResolutionDraft({ ...resolutionDraft, meetingId: meeting.id, assignedOfficeId: event.target.value })}>
                          <option value="">Select responsible office</option>
                          {Array.from(new Map(assignments.map((assignment) => [assignment.office_id, assignment])).values()).map((office) => <option key={office.office_id} value={office.office_id}>{office.office_name}</option>)}
                        </Select>
                        <Input type="date" value={resolutionDraft.meetingId === meeting.id ? resolutionDraft.dueDate : ""} onChange={(event) => setResolutionDraft({ ...resolutionDraft, meetingId: meeting.id, dueDate: event.target.value })} />
                        <Button type="submit" size="sm" disabled={createResolutionMutation.isPending || resolutionDraft.meetingId !== meeting.id}>Save resolution</Button>
                      </form>
                    </div>
                  )}
                </article>
              );
            })}
          </CardContent>
        </Card>
      )}

      {(canManageDirectives || directives.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle>Institutional directives</CardTitle>
            <CardDescription>Issue assignments, submit progress, and independently verify completion.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {canManageDirectives && (
              <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => {
                event.preventDefault();
                createDirectiveMutation.mutate();
              }}>
                <Input required minLength={3} maxLength={200} placeholder="Directive title" value={directiveDraft.title} onChange={(event) => setDirectiveDraft({ ...directiveDraft, title: event.target.value })} />
                <Select value={directiveDraft.priority} onChange={(event) => setDirectiveDraft({ ...directiveDraft, priority: event.target.value as InstitutionalDirectiveRow["priority"] })}>
                  <option value="low">Low priority</option><option value="normal">Normal priority</option><option value="high">High priority</option><option value="urgent">Urgent</option>
                </Select>
                <textarea required minLength={5} maxLength={5000} className={`${textAreaClass} md:col-span-2`} placeholder="Directive instructions and expected outcome" value={directiveDraft.directive} onChange={(event) => setDirectiveDraft({ ...directiveDraft, directive: event.target.value })} />
                <Select value={directiveDraft.assignedOfficeId} onChange={(event) => setDirectiveDraft({ ...directiveDraft, assignedOfficeId: event.target.value, assignedMembershipId: "" })}>
                  <option value="">Select responsible office</option>
                  {Array.from(new Map(assignments.map((assignment) => [assignment.office_id, assignment])).values()).map((office) => <option key={office.office_id} value={office.office_id}>{office.office_name}</option>)}
                </Select>
                <Select value={directiveDraft.assignedMembershipId} onChange={(event) => setDirectiveDraft({ ...directiveDraft, assignedMembershipId: event.target.value })}>
                  <option value="">Optional named assignee</option>
                  {members.filter((member) => !directiveDraft.assignedOfficeId || assignments.some((row) => row.office_id === directiveDraft.assignedOfficeId && row.membership_id === member.membership_id)).map((member) => <option key={member.membership_id} value={member.membership_id!}>{member.member_name} · {member.role_name}</option>)}
                </Select>
                <Input type="date" value={directiveDraft.dueDate} onChange={(event) => setDirectiveDraft({ ...directiveDraft, dueDate: event.target.value })} />
                <Button type="submit" disabled={createDirectiveMutation.isPending || assignmentsQuery.isLoading}>Issue directive</Button>
              </form>
            )}
            {directives.length === 0 ? <p className="text-sm text-slate-500">No directives are visible to your account.</p> : directives.map((directive) => {
              const isAssigned = directive.assigned_membership_id === session.activeMembership?.id ||
                myOfficeIds.has(directive.assigned_office_id ?? "") ||
                assignments.some((assignment) => assignment.membership_id === session.activeMembership?.id && assignment.office_id === directive.assigned_office_id);
              const canProgress = isAssigned || canManageDirectives;
              return (
                <article key={directive.id} className="rounded-md border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div><p className="font-semibold">{directive.title} <span className="text-xs font-normal text-slate-500">{directive.reference_number}</span></p><p className="text-xs text-slate-500">{directive.priority} priority · due {directive.due_date ?? "not specified"} · {directive.status.replace(/_/g, " ")}</p></div>
                    <Badge tone={directive.status === "completed" ? "success" : directive.status === "cancelled" ? "danger" : "warning"}>{directive.status.replace(/_/g, " ")}</Badge>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm">{directive.directive}</p>
                  {directive.progress_summary && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">Latest update: {directive.progress_summary}</p>}
                  {canProgress && !["completed", "cancelled"].includes(directive.status) && (
                    <div className="mt-3 space-y-2">
                      <textarea minLength={5} maxLength={4000} className={textAreaClass} placeholder={directive.status === "submitted_for_review" && canManageDirectives ? "Independent review note" : "Progress update (at least 5 characters)"} value={directiveProgress[directive.id] ?? ""} onChange={(event) => setDirectiveProgress({ ...directiveProgress, [directive.id]: event.target.value })} />
                      <div className="flex flex-wrap gap-2">
                        {directive.status !== "submitted_for_review" && (
                          <>
                            <Button size="sm" variant="outline" disabled={directiveProgressMutation.isPending} onClick={() => directiveProgressMutation.mutate({ directiveId: directive.id, status: "in_progress" })}>Save progress</Button>
                            <Button size="sm" disabled={directiveProgressMutation.isPending} onClick={() => directiveProgressMutation.mutate({ directiveId: directive.id, status: "submitted_for_review" })}>Submit for verification</Button>
                          </>
                        )}
                        {canManageDirectives && directive.status === "submitted_for_review" && (
                          <>
                            <Button size="sm" disabled={verifyDirectiveMutation.isPending} onClick={() => verifyDirectiveMutation.mutate({ directiveId: directive.id, complete: true })}>Verify complete</Button>
                            <Button size="sm" variant="outline" disabled={verifyDirectiveMutation.isPending} onClick={() => verifyDirectiveMutation.mutate({ directiveId: directive.id, complete: false })}>Return for work</Button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </CardContent>
        </Card>
      )}

      {resolutions.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Meeting resolutions</CardTitle><CardDescription>Track resolution owners, due dates, and independent completion review.</CardDescription></CardHeader>
          <CardContent className="space-y-3">
            {resolutions.map((resolution) => {
              const isAssigned = resolution.assigned_membership_id === session.activeMembership?.id ||
                myOfficeIds.has(resolution.assigned_office_id ?? "") ||
                assignments.some((assignment) => assignment.membership_id === session.activeMembership?.id && assignment.office_id === resolution.assigned_office_id);
              const canProgress = isAssigned || canManageMeetings;
              return (
                <article key={resolution.id} className="rounded-md border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex flex-wrap justify-between gap-2">
                    <div><p className="font-semibold">{resolution.reference_number}</p><p className="text-xs text-slate-500">Due {resolution.due_date ?? "not specified"} · {resolution.status.replace(/_/g, " ")}</p></div>
                    <Badge>{resolution.status.replace(/_/g, " ")}</Badge>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm">{resolution.resolution}</p>
                  {resolution.progress_summary && <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{resolution.progress_summary}</p>}
                  {canProgress && !["completed", "cancelled"].includes(resolution.status) && (
                    <div className="mt-3 space-y-2">
                      <textarea minLength={5} maxLength={4000} className={textAreaClass} placeholder="Progress or independent review note" value={resolutionProgress[resolution.id] ?? ""} onChange={(event) => setResolutionProgress({ ...resolutionProgress, [resolution.id]: event.target.value })} />
                      <div className="flex flex-wrap gap-2">
                        {resolution.status !== "submitted_for_review" && <Button size="sm" variant="outline" onClick={() => resolutionProgressMutation.mutate({ resolutionId: resolution.id, status: "in_progress" })}>Save progress</Button>}
                        {resolution.status === "in_progress" && <Button size="sm" onClick={() => resolutionProgressMutation.mutate({ resolutionId: resolution.id, status: "submitted_for_review" })}>Submit for verification</Button>}
                        {can("leadership.meetings.approve") && resolution.status === "submitted_for_review" && (
                          <>
                            <Button size="sm" onClick={() => verifyResolutionMutation.mutate({ resolutionId: resolution.id, complete: true })}>Verify complete</Button>
                            <Button size="sm" variant="outline" onClick={() => verifyResolutionMutation.mutate({ resolutionId: resolution.id, complete: false })}>Return for work</Button>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </CardContent>
        </Card>
      )}

      {canManageDecisions && (
        <Card>
          <CardHeader><CardTitle>Executive decision register</CardTitle><CardDescription>Approved and rejected decisions must reference their completed central workflow request.</CardDescription></CardHeader>
          <CardContent className="space-y-4">
            <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => {
              event.preventDefault();
              createDecisionMutation.mutate();
            }}>
              <Input required minLength={3} maxLength={200} placeholder="Decision title" value={decisionDraft.title} onChange={(event) => setDecisionDraft({ ...decisionDraft, title: event.target.value })} />
              <Select value={decisionDraft.outcome} onChange={(event) => setDecisionDraft({ ...decisionDraft, outcome: event.target.value as typeof decisionDraft.outcome })}>
                <option value="recommendation">Recommendation</option><option value="approved">Approved by workflow</option><option value="rejected">Rejected by workflow</option><option value="referred">Referred</option><option value="noted">Noted</option>
              </Select>
              <textarea required minLength={5} maxLength={4000} className={`${textAreaClass} md:col-span-2`} placeholder="Recommendation and rationale" value={decisionDraft.recommendation} onChange={(event) => setDecisionDraft({ ...decisionDraft, recommendation: event.target.value })} />
              <Input type="number" min="0" step="0.01" required value={decisionDraft.financialImplicationsKes} onChange={(event) => setDecisionDraft({ ...decisionDraft, financialImplicationsKes: event.target.value })} aria-label="Financial implications in KES" />
              <Input placeholder="Completed workflow request ID (required for approved/rejected)" value={decisionDraft.workflowRequestId} onChange={(event) => setDecisionDraft({ ...decisionDraft, workflowRequestId: event.target.value })} />
              <Select value={decisionDraft.meetingId} onChange={(event) => setDecisionDraft({ ...decisionDraft, meetingId: event.target.value })}>
                <option value="">No meeting linked</option>
                {approvedMeetings.map((meeting) => <option key={meeting.id} value={meeting.id}>{meeting.reference_number} · {meeting.title}</option>)}
              </Select>
              <Input required minLength={3} maxLength={2000} placeholder="Outcome notes" value={decisionDraft.outcomeNotes} onChange={(event) => setDecisionDraft({ ...decisionDraft, outcomeNotes: event.target.value })} />
              <Button type="submit" disabled={createDecisionMutation.isPending}>Record decision</Button>
            </form>
            {decisions.map((decision) => (
              <article key={decision.id} className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
                <div className="flex justify-between gap-2"><p className="font-semibold">{decision.reference_number} · {decision.title}</p><Badge>{decision.outcome}</Badge></div>
                <p className="mt-1 whitespace-pre-wrap text-sm">{decision.recommendation}</p>
                <p className="mt-1 text-xs text-slate-500">{decision.outcome_notes} · Financial implications: {formatKes(Number(decision.financial_implications_kes))}</p>
              </article>
            ))}
          </CardContent>
        </Card>
      )}

      <InstitutionalSecretariatPanel
        tenantId={tenantId}
        officeAssignments={assignments}
        myOfficeIds={myOfficeIds}
        canManage={
          can("leadership.executive.view") ||
          can("leadership.secretariat.manage") ||
          can("leadership.correspondence.manage")
        }
      />
    </div>
  );
}
