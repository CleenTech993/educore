import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BarChart3, Printer, Sparkles } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { InstitutionDocumentHeading } from "../../../shared/components/InstitutionDocumentHeading";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { LoadingState } from "../../../shared/components/PageStates";
import { downloadCsv, formatKes } from "../../../shared/utilities/cn";
import { fetchInstitutionDashboardMetrics } from "../../institutions/services/institutionService";

export function ReportsPage() {
  const { session } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const [aiFindings, setAiFindings] = useState<Array<{ student_id: string; attendance_rate: number }> | null>(null);

  const metricsQuery = useQuery({
    queryKey: ["reports-overview", tenantId],
    queryFn: () => fetchInstitutionDashboardMetrics(tenantId),
    enabled: Boolean(tenantId),
  });

  const aiMutation = useMutation({
    mutationFn: async () => {
      const client = getSupabaseClient();
      const { data, error } = await client.functions.invoke("ai-insights", {
        body: { tenant_id: tenantId, analysis_type: "at_risk_students" },
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (res) => setAiFindings(res.findings ?? []),
  });

  const m = metricsQuery.data;

  const handleExportSummary = () => {
    if (!m || !membership) return;
    downloadCsv(
      `${membership.institution.code}-executive-report.csv`,
      ["Metric", "Value"],
      [
        ["Institution", membership.institution.name],
        ["Total Students", m.totalStudents],
        ["Total Staff", m.totalStaff],
        ["Active Programmes", m.totalProgrammes],
        ["Pending Applications", m.pendingApplications],
        ["Total Billed (KES)", m.totalBilledKes],
        ["Total Collected (KES)", m.totalCollectedKes],
        ["CBET Competency Rate (%)", m.competentRatePct],
      ]
    );
  };

  return (
    <ModuleGate moduleCode="reports" requiredPermission="reports.read" moduleTitle="Reports & Analytics">
      <div id="institution-report-print" className="space-y-6">
        {membership && (
          <div className="hidden print:block">
            <InstitutionDocumentHeading institution={membership.institution} />
            <p className="mt-4 text-sm font-semibold uppercase tracking-wide text-slate-700">
              Institutional reports and analytics
            </p>
            <p className="text-xs text-slate-500">Generated {new Date().toLocaleDateString("en-KE")}</p>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">Institutional Reports & Analytics</h1>
            <p className="text-xs text-slate-500">Enrolment, CBET competency achievement, financial reconciliation, CSV & print-ready reports.</p>
          </div>
          <div className="flex gap-2 no-print">
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print Report
            </Button>
            <Button onClick={handleExportSummary} disabled={!m}>
              <BarChart3 className="h-4 w-4" /> Export CSV
            </Button>
          </div>
        </div>

        {metricsQuery.isLoading || !m ? (
          <LoadingState />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-4">
              <KpiCard title="Enrolled Learners" value={m.totalStudents} />
              <KpiCard title="Fees Billed" value={formatKes(m.totalBilledKes)} />
              <KpiCard title="Fees Collected" value={formatKes(m.totalCollectedKes)} />
              <KpiCard title="CBET Pass Rate" value={`${m.competentRatePct}%`} />
            </div>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-blue-700" />
                      Advisory AI Analytics (Human-in-the-Loop)
                    </CardTitle>
                    <CardDescription>
                      Identifies low-attendance / at-risk learners. AI never executes automated academic or financial actions.
                    </CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => aiMutation.mutate()} disabled={aiMutation.isPending}>
                    Run At-Risk Scan
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                {aiFindings === null ? (
                  <p className="text-xs text-slate-500">Click &quot;Run At-Risk Scan&quot; to evaluate attendance thresholds (&lt;75%) for staff review.</p>
                ) : aiFindings.length === 0 ? (
                  <Badge tone="success">No learners currently flagged below 75% attendance threshold.</Badge>
                ) : (
                  <div className="space-y-2">
                    {aiFindings.map((f) => (
                      <div key={f.student_id} className="flex items-center justify-between rounded border border-amber-200 bg-amber-50 p-2 text-xs">
                        <span>Student ID: <span className="font-mono">{f.student_id}</span></span>
                        <Badge tone="warning">Attendance: {f.attendance_rate}% — Requires Advisor Review</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
