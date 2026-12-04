import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, ShieldCheck, Users } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { buildDpa2019SubjectExport } from "../../../core/audit/auditService";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { InstitutionDocumentHeading } from "../../../shared/components/InstitutionDocumentHeading";
import { downloadCsv, formatDateKe } from "../../../shared/utilities/cn";
import {
  allocateStudentToCohort,
  listAcademicTerms,
  listCohorts,
  listCurriculumUnits,
  listCurriculumVersions,
  listIntakes,
  listProgrammes,
  listUnits,
} from "../../academics/services/academicsService";
import { listCampuses } from "../../institutions/services/institutionService";
import {
  bulkImportStudents,
  listStudentUnitRegistrations,
  listStudents,
  registerStudentForTermAndUnits,
  advanceStudentAcademicStage,
  decideStudentLifecycleRequest,
  listStudentProgressionCandidates,
  listStudentLifecycleRequests,
  listStudentClassHistory,
  listStudentStatusHistory,
  transitionStudentStatus,
  type StudentRow,
  type StudentProgressionCandidateRow,
  type StudentClassHistoryRow,
  type StudentLifecycleRequestRow,
  type StudentStatusHistoryRow,
  type StudentStatus,
} from "../services/studentsService";
import { parseStudentCsv, STUDENT_IMPORT_COLUMNS, type StudentImportRow } from "../services/studentCsv";

export function StudentsPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [importRows, setImportRows] = useState<StudentImportRow[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [isLoadingCsv, setIsLoadingCsv] = useState(false);
  const [idCardStudent, setIdCardStudent] = useState<StudentRow | null>(null);
  const [profileStudentId, setProfileStudentId] = useState("");
  const [profileTab, setProfileTab] = useState<"overview" | "personal" | "history">("overview");
  const [lifecycleDecisionDrafts, setLifecycleDecisionDrafts] = useState<Record<string, string>>({});
  const [academicStudentId, setAcademicStudentId] = useState("");
  const [allocationCohortId, setAllocationCohortId] = useState("");
  const [allocationReason, setAllocationReason] = useState("");
  const [registrationTermId, setRegistrationTermId] = useState("");
  const [registrationUnitIds, setRegistrationUnitIds] = useState<string[]>([]);
  const [registrationReason, setRegistrationReason] = useState("");
  const [progressionDrafts, setProgressionDrafts] = useState<Record<string, { cohortId: string; reason: string }>>({});

  useEffect(() => {
    if (!idCardStudent) return;
    const afterPrint = () => setIdCardStudent(null);
    window.addEventListener("afterprint", afterPrint);
    let printTimer: number | undefined;
    let cancelled = false;
    const logos = Array.from(
      document.querySelectorAll<HTMLImageElement>("#student-id-card-print img[data-institution-logo]")
    );
    void Promise.all(logos.map((image) => {
      if (image.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        image.addEventListener("load", () => resolve(), { once: true });
        image.addEventListener("error", () => resolve(), { once: true });
      });
    })).then(() => {
      if (!cancelled) printTimer = window.setTimeout(() => window.print(), 150);
    });
    return () => {
      cancelled = true;
      if (printTimer !== undefined) window.clearTimeout(printTimer);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, [idCardStudent]);

  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });
  const progsQuery = useQuery({ queryKey: ["programmes", tenantId], queryFn: () => listProgrammes(tenantId), enabled: Boolean(tenantId) });
  const campusesQuery = useQuery({ queryKey: ["campuses", tenantId], queryFn: () => listCampuses(tenantId), enabled: Boolean(tenantId) });
  const intakesQuery = useQuery({ queryKey: ["intakes", tenantId], queryFn: () => listIntakes(tenantId), enabled: Boolean(tenantId) });
  const cohortsQuery = useQuery({ queryKey: ["cohorts", tenantId], queryFn: () => listCohorts(tenantId), enabled: Boolean(tenantId) });
  const curriculaQuery = useQuery({ queryKey: ["curriculum-versions", tenantId], queryFn: () => listCurriculumVersions(tenantId), enabled: Boolean(tenantId) });
  const termsQuery = useQuery({ queryKey: ["academic-terms", tenantId], queryFn: () => listAcademicTerms(tenantId), enabled: Boolean(tenantId) });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });
  const progressionQuery = useQuery({
    queryKey: ["student-progression-candidates", tenantId],
    queryFn: () => listStudentProgressionCandidates(tenantId),
    enabled: Boolean(tenantId && can("academics.cohorts.manage")),
  });
  const lifecycleRequestsQuery = useQuery({
    queryKey: ["student-lifecycle-requests", tenantId],
    queryFn: () => listStudentLifecycleRequests(tenantId),
    enabled: Boolean(tenantId),
  });
  const academicStudent = (studentsQuery.data ?? []).find((student) => student.id === academicStudentId) ?? null;
  const curriculumUnitsQuery = useQuery({
    queryKey: ["curriculum-units", tenantId, academicStudent?.curriculum_version_id],
    queryFn: () => listCurriculumUnits(tenantId, academicStudent!.curriculum_version_id),
    enabled: Boolean(tenantId && academicStudent?.curriculum_version_id),
  });
  const unitRegistrationsQuery = useQuery({
    queryKey: ["student-unit-registrations", tenantId, academicStudentId],
    queryFn: () => listStudentUnitRegistrations(tenantId, academicStudentId),
    enabled: Boolean(tenantId && academicStudentId),
  });
  const profileStudent = (studentsQuery.data ?? []).find((student) => student.id === profileStudentId) ?? null;
  const profileStatusHistoryQuery = useQuery<StudentStatusHistoryRow[]>({
    queryKey: ["student-status-history", tenantId, profileStudentId],
    queryFn: () => listStudentStatusHistory(tenantId, profileStudentId),
    enabled: Boolean(tenantId && profileStudentId),
  });
  const profileClassHistoryQuery = useQuery<StudentClassHistoryRow[]>({
    queryKey: ["student-class-history", tenantId, profileStudentId],
    queryFn: () => listStudentClassHistory(tenantId, profileStudentId),
    enabled: Boolean(tenantId && profileStudentId),
  });

  const importMutation = useMutation({
    mutationFn: () => bulkImportStudents(tenantId, importRows),
    onSuccess: async (result) => {
      setFeedback(`${result.importedCount} student records imported successfully.`);
      setImportRows([]);
      setImportFileName("");
      setImportError(null);
      await queryClient.invalidateQueries({ queryKey: ["students", tenantId] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ s, to }: { s: StudentRow; to: StudentStatus }) =>
      transitionStudentStatus({
        tenantId,
        studentId: s.id,
        fromStatus: s.status,
        toStatus: to,
        reason: `Status updated to ${to} by Registrar`,
      }),
    onSuccess: () => {
      setFeedback("Student lifecycle status updated and recorded in student history.");
      void queryClient.invalidateQueries({ queryKey: ["students", tenantId] });
    },
  });

  const allocationMutation = useMutation({
    mutationFn: () => allocateStudentToCohort({
      tenantId,
      studentId: academicStudentId,
      cohortId: allocationCohortId,
      reason: allocationReason,
    }),
    onSuccess: async () => {
      setFeedback("Student class allocation saved to the student's class history.");
      setAllocationReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["students", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["student-class-memberships", tenantId] }),
      ]);
    },
  });

  const registrationMutation = useMutation({
    mutationFn: () => registerStudentForTermAndUnits({
      tenantId,
      studentId: academicStudentId,
      academicTermId: registrationTermId,
      cohortId: academicStudent?.cohort_id ?? null,
      unitIds: registrationUnitIds,
      reason: registrationReason || "Academic term unit registration",
    }),
    onSuccess: async () => {
      setFeedback("Student registered for the selected academic term units.");
      setRegistrationUnitIds([]);
      setRegistrationReason("");
      await queryClient.invalidateQueries({ queryKey: ["student-unit-registrations", tenantId, academicStudentId] });
    },
  });

  const progressionMutation = useMutation({
    mutationFn: (input: {
      candidate: StudentProgressionCandidateRow;
      cohortId: string;
      reason: string;
    }) => advanceStudentAcademicStage({
      tenantId,
      studentId: input.candidate.student_id,
      targetCohortId: input.candidate.current_stage_number < input.candidate.max_stage_number ? input.cohortId : null,
      reason: input.reason,
    }),
    onSuccess: (_recordId, input) => {
      setFeedback(input.candidate.current_stage_number < input.candidate.max_stage_number
        ? `${input.candidate.admission_number} advanced to stage ${input.candidate.current_stage_number + 1}; class history was updated.`
        : `${input.candidate.admission_number} completed the programme and entered academic clearance.`);
      setProgressionDrafts((current) => {
        const next = { ...current };
        delete next[input.candidate.student_id];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["student-progression-candidates", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["students", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["student-class-memberships", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["clearances", tenantId] });
    },
  });

  const lifecycleDecisionMutation = useMutation({
    mutationFn: (input: { request: StudentLifecycleRequestRow; approve: boolean; reason: string }) =>
      decideStudentLifecycleRequest({
        tenantId,
        requestId: input.request.id,
        approve: input.approve,
        reason: input.reason,
      }),
    onSuccess: async (_requestId, input) => {
      setFeedback(`${input.request.request_type.replace(/_/g, " ")} request ${input.approve ? "approved" : "rejected"} and recorded.`);
      setLifecycleDecisionDrafts((current) => {
        const next = { ...current };
        delete next[input.request.id];
        return next;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["student-lifecycle-requests", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["students", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["student-status-history", tenantId, input.request.student_id] }),
        queryClient.invalidateQueries({ queryKey: ["student-class-history", tenantId, input.request.student_id] }),
      ]);
    },
  });

  const handleDpaExport = (s: StudentRow) => {
    const payload = buildDpa2019SubjectExport({
      studentId: s.id,
      admissionNumber: s.admission_number,
      fullName: `${s.first_name} ${s.last_name}`,
      email: s.email,
      phone: s.phone,
      academicRecordsCount: 1,
      financialTransactionsCount: 0,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dpa2019-export-${s.admission_number.replace(/\W+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const students = (studentsQuery.data ?? []).filter((s) =>
    statusFilter === "all" ? true : s.status === statusFilter
  );
  const selectedTerm = (termsQuery.data ?? []).find((term) => term.id === registrationTermId);
  const curriculumUnits = (curriculumUnitsQuery.data ?? []).filter((curriculumUnit) =>
    academicStudent
    && selectedTerm
    && curriculumUnit.stage_number === academicStudent.current_stage_number
    && curriculumUnit.term_sequence === selectedTerm.sequence_number
  );
  const registrationOptions = curriculumUnits.flatMap((curriculumUnit) => {
    const unit = (unitsQuery.data ?? []).find((row) => row.id === curriculumUnit.unit_id);
    return unit ? [{ curriculumUnit, unit }] : [];
  });
  const eligibleCohorts = (cohortsQuery.data ?? []).filter((cohort) =>
    academicStudent
    && cohort.programme_id === academicStudent.programme_id
    && cohort.curriculum_version_id === academicStudent.curriculum_version_id
    && cohort.intake_id === academicStudent.intake_id
    && cohort.campus_id === academicStudent.campus_id
    && cohort.stage_number === academicStudent.current_stage_number
  );
  const canRegisterAcademicRecords = can("academics.curriculum.manage") || can("students.manage");

  const readCsv = (content: string, fileName: string) => {
    try {
      const rows = parseStudentCsv(content);
      setImportRows(rows);
      setImportFileName(fileName);
      setImportError(null);
      setFeedback(null);
      if (rows.length > 500) setImportError("Import files are limited to 500 students per batch.");
    } catch (error) {
      setImportRows([]);
      setImportFileName("");
      setImportError(error instanceof Error ? error.message : "Could not read the student CSV.");
    }
  };

  const loadCsvFromUrl = async () => {
    setIsLoadingCsv(true);
    try {
      setImportError(null);
      setFeedback(null);
      const url = new URL(importUrl);
      if (url.protocol !== "https:") throw new Error("CSV links must use HTTPS.");
      const response = await fetch(url.toString(), { credentials: "omit" });
      if (!response.ok) throw new Error(`Could not download CSV (HTTP ${response.status}).`);
      const content = await response.text();
      if (content.length > 5 * 1024 * 1024) throw new Error("CSV files must be 5 MB or smaller.");
      readCsv(content, url.pathname.split("/").pop() || "linked-students.csv");
    } catch (error) {
      setImportRows([]);
      setImportFileName("");
      setImportError(error instanceof Error ? error.message : "Could not download the CSV link.");
    } finally {
      setIsLoadingCsv(false);
    }
  };

  const columns: ColumnDef<StudentRow>[] = [
    { key: "adm", header: "Admission No.", exportHeader: "admission_number", render: (s) => <span className="font-mono text-xs font-semibold">{s.admission_number}</span>, exportValue: (s) => s.admission_number },
    { key: "first", header: "First Name", exportHeader: "first_name", render: (s) => s.first_name, exportValue: (s) => s.first_name },
    { key: "middle", header: "Middle Name", exportHeader: "middle_name", render: (s) => s.middle_name ?? "", exportValue: (s) => s.middle_name ?? "" },
    { key: "last", header: "Last Name", exportHeader: "last_name", render: (s) => s.last_name, exportValue: (s) => s.last_name },
    { key: "gender", header: "Gender", exportHeader: "gender", render: (s) => s.gender, exportValue: (s) => s.gender },
    { key: "dob", header: "Date of Birth", exportHeader: "date_of_birth", render: (s) => s.date_of_birth, exportValue: (s) => s.date_of_birth },
    { key: "national-id", header: "National ID", exportHeader: "national_id", render: (s) => s.national_id ?? "", exportValue: (s) => s.national_id ?? "" },
    { key: "email", header: "Email", exportHeader: "email", render: (s) => s.email, exportValue: (s) => s.email },
    { key: "phone", header: "Phone", exportHeader: "phone", render: (s) => s.phone, exportValue: (s) => s.phone },
    { key: "county", header: "County", exportHeader: "county", render: (s) => s.county ?? "", exportValue: (s) => s.county ?? "" },
    { key: "prog", header: "Programme", exportHeader: "programme_code", render: (s) => progsQuery.data?.find((p) => p.id === s.programme_id)?.code ?? "-", exportValue: (s) => progsQuery.data?.find((p) => p.id === s.programme_id)?.code ?? "" },
    { key: "curriculum", header: "Curriculum Version", exportHeader: "curriculum_version_code", render: (s) => curriculaQuery.data?.find((v) => v.id === s.curriculum_version_id)?.version_code ?? "-", exportValue: (s) => curriculaQuery.data?.find((v) => v.id === s.curriculum_version_id)?.version_code ?? "" },
    { key: "campus", header: "Campus", exportHeader: "campus_code", render: (s) => campusesQuery.data?.find((c) => c.id === s.campus_id)?.code ?? "-", exportValue: (s) => campusesQuery.data?.find((c) => c.id === s.campus_id)?.code ?? "" },
    { key: "intake", header: "Intake", exportHeader: "intake_code", render: (s) => intakesQuery.data?.find((i) => i.id === s.intake_id)?.code ?? "-", exportValue: (s) => intakesQuery.data?.find((i) => i.id === s.intake_id)?.code ?? "" },
    { key: "cohort", header: "Cohort", exportHeader: "cohort_code", render: (s) => cohortsQuery.data?.find((c) => c.id === s.cohort_id)?.code ?? "", exportValue: (s) => cohortsQuery.data?.find((c) => c.id === s.cohort_id)?.code ?? "" },
    { key: "admission-date", header: "Admission Date", exportHeader: "admission_date", render: (s) => s.admission_date, exportValue: (s) => s.admission_date },
    {
      key: "status",
      header: "Status",
      exportHeader: "status",
      render: (s) => (
        <Badge tone={s.status === "active" || s.status === "graduated" ? "success" : s.status === "suspended" ? "danger" : "info"}>
          {s.status}
        </Badge>
      ),
      exportValue: (s) => s.status,
    },
    { key: "admDate", header: "Admitted", render: (s) => formatDateKe(s.admission_date), exportValue: (s) => s.admission_date },
    {
      key: "actions",
      header: "Lifecycle",
      render: (s) => (
        <div className="flex flex-wrap gap-1">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setProfileStudentId(s.id);
              setProfileTab("overview");
            }}
          >
            View profile
          </Button>
          {can("students.manage") && s.status === "admitted" && (
            <Button size="sm" onClick={() => statusMutation.mutate({ s, to: "active" })}>
              Activate
            </Button>
          )}
          {can("students.manage") && s.status === "active" && (
            <Button size="sm" variant="outline" onClick={() => statusMutation.mutate({ s, to: "deferred" })}>
              Defer
            </Button>
          )}
          {can("students.manage") && s.status === "active" && (
            <Button size="sm" variant="outline" onClick={() => setIdCardStudent(s)}>
              Print ID card
            </Button>
          )}
          {(can("academics.cohorts.manage") || canRegisterAcademicRecords) && ["admitted", "active"].includes(s.status) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setAcademicStudentId(s.id);
                setAllocationCohortId(s.cohort_id ?? "");
                setRegistrationTermId("");
                setRegistrationUnitIds([]);
              }}
            >
              Class / units
            </Button>
          )}
          <Button size="sm" variant="ghost" title="DPA 2019 Export" onClick={() => handleDpaExport(s)}>
            <FileText className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  const progressionColumns: ColumnDef<StudentProgressionCandidateRow>[] = [
    {
      key: "student",
      header: "Student",
      render: (candidate) => `${candidate.admission_number} — ${candidate.first_name} ${candidate.last_name}`,
    },
    {
      key: "stage",
      header: "Stage",
      render: (candidate) => `${candidate.current_stage_number} of ${candidate.max_stage_number}`,
    },
    {
      key: "units",
      header: "Mandatory units completed",
      render: (candidate) => `${candidate.completed_mandatory_units} / ${candidate.required_mandatory_units}`,
    },
    {
      key: "eligibility",
      header: "Progression eligibility",
      render: (candidate) => candidate.can_advance
        ? <Badge tone="success">{candidate.current_stage_number < candidate.max_stage_number ? "Ready to progress" : "Ready to complete"}</Badge>
        : <Badge tone="warning">Mandatory units outstanding</Badge>,
    },
    {
      key: "action",
      header: "Next stage / action",
      render: (candidate) => {
        if (!candidate.can_advance) return "Resolve outstanding unit results first.";
        const draft = progressionDrafts[candidate.student_id] ?? { cohortId: "", reason: "" };
        const nextStage = candidate.current_stage_number < candidate.max_stage_number;
        const student = (studentsQuery.data ?? []).find((row) => row.id === candidate.student_id);
        const targetCohorts = (cohortsQuery.data ?? []).filter((cohort) =>
          student
          && cohort.programme_id === student.programme_id
          && cohort.curriculum_version_id === student.curriculum_version_id
          && cohort.intake_id === student.intake_id
          && cohort.campus_id === student.campus_id
          && cohort.stage_number === candidate.current_stage_number + 1
        );
        return (
          <div className="flex min-w-64 flex-col gap-2">
            {nextStage ? (
              <Select
                aria-label={`Next-stage class for ${candidate.admission_number}`}
                value={draft.cohortId}
                onChange={(event) => setProgressionDrafts((current) => ({
                  ...current,
                  [candidate.student_id]: { ...draft, cohortId: event.target.value },
                }))}
              >
                <option value="">Select stage {candidate.current_stage_number + 1} class</option>
                {targetCohorts.map((cohort) => <option key={cohort.id} value={cohort.id}>{cohort.code} — {cohort.name}</option>)}
              </Select>
            ) : (
              <p className="text-xs text-slate-600">Final stage: marks programme completion and opens clearance.</p>
            )}
            <Input
              aria-label={`Progression reason for ${candidate.admission_number}`}
              placeholder="Reason (5+ characters)"
              minLength={5}
              maxLength={1000}
              value={draft.reason}
              onChange={(event) => setProgressionDrafts((current) => ({
                ...current,
                [candidate.student_id]: { ...draft, reason: event.target.value },
              }))}
            />
            <Button
              size="sm"
              disabled={
                progressionMutation.isPending
                || draft.reason.trim().length < 5
                || (nextStage && !draft.cohortId)
              }
              onClick={() => progressionMutation.mutate({
                candidate,
                cohortId: draft.cohortId,
                reason: draft.reason,
              })}
            >
              {nextStage ? "Advance student" : "Complete programme"}
            </Button>
          </div>
        );
      },
    },
  ];

  const lifecycleRequestColumns: ColumnDef<StudentLifecycleRequestRow>[] = [
    {
      key: "student",
      header: "Student",
      render: (request) => `${request.admission_number} — ${request.first_name} ${request.last_name}`,
    },
    {
      key: "request",
      header: "Request",
      render: (request) => request.request_type.replace(/_/g, " "),
    },
    {
      key: "reason",
      header: "Student reason",
      render: (request) => request.reason,
    },
    {
      key: "status",
      header: "Status",
      render: (request) => <Badge tone={request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}>{request.status}</Badge>,
    },
    {
      key: "decision",
      header: "Decision",
      render: (request) => request.status !== "pending" && request.status !== "hod_reviewed" ? (
        request.decision_notes ?? "No decision note"
      ) : can("students.manage") ? (
        <div className="flex min-w-64 flex-col gap-2">
          <Input
            aria-label={`Decision reason for ${request.admission_number}`}
            placeholder="Decision reason (5+ characters)"
            minLength={5}
            maxLength={1000}
            value={lifecycleDecisionDrafts[request.id] ?? ""}
            onChange={(event) => setLifecycleDecisionDrafts((current) => ({
              ...current,
              [request.id]: event.target.value,
            }))}
          />
          <div className="flex gap-2">
            <Button
              size="sm"
              disabled={lifecycleDecisionMutation.isPending || (lifecycleDecisionDrafts[request.id] ?? "").trim().length < 5}
              onClick={() => lifecycleDecisionMutation.mutate({
                request,
                approve: true,
                reason: lifecycleDecisionDrafts[request.id] ?? "",
              })}
            >
              Approve
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={lifecycleDecisionMutation.isPending || (lifecycleDecisionDrafts[request.id] ?? "").trim().length < 5}
              onClick={() => lifecycleDecisionMutation.mutate({
                request,
                approve: false,
                reason: lifecycleDecisionDrafts[request.id] ?? "",
              })}
            >
              Reject
            </Button>
          </div>
        </div>
      ) : (
        <Badge tone="warning">Awaiting registrar decision</Badge>
      ),
    },
  ];

  return (
    <ModuleGate moduleCode="students" requiredPermission="students.read" moduleTitle="Student Information System">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Student Information Management</h1>
          <p className="text-xs text-slate-500">Consolidated digital learner records, lifecycle statuses, transfers, and DPA 2019 exports.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {studentsQuery.error && <ErrorState error="Failed to load student records." />}
        {statusMutation.error && <ErrorState title="Student Status Update Failed" error={statusMutation.error.message} />}
        {progressionMutation.error && <ErrorState title="Academic Progression Failed" error={progressionMutation.error.message} />}
        {progressionQuery.error && <ErrorState title="Progression Candidates Failed" error={progressionQuery.error.message} />}
        {lifecycleRequestsQuery.error && <ErrorState title="Lifecycle Requests Failed" error={lifecycleRequestsQuery.error.message} />}
        {lifecycleDecisionMutation.error && <ErrorState title="Lifecycle Decision Failed" error={lifecycleDecisionMutation.error.message} />}
        {importError && <ErrorState title="Student CSV Import Failed" error={importError} />}
        {importMutation.error && (
          <ErrorState
            title="Student Import Failed"
            error={importMutation.error instanceof Error ? importMutation.error.message : "Student CSV import failed."}
          />
        )}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Total Learners" value={(studentsQuery.data ?? []).length} icon={<Users className="h-4 w-4" />} />
          <KpiCard title="Active" value={(studentsQuery.data ?? []).filter((s) => s.status === "active").length} icon={<ShieldCheck className="h-4 w-4" />} />
          <KpiCard title="Admitted (Pending Reg)" value={(studentsQuery.data ?? []).filter((s) => s.status === "admitted").length} />
          <KpiCard title="Graduated" value={(studentsQuery.data ?? []).filter((s) => s.status === "graduated").length} />
        </div>

        {can("academics.cohorts.manage") && (
          <Card>
            <CardHeader>
              <CardTitle>Academic progression and completion</CardTitle>
              <CardDescription>
                Only published passing results complete registered units. Progression requires every mandatory curriculum unit through the current stage to be completed; final-stage completion opens the clearance workflow.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {progressionQuery.isLoading ? <LoadingState /> : (
                <DataTable
                  data={progressionQuery.data ?? []}
                  columns={progressionColumns}
                  searchPlaceholder="Search progression candidates..."
                  searchFilter={(candidate, query) =>
                    `${candidate.admission_number} ${candidate.first_name} ${candidate.last_name}`.toLowerCase().includes(query)
                  }
                  exportFilename="academic-progression-candidates.csv"
                />
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Student transfer and lifecycle requests</CardTitle>
            <CardDescription>Review programme changes, campus transfers, deferments, resumptions and withdrawals. Approved changes preserve academic and class history.</CardDescription>
          </CardHeader>
          <CardContent>
            {lifecycleRequestsQuery.isLoading ? <LoadingState /> : (
              <DataTable
                data={lifecycleRequestsQuery.data ?? []}
                columns={lifecycleRequestColumns}
                searchPlaceholder="Search lifecycle requests..."
                searchFilter={(request, query) =>
                  `${request.admission_number} ${request.first_name} ${request.last_name} ${request.request_type} ${request.status}`.toLowerCase().includes(query)
                }
                exportFilename="student-lifecycle-requests.csv"
              />
            )}
          </CardContent>
        </Card>

        {studentsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <>
            {can("students.manage") && (
              <Card>
                <CardHeader>
                  <CardTitle>Bulk Student Import</CardTitle>
                  <CardDescription>
                    Upload a CSV from this computer or load an HTTPS CSV link. Import uses existing programme,
                    curriculum, campus and intake codes. Each batch is limited to 500 records; imported students default
                    to admitted if status is blank.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-[220px] flex-1 space-y-1.5">
                      <Label htmlFor="student-csv-file">Choose CSV from this device</Label>
                      <Input
                        id="student-csv-file"
                        type="file"
                        accept=".csv,text/csv"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.currentTarget.value = "";
                          if (!file) return;
                          if (file.size > 5 * 1024 * 1024) {
                            setImportError("CSV files must be 5 MB or smaller.");
                            setImportRows([]);
                            setImportFileName("");
                            return;
                          }
                          void file.text().then((content) => readCsv(content, file.name)).catch((error: unknown) => {
                            setImportRows([]);
                            setImportFileName("");
                            setImportError(error instanceof Error ? error.message : "Could not read the selected file.");
                          });
                        }}
                      />
                    </div>
                    <div className="min-w-[220px] flex-1 space-y-1.5">
                      <Label htmlFor="student-csv-url">Or paste a public CSV link</Label>
                      <Input
                        id="student-csv-url"
                        type="url"
                        value={importUrl}
                        onChange={(event) => setImportUrl(event.target.value)}
                        placeholder="https://example.com/students.csv"
                      />
                    </div>
                    <Button type="button" variant="outline" onClick={() => void loadCsvFromUrl()} disabled={!importUrl || importMutation.isPending || isLoadingCsv}>
                      {isLoadingCsv ? "Loading..." : "Load Link"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => downloadCsv("student-import-template.csv", [...STUDENT_IMPORT_COLUMNS], [])}
                    >
                      Download Template
                    </Button>
                  </div>
                  {importRows.length > 0 && (
                    <div className="space-y-3 rounded-md border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium">
                          {importFileName}: {importRows.length} valid student rows ready to import
                        </p>
                        <Button
                          size="sm"
                          onClick={() => {
                            setFeedback(null);
                            importMutation.mutate();
                          }}
                          disabled={importMutation.isPending || importRows.length > 500}
                        >
                          {importMutation.isPending ? "Importing..." : `Import ${importRows.length} Students`}
                        </Button>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Required: admission number, names, gender, date of birth, email, phone, programme code, campus code and intake code.
                        Dates must use YYYY-MM-DD. Codes must already exist in this institution.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Student Directory</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  data={students}
                  columns={columns}
                  searchPlaceholder="Search by admission number, name, phone..."
                  searchFilter={(s, q) =>
                    `${s.admission_number} ${s.first_name} ${s.last_name} ${s.email} ${s.phone}`.toLowerCase().includes(q)
                  }
                  exportFilename="students-directory.csv"
                  toolbarExtra={
                    <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-8 w-36 text-xs">
                      <option value="all">All Statuses</option>
                      <option value="admitted">Admitted</option>
                      <option value="active">Active</option>
                      <option value="deferred">Deferred</option>
                      <option value="suspended">Suspended</option>
                      <option value="completed">Completed</option>
                      <option value="graduated">Graduated</option>
                    </Select>
                  }
                />
              </CardContent>
            </Card>
            {profileStudent && (
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle>Student profile</CardTitle>
                      <CardDescription>
                        {profileStudent.admission_number} · {profileStudent.first_name} {profileStudent.middle_name ?? ""} {profileStudent.last_name}
                      </CardDescription>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setProfileStudentId("")}>Close</Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap gap-2" role="tablist" aria-label="Student profile sections">
                    {(["overview", "personal", "history"] as const).map((tab) => (
                      <Button
                        key={tab}
                        type="button"
                        size="sm"
                        variant={profileTab === tab ? "default" : "outline"}
                        role="tab"
                        aria-selected={profileTab === tab}
                        onClick={() => setProfileTab(tab)}
                      >
                        {tab === "overview" ? "Overview" : tab === "personal" ? "Personal & guardian" : "Academic history"}
                      </Button>
                    ))}
                  </div>

                  {profileTab === "overview" && (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <p className="text-sm"><span className="font-medium">Status:</span> {profileStudent.status}</p>
                      <p className="text-sm"><span className="font-medium">Department:</span> {profileStudent.department_id}</p>
                      <p className="text-sm"><span className="font-medium">Programme:</span> {progsQuery.data?.find((row) => row.id === profileStudent.programme_id)?.name ?? profileStudent.programme_id}</p>
                      <p className="text-sm"><span className="font-medium">Curriculum:</span> {curriculaQuery.data?.find((row) => row.id === profileStudent.curriculum_version_id)?.version_code ?? profileStudent.curriculum_version_id}</p>
                      <p className="text-sm"><span className="font-medium">Intake:</span> {intakesQuery.data?.find((row) => row.id === profileStudent.intake_id)?.name ?? profileStudent.intake_id}</p>
                      <p className="text-sm"><span className="font-medium">Campus:</span> {campusesQuery.data?.find((row) => row.id === profileStudent.campus_id)?.name ?? profileStudent.campus_id}</p>
                      <p className="text-sm"><span className="font-medium">Stage:</span> {profileStudent.current_stage_number}</p>
                      <p className="text-sm"><span className="font-medium">Class:</span> {cohortsQuery.data?.find((row) => row.id === profileStudent.cohort_id)?.name ?? "Not assigned"}</p>
                      <p className="text-sm"><span className="font-medium">Admission date:</span> {profileStudent.admission_date}</p>
                    </div>
                  )}

                  {profileTab === "personal" && (
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <p className="text-sm"><span className="font-medium">Date of birth:</span> {profileStudent.date_of_birth}</p>
                      <p className="text-sm"><span className="font-medium">Gender:</span> {profileStudent.gender}</p>
                      <p className="text-sm"><span className="font-medium">National ID:</span> {profileStudent.national_id ?? "Not recorded"}</p>
                      <p className="text-sm"><span className="font-medium">Email:</span> {profileStudent.email}</p>
                      <p className="text-sm"><span className="font-medium">Phone:</span> {profileStudent.phone}</p>
                      <p className="text-sm"><span className="font-medium">County:</span> {profileStudent.county ?? "Not recorded"}</p>
                      <p className="text-sm"><span className="font-medium">Address:</span> {profileStudent.physical_address ?? "Not recorded"}</p>
                      <p className="text-sm"><span className="font-medium">Guardian:</span> {profileStudent.guardian_name ?? "Not recorded"}</p>
                      <p className="text-sm"><span className="font-medium">Guardian relationship:</span> {profileStudent.guardian_relationship ?? "Not recorded"}</p>
                      <p className="text-sm"><span className="font-medium">Guardian phone:</span> {profileStudent.guardian_phone ?? "Not recorded"}</p>
                      <p className="text-sm"><span className="font-medium">Guardian email:</span> {profileStudent.guardian_email ?? "Not recorded"}</p>
                    </div>
                  )}

                  {profileTab === "history" && (
                    <div className="grid gap-5 lg:grid-cols-2">
                      <section className="space-y-2">
                        <h3 className="text-sm font-semibold">Status history</h3>
                        {profileStatusHistoryQuery.error && <ErrorState error={profileStatusHistoryQuery.error.message} />}
                        {profileStatusHistoryQuery.isLoading ? <LoadingState /> : (profileStatusHistoryQuery.data ?? []).length === 0 ? (
                          <p className="text-xs text-slate-500">No status changes recorded.</p>
                        ) : (profileStatusHistoryQuery.data ?? []).map((entry) => (
                          <div key={entry.id} className="rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                            <p className="font-medium">{entry.from_status ?? "Initial"} → {entry.to_status} · {entry.effective_date}</p>
                            <p className="mt-1 text-slate-500">{entry.reason}</p>
                          </div>
                        ))}
                      </section>
                      <section className="space-y-2">
                        <h3 className="text-sm font-semibold">Class and cohort history</h3>
                        {profileClassHistoryQuery.error && <ErrorState error={profileClassHistoryQuery.error.message} />}
                        {profileClassHistoryQuery.isLoading ? <LoadingState /> : (profileClassHistoryQuery.data ?? []).length === 0 ? (
                          <p className="text-xs text-slate-500">No class allocations recorded.</p>
                        ) : (profileClassHistoryQuery.data ?? []).map((entry) => (
                          <div key={entry.id} className="rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                            <p className="font-medium">
                              {cohortsQuery.data?.find((cohort) => cohort.id === entry.cohort_id)?.name ?? "Class"} · {entry.valid_from} – {entry.valid_to ?? "Current"}
                            </p>
                            <p className="mt-1 text-slate-500">{entry.allocation_reason}</p>
                          </div>
                        ))}
                      </section>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
            {academicStudent && (
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle>Class &amp; term registration</CardTitle>
                      <CardDescription>
                        {academicStudent.admission_number} · Stage {academicStudent.current_stage_number}
                        {academicStudent.cohort_id ? ` · Current class ${cohortsQuery.data?.find((cohort) => cohort.id === academicStudent.cohort_id)?.code ?? ""}` : " · No class assigned"}
                      </CardDescription>
                    </div>
                    <Button size="sm" variant="ghost" onClick={() => setAcademicStudentId("")}>Close</Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5">
                  {can("academics.cohorts.manage") && (
                    <section className="space-y-3">
                      <h3 className="text-sm font-semibold">Class allocation</h3>
                      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                        <div className="space-y-1">
                          <Label htmlFor="student-cohort">Matching class</Label>
                          <Select id="student-cohort" value={allocationCohortId} onChange={(event) => setAllocationCohortId(event.target.value)}>
                            <option value="">Select class...</option>
                            {eligibleCohorts.map((cohort) => <option key={cohort.id} value={cohort.id}>{cohort.code} — {cohort.name}</option>)}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="allocation-reason">Reason for assignment / transfer</Label>
                          <Input id="allocation-reason" value={allocationReason} onChange={(event) => setAllocationReason(event.target.value)} minLength={5} maxLength={500} />
                        </div>
                        <Button
                          className="self-end"
                          disabled={!allocationCohortId || allocationReason.trim().length < 5 || allocationMutation.isPending || allocationCohortId === academicStudent.cohort_id}
                          onClick={() => allocationMutation.mutate()}
                        >
                          {allocationMutation.isPending ? "Saving..." : "Allocate class"}
                        </Button>
                      </div>
                      {allocationMutation.error && <ErrorState error={allocationMutation.error.message} />}
                    </section>
                  )}
                  {canRegisterAcademicRecords && (
                    <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                      <h3 className="text-sm font-semibold">Unit registration</h3>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="student-academic-term">Academic term</Label>
                          <Select
                            id="student-academic-term"
                            value={registrationTermId}
                            onChange={(event) => {
                              setRegistrationTermId(event.target.value);
                              setRegistrationUnitIds([]);
                            }}
                          >
                            <option value="">Select term...</option>
                            {(termsQuery.data ?? []).filter((term) => term.registration_open).map((term) => (
                              <option key={term.id} value={term.id}>{term.name} · Seq {term.sequence_number}</option>
                            ))}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="registration-reason">Reason / note (optional)</Label>
                          <Input id="registration-reason" value={registrationReason} onChange={(event) => setRegistrationReason(event.target.value)} maxLength={500} />
                        </div>
                      </div>
                      {!registrationTermId ? (
                        <p className="text-xs text-slate-500">Choose a term currently open for registration to view its curriculum units.</p>
                      ) : registrationOptions.length === 0 ? (
                        <p className="text-xs text-slate-500">No curriculum units are mapped to this student's stage and the selected term.</p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {registrationOptions.map(({ curriculumUnit, unit }) => (
                            <label key={curriculumUnit.id} className="flex items-center gap-2 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                              <input
                                type="checkbox"
                                checked={registrationUnitIds.includes(unit.id)}
                                onChange={(event) => setRegistrationUnitIds((selected) =>
                                  event.target.checked ? [...selected, unit.id] : selected.filter((id) => id !== unit.id)
                                )}
                              />
                              <span>{unit.code} — {unit.name}{curriculumUnit.is_mandatory ? " (mandatory)" : ""}</span>
                            </label>
                          ))}
                        </div>
                      )}
                      <Button
                        disabled={!registrationTermId || registrationUnitIds.length === 0 || registrationMutation.isPending}
                        onClick={() => registrationMutation.mutate()}
                      >
                        {registrationMutation.isPending ? "Registering..." : `Register ${registrationUnitIds.length || ""} unit${registrationUnitIds.length === 1 ? "" : "s"}`}
                      </Button>
                      {registrationMutation.error && <ErrorState error={registrationMutation.error.message} />}
                    </section>
                  )}
                  <section className="space-y-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                    <h3 className="text-sm font-semibold">Unit registration history</h3>
                    {unitRegistrationsQuery.error && <ErrorState error="Could not load student unit-registration history." />}
                    {unitRegistrationsQuery.isLoading ? <LoadingState /> : (unitRegistrationsQuery.data ?? []).length === 0 ? (
                      <p className="text-xs text-slate-500">No unit registrations recorded.</p>
                    ) : (
                      <div className="space-y-1">
                        {(unitRegistrationsQuery.data ?? []).map((registration) => {
                          const unit = (unitsQuery.data ?? []).find((row) => row.id === registration.unit_id);
                          const term = (termsQuery.data ?? []).find((row) => row.id === registration.academic_term_id);
                          return (
                            <div key={registration.id} className="flex items-center justify-between gap-3 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                              <span>{unit?.code ?? "Unit"} · {term?.name ?? "Term"} · Attempt {registration.attempt_number}</span>
                              <Badge tone={registration.status === "completed" ? "success" : registration.status === "dropped" ? "warning" : "info"}>{registration.status}</Badge>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                </CardContent>
              </Card>
            )}
          </>
        )}
        {idCardStudent && (
          <div id="student-id-card-print" className="hidden print:block">
            <article className="student-id-card overflow-hidden rounded-lg border-2 border-blue-900 bg-white text-slate-900">
              <header className="block border-b border-blue-900 bg-white px-2 py-1">
                {session?.activeMembership && (
                  <InstitutionDocumentHeading institution={session.activeMembership.institution} compact />
                )}
                <p className="mt-1 text-center text-[7px] font-semibold uppercase tracking-widest text-blue-900">
                  Student identification
                </p>
              </header>
              <div className="flex h-[calc(100%-64px)] items-center gap-3 p-3">
                <div className="relative flex h-24 w-20 shrink-0 items-center justify-center overflow-hidden rounded border bg-slate-100 text-xl font-bold text-blue-900">
                  <span>{`${idCardStudent.first_name[0] ?? ""}${idCardStudent.last_name[0] ?? ""}`}</span>
                  {idCardStudent.photo_url && (
                    <img className="absolute inset-0 h-full w-full object-cover" src={idCardStudent.photo_url} alt="" />
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-base font-bold">{idCardStudent.first_name} {idCardStudent.middle_name ?? ""} {idCardStudent.last_name}</p>
                  <p className="font-mono text-xs font-semibold">{idCardStudent.admission_number}</p>
                  <p className="truncate text-[10px]">{progsQuery.data?.find((programme) => programme.id === idCardStudent.programme_id)?.name ?? "Programme"}</p>
                  <p className="truncate text-[10px]">{campusesQuery.data?.find((campus) => campus.id === idCardStudent.campus_id)?.name ?? "Campus"}</p>
                </div>
              </div>
            </article>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
