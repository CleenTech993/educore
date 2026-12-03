import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, GraduationCap } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  isFullyClearedForGraduation,
  listAlumniProfiles,
  listStudentClearances,
  submitGraduationForApproval,
  type AlumniProfileRow,
  type StudentClearanceRow,
} from "../services/graduationService";

export function GraduationAlumniPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);

  const clearancesQuery = useQuery({ queryKey: ["clearances", tenantId], queryFn: () => listStudentClearances(tenantId), enabled: Boolean(tenantId) });
  const alumniQuery = useQuery({ queryKey: ["alumni", tenantId], queryFn: () => listAlumniProfiles(tenantId), enabled: Boolean(tenantId) });

  const approvalMutation = useMutation({
    mutationFn: (clearanceId: string) => submitGraduationForApproval(tenantId, clearanceId),
    onSuccess: () => {
      setFeedback("Graduation conferment submitted for sequential approval.");
      void queryClient.invalidateQueries({ queryKey: ["clearances", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] });
    },
  });

  const clearanceCols: ColumnDef<StudentClearanceRow>[] = [
    { key: "student", header: "Candidate", render: (c) => c.admission_number },
    { key: "acad", header: "Academic", render: (c) => <Badge tone={c.academic_status === "cleared" ? "success" : "warning"}>{c.academic_status}</Badge> },
    { key: "fin", header: "Finance", render: (c) => <Badge tone={c.finance_status === "cleared" ? "success" : "warning"}>{c.finance_status}</Badge> },
    { key: "lib", header: "Library", render: (c) => <Badge tone={c.library_status === "cleared" ? "success" : "warning"}>{c.library_status}</Badge> },
    { key: "hostel", header: "Hostel", render: (c) => <Badge tone={c.hostel_status === "cleared" ? "success" : "warning"}>{c.hostel_status}</Badge> },
    { key: "department", header: "Department", render: (c) => <Badge tone={c.department_status === "cleared" ? "success" : "warning"}>{c.department_status}</Badge> },
    {
      key: "final",
      header: "Registrar",
      render: (c) => (
        <Badge tone={c.registrar_final_status === "cleared" ? "success" : c.registrar_final_status === "rejected" ? "danger" : "neutral"}>
          {c.workflow_request_status === "pending"
            ? `Awaiting ${c.current_step_name ?? "approval"}`
            : c.registrar_final_status}
        </Badge>
      ),
    },
    {
      key: "act",
      header: "Conferment approval",
      render: (c) =>
        isFullyClearedForGraduation(c) &&
        c.registrar_final_status !== "cleared" &&
        c.workflow_request_status !== "pending" ? (
          <Button size="sm" disabled={approvalMutation.isPending} onClick={() => approvalMutation.mutate(c.id)}>
            {c.workflow_request_status === "rejected" || c.registrar_final_status === "rejected"
              ? "Resubmit for approval"
              : "Submit for approval"}
          </Button>
        ) : null,
    },
  ];

  const alumniCols: ColumnDef<AlumniProfileRow>[] = [
    { key: "yr", header: "Class", render: (a) => a.graduation_year },
    { key: "prog", header: "Programme", render: (a) => a.programme_name },
    { key: "emp", header: "Employer", render: (a) => a.current_employer ?? "-" },
    { key: "status", header: "Employment", render: (a) => <Badge tone="info">{a.employment_status}</Badge> },
  ];

  return (
    <ModuleGate moduleCode="graduation" requiredPermission="graduation.manage" moduleTitle="Graduation & Alumni">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Clearance, Graduation & Alumni Network</h1>
          <p className="text-xs text-slate-500">Multi-department clearance workflow, graduation conferment & graduate tracer records.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {(approvalMutation.error || clearancesQuery.error || alumniQuery.error) && (
          <p role="alert" className="text-sm text-red-600">
            {(approvalMutation.error ?? clearancesQuery.error ?? alumniQuery.error)?.message}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Clearance Candidates" value={(clearancesQuery.data ?? []).length} icon={<GraduationCap className="h-4 w-4" />} />
          <KpiCard title="Fully Cleared" value={(clearancesQuery.data ?? []).filter(isFullyClearedForGraduation).length} />
          <KpiCard title="Alumni Directory" value={(alumniQuery.data ?? []).length} icon={<Award className="h-4 w-4" />} />
        </div>

        {clearancesQuery.isLoading ? <LoadingState /> : (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Graduation Clearance Matrix</CardTitle>
                <CardDescription>All 5 departments must be cleared before Registrar conferment.</CardDescription>
              </CardHeader>
              <CardContent><DataTable data={clearancesQuery.data ?? []} columns={clearanceCols} exportFilename="graduation-clearances.csv" /></CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Alumni Tracer Records</CardTitle></CardHeader>
              <CardContent><DataTable data={alumniQuery.data ?? []} columns={alumniCols} exportFilename="alumni-directory.csv" /></CardContent>
            </Card>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
