import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BarChart3, Printer, RefreshCw, Sparkles } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { InstitutionDocumentHeading } from "../../../shared/components/InstitutionDocumentHeading";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard, PageHeader, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState } from "../../../shared/components/PageStates";
import { downloadCsv, formatKes } from "../../../shared/utilities/cn";
import { fetchInstitutionDashboardMetrics } from "../../institutions/services/institutionService";

type ReportScope = "all" | "academics" | "finance" | "cbet";

export function ReportsPage() {
  const { session } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const [scope, setScope] = useState<ReportScope>("all");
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

  const summaryRows = useMemo(() => {
    if (!m || !membership) return [] as Array<[string, string | number]>;
    const allRows: Array<{ scope: Exclude<ReportScope, "all">; label: string; value: string | number }> = [
      { scope: "academics", label: "Institution", value: membership.institution.name },
      { scope: "academics", label: "Total Students", value: m.totalStudents },
      { scope: "academics", label: "Total Staff", value: m.totalStaff },
      { scope: "academics", label: "Active Programmes", value: m.totalProgrammes },
      { scope: "academics", label: "Pending Applications", value: m.pendingApplications },
      { scope: "finance", label: "Total Billed (KES)", value: m.totalBilledKes },
      { scope: "finance", label: "Total Collected (KES)", value: m.totalCollectedKes },
      { scope: "cbet", label: "CBET Competency Rate (%)", value: m.competentRatePct },
    ];
    return allRows
      .filter((r) => scope === "all" || r.scope === scope)
      .map((r): [string, string | number] => [r.label, r.value]);
  }, [m, membership, scope]);

  const handleExportSummary = () => {
    if (!m || !membership) return;
    downloadCsv(`${membership.institution.code}-executive-report-${scope}.csv`, ["Metric", "Value"], summaryRows);
  };

  const restrictedSections = m?.restrictedSections ?? [];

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
        <PageHeader
          title="Institutional Reports & Analytics"
          description="Enrolment, CBET competency achievement, financial reconciliation, CSV & print-ready reports."
          actions={
            <div className="flex flex-wrap items-center gap-2 no-print">
              <Select
                aria-label="Report scope"
                value={scope}
                onChange={(e) => setScope(e.target.value as ReportScope)}
                className="w-44"
              >
                <option value="all">All Metrics</option>
                <option value="academics">Enrolment & Academics</option>
                <option value="finance">Financial Summary</option>
                <option value="cbet">CBET Competency</option>
              </Select>
              <Button variant="outline" onClick={() => void metricsQuery.refetch()} disabled={metricsQuery.isFetching}>
                <RefreshCw className="h-4 w-4" /> Refresh
              </Button>
              <Button variant="outline" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Print Report
              </Button>
              <Button onClick={handleExportSummary} disabled={!m}>
                <BarChart3 className="h-4 w-4" /> Export CSV
              </Button>
            </div>
          }
        />

        {metricsQuery.isLoading ? (
          <LoadingState message="Loading institutional report metrics..." />
        ) : metricsQuery.error ? (
          <ErrorState
            error={metricsQuery.error instanceof Error ? metricsQuery.error.message : "Failed to load report metrics."}
            onRetry={() => void metricsQuery.refetch()}
          />
        ) : !m ? (
          <ErrorState title="No Report Data" error="Report metrics could not be loaded for the active institution." />
        ) : (
          <>
            {restrictedSections.length > 0 && (
              <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                Restricted by role permissions: {restrictedSections.join(", ")}.
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {(scope === "all" || scope === "academics") && (
                <>
                  <KpiCard title="Enrolled Learners" value={m.totalStudents} />
                  <KpiCard title="Staff & Trainers" value={m.totalStaff} />
                  <KpiCard title="Pending Applications" value={m.pendingApplications} />
                </>
              )}
              {(scope === "all" || scope === "finance") && (
                <>
                  <KpiCard title="Fees Billed" value={formatKes(m.totalBilledKes)} />
                  <KpiCard title="Fees Collected" value={formatKes(m.totalCollectedKes)} />
                </>
              )}
              {(scope === "all" || scope === "cbet") && (
                <KpiCard title="CBET Pass Rate" value={`${m.competentRatePct}%`} />
              )}
            </div>

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-3">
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
                    {aiMutation.isPending ? "Scanning..." : "Run At-Risk Scan"}
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {aiMutation.error && (
                  <ErrorState
                    title="At-Risk Scan Failed"
                    error={aiMutation.error instanceof Error ? aiMutation.error.message : "Unable to invoke analytics service."}
                    onRetry={() => aiMutation.mutate()}
                  />
                )}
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
