import { useQuery } from "@tanstack/react-query";
import { Shield, Users } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle } from "../../../shared/components/ui";
import { EmptyState, ErrorState, LoadingState } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import { fetchVerifiedGuardianStudents } from "../services/guardianPortalService";

export function GuardianPortalPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";

  const { data, isLoading, error } = useQuery({
    queryKey: ["guardian-portal", tenantId, session?.userId],
    queryFn: () => fetchVerifiedGuardianStudents(tenantId, session!.userId),
    enabled: Boolean(tenantId && session?.userId),
  });

  return (
    <ModuleGate moduleCode="guardian-portal" moduleTitle="Parent & Guardian Portal">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Parent & Guardian Portal</h1>
          <p className="text-xs text-slate-500">
            Authorized learner summaries for verified guardians. Confidential counselling and welfare files are excluded.
          </p>
        </div>

        {isLoading ? (
          <LoadingState />
        ) : error ? (
          <ErrorState error={error instanceof Error ? error.message : "Failed to load guardian portal"} />
        ) : !data || data.length === 0 ? (
          <EmptyState
            title="No Verified Student Links"
            description="Contact the Institution Registrar to authorize and link your guardian account to your student."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {data.map((st) => (
              <Card key={st.linkId}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-blue-700" />
                      {st.fullName}
                    </CardTitle>
                    <Badge tone="info">{st.relationship}</Badge>
                  </div>
                  <CardDescription className="font-mono">{st.admissionNumber}</CardDescription>
                </CardHeader>
                <CardContent className="grid grid-cols-3 gap-3 text-xs">
                  <div className="rounded bg-slate-50 p-2.5 dark:bg-slate-800">
                    <p className="text-slate-500">Fee Balance</p>
                    <p className="mt-1 font-semibold">{st.feeBalanceKes !== null ? formatKes(st.feeBalanceKes) : "Hidden"}</p>
                  </div>
                  <div className="rounded bg-slate-50 p-2.5 dark:bg-slate-800">
                    <p className="text-slate-500">Attendance</p>
                    <p className="mt-1 font-semibold">{st.attendancePct !== null ? `${st.attendancePct}%` : "Hidden"}</p>
                  </div>
                  <div className="rounded bg-slate-50 p-2.5 dark:bg-slate-800">
                    <p className="text-slate-500">Published Results</p>
                    <p className="mt-1 font-semibold">{st.publishedResultsCount ?? "Hidden"}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 rounded border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <Shield className="h-4 w-4 text-blue-700" />
          <span>Data Protection Notice: Guardian access is restricted to explicitly authorized academic, attendance, and fee records.</span>
        </div>
      </div>
    </ModuleGate>
  );
}
