import { useQuery } from "@tanstack/react-query";
import { Award, BookOpen, Building2, UserCheck, Users, Wallet } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "../../../core/auth/AuthContext";
import { EDUCATION_MODEL_PROFILES } from "../../../education-models/common/educationModelRegistry";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { ErrorState, LoadingState } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import { fetchInstitutionDashboardMetrics } from "../services/institutionService";

export function InstitutionDashboardPage() {
  const { session } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["institution-dashboard", tenantId],
    queryFn: () => fetchInstitutionDashboardMetrics(tenantId),
    enabled: Boolean(tenantId),
  });

  if (!membership) {
    return <ErrorState title="No Active Institution" error="Select or join an institution to view its dashboard." />;
  }

  if (isLoading) return <LoadingState message={`Loading ${membership.institution.name} overview...`} />;
  if (error) return <ErrorState error={error instanceof Error ? error.message : "Failed to load dashboard"} onRetry={() => void refetch()} />;
  if (!data) return null;

  const modelProfile = EDUCATION_MODEL_PROFILES[membership.institution.educationModel];
  const outstanding = Math.max(0, data.totalBilledKes - data.totalCollectedKes);
  const restrictedSections = data.restrictedSections ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900 dark:text-white">
              {membership.institution.name}
            </h1>
            <Badge tone="info">{membership.roleName}</Badge>
          </div>
          <p className="text-xs text-slate-500">
            {modelProfile.displayName} • Code: {membership.institution.code} • County: {membership.institution.county}
          </p>
        </div>
        <Badge tone={membership.subscriptionStatus === "active" ? "success" : "warning"}>
          Subscription: {membership.subscriptionStatus.toUpperCase()}
        </Badge>
      </div>

      {restrictedSections.length > 0 && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          Some overview sections are restricted by your role permissions and appear as unavailable: {restrictedSections.join(", ")}.
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <KpiCard title="Students" value={data.totalStudents} icon={<Users className="h-4 w-4" />} />
        <KpiCard title="Pending Admissions" value={data.pendingApplications} icon={<UserCheck className="h-4 w-4" />} />
        <KpiCard title="Active Programmes" value={data.totalProgrammes} subtitle={`${data.totalDepartments} departments`} icon={<BookOpen className="h-4 w-4" />} />
        <KpiCard title="Staff & Trainers" value={data.totalStaff} icon={<Building2 className="h-4 w-4" />} />
        <KpiCard title="Fees Collected" value={formatKes(data.totalCollectedKes)} subtitle={`Out: ${formatKes(outstanding)}`} icon={<Wallet className="h-4 w-4" />} />
        <KpiCard title="CBET Competency" value={`${data.competentRatePct}%`} subtitle="Assessed Competent" icon={<Award className="h-4 w-4" />} />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Fee Collection Trend (KES)</CardTitle>
            <CardDescription>Verified student fee inflows across M-Pesa, bank, HELB and bursary channels.</CardDescription>
          </CardHeader>
          <CardContent className="h-72">
            {data.monthlyCollections.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-500">
                No verified fee collections recorded yet for this institution.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.monthlyCollections}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis fontSize={12} />
                  <Tooltip />
                  <Bar dataKey="collected" fill="#1E3A8A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Enabled Institution Modules</CardTitle>
            <CardDescription>Controlled by your active subscription plan.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-1.5">
            {membership.enabledModules.map((mod) => (
              <Badge key={mod} tone="neutral">
                {mod}
              </Badge>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
