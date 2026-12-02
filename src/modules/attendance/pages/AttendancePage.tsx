import { useQuery } from "@tanstack/react-query";
import { CheckSquare, QrCode } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Card, CardContent, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState } from "../../../shared/components/PageStates";
import { formatDateKe } from "../../../shared/utilities/cn";
import { listStudents } from "../../students/services/studentsService";
import {
  computeAttendancePercentage,
  listAttendanceRecords,
  listAttendanceSessions,
  type AttendanceRecordRow,
} from "../services/attendanceService";

export function AttendancePage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";

  const sessionsQuery = useQuery({ queryKey: ["att-sessions", tenantId], queryFn: () => listAttendanceSessions(tenantId), enabled: Boolean(tenantId) });
  const recordsQuery = useQuery({ queryKey: ["att-records", tenantId], queryFn: () => listAttendanceRecords(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });

  const records = recordsQuery.data ?? [];
  const overallPct = computeAttendancePercentage(records);

  const columns: ColumnDef<AttendanceRecordRow>[] = [
    {
      key: "student",
      header: "Student",
      render: (r) => studentsQuery.data?.find((s) => s.id === r.student_id)?.admission_number ?? r.student_id,
    },
    { key: "status", header: "Status", render: (r) => <Badge tone={r.status === "present" ? "success" : r.status === "absent" ? "danger" : "warning"}>{r.status}</Badge> },
    { key: "method", header: "Capture", render: (r) => r.capture_method },
    { key: "date", header: "Marked At", render: (r) => formatDateKe(r.marked_at) },
  ];

  return (
    <ModuleGate moduleCode="attendance" moduleTitle="Attendance Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Class, Workshop & QR Attendance</h1>
          <p className="text-xs text-slate-500">Theory, practical, and workshop attendance tracking with QR check-in and biometric-ready hooks.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Sessions Conducted" value={(sessionsQuery.data ?? []).length} icon={<CheckSquare className="h-4 w-4" />} />
          <KpiCard title="Attendance Rate" value={`${overallPct}%`} icon={<QrCode className="h-4 w-4" />} />
          <KpiCard title="Total Check-ins" value={records.length} />
        </div>

        {recordsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <Card>
            <CardHeader><CardTitle>Attendance Log</CardTitle></CardHeader>
            <CardContent><DataTable data={records} columns={columns} exportFilename="attendance-log.csv" /></CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
