import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
} from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import type { DepartmentStaffAssignmentRow } from "../services/departmentService";
import {
  createDepartmentMeeting,
  createDepartmentMeetingAction,
  createDepartmentQualityFinding,
  createDepartmentQualityReview,
  createDepartmentWorkPlan,
  createDepartmentWorkPlanTask,
  getDepartmentDocumentUrl,
  listDepartmentDocuments,
  listDepartmentMeetingActions,
  listDepartmentMeetings,
  listDepartmentQualityFindings,
  listDepartmentQualityReviews,
  listDepartmentWorkPlanStatusHistory,
  listDepartmentWorkPlanTasks,
  listDepartmentWorkPlans,
  transitionDepartmentWorkPlan,
  updateDepartmentMeetingAction,
  updateDepartmentMeetingMinutes,
  updateDepartmentQualityFinding,
  updateDepartmentQualityReviewStatus,
  updateDepartmentWorkPlanTask,
  uploadDepartmentDocument,
} from "../services/departmentOperationsService";

interface DepartmentOperationsWorkspaceProps {
  tenantId: string;
  departmentId: string;
  userId: string;
  assignments: DepartmentStaffAssignmentRow[];
  canViewWorkspace: boolean;
  canManageMeetings: boolean;
  canManageWorkplans: boolean;
  canApproveWorkplans: boolean;
  canViewQuality: boolean;
  canManageQuality: boolean;
  canManageDocuments: boolean;
}

const today = () => new Date().toISOString().slice(0, 10);
const localDateTime = () => {
  const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000);
  return date.toISOString().slice(0, 16);
};

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950";

export function DepartmentOperationsWorkspace({
  tenantId,
  departmentId,
  userId,
  assignments,
  canViewWorkspace,
  canManageMeetings,
  canManageWorkplans,
  canApproveWorkplans,
  canViewQuality,
  canManageQuality,
  canManageDocuments,
}: DepartmentOperationsWorkspaceProps) {
  type OperationsView = "meetings" | "plans" | "quality" | "documents";
  const views: Array<{ id: OperationsView; label: string; visible: boolean }> = [
    { id: "meetings", label: "Meetings & actions", visible: canViewWorkspace || canManageMeetings },
    { id: "plans", label: "Work plans", visible: canViewWorkspace || canManageWorkplans || canApproveWorkplans },
    { id: "quality", label: "Quality", visible: canViewQuality || canManageQuality },
    { id: "documents", label: "Documents", visible: canViewWorkspace || canManageDocuments },
  ];
  const visibleViews = views.filter((view) => view.visible);
  const initialView: OperationsView = canManageMeetings || canViewWorkspace
    ? "meetings"
    : canManageWorkplans || canApproveWorkplans
      ? "plans"
      : canViewQuality || canManageQuality
        ? "quality"
        : "documents";
  const [selectedView, setSelectedView] = useState<OperationsView>(initialView);
  const activeView = visibleViews.some((view) => view.id === selectedView)
    ? selectedView
    : visibleViews[0]?.id ?? initialView;
  const queryClient = useQueryClient();
  const queryKey = ["department-operations", tenantId, departmentId];
  const [feedback, setFeedback] = useState("");
  const [actionDraft, setActionDraft] = useState({ meetingId: "", assignmentId: "", title: "", details: "", dueDate: "" });
  const [taskDraft, setTaskDraft] = useState({ workPlanId: "", assignmentId: "", title: "", details: "", priority: "normal", dueDate: "" });
  const [findingDraft, setFindingDraft] = useState({ reviewId: "", assignmentId: "", referenceCode: "", severity: "observation", finding: "", correctiveAction: "", dueDate: "" });
  const [verificationNotes, setVerificationNotes] = useState("");
  const [planReason, setPlanReason] = useState("");
  const [documentDraft, setDocumentDraft] = useState({
    title: "",
    category: "other",
    description: "",
    classification: "internal" as "internal" | "restricted",
    currentVersionId: "",
    file: null as File | null,
  });
  const [downloadUrl, setDownloadUrl] = useState("");

  const queryOptions = <T,>(key: string, enabled: boolean, queryFn: () => Promise<T>) => ({
    queryKey: [...queryKey, key],
    queryFn,
    enabled: Boolean(tenantId && departmentId && enabled),
  });
  const meetingsQuery = useQuery({
    ...queryOptions("meetings", canViewWorkspace || canManageMeetings, () => listDepartmentMeetings(tenantId, departmentId)),
  });
  const actionsQuery = useQuery({
    ...queryOptions("actions", canViewWorkspace || canManageMeetings, () => listDepartmentMeetingActions(tenantId, departmentId)),
  });
  const plansQuery = useQuery({
    ...queryOptions("plans", canViewWorkspace || canManageWorkplans || canApproveWorkplans, () => listDepartmentWorkPlans(tenantId, departmentId)),
  });
  const tasksQuery = useQuery({
    ...queryOptions("tasks", canViewWorkspace || canManageWorkplans, () => listDepartmentWorkPlanTasks(tenantId, departmentId)),
  });
  const planHistoryQuery = useQuery({
    ...queryOptions("plan-history", canViewWorkspace || canManageWorkplans || canApproveWorkplans, () => listDepartmentWorkPlanStatusHistory(tenantId, departmentId)),
  });
  const reviewsQuery = useQuery({
    ...queryOptions("reviews", canViewQuality || canManageQuality, () => listDepartmentQualityReviews(tenantId, departmentId)),
  });
  const findingsQuery = useQuery({
    ...queryOptions("findings", canViewQuality || canManageQuality, () => listDepartmentQualityFindings(tenantId, departmentId)),
  });
  const documentsQuery = useQuery({
    ...queryOptions("documents", canViewWorkspace || canManageDocuments, () => listDepartmentDocuments(tenantId, departmentId)),
  });

  const refresh = async (message: string) => {
    setFeedback(message);
    setDownloadUrl("");
    await queryClient.invalidateQueries({ queryKey });
  };
  const meetingMutation = useMutation({
    mutationFn: ({ resetForm: _resetForm, ...draft }: {
      meetingNumber: string;
      title: string;
      meetingType: string;
      scheduledAt: string;
      venue: string;
      agenda: string;
      resetForm: () => void;
    }) => createDepartmentMeeting({ tenantId, departmentId, createdBy: userId, ...draft }),
    onSuccess: (_data, variables) => {
      variables.resetForm();
      return refresh("Meeting saved.");
    },
  });
  const actionMutation = useMutation({
    mutationFn: () => createDepartmentMeetingAction({
      tenantId,
      departmentId,
      meetingId: actionDraft.meetingId,
      assignedAssignmentId: actionDraft.assignmentId || null,
      title: actionDraft.title,
      details: actionDraft.details,
      dueDate: actionDraft.dueDate || null,
      createdBy: userId,
    }),
    onSuccess: () => {
      setActionDraft({ meetingId: "", assignmentId: "", title: "", details: "", dueDate: "" });
      return refresh("Meeting action recorded.");
    },
  });
  const updateActionMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateDepartmentMeetingAction(tenantId, departmentId, id, status),
    onSuccess: () => refresh("Meeting action status updated."),
  });
  const meetingMinutesMutation = useMutation({
    mutationFn: ({ id, minutes, status }: { id: string; minutes: string; status: string }) =>
      updateDepartmentMeetingMinutes(tenantId, departmentId, id, minutes, status),
    onSuccess: () => refresh("Meeting minutes and status saved."),
  });
  const planMutation = useMutation({
    mutationFn: ({ resetForm: _resetForm, ...draft }: {
      title: string;
      objectives: string;
      startsOn: string;
      endsOn: string;
      resetForm: () => void;
    }) => createDepartmentWorkPlan({ tenantId, departmentId, createdBy: userId, ...draft }),
    onSuccess: (_data, variables) => {
      variables.resetForm();
      return refresh("Work plan created as a draft.");
    },
  });
  const taskMutation = useMutation({
    mutationFn: () => createDepartmentWorkPlanTask({
      tenantId,
      departmentId,
      workPlanId: taskDraft.workPlanId,
      assignedAssignmentId: taskDraft.assignmentId || null,
      title: taskDraft.title,
      details: taskDraft.details,
      priority: taskDraft.priority,
      dueDate: taskDraft.dueDate || null,
      createdBy: userId,
    }),
    onSuccess: () => {
      setTaskDraft({ workPlanId: "", assignmentId: "", title: "", details: "", priority: "normal", dueDate: "" });
      return refresh("Work plan task recorded.");
    },
  });
  const planTransitionMutation = useMutation({
    mutationFn: ({ workPlanId, newStatus }: { workPlanId: string; newStatus: string }) =>
      transitionDepartmentWorkPlan({ tenantId, departmentId, workPlanId, newStatus, reason: planReason }),
    onSuccess: () => {
      setPlanReason("");
      return refresh("Work plan status and approval history updated.");
    },
  });
  const taskStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateDepartmentWorkPlanTask(tenantId, departmentId, id, status, ""),
    onSuccess: () => refresh("Work plan task status updated."),
  });
  const reviewMutation = useMutation({
    mutationFn: ({ resetForm: _resetForm, ...draft }: {
      title: string;
      reviewType: string;
      reviewDate: string;
      standardReference: string;
      summary: string;
      resetForm: () => void;
    }) => createDepartmentQualityReview({ tenantId, departmentId, createdBy: userId, ...draft }),
    onSuccess: (_data, variables) => {
      variables.resetForm();
      return refresh("Quality review recorded.");
    },
  });
  const findingMutation = useMutation({
    mutationFn: () => createDepartmentQualityFinding({
      tenantId,
      departmentId,
      reviewId: findingDraft.reviewId,
      assignedAssignmentId: findingDraft.assignmentId || null,
      referenceCode: findingDraft.referenceCode,
      severity: findingDraft.severity,
      finding: findingDraft.finding,
      correctiveAction: findingDraft.correctiveAction,
      dueDate: findingDraft.dueDate || null,
      createdBy: userId,
    }),
    onSuccess: () => {
      setFindingDraft({ reviewId: "", assignmentId: "", referenceCode: "", severity: "observation", finding: "", correctiveAction: "", dueDate: "" });
      return refresh("Quality finding and corrective action recorded.");
    },
  });
  const reviewStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateDepartmentQualityReviewStatus(tenantId, departmentId, id, status),
    onSuccess: () => refresh("Quality review status updated."),
  });
  const findingStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateDepartmentQualityFinding(tenantId, departmentId, id, status, verificationNotes),
    onSuccess: () => {
      setVerificationNotes("");
      return refresh("Corrective action status updated.");
    },
  });
  const documentMutation = useMutation({
    mutationFn: () => {
      if (!documentDraft.file) throw new Error("Choose a file to upload.");
      const currentVersion = (documentsQuery.data ?? []).find(
        (document) => document.id === documentDraft.currentVersionId
      ) ?? null;
      return uploadDepartmentDocument({
        tenantId,
        departmentId,
        title: documentDraft.title,
        category: documentDraft.category,
        description: documentDraft.description,
        classification: documentDraft.classification,
        file: documentDraft.file,
        currentVersion,
      });
    },
    onSuccess: () => {
      setDocumentDraft({ title: "", category: "other", description: "", classification: "internal", currentVersionId: "", file: null });
      return refresh("Department document version uploaded and activated.");
    },
  });
  const downloadMutation = useMutation({
    mutationFn: (path: string) => getDepartmentDocumentUrl(path),
    onSuccess: (url) => setDownloadUrl(url),
  });

  const errors = [
    meetingsQuery.error, actionsQuery.error, plansQuery.error, tasksQuery.error, planHistoryQuery.error,
    reviewsQuery.error, findingsQuery.error, documentsQuery.error, meetingMutation.error, actionMutation.error,
    updateActionMutation.error, meetingMinutesMutation.error, planMutation.error, taskMutation.error, planTransitionMutation.error,
    taskStatusMutation.error, reviewMutation.error, reviewStatusMutation.error, findingMutation.error, findingStatusMutation.error,
    documentMutation.error, downloadMutation.error,
  ].filter((error): error is Error => error instanceof Error);
  const assignmentsActive = assignments.filter((assignment) => assignment.ends_on === null);

  if (!canViewWorkspace && !canManageMeetings && !canManageWorkplans && !canApproveWorkplans
      && !canViewQuality && !canManageQuality && !canManageDocuments) return null;

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Department operations</h2>
        <p className="mt-1 text-sm text-slate-500">Choose a workspace to focus on one department workflow.</p>
      </div>
      <div className="sticky top-28 z-10 flex flex-wrap gap-2 border-b border-slate-200 bg-white/95 py-2 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95" role="group" aria-label="Department operation workspaces">
        {visibleViews.map((view) => (
          <Button
            key={view.id}
            type="button"
            size="sm"
            variant={activeView === view.id ? "default" : "outline"}
            aria-pressed={activeView === view.id}
            onClick={() => setSelectedView(view.id)}
          >
            {view.label}
          </Button>
        ))}
      </div>
      {feedback && <SuccessBanner message={feedback} />}
      {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} title="Department operation failed" error={error.message} />)}

      {(canViewWorkspace || canManageMeetings) && (
        <Card hidden={activeView !== "meetings"}>
          <CardHeader>
            <CardTitle>Meetings and action tracking</CardTitle>
            <CardDescription>Record departmental meetings, agenda, minutes and assigned follow-up actions.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {canManageMeetings && (
              <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                const scheduledAt = String(data.get("scheduledAt") ?? "");
                meetingMutation.mutate({
                  meetingNumber: String(data.get("meetingNumber") ?? ""),
                  title: String(data.get("title") ?? ""),
                  meetingType: String(data.get("meetingType") ?? "departmental"),
                  scheduledAt: new Date(scheduledAt).toISOString(),
                  venue: String(data.get("venue") ?? ""),
                  agenda: String(data.get("agenda") ?? ""),
                  resetForm: () => form.reset(),
                });
              }}>
                <div><Label>Meeting number</Label><Input name="meetingNumber" required maxLength={40} /></div>
                <div><Label>Meeting title</Label><Input name="title" required maxLength={200} /></div>
                <div><Label>Meeting type</Label><Select name="meetingType"><option value="departmental">Departmental</option><option value="quality_review">Quality review</option><option value="planning">Planning</option><option value="committee">Committee</option><option value="other">Other</option></Select></div>
                <div><Label>Date and time</Label><Input name="scheduledAt" type="datetime-local" required defaultValue={localDateTime()} /></div>
                <div><Label>Venue</Label><Input name="venue" maxLength={250} /></div>
                <div className="sm:col-span-2 xl:col-span-3"><Label>Agenda</Label><textarea name="agenda" rows={2} maxLength={10000} required className={inputClass} /></div>
                <div className="sm:col-span-2 xl:col-span-4"><Button type="submit" disabled={meetingMutation.isPending}>Record meeting</Button></div>
              </form>
            )}
            {meetingsQuery.isLoading ? <LoadingState message="Loading meetings..." /> : (
              <div className="grid gap-3 lg:grid-cols-2">
                {(meetingsQuery.data ?? []).map((meeting) => (
                  <article key={meeting.id} className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                    <div className="flex flex-wrap justify-between gap-2">
                      <div><h3 className="font-medium">{meeting.meeting_number} · {meeting.title}</h3><p className="text-sm text-slate-500">{new Date(meeting.scheduled_at).toLocaleString()} · {meeting.venue || "Venue not set"}</p></div>
                      <span className="text-xs capitalize">{meeting.status.replace("_", " ")}</span>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm"><strong>Agenda:</strong> {meeting.agenda}</p>
                    {canManageMeetings ? (
                      <form className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]" onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        meetingMinutesMutation.mutate({
                          id: meeting.id,
                          minutes: String(data.get("minutes") ?? ""),
                          status: String(data.get("status") ?? meeting.status),
                        });
                      }}>
                        <div><Label>Minutes</Label><textarea name="minutes" rows={2} maxLength={10000} defaultValue={meeting.minutes ?? ""} className={inputClass} /></div>
                        <div><Label>Status</Label><Select name="status" defaultValue={meeting.status}><option value="scheduled">Scheduled</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></Select></div>
                        <div className="flex items-end"><Button type="submit" size="sm" disabled={meetingMinutesMutation.isPending}>Save minutes</Button></div>
                      </form>
                    ) : meeting.minutes && <p className="mt-2 whitespace-pre-wrap text-sm"><strong>Minutes:</strong> {meeting.minutes}</p>}
                  </article>
                ))}
                {(meetingsQuery.data ?? []).length === 0 && <p className="text-sm text-slate-500">No departmental meetings recorded.</p>}
              </div>
            )}
            {canManageMeetings && (
              <form className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 xl:grid-cols-5 dark:border-slate-800" onSubmit={(event) => { event.preventDefault(); actionMutation.mutate(); }}>
                <div><Label>Meeting</Label><Select required value={actionDraft.meetingId} onChange={(event) => setActionDraft((current) => ({ ...current, meetingId: event.target.value }))}><option value="">Select meeting</option>{(meetingsQuery.data ?? []).map((meeting) => <option key={meeting.id} value={meeting.id}>{meeting.meeting_number} — {meeting.title}</option>)}</Select></div>
                <div><Label>Assigned staff</Label><Select value={actionDraft.assignmentId} onChange={(event) => setActionDraft((current) => ({ ...current, assignmentId: event.target.value }))}><option value="">Unassigned</option>{assignmentsActive.map((assignment) => <option key={assignment.assignment_id} value={assignment.assignment_id}>{assignment.first_name} {assignment.last_name} · {assignment.position_name}</option>)}</Select></div>
                <div><Label>Action item</Label><Input required maxLength={200} value={actionDraft.title} onChange={(event) => setActionDraft((current) => ({ ...current, title: event.target.value }))} /></div>
                <div><Label>Due date</Label><Input type="date" value={actionDraft.dueDate} onChange={(event) => setActionDraft((current) => ({ ...current, dueDate: event.target.value }))} /></div>
                <div><Label>Details</Label><Input maxLength={2000} value={actionDraft.details} onChange={(event) => setActionDraft((current) => ({ ...current, details: event.target.value }))} /></div>
                <div className="sm:col-span-2 xl:col-span-5"><Button type="submit" disabled={actionMutation.isPending || !actionDraft.meetingId}>Add action item</Button></div>
              </form>
            )}
            {(actionsQuery.data ?? []).length > 0 && (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {(actionsQuery.data ?? []).map((action) => (
                  <li key={action.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div><p className="font-medium">{action.title}</p><p className="text-sm text-slate-500">{action.details || "No details"} · Due {action.due_date || "not set"} · {assignments.find((row) => row.assignment_id === action.assigned_assignment_id)?.first_name ?? "Unassigned"}</p></div>
                    {canManageMeetings && <Select aria-label={`Status for ${action.title}`} value={action.status} onChange={(event) => updateActionMutation.mutate({ id: action.id, status: event.target.value })}><option value="open">Open</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></Select>}
                    {!canManageMeetings && <span className="text-sm capitalize">{action.status.replace("_", " ")}</span>}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {(canViewWorkspace || canManageWorkplans || canApproveWorkplans) && (
        <Card hidden={activeView !== "plans"}>
          <CardHeader>
            <CardTitle>Work plans and tasks</CardTitle>
            <CardDescription>Draft, submit, approve and track departmental plans. Approval actions are separately authorized and audited.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {canManageWorkplans && (
              <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                planMutation.mutate({
                  title: String(data.get("planTitle") ?? ""),
                  objectives: String(data.get("objectives") ?? ""),
                  startsOn: String(data.get("startsOn") ?? ""),
                  endsOn: String(data.get("endsOn") ?? ""),
                  resetForm: () => form.reset(),
                });
              }}>
                <div><Label>Plan title</Label><Input name="planTitle" required maxLength={200} /></div>
                <div><Label>Starts on</Label><Input name="startsOn" type="date" required defaultValue={today()} /></div>
                <div><Label>Ends on</Label><Input name="endsOn" type="date" required defaultValue={today()} /></div>
                <div className="sm:col-span-2 xl:col-span-2"><Label>Objectives</Label><textarea name="objectives" rows={2} required maxLength={10000} className={inputClass} /></div>
                <div className="sm:col-span-2 xl:col-span-5"><Button type="submit" disabled={planMutation.isPending}>Create draft plan</Button></div>
              </form>
            )}
            {(canManageWorkplans || canApproveWorkplans) && (
              <div className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 dark:border-slate-800">
                <div className="sm:col-span-2"><Label>Approval / transition reason</Label><Input maxLength={1000} value={planReason} onChange={(event) => setPlanReason(event.target.value)} /></div>
                {(plansQuery.data ?? []).map((plan) => {
                  const allowedAction = plan.status === "draft" && canManageWorkplans
                    ? { status: "submitted", label: "Submit for approval" }
                    : plan.status === "submitted" && canApproveWorkplans
                      ? { status: "approved", label: "Approve plan" }
                      : plan.status === "approved" && canManageWorkplans
                        ? { status: "in_progress", label: "Start plan" }
                        : plan.status === "in_progress" && canManageWorkplans
                          ? { status: "completed", label: "Complete plan" }
                          : null;
                  return (
                    <article key={plan.id} className="rounded border border-slate-200 p-3 dark:border-slate-800">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div><h3 className="font-medium">{plan.title}</h3><p className="text-sm text-slate-500">{plan.starts_on} – {plan.ends_on} · <span className="capitalize">{plan.status.replace("_", " ")}</span></p><p className="mt-1 text-sm">{plan.objectives}</p></div>
                        {allowedAction && <Button type="button" size="sm" disabled={planTransitionMutation.isPending} onClick={() => planTransitionMutation.mutate({ workPlanId: plan.id, newStatus: allowedAction.status })}>{allowedAction.label}</Button>}
                        {plan.status === "submitted" && canApproveWorkplans && <Button type="button" size="sm" variant="outline" disabled={planTransitionMutation.isPending} onClick={() => planTransitionMutation.mutate({ workPlanId: plan.id, newStatus: "draft" })}>Return to draft</Button>}
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        {([...((planHistoryQuery.data ?? []).filter((row) => row.work_plan_id === plan.id))].slice(-1)[0]?.reason) || "No status note"}
                      </p>
                    </article>
                  );
                })}
              </div>
            )}
            {canManageWorkplans && (
              <form className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 xl:grid-cols-5 dark:border-slate-800" onSubmit={(event) => { event.preventDefault(); taskMutation.mutate(); }}>
                <div><Label>Work plan</Label><Select required value={taskDraft.workPlanId} onChange={(event) => setTaskDraft((current) => ({ ...current, workPlanId: event.target.value }))}><option value="">Select plan</option>{(plansQuery.data ?? []).filter((plan) => !["completed", "cancelled"].includes(plan.status)).map((plan) => <option key={plan.id} value={plan.id}>{plan.title}</option>)}</Select></div>
                <div><Label>Task owner</Label><Select value={taskDraft.assignmentId} onChange={(event) => setTaskDraft((current) => ({ ...current, assignmentId: event.target.value }))}><option value="">Unassigned</option>{assignmentsActive.map((assignment) => <option key={assignment.assignment_id} value={assignment.assignment_id}>{assignment.first_name} {assignment.last_name}</option>)}</Select></div>
                <div><Label>Task title</Label><Input required maxLength={200} value={taskDraft.title} onChange={(event) => setTaskDraft((current) => ({ ...current, title: event.target.value }))} /></div>
                <div><Label>Priority</Label><Select value={taskDraft.priority} onChange={(event) => setTaskDraft((current) => ({ ...current, priority: event.target.value }))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></div>
                <div><Label>Due date</Label><Input type="date" value={taskDraft.dueDate} onChange={(event) => setTaskDraft((current) => ({ ...current, dueDate: event.target.value }))} /></div>
                <div className="sm:col-span-2 xl:col-span-4"><Label>Details</Label><Input maxLength={2000} value={taskDraft.details} onChange={(event) => setTaskDraft((current) => ({ ...current, details: event.target.value }))} /></div>
                <div className="sm:col-span-2 xl:col-span-5"><Button type="submit" disabled={taskMutation.isPending || !taskDraft.workPlanId}>Add task</Button></div>
              </form>
            )}
            {(tasksQuery.data ?? []).length > 0 && (
              <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                {(tasksQuery.data ?? []).map((task) => (
                  <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div><p className="font-medium">{task.title} · <span className="capitalize">{task.priority}</span></p><p className="text-sm text-slate-500">{task.details || "No details"} · Due {task.due_date || "not set"} · {assignments.find((row) => row.assignment_id === task.assigned_assignment_id)?.first_name ?? "Unassigned"}</p></div>
                    {canManageWorkplans ? <Select aria-label={`Status for ${task.title}`} value={task.status} onChange={(event) => taskStatusMutation.mutate({ id: task.id, status: event.target.value })}><option value="open">Open</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></Select> : <span className="text-sm capitalize">{task.status.replace("_", " ")}</span>}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {(canViewQuality || canManageQuality) && (
        <Card hidden={activeView !== "quality"}>
          <CardHeader><CardTitle>Quality reviews and corrective actions</CardTitle><CardDescription>Track internal or external reviews, findings, responsible staff, due dates and verification.</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            {canManageQuality && (
              <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={(event) => {
                event.preventDefault();
                const form = event.currentTarget;
                const data = new FormData(form);
                reviewMutation.mutate({
                  title: String(data.get("reviewTitle") ?? ""),
                  reviewType: String(data.get("reviewType") ?? "internal"),
                  reviewDate: String(data.get("reviewDate") ?? ""),
                  standardReference: String(data.get("standardReference") ?? ""),
                  summary: String(data.get("summary") ?? ""),
                  resetForm: () => form.reset(),
                });
              }}>
                <div><Label>Review title</Label><Input name="reviewTitle" required maxLength={200} /></div>
                <div><Label>Review type</Label><Select name="reviewType"><option value="internal">Internal</option><option value="external">External</option><option value="programme">Programme</option><option value="teaching">Teaching</option><option value="student_support">Student support</option><option value="other">Other</option></Select></div>
                <div><Label>Review date</Label><Input name="reviewDate" type="date" required defaultValue={today()} /></div>
                <div><Label>Standard reference</Label><Input name="standardReference" maxLength={120} /></div>
                <div><Label>Summary</Label><Input name="summary" maxLength={2000} /></div>
                <div className="sm:col-span-2 xl:col-span-5"><Button type="submit" disabled={reviewMutation.isPending}>Record quality review</Button></div>
              </form>
            )}
            {(reviewsQuery.data ?? []).length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {(reviewsQuery.data ?? []).map((review) => (
                  <article key={review.id} className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                    <div><h3 className="font-medium">{review.title}</h3><p className="text-sm text-slate-500">{review.review_date} · {review.review_type.replace("_", " ")}{review.standard_reference ? ` · ${review.standard_reference}` : ""}</p><p className="mt-2 text-sm">{review.summary || "No review summary recorded."}</p></div>
                    {canManageQuality ? <Select aria-label={`Status for review ${review.title}`} value={review.status} onChange={(event) => reviewStatusMutation.mutate({ id: review.id, status: event.target.value })}><option value="planned">Planned</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="closed">Closed</option></Select> : <span className="text-sm capitalize">{review.status.replace("_", " ")}</span>}
                  </article>
                ))}
              </div>
            )}
            {canManageQuality && (
              <form className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 xl:grid-cols-5 dark:border-slate-800" onSubmit={(event) => { event.preventDefault(); findingMutation.mutate(); }}>
                <div><Label>Review</Label><Select required value={findingDraft.reviewId} onChange={(event) => setFindingDraft((current) => ({ ...current, reviewId: event.target.value }))}><option value="">Select review</option>{(reviewsQuery.data ?? []).map((review) => <option key={review.id} value={review.id}>{review.title}</option>)}</Select></div>
                <div><Label>Finding reference</Label><Input maxLength={40} value={findingDraft.referenceCode} onChange={(event) => setFindingDraft((current) => ({ ...current, referenceCode: event.target.value }))} /></div>
                <div><Label>Severity</Label><Select value={findingDraft.severity} onChange={(event) => setFindingDraft((current) => ({ ...current, severity: event.target.value }))}><option value="observation">Observation</option><option value="minor">Minor</option><option value="major">Major</option><option value="critical">Critical</option></Select></div>
                <div><Label>Assigned staff</Label><Select value={findingDraft.assignmentId} onChange={(event) => setFindingDraft((current) => ({ ...current, assignmentId: event.target.value }))}><option value="">Unassigned</option>{assignmentsActive.map((assignment) => <option key={assignment.assignment_id} value={assignment.assignment_id}>{assignment.first_name} {assignment.last_name}</option>)}</Select></div>
                <div><Label>Due date</Label><Input type="date" value={findingDraft.dueDate} onChange={(event) => setFindingDraft((current) => ({ ...current, dueDate: event.target.value }))} /></div>
                <div className="sm:col-span-2"><Label>Finding</Label><textarea required rows={2} maxLength={5000} className={inputClass} value={findingDraft.finding} onChange={(event) => setFindingDraft((current) => ({ ...current, finding: event.target.value }))} /></div>
                <div className="sm:col-span-2"><Label>Corrective action</Label><textarea rows={2} maxLength={5000} className={inputClass} value={findingDraft.correctiveAction} onChange={(event) => setFindingDraft((current) => ({ ...current, correctiveAction: event.target.value }))} /></div>
                <div className="sm:col-span-2 xl:col-span-5"><Button type="submit" disabled={findingMutation.isPending || !findingDraft.reviewId}>Record finding</Button></div>
              </form>
            )}
            {(findingsQuery.data ?? []).map((finding) => (
              <article key={finding.id} className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div><p className="font-medium">{finding.reference_code || "Finding"} · <span className="capitalize">{finding.severity}</span></p><p className="mt-1 whitespace-pre-wrap text-sm">{finding.finding}</p><p className="mt-2 text-sm text-slate-500"><strong>Corrective action:</strong> {finding.corrective_action || "Not specified"} · Due {finding.due_date || "not set"}</p></div>
                  {canManageQuality && <Select aria-label={`Status for finding ${finding.reference_code || finding.id}`} value={finding.status} onChange={(event) => findingStatusMutation.mutate({ id: finding.id, status: event.target.value })}><option value="open">Open</option><option value="in_progress">In progress</option><option value="verified">Verified</option><option value="closed">Closed</option></Select>}
                </div>
              </article>
            ))}
            {canManageQuality && (
              <div className="max-w-xl"><Label>Verification notes for the next finding status change</Label><Input maxLength={2000} value={verificationNotes} onChange={(event) => setVerificationNotes(event.target.value)} /></div>
            )}
          </CardContent>
        </Card>
      )}

      {(canViewWorkspace || canManageDocuments) && (
        <Card hidden={activeView !== "documents"}>
          <CardHeader><CardTitle>Department document centre</CardTitle><CardDescription>Store internal or restricted documents with version history and permission-controlled file access (maximum 25 MB per file).</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            {canManageDocuments && (
              <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(event) => { event.preventDefault(); documentMutation.mutate(); }}>
                <div><Label>Document title</Label><Input required maxLength={200} value={documentDraft.title} onChange={(event) => setDocumentDraft((current) => ({ ...current, title: event.target.value }))} /></div>
                <div><Label>Category</Label><Select value={documentDraft.category} onChange={(event) => setDocumentDraft((current) => ({ ...current, category: event.target.value }))}><option value="policy">Policy</option><option value="minutes">Minutes</option><option value="report">Report</option><option value="procedure">Procedure</option><option value="curriculum">Curriculum</option><option value="correspondence">Correspondence</option><option value="other">Other</option></Select></div>
                <div><Label>Classification</Label><Select value={documentDraft.classification} onChange={(event) => setDocumentDraft((current) => ({ ...current, classification: event.target.value as "internal" | "restricted" }))}><option value="internal">Internal</option><option value="restricted">Restricted</option></Select></div>
                <div><Label>New version of</Label><Select value={documentDraft.currentVersionId} onChange={(event) => {
                  const selected = (documentsQuery.data ?? []).find((document) => document.id === event.target.value);
                  setDocumentDraft((current) => ({
                    ...current,
                    currentVersionId: event.target.value,
                    title: selected?.title ?? current.title,
                    category: selected?.category ?? current.category,
                    classification: selected?.classification ?? current.classification,
                  }));
                }}><option value="">New document</option>{(documentsQuery.data ?? []).filter((document) => document.is_current).map((document) => <option key={document.id} value={document.id}>{document.title} · v{document.version_number}</option>)}</Select></div>
                <div><Label>File</Label><Input type="file" accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.txt" required onChange={(event) => setDocumentDraft((current) => ({ ...current, file: event.target.files?.[0] ?? null }))} /></div>
                <div className="sm:col-span-2"><Label>Description</Label><Input maxLength={2000} value={documentDraft.description} onChange={(event) => setDocumentDraft((current) => ({ ...current, description: event.target.value }))} /></div>
                <div className="flex items-end"><Button type="submit" disabled={documentMutation.isPending || !documentDraft.file}>{documentMutation.isPending ? "Uploading..." : "Upload version"}</Button></div>
              </form>
            )}
            {documentsQuery.isLoading ? <LoadingState message="Loading departmental documents..." /> : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead><tr className="border-b border-slate-200 dark:border-slate-800"><th className="px-3 py-2">Title</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">Version</th><th className="px-3 py-2">Access</th><th className="px-3 py-2">Uploaded</th><th className="px-3 py-2">File</th></tr></thead>
                  <tbody>
                    {(documentsQuery.data ?? []).map((document) => (
                      <tr key={document.id} className="border-b border-slate-100 dark:border-slate-900">
                        <td className="px-3 py-2">{document.title}{document.is_current && <span className="ml-2 text-xs text-emerald-700">Current</span>}</td>
                        <td className="px-3 py-2 capitalize">{document.category.replace("_", " ")}</td>
                        <td className="px-3 py-2">v{document.version_number}</td>
                        <td className="px-3 py-2 capitalize">{document.classification}</td>
                        <td className="px-3 py-2">{new Date(document.uploaded_at).toLocaleDateString()}</td>
                        <td className="px-3 py-2"><Button type="button" size="sm" variant="outline" disabled={downloadMutation.isPending} onClick={() => downloadMutation.mutate(document.storage_path)}>Create secure link</Button></td>
                      </tr>
                    ))}
                    {(documentsQuery.data ?? []).length === 0 && <tr><td className="px-3 py-4 text-slate-500" colSpan={6}>No departmental documents have been uploaded.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}
            {downloadUrl && <a className="text-sm text-blue-700 underline dark:text-blue-300" href={downloadUrl} target="_blank" rel="noopener noreferrer">Open the secure document link</a>}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
