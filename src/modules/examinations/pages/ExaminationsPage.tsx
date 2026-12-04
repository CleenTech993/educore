import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, FileDown } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { generateTranscriptPdf, openPdfDocumentInNewTab } from "../../../core/integrations/documentPdfService";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listAcademicTerms, listUnits, type AcademicTermRow } from "../../academics/services/academicsService";
import { listStudents } from "../../students/services/studentsService";
import {
  createExamSession,
  createExamTimetableSlot,
  listExamFacilities,
  listExamInvigilators,
  listExamRegistrations,
  listExamResults,
  listExamSessions,
  listExamTimetable,
  registerExamCandidates,
  submitExamResultForApproval,
  updateExamScores,
  type ExamFacilityRow,
  type ExamInvigilatorRow,
  type ExamRegistrationRow,
  type ExamResultRow,
  type ExamSessionRow,
  type ExamTimetableRow,
} from "../services/examinationsService";

export function ExaminationsPage() {
  const { session, can } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, { theory: string; practical: string; reason: string }>>({});
  const [sessionDraft, setSessionDraft] = useState({
    academicTermId: "",
    code: "",
    name: "",
    startDate: "",
    endDate: "",
  });
  const [registrationSessionId, setRegistrationSessionId] = useState("");
  const [registrationUnitId, setRegistrationUnitId] = useState("");
  const [timetableDraft, setTimetableDraft] = useState({
    unitId: "",
    facilityId: "",
    examDate: "",
    startTime: "",
    endTime: "",
    paperType: "theory" as "theory" | "practical",
    invigilatorUserId: "",
  });

  const sessionsQuery = useQuery({ queryKey: ["exam-sessions", tenantId], queryFn: () => listExamSessions(tenantId), enabled: Boolean(tenantId) });
  const termsQuery = useQuery({ queryKey: ["academic-terms", tenantId], queryFn: () => listAcademicTerms(tenantId), enabled: Boolean(tenantId) });
  const resultsQuery = useQuery({ queryKey: ["exam-results", tenantId], queryFn: () => listExamResults(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });
  const facilitiesQuery = useQuery({ queryKey: ["exam-facilities", tenantId], queryFn: () => listExamFacilities(tenantId), enabled: Boolean(tenantId && can("academics.configure")) });
  const invigilatorsQuery = useQuery({ queryKey: ["exam-invigilators", tenantId], queryFn: () => listExamInvigilators(tenantId), enabled: Boolean(tenantId && can("academics.configure")) });
  const registrationsQuery = useQuery({
    queryKey: ["exam-registrations", tenantId, registrationSessionId],
    queryFn: () => listExamRegistrations(tenantId, registrationSessionId),
    enabled: Boolean(tenantId && registrationSessionId),
  });
  const timetableQuery = useQuery({
    queryKey: ["exam-timetable", tenantId, registrationSessionId],
    queryFn: () => listExamTimetable(tenantId, registrationSessionId),
    enabled: Boolean(tenantId && registrationSessionId),
  });

  const sessionMutation = useMutation({
    mutationFn: () => createExamSession(tenantId, sessionDraft),
    onSuccess: () => {
      setFeedback("Exam session created and candidate registration opened.");
      setActionError(null);
      setSessionDraft({ academicTermId: "", code: "", name: "", startDate: "", endDate: "" });
      void queryClient.invalidateQueries({ queryKey: ["exam-sessions", tenantId] });
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : "Failed to create exam session"),
  });
  const registrationMutation = useMutation({
    mutationFn: () => registerExamCandidates(tenantId, registrationSessionId, registrationUnitId),
    onSuccess: (count) => {
      setFeedback(`${count} eligible candidate${count === 1 ? "" : "s"} registered; each received a draft result record.`);
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["exam-registrations", tenantId, registrationSessionId] });
      void queryClient.invalidateQueries({ queryKey: ["exam-results", tenantId] });
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : "Failed to register exam candidates"),
  });
  const timetableMutation = useMutation({
    mutationFn: () => createExamTimetableSlot(tenantId, {
      examSessionId: registrationSessionId,
      ...timetableDraft,
    }),
    onSuccess: () => {
      setFeedback("Exam timetable slot created. The facility and invigilator assignments were checked for conflicts.");
      setActionError(null);
      setTimetableDraft({
        unitId: "",
        facilityId: "",
        examDate: "",
        startTime: "",
        endTime: "",
        paperType: "theory",
        invigilatorUserId: "",
      });
      void queryClient.invalidateQueries({ queryKey: ["exam-timetable", tenantId, registrationSessionId] });
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : "Failed to create exam timetable slot"),
  });

  const approvalMutation = useMutation({
    mutationFn: (resultId: string) => submitExamResultForApproval(tenantId, resultId),
    onSuccess: () => {
      setFeedback("Examination result submitted for sequential approval.");
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["exam-results", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] });
    },
    onError: (error) => {
      setActionError(error instanceof Error ? error.message : "Failed to submit examination result");
    },
  });
  const scoreMutation = useMutation({
    mutationFn: (result: ExamResultRow) => {
      const draft = scoreDrafts[result.id];
      if (!draft) throw new Error("Enter scores and a change reason before saving.");
      return updateExamScores({
        tenantId,
        resultId: result.id,
        theoryScore: draft.theory === "" ? null : Number(draft.theory),
        practicalScore: draft.practical === "" ? null : Number(draft.practical),
        reason: draft.reason,
      });
    },
    onSuccess: (_result, result) => {
      setFeedback("Examination scores saved to the audited result history.");
      setActionError(null);
      setScoreDrafts((current) => {
        const next = { ...current };
        delete next[result.id];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["exam-results", tenantId] });
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : "Failed to save examination scores"),
  });

  const handlePrintTranscript = (studentId: string) => {
    if (!membership) return;
    const student = studentsQuery.data?.find((s) => s.id === studentId);
    const studentResults = (resultsQuery.data ?? []).filter((r) => r.student_id === studentId && r.status === "published");
    setActionError(null);
    openPdfDocumentInNewTab(() => generateTranscriptPdf({
      institution: membership.institution,
      studentName: student ? `${student.first_name} ${student.last_name}` : studentId,
      admissionNumber: student?.admission_number ?? studentId,
      programmeName: "TVET Accredited Programme",
      units: studentResults.map((r) => {
        const unit = unitsQuery.data?.find((u) => u.id === r.unit_id);
        return {
          code: unit?.code ?? "UNIT",
          name: unit?.name ?? r.unit_id,
          score: r.total_score ?? undefined,
          grade: r.grade ?? undefined,
        };
      }),
    }), setActionError);
  };

  const results = resultsQuery.data ?? [];
  const sessionColumns: ColumnDef<ExamSessionRow>[] = [
    { key: "code", header: "Session", render: (exam) => `${exam.code} — ${exam.name}` },
    { key: "term", header: "Academic term", render: (exam) => termsQuery.data?.find((term) => term.id === exam.academic_term_id)?.name ?? exam.academic_term_id },
    { key: "dates", header: "Dates", render: (exam) => `${exam.start_date} to ${exam.end_date}` },
    { key: "status", header: "Status", render: (exam) => <Badge tone={exam.status === "registration_open" ? "success" : "neutral"}>{exam.status}</Badge> },
  ];
  const registrationColumns: ColumnDef<ExamRegistrationRow>[] = [
    { key: "student", header: "Candidate", render: (registration) => `${registration.admission_number} — ${registration.first_name} ${registration.last_name}` },
    { key: "unit", header: "Unit", render: (registration) => unitsQuery.data?.find((unit) => unit.id === registration.unit_id)?.code ?? registration.unit_id },
    { key: "retake", header: "Attempt", render: (registration) => registration.is_retake ? "Retake" : "First attempt" },
    { key: "eligibility", header: "Eligibility", render: (registration) => <Badge tone={registration.is_eligible ? "success" : "danger"}>{registration.is_eligible ? "Eligible" : registration.eligibility_notes ?? "Ineligible"}</Badge> },
    { key: "seat", header: "Seat", render: (registration) => registration.seat_number ?? "Not assigned" },
    { key: "attendance", header: "Attendance", render: (registration) => registration.attendance_status },
  ];
  const timetableColumns: ColumnDef<ExamTimetableRow>[] = [
    { key: "date", header: "Date / Time", render: (slot) => `${slot.exam_date} · ${slot.start_time.slice(0, 5)}–${slot.end_time.slice(0, 5)}` },
    { key: "unit", header: "Unit / Paper", render: (slot) => `${slot.unit_code} — ${slot.unit_name} (${slot.paper_type})` },
    { key: "facility", header: "Venue", render: (slot) => `${slot.facility_name} · capacity ${slot.facility_capacity}` },
    { key: "invigilator", header: "Invigilator", render: (slot) => slot.invigilator_name },
  ];
  const columns: ColumnDef<ExamResultRow>[] = [
    {
      key: "student",
      header: "Student",
      render: (r) => {
        const s = studentsQuery.data?.find((st) => st.id === r.student_id);
        return s ? `${s.admission_number} — ${s.first_name} ${s.last_name}` : r.student_id;
      },
    },
    {
      key: "unit",
      header: "Unit",
      render: (r) => unitsQuery.data?.find((u) => u.id === r.unit_id)?.code ?? r.unit_id,
    },
    { key: "theory", header: "Theory", render: (r) => r.theory_score ?? "-" },
    { key: "practical", header: "Practical", render: (r) => r.practical_score ?? "-" },
    { key: "total", header: "Total / Grade", render: (r) => `${r.total_score ?? "-"} (${r.grade ?? "-"})` },
    {
      key: "marks-entry",
      header: "Marks Entry",
      render: (r) => {
        if (!can("exams.marks.enter") || !["draft", "submitted"].includes(r.status) || r.workflow_request_status === "pending") {
          return "—";
        }
        const draft = scoreDrafts[r.id] ?? {
          theory: r.theory_score?.toString() ?? "",
          practical: r.practical_score?.toString() ?? "",
          reason: "",
        };
        return (
          <div className="flex min-w-56 flex-col gap-1.5">
            <Input
              aria-label={`Theory score for ${r.id}`}
              type="number"
              min="0"
              max="100"
              value={draft.theory}
              onChange={(event) => setScoreDrafts((current) => ({
                ...current,
                [r.id]: { ...draft, theory: event.target.value },
              }))}
              placeholder="Theory / 100"
            />
            <Input
              aria-label={`Practical score for ${r.id}`}
              type="number"
              min="0"
              max="100"
              value={draft.practical}
              onChange={(event) => setScoreDrafts((current) => ({
                ...current,
                [r.id]: { ...draft, practical: event.target.value },
              }))}
              placeholder="Practical / 100"
            />
            <Input
              aria-label={`Score change reason for ${r.id}`}
              value={draft.reason}
              onChange={(event) => setScoreDrafts((current) => ({
                ...current,
                [r.id]: { ...draft, reason: event.target.value },
              }))}
              placeholder="Reason (3+ characters)"
            />
            <Button
              size="sm"
              disabled={
                scoreMutation.isPending
                || draft.reason.trim().length < 3
                || (draft.theory !== "" && (Number(draft.theory) < 0 || Number(draft.theory) > 100))
                || (draft.practical !== "" && (Number(draft.practical) < 0 || Number(draft.practical) > 100))
                || (draft.theory === "" && draft.practical === "")
              }
              onClick={() => scoreMutation.mutate(r)}
            >
              Save scores
            </Button>
          </div>
        );
      },
    },
    {
      key: "status",
      header: "Approval Stage",
      render: (r) => <Badge tone={r.status === "published" ? "success" : "warning"}>{r.status}</Badge>,
    },
    {
      key: "workflow",
      header: "Sequential Approval",
      render: (r) =>
        r.workflow_request_status === "pending"
          ? `Awaiting ${r.current_step_name ?? "approval"}`
          : r.workflow_request_status === "rejected"
          ? "Returned for correction"
          : r.workflow_request_status === "cancelled"
          ? "Approval cancelled"
          : r.workflow_request_status === "approved"
          ? "Published"
          : "Not submitted",
    },
    {
      key: "actions",
      header: "Approval Pipeline",
      render: (r) => (
        <div className="flex flex-wrap gap-1">
          {can("exams.results.approve") &&
            ["submitted", "moderated", "approved"].includes(r.status) &&
            r.workflow_request_status !== "pending" && (
              <Button size="sm" onClick={() => approvalMutation.mutate(r.id)} disabled={approvalMutation.isPending}>
                {r.workflow_request_status === "rejected" ? "Resubmit for approval" : "Submit for approval"}
              </Button>
            )}
          {r.status === "published" && (
            <Button size="sm" variant="ghost" onClick={() => handlePrintTranscript(r.student_id)}>
              <FileDown className="h-3.5 w-3.5" /> Transcript
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <ModuleGate moduleCode="examinations" requiredPermission="exams.results.read" moduleTitle="Examinations & Results">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Examinations, Moderation & Transcripts</h1>
          <p className="text-xs text-slate-500">
            Theory & practical marks entry, sequential result approval, change audit trail & verifiable transcripts.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {actionError && <ErrorState error={actionError} />}
        {[
          sessionsQuery.error,
          termsQuery.error,
          resultsQuery.error,
          registrationsQuery.error,
          facilitiesQuery.error,
          invigilatorsQuery.error,
          timetableQuery.error,
        ].map((error, index) =>
          error instanceof Error ? <ErrorState key={index} error={error.message} /> : null
        )}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Exam Sessions" value={(sessionsQuery.data ?? []).length} icon={<ClipboardCheck className="h-4 w-4" />} />
          <KpiCard title="Result Entries" value={results.length} />
          <KpiCard title="Awaiting Approval" value={results.filter((r) => ["submitted", "moderated", "approved"].includes(r.status)).length} />
          <KpiCard title="Published" value={results.filter((r) => r.status === "published").length} />
        </div>

        {can("academics.configure") && (
          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Plan an exam session</CardTitle>
                <CardDescription>Session dates must fall within the selected academic term.</CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-3 sm:grid-cols-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    sessionMutation.mutate();
                  }}
                >
                  <div className="space-y-1 sm:col-span-2">
                    <Label htmlFor="exam-term">Academic term</Label>
                    <Select
                      id="exam-term"
                      aria-label="Academic term"
                      required
                      value={sessionDraft.academicTermId}
                      onChange={(event) => setSessionDraft((current) => ({ ...current, academicTermId: event.target.value }))}
                    >
                      <option value="">Select term</option>
                      {(termsQuery.data ?? []).map((term: AcademicTermRow) => (
                        <option key={term.id} value={term.id}>{term.name} ({term.code})</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="exam-session-code">Session code</Label>
                    <Input
                      id="exam-session-code"
                      aria-label="Session code"
                      required
                      minLength={2}
                      maxLength={32}
                      value={sessionDraft.code}
                      onChange={(event) => setSessionDraft((current) => ({ ...current, code: event.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="exam-session-name">Session name</Label>
                    <Input
                      id="exam-session-name"
                      aria-label="Session name"
                      required
                      minLength={3}
                      maxLength={150}
                      value={sessionDraft.name}
                      onChange={(event) => setSessionDraft((current) => ({ ...current, name: event.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="exam-session-start">Start date</Label>
                    <Input
                      id="exam-session-start"
                      aria-label="Exam start date"
                      type="date"
                      required
                      value={sessionDraft.startDate}
                      onChange={(event) => setSessionDraft((current) => ({ ...current, startDate: event.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="exam-session-end">End date</Label>
                    <Input
                      id="exam-session-end"
                      aria-label="Exam end date"
                      type="date"
                      required
                      min={sessionDraft.startDate || undefined}
                      value={sessionDraft.endDate}
                      onChange={(event) => setSessionDraft((current) => ({ ...current, endDate: event.target.value }))}
                    />
                  </div>
                  <Button type="submit" className="sm:col-span-2" disabled={sessionMutation.isPending || !sessionDraft.academicTermId}>
                    {sessionMutation.isPending ? "Creating…" : "Create session"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Register eligible candidates</CardTitle>
                <CardDescription>Registers active students already enrolled in the unit for the session term, including retakes.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="registration-session">Exam session</Label>
                  <Select
                    id="registration-session"
                    aria-label="Exam session"
                    value={registrationSessionId}
                    onChange={(event) => setRegistrationSessionId(event.target.value)}
                  >
                    <option value="">Select session</option>
                    {(sessionsQuery.data ?? []).filter((exam) => exam.status === "registration_open").map((exam) => (
                      <option key={exam.id} value={exam.id}>{exam.code} — {exam.name}</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="registration-unit">Unit</Label>
                  <Select
                    id="registration-unit"
                    aria-label="Registration unit"
                    value={registrationUnitId}
                    onChange={(event) => setRegistrationUnitId(event.target.value)}
                  >
                    <option value="">Select unit</option>
                    {(unitsQuery.data ?? []).map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unit.name}</option>)}
                  </Select>
                </div>
                <Button
                  type="button"
                  disabled={registrationMutation.isPending || !registrationSessionId || !registrationUnitId}
                  onClick={() => registrationMutation.mutate()}
                >
                  {registrationMutation.isPending ? "Registering…" : "Register eligible candidates"}
                </Button>
              </CardContent>
            </Card>

            <Card className="xl:col-span-2">
              <CardHeader>
                <CardTitle>Schedule examination papers</CardTitle>
                <CardDescription>Facility capacity, suitability, invigilator assignment, and overlapping room/invigilator bookings are validated.</CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    timetableMutation.mutate();
                  }}
                >
                  <div className="space-y-1">
                    <Label htmlFor="timetable-unit">Unit</Label>
                    <Select
                      id="timetable-unit"
                      aria-label="Timetable unit"
                      required
                      value={timetableDraft.unitId}
                      onChange={(event) => setTimetableDraft((current) => ({ ...current, unitId: event.target.value }))}
                    >
                      <option value="">Select unit</option>
                      {(unitsQuery.data ?? []).map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unit.name}</option>)}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="timetable-facility">Facility</Label>
                    <Select
                      id="timetable-facility"
                      aria-label="Facility"
                      required
                      value={timetableDraft.facilityId}
                      onChange={(event) => setTimetableDraft((current) => ({ ...current, facilityId: event.target.value }))}
                    >
                      <option value="">Select facility</option>
                      {(facilitiesQuery.data ?? []).map((facility: ExamFacilityRow) => (
                        <option key={facility.id} value={facility.id}>{facility.name} (capacity {facility.capacity})</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="timetable-paper-type">Paper type</Label>
                    <Select
                      id="timetable-paper-type"
                      aria-label="Paper type"
                      value={timetableDraft.paperType}
                      onChange={(event) => setTimetableDraft((current) => ({
                        ...current,
                        paperType: event.target.value === "practical" ? "practical" : "theory",
                      }))}
                    >
                      <option value="theory">Theory</option>
                      <option value="practical">Practical</option>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="timetable-invigilator">Invigilator</Label>
                    <Select
                      id="timetable-invigilator"
                      aria-label="Invigilator"
                      required
                      value={timetableDraft.invigilatorUserId}
                      onChange={(event) => setTimetableDraft((current) => ({ ...current, invigilatorUserId: event.target.value }))}
                    >
                      <option value="">Select invigilator</option>
                      {(invigilatorsQuery.data ?? []).map((staff: ExamInvigilatorRow) => (
                        <option key={staff.user_id} value={staff.user_id}>{staff.first_name} {staff.last_name} ({staff.staff_number})</option>
                      ))}
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="timetable-date">Exam date</Label>
                    <Input
                      id="timetable-date"
                      aria-label="Timetable date"
                      type="date"
                      required
                      min={sessionsQuery.data?.find((exam) => exam.id === registrationSessionId)?.start_date}
                      max={sessionsQuery.data?.find((exam) => exam.id === registrationSessionId)?.end_date}
                      value={timetableDraft.examDate}
                      onChange={(event) => setTimetableDraft((current) => ({ ...current, examDate: event.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="timetable-start">Start time</Label>
                    <Input
                      id="timetable-start"
                      aria-label="Timetable start time"
                      type="time"
                      required
                      value={timetableDraft.startTime}
                      onChange={(event) => setTimetableDraft((current) => ({ ...current, startTime: event.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="timetable-end">End time</Label>
                    <Input
                      id="timetable-end"
                      aria-label="Timetable end time"
                      type="time"
                      required
                      min={timetableDraft.startTime || undefined}
                      value={timetableDraft.endTime}
                      onChange={(event) => setTimetableDraft((current) => ({ ...current, endTime: event.target.value }))}
                    />
                  </div>
                  <Button
                    type="submit"
                    className="self-end"
                    disabled={
                      timetableMutation.isPending
                      || !registrationSessionId
                      || !timetableDraft.unitId
                      || !timetableDraft.facilityId
                      || !timetableDraft.invigilatorUserId
                      || !timetableDraft.examDate
                      || !timetableDraft.startTime
                      || !timetableDraft.endTime
                    }
                  >
                    {timetableMutation.isPending ? "Scheduling…" : "Add timetable slot"}
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="xl:col-span-2">
              <CardHeader>
                <CardTitle>Exam session register</CardTitle>
                <CardDescription>Candidate registration creates a draft result, which remains subject to the configured result approval workflow.</CardDescription>
              </CardHeader>
              <CardContent>
                {sessionsQuery.isLoading ? <LoadingState /> : (
                  <DataTable data={sessionsQuery.data ?? []} columns={sessionColumns} exportFilename="exam-sessions.csv" />
                )}
              </CardContent>
            </Card>

            {registrationSessionId && (
              <>
                <Card className="xl:col-span-2">
                  <CardHeader>
                    <CardTitle>Exam timetable</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {timetableQuery.isLoading ? <LoadingState /> : (
                      <DataTable data={timetableQuery.data ?? []} columns={timetableColumns} exportFilename="exam-timetable.csv" />
                    )}
                  </CardContent>
                </Card>
                <Card className="xl:col-span-2">
                  <CardHeader>
                    <CardTitle>Registered candidates</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {registrationsQuery.isLoading ? <LoadingState /> : (
                      <DataTable data={registrationsQuery.data ?? []} columns={registrationColumns} exportFilename="exam-candidates.csv" />
                    )}
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        )}

        {resultsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Examination Results Approval Register</CardTitle>
              <CardDescription>
                Configured approval steps advance results through moderation and approval; final approval publishes results to students.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable data={results} columns={columns} exportFilename="exam-results.csv" />
            </CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
