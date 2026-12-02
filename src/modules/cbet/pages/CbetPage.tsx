import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CheckCircle2, ClipboardList, ShieldCheck } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listStudents } from "../../students/services/studentsService";
import {
  computeCompetencyProgress,
  listLearnerCompetencies,
  listOccupationalStandards,
  listUnitsOfCompetency,
  moderateCompetencyOutcome,
  recordCompetencyOutcome,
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

  const standardsQuery = useQuery({ queryKey: ["cbet-standards", tenantId], queryFn: () => listOccupationalStandards(tenantId), enabled: Boolean(tenantId) });
  const uocQuery = useQuery({ queryKey: ["cbet-uoc", tenantId], queryFn: () => listUnitsOfCompetency(tenantId), enabled: Boolean(tenantId) });
  const assessmentsQuery = useQuery({ queryKey: ["cbet-assessments", tenantId], queryFn: () => listLearnerCompetencies(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });

  const assessMutation = useMutation({
    mutationFn: ({ id, outcome }: { id: string; outcome: CbetOutcome }) =>
      recordCompetencyOutcome({
        tenantId,
        recordId: id,
        outcome,
        trainerRemarks: `Assessed as ${outcome.replace(/_/g, " ")}`,
        assessorUserId: session!.userId,
      }),
    onSuccess: () => {
      setFeedback("Competency assessment outcome updated.");
      void queryClient.invalidateQueries({ queryKey: ["cbet-assessments", tenantId] });
    },
  });

  const moderateMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "verified" | "returned" }) =>
      moderateCompetencyOutcome({
        tenantId,
        recordId: id,
        status,
        moderatorUserId: session!.userId,
      }),
    onSuccess: () => {
      setFeedback("Competency moderation decision saved.");
      void queryClient.invalidateQueries({ queryKey: ["cbet-assessments", tenantId] });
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
      render: (r) => <Badge tone={r.moderation_status === "verified" ? "success" : "neutral"}>{r.moderation_status}</Badge>,
    },
    {
      key: "actions",
      header: "Evaluate / Moderate",
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {can("cbet.assess") && (
            <Select
              className="h-7 w-40 text-xs"
              value={r.outcome}
              onChange={(e) => assessMutation.mutate({ id: r.id, outcome: e.target.value as CbetOutcome })}
            >
              <option value="not_assessed">Not Assessed</option>
              <option value="in_progress">In Progress</option>
              <option value="not_yet_competent">Not Yet Competent</option>
              <option value="competent">Competent</option>
            </Select>
          )}
          {can("cbet.moderate") && r.moderation_status === "pending" && (
            <Button size="sm" onClick={() => moderateMutation.mutate({ id: r.id, status: "verified" })}>
              Verify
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
