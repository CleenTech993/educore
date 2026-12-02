import { useQuery } from "@tanstack/react-query";
import { BedDouble, Home } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Card, CardContent, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState } from "../../../shared/components/PageStates";
import { formatDateKe } from "../../../shared/utilities/cn";
import { listStudents } from "../../students/services/studentsService";
import { listHostelAllocations, listHostelBeds, listHostelBlocks, type HostelAllocationRow } from "../services/accommodationService";

export function AccommodationPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";

  const blocksQuery = useQuery({ queryKey: ["hostel-blocks", tenantId], queryFn: () => listHostelBlocks(tenantId), enabled: Boolean(tenantId) });
  const bedsQuery = useQuery({ queryKey: ["hostel-beds", tenantId], queryFn: () => listHostelBeds(tenantId), enabled: Boolean(tenantId) });
  const allocQuery = useQuery({ queryKey: ["hostel-allocs", tenantId], queryFn: () => listHostelAllocations(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });

  const beds = bedsQuery.data ?? [];
  const occupied = beds.filter((b) => b.is_occupied).length;
  const cols: ColumnDef<HostelAllocationRow>[] = [
    { key: "student", header: "Student", render: (a) => studentsQuery.data?.find((s) => s.id === a.student_id)?.admission_number ?? a.student_id },
    { key: "bed", header: "Bed", render: (a) => beds.find((b) => b.id === a.bed_id)?.bed_code ?? a.bed_id },
    { key: "status", header: "Status", render: (a) => <Badge tone={a.status === "checked_in" ? "success" : "info"}>{a.status}</Badge> },
    { key: "date", header: "Allocated", render: (a) => formatDateKe(a.allocated_at) },
  ];

  return (
    <ModuleGate moduleCode="hostel" requiredPermission="hostel.manage" moduleTitle="Accommodation & Hostels">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Hostel & Accommodation Management</h1>
          <p className="text-xs text-slate-500">Hostel blocks, bed inventory, occupancy enforcement & hostel clearance.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Hostel Blocks" value={(blocksQuery.data ?? []).length} icon={<Home className="h-4 w-4" />} />
          <KpiCard title="Bed Occupancy" value={`${occupied} / ${beds.length}`} icon={<BedDouble className="h-4 w-4" />} />
          <KpiCard title="Available Beds" value={beds.length - occupied} />
        </div>

        {allocQuery.isLoading ? <LoadingState /> : (
          <Card>
            <CardHeader><CardTitle>Active Bed Allocations</CardTitle></CardHeader>
            <CardContent><DataTable data={allocQuery.data ?? []} columns={cols} exportFilename="hostel-allocations.csv" /></CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
