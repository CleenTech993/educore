import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CheckCircle2, ClipboardList, ShieldCheck } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listStudents } from "../../students/services/studentsService";
import {
  computeCompetencyProgress,
  listLearnerCompetencies,
  listOccupationalStandards,
  listUnitsOfCompetency,
  recordCompetencyOutcome,
  submitCompetencyForModeration,
  type CbetOutcome,
  type LearnerCompetencyAssessmentRow,
} from "../services/cbetService";

const OUTCOME_TONE: Record<CbetOutcome, "neutral" | "info" | "warning" | "success"> = {
  not_assessed: "neutral",
  in_progress: "info",
  not_yet_competent: "warning",
  competent: "success",
};

export function CbetPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [assessmentDrafts, setAssessmentDrafts] = useState<Record<string, {
    outcome: CbetOutcome;
    evidence: string;
    remarks: string;
  }>>({});

  const standardsQuery = useQuery({ queryKey: ["cbet-standards", tenantId], queryFn: () => listOccupationalStandards(tenantId), enabled: Boolean(tenantId) });
  const uocQuery = useQuery({ queryKey: ["cbet-uoc", tenantId], queryFn: () => listUnitsOfCompetency(tenantId), enabled: Boolean(tenantId) });
  const assessmentsQuery = useQuery({ queryKey: ["cbet-assessments", tenantId], queryFn: () => listLearnerCompetencies(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });

  const assessMutation = useMutation({
    mutationFn: ({ id, outcome, evidence, remarks }: {
      id: string;
      outcome: CbetOutcome;
      evidence: string;
      remarks: string;
    }) =>
      recordCompetencyOutcome({
        tenantId,
        recordId: id,
        outcome,
        evidenceDescription: evidence,
        trainerRemarks: remarks,
      }),
    onSuccess: (_result, variables) => {
      setFeedback("Competency assessment outcome updated.");
      setAssessmentDrafts((current) => {
        const next = { ...current };
        delete next[variables.id];
        return next;
      });
      void queryClient.invalidateQueries({ queryKey: ["cbet-assessments", tenantId] });
    },
  });

  const submitModerationMutation = useMutation({
    mutationFn: (id: string) => submitCompetencyForModeration(tenantId, id),
    onSuccess: () => {
      setFeedback("Competency assessment submitted for sequential moderation.");
      void queryClient.invalidateQueries({ queryKey: ["cbet-assessments", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] });
    },
  });

  const records = assessmentsQuery.data ?? [];
  const summary = computeCompetencyProgress(records);

  const columns: ColumnDef<LearnerCompetencyAssessmentRow>[] = [
    {
      key: "student",
      header: "Learner",
      render: (r) => {
        const s = studentsQuery.data?.find((st) => st.id === r.student_id);
        return s ? `${s.admission_number} — ${s.first_name} ${s.last_name}` : r.student_id;
      },
    },
    { key: "attempt", header: "Attempt", render: (r) => `#${r.attempt_number}` },
    { key: "evidence", header: "Portfolio Evidence", render: (r) => r.evidence_description ?? "Practical demonstration" },
    {
      key: "outcome",
      header: "CBET Outcome",
      render: (r) => <Badge tone={OUTCOME_TONE[r.outcome]}>{r.outcome.replace(/_/g, " ")}</Badge>,
    },
    {
      key: "moderation",
      header: "Moderation",
      render: (r) => (
        <Badge tone={r.moderation_status === "verified" ? "success" : r.moderation_status === "returned" ? "warning" : "neutral"}>
          {r.workflow_request_status === "pending"
            ? `Awaiting ${r.current_step_name ?? "moderation"}`
            : r.moderation_status}
        </Badge>
      ),
    },
    {
      key: "actions",
      header: "Evidence / Evaluate",
      render: (r) => (
        <div className="flex min-w-56 flex-col gap-1.5">
          {can("cbet.assess") && (
            <Select
              aria-label={`CBET outcome for ${r.id}`}
              className="h-8 text-xs"
              value={assessmentDrafts[r.id]?.outcome ?? r.outcome}
              disabled={assessMutation.isPending || r.workflow_request_status === "pending"}
              onChange={(e) => setAssessmentDrafts((current) => ({
                ...current,
                [r.id]: {
                  outcome: e.target.value as CbetOutcome,
                  evidence: current[r.id]?.evidence ?? r.evidence_description ?? "",
                  remarks: current[r.id]?.remarks ?? r.trainer_remarks ?? "",
                },
              }))}
            >
              <option value="not_assessed">Not Assessed</option>
              <option value="in_progress">In Progress</option>
              <option value="not_yet_competent">Not Yet Competent</option>
              <option value="competent">Competent</option>
            </Select>
          )}
          {can("cbet.assess") && (
            <>
              <Input
                aria-label={`Evidence description for ${r.id}`}
                value={assessmentDrafts[r.id]?.evidence ?? r.evidence_description ?? ""}
                disabled={assessMutation.isPending || r.workflow_request_status === "pending"}
                onChange={(event) => setAssessmentDrafts((current) => ({
                  ...current,
                  [r.id]: {
                    outcome: current[r.id]?.outcome ?? r.outcome,
                    evidence: event.target.value,
                    remarks: current[r.id]?.remarks ?? r.trainer_remarks ?? "",
                  },
                }))}
                placeholder="Evidence / observation"
              />
              <Input
                aria-label={`Trainer remarks for ${r.id}`}
                value={assessmentDrafts[r.id]?.remarks ?? r.trainer_remarks ?? ""}
                disabled={assessMutation.isPending || r.workflow_request_status === "pending"}
                onChange={(event) => setAssessmentDrafts((current) => ({
                  ...current,
                  [r.id]: {
                    outcome: current[r.id]?.outcome ?? r.outcome,
                    evidence: current[r.id]?.evidence ?? r.evidence_description ?? "",
                    remarks: event.target.value,
                  },
                }))}
                placeholder="Trainer remarks"
              />
              <Button
                size="sm"
                disabled={
                  assessMutation.isPending
                  || r.workflow_request_status === "pending"
                  || (["competent", "not_yet_competent"].includes(assessmentDrafts[r.id]?.outcome ?? r.outcome)
                    && (assessmentDrafts[r.id]?.evidence ?? r.evidence_description ?? "").trim().length < 3)
                  || (assessmentDrafts[r.id]?.remarks ?? r.trainer_remarks ?? "").trim().length < 3
                }
                onClick={() => assessMutation.mutate({
                  id: r.id,
                  outcome: assessmentDrafts[r.id]?.outcome ?? r.outcome,
                  evidence: assessmentDrafts[r.id]?.evidence ?? r.evidence_description ?? "",
                  remarks: assessmentDrafts[r.id]?.remarks ?? r.trainer_remarks ?? "",
                })}
              >
                Save evidence & outcome
              </Button>
            </>
          )}
          {can("cbet.assess") &&
            r.outcome === "competent" &&
            ["pending", "returned"].includes(r.moderation_status) &&
            r.workflow_request_status !== "pending" && (
            <Button
              size="sm"
              disabled={submitModerationMutation.isPending}
              onClick={() => submitModerationMutation.mutate(r.id)}
            >
              {r.moderation_status === "returned" ? "Resubmit for moderation" : "Submit for moderation"}
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <ModuleGate moduleCode="cbet" moduleTitle="TVET & CBET Competency Engine">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">TVET & CBET Management (CDACC / KNEC)</h1>
          <p className="text-xs text-slate-500">
            Occupational standards, units of competency, performance criteria, practical portfolios, moderation & reassessment tracking.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {(assessMutation.error || submitModerationMutation.error || assessmentsQuery.error) && (
          <p role="alert" className="text-sm text-red-600">
            {(assessMutation.error ?? submitModerationMutation.error ?? assessmentsQuery.error)?.message}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Occupational Standards" value={(standardsQuery.data ?? []).length} icon={<ClipboardList className="h-4 w-4" />} />
          <KpiCard title="Units of Competency" value={(uocQuery.data ?? []).length} icon={<Award className="h-4 w-4" />} />
          <KpiCard title="Competent Outcomes" value={summary.competent} subtitle={`${summary.completionPct}% achievement`} icon={<CheckCircle2 className="h-4 w-4" />} />
          <KpiCard title="Not Yet Competent" value={summary.notYetCompetent} subtitle="Eligible for reassessment" icon={<ShieldCheck className="h-4 w-4" />} />
        </div>

        {assessmentsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Learner Competency Portfolios & Assessments</CardTitle>
              <CardDescription>
                Competency achievement is maintained separately from numerical academic grading.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable data={records} columns={columns} emptyMessage="No competency assessments recorded yet." />
            </CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
