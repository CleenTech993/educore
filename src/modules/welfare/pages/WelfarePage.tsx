import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HeartHandshake, Lock, UsersRound } from "lucide-react";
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
import { formatDateKe } from "../../../shared/utilities/cn";
import {
  createStudentClub,
  createWelfareCase,
  createWelfareReferral,
  getWelfareDashboard,
  leaveStudentClub,
  manageStudentClubMembership,
  requestStudentClubMembership,
  submitStudentWelfareRequest,
  updateStudentClub,
  updateStudentWelfareRequest,
  updateWelfareCase,
  updateWelfareReferral,
  withdrawStudentWelfareRequest,
  type StudentClubMembershipRow,
  type StudentClubRow,
  type WelfareCaseRow,
  type WelfareReferralRow,
  type WelfareRequestRow,
} from "../services/welfareService";

const CASE_NEXT_STATUS: Record<WelfareCaseRow["status"], WelfareCaseRow["status"][]> = {
  open: ["in_progress", "hearing_scheduled", "resolved", "closed"],
  in_progress: ["hearing_scheduled", "resolved", "closed"],
  hearing_scheduled: ["in_progress", "resolved", "closed"],
  resolved: ["closed"],
  closed: [],
};

const REQUEST_NEXT_STATUS: Record<WelfareRequestRow["status"], WelfareRequestRow["status"][]> = {
  submitted: ["reviewing", "referred", "resolved", "closed"],
  reviewing: ["referred", "resolved", "closed"],
  referred: ["reviewing", "resolved", "closed"],
  resolved: ["closed"],
  closed: [],
  withdrawn: [],
};

const CASE_LABELS: Record<WelfareCaseRow["case_category"], string> = {
  counselling: "Counselling",
  welfare_support: "Welfare support",
  disciplinary: "Disciplinary",
  complaint: "Complaint",
  medical_referral: "Medical referral",
};

const REQUEST_LABELS: Record<WelfareRequestRow["category"], string> = {
  counselling: "Counselling",
  financial_support: "Financial support",
  accommodation: "Accommodation",
  medical_referral: "Medical referral",
  safety: "Safety",
  other: "Other",
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The welfare operation failed.";
}

function runTransition<T extends string>(statuses: T[], current: T, emptyValue: T): T {
  return statuses.find((status) => status !== current) ?? emptyValue;
}

function dateTimeLocal(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export function WelfarePage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const userId = session?.userId ?? "";
  const hasManagePermission = can("welfare.confidential.manage");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [operationError, setOperationError] = useState<string | null>(null);

  const [studentId, setStudentId] = useState("");
  const [requestCategory, setRequestCategory] = useState<WelfareRequestRow["category"]>("counselling");
  const [requestSubject, setRequestSubject] = useState("");
  const [requestDescription, setRequestDescription] = useState("");
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [requestStatus, setRequestStatus] = useState<WelfareRequestRow["status"]>("reviewing");
  const [requestOfficerId, setRequestOfficerId] = useState("");
  const [requestUpdateNote, setRequestUpdateNote] = useState("");

  const [clubCode, setClubCode] = useState("");
  const [clubName, setClubName] = useState("");
  const [clubCategory, setClubCategory] = useState("");
  const [clubDescription, setClubDescription] = useState("");
  const [clubMeetingDetails, setClubMeetingDetails] = useState("");
  const [clubPatronId, setClubPatronId] = useState("");
  const [selectedClubId, setSelectedClubId] = useState("");
  const [editClubName, setEditClubName] = useState("");
  const [editClubCategory, setEditClubCategory] = useState("");
  const [editClubDescription, setEditClubDescription] = useState("");
  const [editClubMeetingDetails, setEditClubMeetingDetails] = useState("");
  const [editClubPatronId, setEditClubPatronId] = useState("");
  const [clubIsActive, setClubIsActive] = useState(true);

  const [caseCategory, setCaseCategory] = useState<WelfareCaseRow["case_category"]>("counselling");
  const [caseSeverity, setCaseSeverity] = useState<WelfareCaseRow["severity"]>("normal");
  const [caseSummary, setCaseSummary] = useState("");
  const [caseNotes, setCaseNotes] = useState("");
  const [caseOfficerId, setCaseOfficerId] = useState("");
  const [selectedCaseId, setSelectedCaseId] = useState("");
  const [caseStatus, setCaseStatus] = useState<WelfareCaseRow["status"]>("in_progress");
  const [caseHearingAt, setCaseHearingAt] = useState("");
  const [caseResolutionSummary, setCaseResolutionSummary] = useState("");
  const [caseUpdateNote, setCaseUpdateNote] = useState("");

  const [referralType, setReferralType] = useState<WelfareReferralRow["referral_type"]>("counselling");
  const [referralProvider, setReferralProvider] = useState("");
  const [referralReason, setReferralReason] = useState("");
  const [referralFollowUp, setReferralFollowUp] = useState("");
  const [referralNotes, setReferralNotes] = useState("");
  const [referralSource, setReferralSource] = useState("");
  const [selectedReferralId, setSelectedReferralId] = useState("");
  const [referralStatus, setReferralStatus] = useState<WelfareReferralRow["status"]>("accepted");
  const [referralUpdateNote, setReferralUpdateNote] = useState("");

  const [selectedMembershipId, setSelectedMembershipId] = useState("");
  const [membershipStatus, setMembershipStatus] = useState<StudentClubMembershipRow["status"]>("active");
  const [leadershipPosition, setLeadershipPosition] = useState("");
  const [membershipNote, setMembershipNote] = useState("");

  const dashboardQuery = useQuery({
    queryKey: ["welfare-dashboard", tenantId],
    queryFn: () => getWelfareDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const dashboard = dashboardQuery.data;
  const canManage = dashboard?.can_manage ?? hasManagePermission;
  const requests = dashboard?.requests ?? [];
  const cases = dashboard?.cases ?? [];
  const referrals = dashboard?.referrals ?? [];
  const clubs = dashboard?.clubs ?? [];
  const memberships = dashboard?.memberships ?? [];
  const officers = dashboard?.officers ?? [];
  const staff = dashboard?.staff ?? [];
  const students = dashboard?.students ?? [];
  const effectiveStudentId = studentId || (!canManage && students.length === 1 ? students[0].id : "");
  const currentRequest = requests.find((request) => request.id === selectedRequestId);
  const currentCase = cases.find((welfareCase) => welfareCase.id === selectedCaseId);
  const currentClub = clubs.find((club) => club.id === selectedClubId);
  const currentReferral = referrals.find((referral) => referral.id === selectedReferralId);
  const currentMembership = memberships.find((membership) => membership.id === selectedMembershipId);
  const canWorkRequests = canManage || requests.some((request) => request.assigned_officer_id === userId);
  const canWorkCases = canManage || cases.some((welfareCase) => welfareCase.assigned_officer_id === userId);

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
      setOperationError(errorMessage(actionError));
    } finally {
      setPending(false);
    }
  };

  const requestColumns: ColumnDef<WelfareRequestRow>[] = [
    { key: "request", header: "Request", render: (row) => <span className="font-mono">{row.request_number}</span> },
    { key: "student", header: "Student", render: (row) => <span>{row.student_name}<span className="block text-xs text-slate-500">{row.admission_number}</span></span> },
    { key: "subject", header: "Request", render: (row) => <span>{row.subject}<span className="block text-xs text-slate-500">{REQUEST_LABELS[row.category]}</span><span className="mt-1 block whitespace-pre-wrap text-xs">{row.description}</span></span> },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "resolved" || row.status === "closed" ? "success" : row.status === "withdrawn" ? "neutral" : "warning"}>{row.status.replace(/_/g, " ")}</Badge> },
    { key: "date", header: "Submitted", render: (row) => formatDateKe(row.created_at) },
  ];

  const caseColumns: ColumnDef<WelfareCaseRow>[] = [
    { key: "number", header: "Case", render: (row) => <span className="font-mono">{row.case_number}</span> },
    { key: "student", header: "Student", render: (row) => <span>{row.student_name}<span className="block text-xs text-slate-500">{row.admission_number}</span></span> },
    { key: "category", header: "Category", render: (row) => <Badge tone={row.case_category === "disciplinary" ? "danger" : "info"}>{CASE_LABELS[row.case_category]}</Badge> },
    { key: "summary", header: "Case details", render: (row) => <span>{row.summary}<span className="block text-xs capitalize text-slate-500">{row.severity}</span><span className="mt-1 block whitespace-pre-wrap text-xs">{row.confidential_notes}</span>{row.resolution_summary && <span className="mt-1 block text-xs text-emerald-700">Resolution: {row.resolution_summary}</span>}</span> },
    { key: "hearing", header: "Hearing", render: (row) => row.hearing_scheduled_at ? new Date(row.hearing_scheduled_at).toLocaleString("en-KE", { dateStyle: "medium", timeStyle: "short" }) : "—" },
    { key: "status", header: "Workflow", render: (row) => <Badge tone={row.status === "resolved" || row.status === "closed" ? "success" : "warning"}>{row.status.replace(/_/g, " ")}</Badge> },
    { key: "date", header: "Opened", render: (row) => formatDateKe(row.created_at) },
  ];

  const clubColumns: ColumnDef<StudentClubRow>[] = [
    { key: "code", header: "Code", render: (row) => <span className="font-mono">{row.club_code}</span> },
    { key: "club", header: "Club / Society", render: (row) => <span>{row.name}<span className="block text-xs text-slate-500">{row.category} · Patron: {row.patron_name ?? "Unassigned"}</span></span> },
    { key: "description", header: "About", render: (row) => row.description || "—" },
    { key: "meeting", header: "Meetings", render: (row) => row.meeting_details || "To be announced" },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.is_active ? "success" : "neutral"}>{row.is_active ? "Active" : "Inactive"}</Badge> },
  ];

  const referralColumns: ColumnDef<WelfareReferralRow>[] = [
    { key: "student", header: "Student", render: (row) => <span>{row.student_name}<span className="block text-xs text-slate-500">{row.admission_number}</span></span> },
    { key: "type", header: "Service / Provider", render: (row) => <span>{row.referral_type.replace(/_/g, " ")}<span className="block text-xs text-slate-500">{row.service_provider || "Provider not recorded"}</span></span> },
    { key: "reason", header: "Reason", render: (row) => row.reason },
    { key: "notes", header: "Confidential follow-up", render: (row) => row.confidential_notes || "—" },
    { key: "followup", header: "Follow-up", render: (row) => row.follow_up_on ? formatDateKe(row.follow_up_on) : "Not scheduled" },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "completed" ? "success" : row.status === "cancelled" ? "neutral" : "warning"}>{row.status}</Badge> },
  ];

  const membershipColumns: ColumnDef<StudentClubMembershipRow>[] = [
    { key: "club", header: "Club", render: (row) => row.club_name },
    { key: "student", header: "Student", render: (row) => <span>{row.student_name}<span className="block text-xs text-slate-500">{row.admission_number}</span></span> },
    { key: "status", header: "Membership", render: (row) => <Badge tone={row.status === "active" ? "success" : row.status === "rejected" || row.status === "left" ? "neutral" : "warning"}>{row.status}</Badge> },
    { key: "leadership", header: "Student leadership", render: (row) => row.leadership_position || "Member" },
    { key: "requested", header: "Requested", render: (row) => formatDateKe(row.requested_at) },
  ];

  return (
    <ModuleGate moduleCode="welfare" moduleTitle="Student Welfare & Student Affairs">
      <div className="space-y-6">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">Student Welfare &amp; Student Affairs</h1>
            <p className="text-xs text-slate-500">Student support requests, confidential casework, referrals, clubs, societies, and student leadership.</p>
          </div>
          <Badge tone="warning"><Lock className="mr-1 h-3 w-3" /> Confidential casework</Badge>
        </header>

        {operationError && <ErrorState error={operationError} />}
        {feedback && <SuccessBanner message={feedback} />}
        {dashboardQuery.isError && <ErrorState error={errorMessage(dashboardQuery.error)} />}
        {dashboardQuery.isLoading ? <LoadingState message="Loading student welfare and affairs..." /> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard title={canManage ? "Open confidential cases" : "Cases assigned to me"} value={dashboard?.metrics.open_cases ?? 0} icon={<HeartHandshake className="h-4 w-4" />} />
              <KpiCard title="Open student requests" value={dashboard?.metrics.open_requests ?? 0} />
              <KpiCard title="Active clubs & societies" value={dashboard?.metrics.active_clubs ?? 0} icon={<UsersRound className="h-4 w-4" />} />
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Request student support</CardTitle>
                <CardDescription>Your request is visible to authorized Welfare Officers. It will not be shared with guardians or general staff.</CardDescription>
              </CardHeader>
              <CardContent>
                {students.length === 0 ? (
                  <p className="text-sm text-slate-500">Student self-service is available to active student profiles linked to this account.</p>
                ) : canManage ? (
                  <p className="text-sm text-slate-500">This staff account can manage requests. Students submit their own requests from their signed-in accounts.</p>
                ) : (
                  <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(() => submitStudentWelfareRequest(tenantId, {
                      studentId: effectiveStudentId,
                      category: requestCategory,
                      subject: requestSubject,
                      description: requestDescription,
                    }), "Your support request has been submitted.");
                  }}>
                    {students.length > 1 && <div className="space-y-1">
                      <Label htmlFor="welfare-request-student">Student profile</Label>
                      <Select id="welfare-request-student" value={effectiveStudentId} onChange={(event) => setStudentId(event.target.value)} required>
                        <option value="">Select profile</option>
                        {students.map((student) => <option key={student.id} value={student.id}>{student.admission_number} · {student.first_name} {student.last_name}</option>)}
                      </Select>
                    </div>}
                    <div className="space-y-1">
                      <Label htmlFor="welfare-request-category">Support area</Label>
                      <Select id="welfare-request-category" value={requestCategory} onChange={(event) => setRequestCategory(event.target.value as WelfareRequestRow["category"])}>
                        {Object.entries(REQUEST_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="welfare-request-subject">Request summary</Label>
                      <Input id="welfare-request-subject" value={requestSubject} onChange={(event) => setRequestSubject(event.target.value)} required minLength={3} maxLength={180} />
                    </div>
                    <div className="space-y-1 md:col-span-2">
                      <Label htmlFor="welfare-request-description">Details for the Welfare Officer</Label>
                      <textarea id="welfare-request-description" value={requestDescription} onChange={(event) => setRequestDescription(event.target.value)} required minLength={3} maxLength={5000} rows={4} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" />
                    </div>
                    <Button type="submit" className="md:col-span-2 md:justify-self-start" disabled={pending || !effectiveStudentId}>Submit confidential request</Button>
                  </form>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>{canManage ? "Welfare request queue" : canWorkRequests ? "Assigned support requests" : "My support requests"}</CardTitle><CardDescription>Follow requests through review, referral, resolution, and closure.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <DataTable data={requests} columns={requestColumns} emptyMessage="No student support requests yet." />
                {!canManage && requests.some((request) => request.status === "submitted") && (
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="welfare-withdraw-request">Withdraw a submitted request</Label>
                      <Select id="welfare-withdraw-request" value={selectedRequestId} onChange={(event) => setSelectedRequestId(event.target.value)}>
                        <option value="">Select request</option>
                        {requests.filter((request) => request.status === "submitted").map((request) => <option key={request.id} value={request.id}>{request.request_number} · {request.subject}</option>)}
                      </Select>
                    </div>
                    <Button variant="outline" disabled={pending || !selectedRequestId} onClick={() => void runAction(
                      () => withdrawStudentWelfareRequest(tenantId, { requestId: selectedRequestId, note: "Student withdrew the submitted request." }),
                      "Support request withdrawn."
                    )}>Withdraw request</Button>
                  </div>
                )}
                {canWorkRequests && (
                  <div className="grid gap-3 md:grid-cols-5">
                    <div className="space-y-1"><Label htmlFor="welfare-request-action">Request</Label><Select id="welfare-request-action" value={selectedRequestId} onChange={(event) => {
                      const id = event.target.value;
                      setSelectedRequestId(id);
                      const request = requests.find((row) => row.id === id);
                      if (request) {
                        setRequestStatus(runTransition(REQUEST_NEXT_STATUS[request.status], request.status, request.status));
                        setRequestOfficerId(request.assigned_officer_id ?? "");
                      }
                    }}><option value="">Select request</option>{requests.filter((request) => REQUEST_NEXT_STATUS[request.status].length > 0).map((request) => <option key={request.id} value={request.id}>{request.request_number} · {request.status}</option>)}</Select></div>
                    <div className="space-y-1"><Label htmlFor="welfare-request-next-status">Next status</Label><Select id="welfare-request-next-status" value={requestStatus} onChange={(event) => setRequestStatus(event.target.value as WelfareRequestRow["status"])} disabled={!currentRequest}>{(currentRequest ? REQUEST_NEXT_STATUS[currentRequest.status] : []).map((status) => <option key={status} value={status}>{status}</option>)}</Select></div>
                    {canManage && <div className="space-y-1"><Label htmlFor="welfare-request-officer">Assigned officer</Label><Select id="welfare-request-officer" value={requestOfficerId} onChange={(event) => setRequestOfficerId(event.target.value)} disabled={!currentRequest}><option value="">Unassigned</option>{officers.map((officer) => <option key={officer.id} value={officer.id}>{officer.full_name}</option>)}</Select></div>}
                    <div className="space-y-1"><Label htmlFor="welfare-request-note">Update note</Label><Input id="welfare-request-note" value={requestUpdateNote} onChange={(event) => setRequestUpdateNote(event.target.value)} minLength={3} maxLength={2000} /></div>
                    <Button className="self-end" disabled={pending || !selectedRequestId || requestUpdateNote.trim().length < 3} onClick={() => void runAction(
                      () => updateStudentWelfareRequest(tenantId, {
                        requestId: selectedRequestId, status: requestStatus,
                        assignedOfficerId: canManage ? requestOfficerId || null : null, note: requestUpdateNote,
                      }),
                      "Student request updated."
                    )}>Save request update</Button>
                  </div>
                )}
                <DataTable data={dashboard?.request_history ?? []} columns={[
                  { key: "number", header: "Request", render: (row) => <span className="font-mono">{row.request_number}</span> },
                  { key: "status", header: "Change", render: (row) => `${row.old_status ?? "new"} → ${row.new_status}` },
                  { key: "note", header: "Update", render: (row) => row.note },
                  { key: "date", header: "Recorded", render: (row) => formatDateKe(row.created_at) },
                ]} emptyMessage="No request updates recorded yet." />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Clubs, societies &amp; student leadership</CardTitle>
                <CardDescription>Students may request membership; authorized Welfare Officers approve members and record leadership appointments.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {canManage && (
                  <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-4" onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(() => createStudentClub(tenantId, {
                      clubCode, name: clubName, category: clubCategory, description: clubDescription,
                      meetingDetails: clubMeetingDetails, patronStaffId: clubPatronId || null,
                    }), "Club or society created.");
                  }}>
                    <div className="space-y-1"><Label htmlFor="welfare-club-code">Club code</Label><Input id="welfare-club-code" value={clubCode} onChange={(event) => setClubCode(event.target.value)} required minLength={2} maxLength={40} /></div>
                    <div className="space-y-1"><Label htmlFor="welfare-club-name">Name</Label><Input id="welfare-club-name" value={clubName} onChange={(event) => setClubName(event.target.value)} required minLength={2} maxLength={150} /></div>
                    <div className="space-y-1"><Label htmlFor="welfare-club-category">Category</Label><Input id="welfare-club-category" value={clubCategory} onChange={(event) => setClubCategory(event.target.value)} required minLength={2} maxLength={60} placeholder="Sports, arts, academic..." /></div>
                    <div className="space-y-1"><Label htmlFor="welfare-club-patron">Club patron</Label><Select id="welfare-club-patron" value={clubPatronId} onChange={(event) => setClubPatronId(event.target.value)}><option value="">No patron selected</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.staff_number} · {person.first_name} {person.last_name}</option>)}</Select></div>
                    <div className="space-y-1 md:col-span-2"><Label htmlFor="welfare-club-description">Description</Label><Input id="welfare-club-description" value={clubDescription} onChange={(event) => setClubDescription(event.target.value)} maxLength={2000} /></div>
                    <div className="space-y-1"><Label htmlFor="welfare-club-meetings">Meeting details</Label><Input id="welfare-club-meetings" value={clubMeetingDetails} onChange={(event) => setClubMeetingDetails(event.target.value)} maxLength={500} /></div>
                    <Button type="submit" className="self-end" disabled={pending}>Create club / society</Button>
                  </form>
                )}
                <DataTable data={clubs} columns={clubColumns} emptyMessage="No clubs or societies are listed." />
                {!canManage && students.length > 0 && (
                  <div className="space-y-3">
                    {students.length > 1 && <div className="max-w-sm space-y-1">
                      <Label htmlFor="welfare-club-student">Student profile</Label>
                      <Select id="welfare-club-student" value={effectiveStudentId} onChange={(event) => setStudentId(event.target.value)}>
                        <option value="">Select profile</option>
                        {students.map((student) => <option key={student.id} value={student.id}>{student.admission_number} · {student.first_name} {student.last_name}</option>)}
                      </Select>
                    </div>}
                    <div className="flex flex-wrap gap-2">
                      {clubs.filter((club) => club.is_active).map((club) => {
                        const membership = memberships.find((row) => row.club_id === club.id && row.student_id === effectiveStudentId);
                        return (
                          <Button key={club.id} size="sm" variant={membership?.status === "active" ? "outline" : "secondary"}
                            disabled={pending || !effectiveStudentId || membership?.status === "active" || membership?.status === "pending"}
                            onClick={() => void runAction(
                              () => requestStudentClubMembership(tenantId, { clubId: club.id, studentId: effectiveStudentId }),
                              "Club membership requested."
                            )}>
                            {club.name}: {membership?.status === "active" ? membership.leadership_position || "Member" : membership?.status === "pending" ? "Pending approval" : "Request to join"}
                          </Button>
                        );
                      })}
                    </div>
                    {memberships.filter((membership) => membership.status === "active" || membership.status === "pending").map((membership) => (
                      <Button key={`leave-${membership.id}`} size="sm" variant="outline" disabled={pending} onClick={() => void runAction(
                        () => leaveStudentClub(tenantId, { membershipId: membership.id, studentId: membership.student_id }),
                        "Club membership ended."
                      )}>Leave {membership.club_name}</Button>
                    ))}
                  </div>
                )}
                {canManage && (
                  <>
                    <DataTable data={memberships} columns={membershipColumns} emptyMessage="No membership requests or appointments." />
                    <div className="grid gap-3 md:grid-cols-5">
                      <div className="space-y-1"><Label htmlFor="welfare-membership">Membership</Label><Select id="welfare-membership" value={selectedMembershipId} onChange={(event) => {
                        const id = event.target.value;
                        setSelectedMembershipId(id);
                        const membership = memberships.find((row) => row.id === id);
                        if (membership) {
                          setMembershipStatus(membership.status);
                          setLeadershipPosition(membership.leadership_position ?? "");
                        }
                      }}><option value="">Select member</option>{memberships.map((membership) => <option key={membership.id} value={membership.id}>{membership.club_name} · {membership.student_name} · {membership.status}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="welfare-membership-status">Status</Label><Select id="welfare-membership-status" value={membershipStatus} onChange={(event) => setMembershipStatus(event.target.value as StudentClubMembershipRow["status"])} disabled={!currentMembership}><option value="pending">Pending</option><option value="active">Active</option><option value="rejected">Rejected</option><option value="left">Left</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="welfare-leadership-position">Leadership position</Label><Input id="welfare-leadership-position" value={leadershipPosition} onChange={(event) => setLeadershipPosition(event.target.value)} maxLength={80} disabled={!currentMembership || membershipStatus !== "active"} placeholder="President, secretary..." /></div>
                      <div className="space-y-1"><Label htmlFor="welfare-membership-note">Reason / appointment note</Label><Input id="welfare-membership-note" value={membershipNote} onChange={(event) => setMembershipNote(event.target.value)} minLength={3} maxLength={1000} /></div>
                      <Button className="self-end" disabled={pending || !selectedMembershipId || membershipNote.trim().length < 3} onClick={() => void runAction(
                        () => manageStudentClubMembership(tenantId, {
                          membershipId: selectedMembershipId, status: membershipStatus,
                          leadershipPosition, note: membershipNote,
                        }),
                        "Club membership and leadership updated."
                      )}>Save membership</Button>
                    </div>
                    <DataTable data={dashboard?.membership_history ?? []} columns={[
                      { key: "club", header: "Club", render: (row) => row.club_name },
                      { key: "student", header: "Admission number", render: (row) => row.admission_number },
                      { key: "change", header: "Membership change", render: (row) => `${row.old_status ?? "new"} → ${row.new_status}` },
                      { key: "leadership", header: "Leadership", render: (row) => `${row.old_leadership_position ?? "—"} → ${row.new_leadership_position ?? "—"}` },
                      { key: "note", header: "Record", render: (row) => row.note },
                    ]} emptyMessage="No club membership history." />
                    <div className="flex flex-wrap items-end gap-3">
                        <div className="space-y-1"><Label htmlFor="welfare-club-to-update">Club / society</Label><Select id="welfare-club-to-update" value={selectedClubId} onChange={(event) => {
                          const id = event.target.value;
                          setSelectedClubId(id);
                          const club = clubs.find((row) => row.id === id);
                          if (club) {
                            setClubIsActive(club.is_active);
                            setEditClubName(club.name);
                            setEditClubCategory(club.category);
                            setEditClubDescription(club.description ?? "");
                            setEditClubMeetingDetails(club.meeting_details);
                            setEditClubPatronId(club.patron_staff_id ?? "");
                          }
                        }}><option value="">Select a club</option>{clubs.map((club) => <option key={club.id} value={club.id}>{club.name}</option>)}</Select></div>
                        <div className="space-y-1"><Label htmlFor="welfare-edit-club-name">Name</Label><Input id="welfare-edit-club-name" value={editClubName} onChange={(event) => setEditClubName(event.target.value)} disabled={!currentClub} required maxLength={150} /></div>
                        <div className="space-y-1"><Label htmlFor="welfare-edit-club-category">Category</Label><Input id="welfare-edit-club-category" value={editClubCategory} onChange={(event) => setEditClubCategory(event.target.value)} disabled={!currentClub} required maxLength={60} /></div>
                        <div className="space-y-1"><Label htmlFor="welfare-edit-club-description">Description</Label><Input id="welfare-edit-club-description" value={editClubDescription} onChange={(event) => setEditClubDescription(event.target.value)} disabled={!currentClub} maxLength={2000} /></div>
                        <div className="space-y-1"><Label htmlFor="welfare-edit-club-meetings">Meetings</Label><Input id="welfare-edit-club-meetings" value={editClubMeetingDetails} onChange={(event) => setEditClubMeetingDetails(event.target.value)} disabled={!currentClub} maxLength={500} /></div>
                        <div className="space-y-1"><Label htmlFor="welfare-edit-club-patron">Patron</Label><Select id="welfare-edit-club-patron" value={editClubPatronId} onChange={(event) => setEditClubPatronId(event.target.value)} disabled={!currentClub}><option value="">No patron</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.first_name} {person.last_name}</option>)}</Select></div>
                        <Label className="flex items-center gap-2"><input type="checkbox" checked={clubIsActive} onChange={(event) => setClubIsActive(event.target.checked)} disabled={!currentClub} /> Active for new membership requests</Label>
                        <Button variant="outline" disabled={pending || !currentClub || editClubName.trim().length < 2 || editClubCategory.trim().length < 2} onClick={() => currentClub && void runAction(
                          () => updateStudentClub(tenantId, {
                            clubId: currentClub.id, name: editClubName, category: editClubCategory,
                            description: editClubDescription, meetingDetails: editClubMeetingDetails,
                            patronStaffId: editClubPatronId || null, isActive: clubIsActive,
                          }),
                          "Club status updated."
                        )}>Save club status</Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            {(canManage || cases.length > 0) && (
              <Card>
                <CardHeader><CardTitle>Confidential welfare &amp; discipline casework</CardTitle><CardDescription>Case notes and hearing records are accessible only to Welfare Officers and staff assigned to each case. Student and guardian portals do not expose this information.</CardDescription></CardHeader>
                <CardContent className="space-y-4">
                  {canManage && (
                    <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-4" onSubmit={(event) => {
                      event.preventDefault();
                      void runAction(() => createWelfareCase(tenantId, {
                        studentId, category: caseCategory, severity: caseSeverity,
                        summary: caseSummary, confidentialNotes: caseNotes,
                        assignedOfficerId: caseOfficerId || null,
                      }), "Confidential welfare case opened.");
                    }}>
                      <div className="space-y-1"><Label htmlFor="welfare-case-student">Student</Label><Select id="welfare-case-student" value={studentId} onChange={(event) => setStudentId(event.target.value)} required><option value="">Select student</option>{students.map((student) => <option key={student.id} value={student.id}>{student.admission_number} · {student.first_name} {student.last_name}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="welfare-case-category">Case category</Label><Select id="welfare-case-category" value={caseCategory} onChange={(event) => setCaseCategory(event.target.value as WelfareCaseRow["case_category"])}>{Object.entries(CASE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="welfare-case-severity">Severity</Label><Select id="welfare-case-severity" value={caseSeverity} onChange={(event) => setCaseSeverity(event.target.value as WelfareCaseRow["severity"])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="critical">Critical</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="welfare-case-officer">Assigned officer</Label><Select id="welfare-case-officer" value={caseOfficerId} onChange={(event) => setCaseOfficerId(event.target.value)}><option value="">Assign to me</option>{officers.map((officer) => <option key={officer.id} value={officer.id}>{officer.full_name}</option>)}</Select></div>
                      <div className="space-y-1 md:col-span-2"><Label htmlFor="welfare-case-summary">Case summary</Label><Input id="welfare-case-summary" value={caseSummary} onChange={(event) => setCaseSummary(event.target.value)} required minLength={3} maxLength={200} /></div>
                      <div className="space-y-1 md:col-span-2"><Label htmlFor="welfare-case-notes">Confidential intake notes</Label><textarea id="welfare-case-notes" value={caseNotes} onChange={(event) => setCaseNotes(event.target.value)} required minLength={3} maxLength={5000} rows={3} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" /></div>
                      <Button type="submit" className="self-end" disabled={pending || students.length === 0}>Open confidential case</Button>
                    </form>
                  )}
                  <DataTable data={cases} columns={caseColumns} emptyMessage="No cases are assigned to your account." />
                  {canWorkCases && (
                    <div className="grid gap-3 md:grid-cols-5">
                      <div className="space-y-1"><Label htmlFor="welfare-case-action">Case</Label><Select id="welfare-case-action" value={selectedCaseId} onChange={(event) => {
                        const id = event.target.value;
                        setSelectedCaseId(id);
                        const welfareCase = cases.find((row) => row.id === id);
                        if (welfareCase) {
                          setCaseStatus(runTransition(CASE_NEXT_STATUS[welfareCase.status], welfareCase.status, welfareCase.status));
                          setCaseOfficerId(welfareCase.assigned_officer_id ?? "");
                          setCaseHearingAt(dateTimeLocal(welfareCase.hearing_scheduled_at));
                          setCaseResolutionSummary(welfareCase.resolution_summary ?? "");
                        }
                      }}><option value="">Select active case</option>{cases.filter((welfareCase) => CASE_NEXT_STATUS[welfareCase.status].length > 0).map((welfareCase) => <option key={welfareCase.id} value={welfareCase.id}>{welfareCase.case_number} · {welfareCase.status}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="welfare-case-next-status">Next step</Label><Select id="welfare-case-next-status" value={caseStatus} onChange={(event) => setCaseStatus(event.target.value as WelfareCaseRow["status"])} disabled={!currentCase}>{(currentCase ? CASE_NEXT_STATUS[currentCase.status] : []).map((status) => <option key={status} value={status}>{status.replace(/_/g, " ")}</option>)}</Select></div>
                      {canManage && <div className="space-y-1"><Label htmlFor="welfare-case-reassign">Assigned officer</Label><Select id="welfare-case-reassign" value={caseOfficerId} onChange={(event) => setCaseOfficerId(event.target.value)} disabled={!currentCase}><option value="">Keep current officer</option>{officers.map((officer) => <option key={officer.id} value={officer.id}>{officer.full_name}</option>)}</Select></div>}
                      {caseStatus === "hearing_scheduled" && <div className="space-y-1"><Label htmlFor="welfare-case-hearing">Hearing date and time</Label><Input id="welfare-case-hearing" type="datetime-local" value={caseHearingAt} onChange={(event) => setCaseHearingAt(event.target.value)} required /></div>}
                      {caseStatus === "resolved" && <div className="space-y-1"><Label htmlFor="welfare-case-resolution">Resolution summary</Label><Input id="welfare-case-resolution" value={caseResolutionSummary} onChange={(event) => setCaseResolutionSummary(event.target.value)} required minLength={3} maxLength={3000} /></div>}
                      <div className="space-y-1"><Label htmlFor="welfare-case-update-note">Confidential note / decision</Label><Input id="welfare-case-update-note" value={caseUpdateNote} onChange={(event) => setCaseUpdateNote(event.target.value)} minLength={3} maxLength={3000} /></div>
                      <Button className="self-end" disabled={pending || !selectedCaseId || caseUpdateNote.trim().length < 3 || (caseStatus === "hearing_scheduled" && !caseHearingAt) || (caseStatus === "resolved" && caseResolutionSummary.trim().length < 3)} onClick={() => void runAction(
                        () => updateWelfareCase(tenantId, {
                          caseId: selectedCaseId, status: caseStatus,
                          assignedOfficerId: canManage ? caseOfficerId || null : null,
                          hearingScheduledAt: caseStatus === "hearing_scheduled" && caseHearingAt
                            ? new Date(caseHearingAt).toISOString()
                            : null,
                          resolutionSummary: caseResolutionSummary,
                          note: caseUpdateNote,
                        }),
                        "Confidential case workflow updated."
                      )}>Save case update</Button>
                    </div>
                  )}
                  <DataTable data={dashboard?.case_history ?? []} columns={[
                    { key: "case", header: "Case", render: (row) => <span className="font-mono">{row.case_number}</span> },
                    { key: "status", header: "Workflow", render: (row) => `${row.old_status ?? "new"} → ${row.new_status}` },
                    { key: "hearing", header: "Hearing date", render: (row) => `${row.old_hearing_scheduled_at ? formatDateKe(row.old_hearing_scheduled_at) : "—"} → ${row.new_hearing_scheduled_at ? formatDateKe(row.new_hearing_scheduled_at) : "—"}` },
                    { key: "note", header: "Confidential record", render: (row) => row.note },
                    { key: "date", header: "Recorded", render: (row) => formatDateKe(row.created_at) },
                  ]} emptyMessage="No case history recorded." />
                </CardContent>
              </Card>
            )}

            {canManage && (
              <Card>
                <CardHeader><CardTitle>Welfare referrals &amp; follow-up</CardTitle><CardDescription>Record internal or external referrals and maintain their follow-up status. Referral details stay in the confidential welfare register.</CardDescription></CardHeader>
                <CardContent className="space-y-4">
                  <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-4" onSubmit={(event) => {
                    event.preventDefault();
                    const [sourceKind, sourceId] = referralSource.split(":");
                    const sourceCase = sourceKind === "case";
                    const selectedSource = sourceCase
                      ? cases.find((row) => row.id === sourceId)
                      : requests.find((row) => row.id === sourceId);
                    void runAction(() => createWelfareReferral(tenantId, {
                      studentId: selectedSource?.student_id ?? "",
                      caseId: sourceCase ? sourceId : null,
                      requestId: sourceCase ? null : sourceId,
                      referralType, serviceProvider: referralProvider, reason: referralReason,
                      followUpOn: referralFollowUp || null, confidentialNotes: referralNotes,
                    }), "Welfare referral recorded.");
                  }}>
                    <div className="space-y-1"><Label htmlFor="welfare-referral-source">Source case or request</Label><Select id="welfare-referral-source" value={referralSource} onChange={(event) => setReferralSource(event.target.value)} required><option value="">Select source</option><optgroup label="Confidential cases">{cases.map((row) => <option key={row.id} value={`case:${row.id}`}>{row.case_number} · {row.student_name}</option>)}</optgroup><optgroup label="Student requests">{requests.map((row) => <option key={row.id} value={`request:${row.id}`}>{row.request_number} · {row.student_name}</option>)}</optgroup></Select></div>
                    <div className="space-y-1"><Label htmlFor="welfare-referral-type">Referral type</Label><Select id="welfare-referral-type" value={referralType} onChange={(event) => setReferralType(event.target.value as WelfareReferralRow["referral_type"])}><option value="counselling">Counselling</option><option value="medical">Medical</option><option value="financial_aid">Financial aid</option><option value="accommodation">Accommodation</option><option value="safeguarding">Safeguarding</option><option value="external_support">External support</option><option value="other">Other</option></Select></div>
                    <div className="space-y-1"><Label htmlFor="welfare-referral-provider">Service provider</Label><Input id="welfare-referral-provider" value={referralProvider} onChange={(event) => setReferralProvider(event.target.value)} maxLength={180} /></div>
                    <div className="space-y-1"><Label htmlFor="welfare-referral-followup">Follow-up date</Label><Input id="welfare-referral-followup" type="date" value={referralFollowUp} onChange={(event) => setReferralFollowUp(event.target.value)} /></div>
                    <div className="space-y-1 md:col-span-2"><Label htmlFor="welfare-referral-reason">Referral reason</Label><Input id="welfare-referral-reason" value={referralReason} onChange={(event) => setReferralReason(event.target.value)} required minLength={3} maxLength={2000} /></div>
                    <div className="space-y-1 md:col-span-2"><Label htmlFor="welfare-referral-notes">Confidential notes</Label><Input id="welfare-referral-notes" value={referralNotes} onChange={(event) => setReferralNotes(event.target.value)} maxLength={3000} /></div>
                    <Button type="submit" className="self-end" disabled={pending || !referralSource}>Create referral</Button>
                  </form>
                  <DataTable data={referrals} columns={referralColumns} emptyMessage="No welfare referrals recorded." />
                  {referrals.some((referral) => referral.status === "referred" || referral.status === "accepted") && (
                    <div className="grid gap-3 md:grid-cols-5">
                      <div className="space-y-1"><Label htmlFor="welfare-referral-action">Referral</Label><Select id="welfare-referral-action" value={selectedReferralId} onChange={(event) => {
                        const id = event.target.value;
                        setSelectedReferralId(id);
                        const referral = referrals.find((row) => row.id === id);
                        if (referral) {
                          setReferralStatus(referral.status === "referred" ? "accepted" : "completed");
                          setReferralFollowUp(referral.follow_up_on ?? "");
                        }
                      }}><option value="">Select referral</option>{referrals.filter((referral) => referral.status === "referred" || referral.status === "accepted").map((referral) => <option key={referral.id} value={referral.id}>{referral.student_name} · {referral.referral_type}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="welfare-referral-status">Next status</Label><Select id="welfare-referral-status" value={referralStatus} onChange={(event) => setReferralStatus(event.target.value as WelfareReferralRow["status"])} disabled={!currentReferral}><option value="accepted">Accepted</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="welfare-referral-next-followup">Follow-up date</Label><Input id="welfare-referral-next-followup" type="date" value={referralFollowUp} onChange={(event) => setReferralFollowUp(event.target.value)} /></div>
                      <div className="space-y-1"><Label htmlFor="welfare-referral-update-note">Update note</Label><Input id="welfare-referral-update-note" value={referralUpdateNote} onChange={(event) => setReferralUpdateNote(event.target.value)} minLength={3} maxLength={2000} /></div>
                      <Button className="self-end" disabled={pending || !selectedReferralId || referralUpdateNote.trim().length < 3} onClick={() => void runAction(
                        () => updateWelfareReferral(tenantId, {
                          referralId: selectedReferralId, status: referralStatus,
                          followUpOn: referralFollowUp || null, note: referralUpdateNote,
                        }),
                        "Referral follow-up updated."
                      )}>Save referral update</Button>
                    </div>
                  )}
                  <DataTable data={dashboard?.referral_history ?? []} columns={[
                    { key: "student", header: "Student", render: (row) => row.student_name },
                    { key: "type", header: "Service", render: (row) => row.referral_type.replace(/_/g, " ") },
                    { key: "status", header: "Change", render: (row) => `${row.old_status ?? "new"} → ${row.new_status}` },
                    { key: "note", header: "Update", render: (row) => row.note },
                    { key: "date", header: "Recorded", render: (row) => formatDateKe(row.created_at) },
                  ]} emptyMessage="No referral follow-up history." />
                </CardContent>
              </Card>
            )}

            <p className="flex items-center gap-2 text-xs text-slate-500">
              <UsersRound className="h-4 w-4" />
              Confidential case notes and referrals are excluded from student and guardian portal responses.
            </p>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
