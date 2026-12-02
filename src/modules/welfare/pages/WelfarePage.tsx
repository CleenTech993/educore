import { useQuery } from "@tanstack/react-query";
import { HeartHandshake, Lock } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState } from "../../../shared/components/PageStates";
import { formatDateKe } from "../../../shared/utilities/cn";
import { listConfidentialWelfareCases, type WelfareCaseRow } from "../services/welfareService";

export function WelfarePage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";

  const casesQuery = useQuery({
    queryKey: ["welfare-cases", tenantId],
    queryFn: () => listConfidentialWelfareCases(tenantId),
    enabled: Boolean(tenantId),
  });

  const cases = casesQuery.data ?? [];
  const cols: ColumnDef<WelfareCaseRow>[] = [
    { key: "no", header: "Case No.", render: (c) => <span className="font-mono text-xs font-semibold">{c.case_number}</span> },
    { key: "cat", header: "Category", render: (c) => <Badge tone="info">{c.case_category.replace(/_/g, " ")}</Badge> },
    { key: "sev", header: "Severity", render: (c) => <Badge tone={c.severity === "critical" || c.severity === "high" ? "danger" : "neutral"}>{c.severity}</Badge> },
    { key: "summary", header: "Summary", render: (c) => c.summary },
    { key: "status", header: "Status", render: (c) => <Badge tone={c.status === "resolved" || c.status === "closed" ? "success" : "warning"}>{c.status}</Badge> },
    { key: "date", header: "Logged", render: (c) => formatDateKe(c.created_at) },
  ];

  return (
    <ModuleGate moduleCode="welfare" requiredPermission="welfare.confidential.manage" moduleTitle="Student Welfare & Discipline">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Student Welfare, Counselling & Discipline</h1>
            <p className="text-xs text-slate-500">Confidential case handling restricted strictly to authorized Welfare Officers and Principal.</p>
          </div>
          <Badge tone="warning"><Lock className="mr-1 h-3 w-3" /> Confidential Domain</Badge>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Total Confidential Cases" value={cases.length} icon={<HeartHandshake className="h-4 w-4" />} />
          <KpiCard title="Active / Hearings" value={cases.filter((c) => c.status === "open" || c.status === "hearing_scheduled").length} />
          <KpiCard title="Resolved" value={cases.filter((c) => c.status === "resolved" || c.status === "closed").length} />
        </div>

        {casesQuery.isLoading ? <LoadingState /> : (
          <Card>
            <CardHeader>
              <CardTitle>Confidential Case Register</CardTitle>
              <CardDescription>Protected under Kenyan Data Protection Act 2019; hidden from general staff and guardian portals.</CardDescription>
            </CardHeader>
            <CardContent><DataTable data={cases} columns={cols} /></CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
