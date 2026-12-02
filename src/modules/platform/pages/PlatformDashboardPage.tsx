import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Building2, CheckCircle2, CreditCard, LifeBuoy, ShieldAlert } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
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
} from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, PermissionDeniedState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe, formatKes } from "../../../shared/utilities/cn";
import {
  fetchPlatformOverview,
  grantAuditedSupportAccess,
  provisionInstitutionFromApplication,
  updateInstitutionLifecycleStatus,
  type InstitutionApplicationRow,
  type PlatformInstitutionRow,
} from "../services/platformService";

export function PlatformDashboardPage() {
  const { session, reloadSession } = useAuth();
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [supportTenantId, setSupportTenantId] = useState("");
  const [supportTicketRef, setSupportTicketRef] = useState("");
  const [supportReason, setSupportReason] = useState("");

  const { data, isLoading, error } = useQuery({
    queryKey: ["platform-overview"],
    queryFn: fetchPlatformOverview,
    enabled: Boolean(session?.isPlatformSuperAdmin),
  });

  const provisionMutation = useMutation({
    mutationFn: provisionInstitutionFromApplication,
    onSuccess: () => {
      setFeedback("Institution provisioned with default roles, campus, and subscription entitlements.");
      void queryClient.invalidateQueries({ queryKey: ["platform-overview"] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "active" | "suspended" }) =>
      updateInstitutionLifecycleStatus(id, status),
    onSuccess: () => {
      setFeedback("Institution lifecycle status updated.");
      void queryClient.invalidateQueries({ queryKey: ["platform-overview"] });
    },
  });

  const grantSupportMutation = useMutation({
    mutationFn: () =>
      grantAuditedSupportAccess({
        platformAdminUserId: session!.userId,
        tenantId: supportTenantId,
        ticketRef: supportTicketRef,
        reason: supportReason,
        hoursValid: 4,
      }),
    onSuccess: () => {
      setFeedback("Time-boxed 4-hour audited support grant issued.");
      setSupportTicketRef("");
      setSupportReason("");
    },
  });

  if (!session?.isPlatformSuperAdmin) {
    return (
      <div className="space-y-4">
        <PermissionDeniedState
          moduleName="Platform Super Admin Console"
          requiredPermission="platform_admins.is_active"
        />
        <Card>
          <CardContent className="space-y-3 p-4 text-xs text-slate-600 dark:text-slate-300">
            <p>
              Signed in as: <span className="font-mono font-semibold">{session?.email ?? "Unknown"}</span> (User ID:{" "}
              <span className="font-mono">{session?.userId ?? "-"}</span>)
            </p>
            <p>
              If you are <code className="font-mono">ochiengclinton993@gmail.com</code>, ensure Supabase migrations{" "}
              <code className="font-mono">0001</code>–<code className="font-mono">0014</code> have been applied to your
              connected PostgreSQL database, then click Re-verify Super Admin Access below.
            </p>
            <Button size="sm" onClick={() => void reloadSession()}>
              Re-verify Super Admin Access
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isLoading) return <LoadingState message="Loading SaaS platform telemetry..." />;
  if (error) return <ErrorState error={error instanceof Error ? error.message : "Failed to load platform data"} />;
  if (!data) return null;

  const instColumns: ColumnDef<PlatformInstitutionRow>[] = [
    { key: "code", header: "Code", render: (r) => <span className="font-mono font-semibold">{r.code}</span>, exportValue: (r) => r.code },
    { key: "name", header: "Institution", render: (r) => r.name, exportValue: (r) => r.name },
    { key: "county", header: "County", render: (r) => r.county, exportValue: (r) => r.county },
    { key: "model", header: "Model", render: (r) => <Badge tone="info">{r.education_model.toUpperCase()}</Badge>, exportValue: (r) => r.education_model },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <Badge tone={r.status === "active" ? "success" : r.status === "suspended" ? "danger" : "warning"}>
          {r.status}
        </Badge>
      ),
      exportValue: (r) => r.status,
    },
    {
      key: "actions",
      header: "Lifecycle",
      render: (r) =>
        r.status === "active" ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => statusMutation.mutate({ id: r.id, status: "suspended" })}
          >
            Suspend
          </Button>
        ) : (
          <Button
            size="sm"
            onClick={() => statusMutation.mutate({ id: r.id, status: "active" })}
          >
            Activate
          </Button>
        ),
    },
  ];

  const appColumns: ColumnDef<InstitutionApplicationRow>[] = [
    { key: "name", header: "Applicant Institution", render: (a) => a.institution_name },
    { key: "code", header: "Proposed Code", render: (a) => <span className="font-mono">{a.proposed_code}</span> },
    { key: "plan", header: "Plan", render: (a) => <Badge tone="info">{a.requested_plan_code}</Badge> },
    { key: "status", header: "Status", render: (a) => <Badge tone={a.status === "approved" ? "success" : "warning"}>{a.status}</Badge> },
    { key: "date", header: "Submitted", render: (a) => formatDateKe(a.created_at) },
    {
      key: "action",
      header: "Provision",
      render: (a) =>
        a.status !== "approved" ? (
          <Button size="sm" onClick={() => provisionMutation.mutate(a)} disabled={provisionMutation.isPending}>
            Approve & Provision
          </Button>
        ) : (
          <span className="text-xs text-emerald-700">Provisioned</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Platform Super Admin Console</h1>
        <p className="text-xs text-slate-500">
          Multi-tenant provisioning, subscriptions, self-hosted licensing, and audited support governance.
        </p>
      </div>

      {feedback && <SuccessBanner message={feedback} />}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard title="Total Institutions" value={data.stats.totalInstitutions} subtitle={`${data.stats.activeInstitutions} active`} icon={<Building2 className="h-4 w-4" />} />
        <KpiCard title="Pending Onboarding" value={data.stats.pendingApplications} subtitle={`${data.stats.suspendedInstitutions} suspended`} icon={<ShieldAlert className="h-4 w-4" />} />
        <KpiCard title="Platform Revenue" value={formatKes(data.stats.totalRevenueKes)} subtitle={`${data.stats.activeSubscriptions} active plans`} icon={<CreditCard className="h-4 w-4" />} />
        <KpiCard title="Support Tickets" value={data.stats.openTickets} subtitle="System health: Operational" icon={<Activity className="h-4 w-4" />} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registered Institutions (Tenants)</CardTitle>
          <CardDescription>Each tenant runs isolated PostgreSQL RLS boundaries and independent branding.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            data={data.institutions}
            columns={instColumns}
            searchPlaceholder="Search institutions by name, code, county..."
            searchFilter={(r, q) =>
              r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q) || r.county.toLowerCase().includes(q)
            }
            exportFilename="platform-institutions.csv"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Institution Onboarding Applications</CardTitle>
          <CardDescription>Verify and provision new TVET, Secondary, Primary or University tenants.</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable data={data.applications} columns={appColumns} emptyMessage="No pending institution applications." />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-blue-700" />
              Subscription Packages
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.plans.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded border border-slate-200 p-3 text-xs dark:border-slate-800">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">{p.name}</p>
                  <p className="text-slate-500">
                    Up to {p.max_students} students, {p.max_staff} staff, {p.max_campuses} campus(es)
                  </p>
                </div>
                <div className="text-right font-mono font-semibold text-blue-800 dark:text-blue-300">
                  {formatKes(p.price_annual_kes)}/yr
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <LifeBuoy className="h-4 w-4 text-amber-600" />
              Exceptional Audited Support Access Grant
            </CardTitle>
            <CardDescription>
              Platform Admins cannot view private student or finance records without an explicit time-boxed ticket grant.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label>Target Institution ID</Label>
              <Input value={supportTenantId} onChange={(e) => setSupportTenantId(e.target.value)} placeholder="Institution UUID" />
            </div>
            <div className="space-y-1">
              <Label>Support Ticket Reference</Label>
              <Input value={supportTicketRef} onChange={(e) => setSupportTicketRef(e.target.value)} placeholder="e.g., SUP-2026-0142" />
            </div>
            <div className="space-y-1">
              <Label>Justification (Logged to Audit Trail)</Label>
              <Input value={supportReason} onChange={(e) => setSupportReason(e.target.value)} placeholder="Reason for temporary diagnostic access" />
            </div>
            <Button
              onClick={() => grantSupportMutation.mutate()}
              disabled={!supportTenantId || !supportTicketRef || !supportReason || grantSupportMutation.isPending}
            >
              Issue 4-Hour Audited Support Grant
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
