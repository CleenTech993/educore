import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, ShieldCheck, Users } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { buildDpa2019SubjectExport } from "../../../core/audit/auditService";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, KpiCard, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe } from "../../../shared/utilities/cn";
import { listProgrammes } from "../../academics/services/academicsService";
import { listStudents, transitionStudentStatus, type StudentRow, type StudentStatus } from "../services/studentsService";

export function StudentsPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [feedback, setFeedback] = useState<string | null>(null);

  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });
  const progsQuery = useQuery({ queryKey: ["programmes", tenantId], queryFn: () => listProgrammes(tenantId), enabled: Boolean(tenantId) });

  const statusMutation = useMutation({
    mutationFn: ({ s, to }: { s: StudentRow; to: StudentStatus }) =>
      transitionStudentStatus({
        tenantId,
        studentId: s.id,
        fromStatus: s.status,
        toStatus: to,
        reason: `Status updated to ${to} by Registrar`,
      }),
    onSuccess: () => {
      setFeedback("Student lifecycle status updated and recorded in student history.");
      void queryClient.invalidateQueries({ queryKey: ["students", tenantId] });
    },
  });

  const handleDpaExport = (s: StudentRow) => {
    const payload = buildDpa2019SubjectExport({
      studentId: s.id,
      admissionNumber: s.admission_number,
      fullName: `${s.first_name} ${s.last_name}`,
      email: s.email,
      phone: s.phone,
      academicRecordsCount: 1,
      financialTransactionsCount: 0,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dpa2019-export-${s.admission_number.replace(/\W+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const students = (studentsQuery.data ?? []).filter((s) =>
    statusFilter === "all" ? true : s.status === statusFilter
  );

  const columns: ColumnDef<StudentRow>[] = [
    { key: "adm", header: "Admission No.", render: (s) => <span className="font-mono text-xs font-semibold">{s.admission_number}</span>, exportValue: (s) => s.admission_number },
    { key: "name", header: "Student Name", render: (s) => `${s.first_name} ${s.last_name}`, exportValue: (s) => `${s.first_name} ${s.last_name}` },
    { key: "prog", header: "Programme", render: (s) => progsQuery.data?.find((p) => p.id === s.programme_id)?.code ?? "-", exportValue: (s) => progsQuery.data?.find((p) => p.id === s.programme_id)?.name ?? "" },
    { key: "contact", header: "Phone / Email", render: (s) => <div className="text-xs"><div>{s.phone}</div><div className="text-slate-500">{s.email}</div></div>, exportValue: (s) => s.phone },
    {
      key: "status",
      header: "Status",
      render: (s) => (
        <Badge tone={s.status === "active" || s.status === "graduated" ? "success" : s.status === "suspended" ? "danger" : "info"}>
          {s.status}
        </Badge>
      ),
      exportValue: (s) => s.status,
    },
    { key: "admDate", header: "Admitted", render: (s) => formatDateKe(s.admission_date), exportValue: (s) => s.admission_date },
    {
      key: "actions",
      header: "Lifecycle",
      render: (s) => (
        <div className="flex flex-wrap gap-1">
          {can("students.manage") && s.status === "admitted" && (
            <Button size="sm" onClick={() => statusMutation.mutate({ s, to: "active" })}>
              Activate
            </Button>
          )}
          {can("students.manage") && s.status === "active" && (
            <Button size="sm" variant="outline" onClick={() => statusMutation.mutate({ s, to: "deferred" })}>
              Defer
            </Button>
          )}
          <Button size="sm" variant="ghost" title="DPA 2019 Export" onClick={() => handleDpaExport(s)}>
            <FileText className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <ModuleGate moduleCode="students" requiredPermission="students.read" moduleTitle="Student Information System">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Student Information Management</h1>
          <p className="text-xs text-slate-500">Consolidated digital learner records, lifecycle statuses, transfers, and DPA 2019 exports.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {studentsQuery.error && <ErrorState error="Failed to load student records." />}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Total Learners" value={(studentsQuery.data ?? []).length} icon={<Users className="h-4 w-4" />} />
          <KpiCard title="Active" value={(studentsQuery.data ?? []).filter((s) => s.status === "active").length} icon={<ShieldCheck className="h-4 w-4" />} />
          <KpiCard title="Admitted (Pending Reg)" value={(studentsQuery.data ?? []).filter((s) => s.status === "admitted").length} />
          <KpiCard title="Graduated" value={(studentsQuery.data ?? []).filter((s) => s.status === "graduated").length} />
        </div>

        {studentsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Student Directory</CardTitle>
            </CardHeader>
            <CardContent>
              <DataTable
                data={students}
                columns={columns}
                searchPlaceholder="Search by admission number, name, phone..."
                searchFilter={(s, q) =>
                  `${s.admission_number} ${s.first_name} ${s.last_name} ${s.email} ${s.phone}`.toLowerCase().includes(q)
                }
                exportFilename="students-directory.csv"
                toolbarExtra={
                  <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-8 w-36 text-xs">
                    <option value="all">All Statuses</option>
                    <option value="admitted">Admitted</option>
                    <option value="active">Active</option>
                    <option value="deferred">Deferred</option>
                    <option value="suspended">Suspended</option>
                    <option value="completed">Completed</option>
                    <option value="graduated">Graduated</option>
                  </Select>
                }
              />
            </CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
