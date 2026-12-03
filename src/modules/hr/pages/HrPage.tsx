import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Calendar, Users } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import {
  calculateKenyaStatutoryPayroll,
  listLeaveRequests,
  listStaffProfiles,
  submitLeaveRequestForApproval,
  type LeaveRequestRow,
  type StaffProfileRow,
} from "../services/hrService";

export function HrPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);

  const staffQuery = useQuery({ queryKey: ["staff", tenantId], queryFn: () => listStaffProfiles(tenantId), enabled: Boolean(tenantId) });
  const leaveQuery = useQuery({ queryKey: ["leaves", tenantId], queryFn: () => listLeaveRequests(tenantId), enabled: Boolean(tenantId) });

  const leaveMutation = useMutation({
    mutationFn: (id: string) => submitLeaveRequestForApproval(tenantId, id),
    onSuccess: async () => {
      setFeedback("Leave request submitted for sequential approval.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["leaves", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] }),
      ]);
    },
  });

  const staff = staffQuery.data ?? [];
  const payrollEligible = can("hr.payroll.manage");
  const errors = [staffQuery.error, leaveQuery.error, leaveMutation.error]
    .filter((error): error is Error => error instanceof Error);

  const staffColumns: ColumnDef<StaffProfileRow>[] = [
    { key: "no", header: "Staff No.", render: (s) => <span className="font-mono text-xs">{s.staff_number}</span> },
    { key: "name", header: "Name", render: (s) => `${s.first_name} ${s.last_name}` },
    { key: "title", header: "Job Title", render: (s) => s.job_title },
    { key: "type", header: "Role Type", render: (s) => <Badge tone={s.is_trainer ? "info" : "neutral"}>{s.is_trainer ? "Trainer" : "Admin/Support"}</Badge> },
    {
      key: "net",
      header: "Est. Net Pay",
      render: (s) =>
        payrollEligible ? formatKes(calculateKenyaStatutoryPayroll(Number(s.basic_salary_kes)).netPay) : "Restricted",
    },
    { key: "status", header: "Status", render: (s) => <Badge tone={s.status === "active" ? "success" : "warning"}>{s.status}</Badge> },
  ];

  const leaveColumns: ColumnDef<LeaveRequestRow>[] = [
    { key: "reference", header: "Reference", render: (l) => `REF-${l.id.slice(0, 8).toUpperCase()}` },
    { key: "staff", header: "Staff", render: (l) => staff.find((s) => s.id === l.staff_id)?.staff_number ?? l.staff_id },
    { key: "type", header: "Type", render: (l) => l.leave_type },
    { key: "dates", header: "Dates", render: (l) => `${l.start_date} → ${l.end_date} (${l.days_count}d)` },
    { key: "reason", header: "Reason", render: (l) => l.reason },
    { key: "status", header: "Status", render: (l) => <Badge tone={l.status === "approved" ? "success" : "warning"}>{l.status}</Badge> },
    {
      key: "approval",
      header: "Approval",
      render: (l) =>
        l.workflow_request_status === "pending"
          ? `Awaiting ${l.current_step_name ?? "approval"}`
          : l.workflow_request_status === "cancelled"
          ? "Approval cancelled"
          : l.workflow_request_status === "rejected"
          ? "Workflow rejected"
          : l.workflow_request_status === "approved"
          ? "Approved"
          : "Not submitted",
    },
    {
      key: "action",
      header: "Action",
      render: (l) =>
        l.status === "pending" &&
        (l.workflow_request_status === null || l.workflow_request_status === "cancelled") ? (
          <Button
            size="sm"
            disabled={leaveMutation.isPending}
            onClick={() => {
              setFeedback(null);
              leaveMutation.mutate(l.id);
            }}
          >
            Submit for approval
          </Button>
        ) : null,
    },
  ];

  return (
    <ModuleGate moduleCode="hr" requiredPermission="hr.staff.read" moduleTitle="HR & Payroll">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Human Resource & Payroll Management</h1>
          <p className="text-xs text-slate-500">
            Staff profiles, trainer qualifications, sequential leave approvals and statutory PAYE/NSSF/SHA payroll.
            Configure an active staff_leave workflow before submitting leave requests.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Total Staff" value={staff.length} icon={<Users className="h-4 w-4" />} />
          <KpiCard title="Technical Trainers" value={staff.filter((s) => s.is_trainer).length} icon={<Briefcase className="h-4 w-4" />} />
          <KpiCard title="Pending Leaves" value={(leaveQuery.data ?? []).filter((l) => l.status === "pending").length} icon={<Calendar className="h-4 w-4" />} />
        </div>

        {staffQuery.isLoading ? (
          <LoadingState />
        ) : (
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Staff Directory</CardTitle>
                <CardDescription>Payroll figures are restricted to authorized HR & Finance officers.</CardDescription>
              </CardHeader>
              <CardContent><DataTable data={staff} columns={staffColumns} exportFilename="staff-directory.csv" /></CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Leave Approvals</CardTitle></CardHeader>
              <CardContent><DataTable data={leaveQuery.data ?? []} columns={leaveColumns} pageSize={5} /></CardContent>
            </Card>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
