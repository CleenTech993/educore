import { useQuery } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState } from "../../../shared/components/PageStates";
import { listUnits } from "../../academics/services/academicsService";
import { listFacilities } from "../../institutions/services/institutionService";
import { listTimetableSlots, type TimetableSlotRow } from "../services/timetableService";

const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function TimetablePage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";

  const slotsQuery = useQuery({ queryKey: ["timetable", tenantId], queryFn: () => listTimetableSlots(tenantId), enabled: Boolean(tenantId) });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });
  const facQuery = useQuery({ queryKey: ["facilities", tenantId], queryFn: () => listFacilities(tenantId), enabled: Boolean(tenantId) });

  const slots = slotsQuery.data ?? [];
  const columns: ColumnDef<TimetableSlotRow>[] = [
    { key: "day", header: "Day", render: (s) => DAYS[s.day_of_week] ?? s.day_of_week },
    { key: "time", header: "Time", render: (s) => `${s.start_time.slice(0, 5)} – ${s.end_time.slice(0, 5)}` },
    { key: "unit", header: "Unit", render: (s) => unitsQuery.data?.find((u) => u.id === s.unit_id)?.code ?? s.unit_id },
    { key: "room", header: "Room / Workshop", render: (s) => facQuery.data?.find((f) => f.id === s.facility_id)?.name ?? s.facility_id },
    { key: "type", header: "Session", render: (s) => <Badge tone="info">{s.session_type}</Badge> },
    { key: "pub", header: "Published", render: (s) => <Badge tone={s.is_published ? "success" : "neutral"}>{s.is_published ? "Published" : "Draft"}</Badge> },
  ];

  return (
    <ModuleGate moduleCode="timetable" moduleTitle="Timetable Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Academic & Workshop Timetable</h1>
          <p className="text-xs text-slate-500">Conflict-checked class, laboratory, and workshop scheduling with documented overrides.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Scheduled Sessions" value={slots.length} icon={<CalendarClock className="h-4 w-4" />} />
          <KpiCard title="Practical / Workshop" value={slots.filter((s) => s.session_type !== "theory").length} />
          <KpiCard title="Conflict Overrides" value={slots.filter((s) => Boolean(s.conflict_override_reason)).length} />
        </div>

        {slotsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Published Timetable Slots</CardTitle>
              <CardDescription>Prevents overlapping room, trainer, and cohort allocations.</CardDescription>
            </CardHeader>
            <CardContent><DataTable data={slots} columns={columns} exportFilename="timetable.csv" /></CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
