import { useQuery } from "@tanstack/react-query";
import { Activity, Building2, ClipboardList, ShieldCheck, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../../core/auth/AuthContext";
import { Badge, buttonVariants, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { ErrorState, LoadingState, PermissionDeniedState } from "../../../shared/components/PageStates";
import { fetchInstitutionAdminOverview } from "../services/staffManagementService";

function healthLabel(value: string): string {
  const labels: Record<string, string> = {
    connected: "Connected",
    authenticated: "Authenticated",
    unavailable: "Unavailable",
    not_exposed: "Not exposed by hosting provider",
    not_monitored: "Monitoring not configured",
    healthy: "Healthy",
    unhealthy: "Unhealthy",
  };
  return labels[value] ?? "Status unavailable";
}

export function InstitutionAdminDashboardPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeMembership?.tenantId ?? "";
  const allowed = can("rbac.members.read");
  const overview = useQuery({
    queryKey: ["institution-admin-overview", tenantId],
    queryFn: () => fetchInstitutionAdminOverview(tenantId),
    enabled: Boolean(tenantId && allowed),
  });

  if (!allowed) {
    return <PermissionDeniedState moduleName="Institution administration dashboard" requiredPermission="rbac.members.read" />;
  }
  if (overview.isLoading) return <LoadingState message="Loading institution administration overview..." />;
  if (overview.error instanceof Error) return <ErrorState error={overview.error.message} />;
  if (!overview.data) return <ErrorState error="The institution administration overview is unavailable." />;

  const data = overview.data;
  const healthEntries = [
    ["Database", data.service_health.database],
    ["Authentication", data.service_health.authentication],
    ["File storage", data.service_health.file_storage],
    ["Notifications", data.service_health.notifications],
    ["Integrations", data.service_health.integrations],
    ["Background jobs", data.service_health.background_jobs],
  ];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold">{data.institution.name} administration</h1>
            <Badge tone="info">Institution Administrator</Badge>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Code: {data.institution.code}
            {data.academic_year ? ` · Academic year: ${data.academic_year.name}` : " · Current academic year not configured"}
            {data.academic_term ? ` · Term: ${data.academic_term.name}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className={buttonVariants()} to="/app/staff"><Users className="h-4 w-4" /> Manage staff</Link>
          <Link className={buttonVariants({ variant: "outline" })} to="/app/audit">
            <ClipboardList className="h-4 w-4" /> Audit log
          </Link>
        </div>
      </header>

      <section aria-label="Institution overview metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <KpiCard title="Registered accounts" value={data.counts.registered_users} icon={<Users className="h-4 w-4" />} />
        <KpiCard title="Active staff accounts" value={data.counts.active_staff_accounts} icon={<ShieldCheck className="h-4 w-4" />} />
        <KpiCard title="Active student accounts" value={data.counts.active_student_accounts} icon={<Users className="h-4 w-4" />} />
        <KpiCard title="Suspended accounts" value={data.counts.suspended_accounts} icon={<Activity className="h-4 w-4" />} />
        <KpiCard title="Pending invitations" value={data.counts.pending_staff_invitations} icon={<Building2 className="h-4 w-4" />} />
      </section>

      <section aria-label="Institution structure metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard title="Departments" value={data.counts.departments} />
        <KpiCard title="Active programmes" value={data.counts.active_programmes} />
        <KpiCard title="Active campuses" value={data.counts.active_campuses} />
        <KpiCard
          title="Users awaiting role assignment"
          value={data.counts.users_awaiting_role_assignment === null ? "Not tracked" : data.counts.users_awaiting_role_assignment}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>System health</CardTitle>
            <CardDescription>
              Reports only measured connection states. Unexposed provider metrics remain explicitly unavailable.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {healthEntries.map(([name, value]) => (
              <div key={name} className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 text-sm last:border-0 dark:border-slate-800">
                <span>{name}</span>
                <span className={value === "unhealthy" || value === "unavailable" ? "text-red-700" : "text-slate-500"}>
                  {healthLabel(value)}
                </span>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>Last successful backup</span>
              <span className="text-slate-500">
                {data.service_health.last_successful_backup
                  ? new Date(data.service_health.last_successful_backup).toLocaleString()
                  : "Not exposed by hosting provider"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>Storage usage</span>
              <span className="text-slate-500">
                {data.service_health.storage_usage === null ? "Not exposed by hosting provider" : `${data.service_health.storage_usage} bytes`}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span>Login history, failed attempts, and sessions</span>
              <span className="text-slate-500">Not exposed by the current auth integration</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Enabled modules</CardTitle>
            <CardDescription>Plan entitlements are reported as configured by the platform; institution administrators cannot override them.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {data.enabled_modules.length
              ? data.enabled_modules.map((module) => <Badge key={module}>{module}</Badge>)
              : <span className="text-sm text-slate-500">No enabled modules are reported.</span>}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent administrative activity</CardTitle>
          <CardDescription>Recent entries from the immutable, institution-scoped audit log.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.recent_administrative_activity.length === 0 ? (
            <p className="text-sm text-slate-500">No administrative audit events have been recorded.</p>
          ) : data.recent_administrative_activity.map((activity, index) => (
            <div key={`${activity.created_at}-${index}`} className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-2 last:border-0 dark:border-slate-800">
              <div>
                <p className="text-sm font-medium">{activity.action}</p>
                <p className="text-xs text-slate-500">
                  {activity.actor_name ?? "System / unavailable"} · {activity.module_code} · {activity.entity_type}
                  {activity.is_sensitive_access ? " · Sensitive" : ""}
                </p>
              </div>
              <time className="text-xs text-slate-500">{new Date(activity.created_at).toLocaleString()}</time>
            </div>
          ))}
          <Link className="inline-block text-sm font-medium text-blue-700 hover:underline" to="/app/audit">
            Review complete audit log
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
