import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardCheck, FileDown } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { generateTranscriptPdf, openPdfDocumentInNewTab } from "../../../core/integrations/documentPdfService";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listUnits } from "../../academics/services/academicsService";
import { listStudents } from "../../students/services/studentsService";
import { listExamResults, listExamSessions, submitExamResultForApproval, type ExamResultRow } from "../services/examinationsService";

export function ExaminationsPage() {
  const { session, can } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const sessionsQuery = useQuery({ queryKey: ["exam-sessions", tenantId], queryFn: () => listExamSessions(tenantId), enabled: Boolean(tenantId) });
  const resultsQuery = useQuery({ queryKey: ["exam-results", tenantId], queryFn: () => listExamResults(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });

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
        {resultsQuery.error instanceof Error && <ErrorState error={resultsQuery.error.message} />}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Exam Sessions" value={(sessionsQuery.data ?? []).length} icon={<ClipboardCheck className="h-4 w-4" />} />
          <KpiCard title="Result Entries" value={results.length} />
          <KpiCard title="Awaiting Approval" value={results.filter((r) => ["submitted", "moderated", "approved"].includes(r.status)).length} />
          <KpiCard title="Published" value={results.filter((r) => r.status === "published").length} />
        </div>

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
