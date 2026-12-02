import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Building } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listStudents } from "../../students/services/studentsService";
import {
  advanceAttachmentStatus,
  listAttachmentPlacements,
  listIndustryPartners,
  type AttachmentPlacementRow,
} from "../services/attachmentService";

export function AttachmentPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);

  const partnersQuery = useQuery({ queryKey: ["industry-partners", tenantId], queryFn: () => listIndustryPartners(tenantId), enabled: Boolean(tenantId) });
  const placementsQuery = useQuery({ queryKey: ["attachment-placements", tenantId], queryFn: () => listAttachmentPlacements(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AttachmentPlacementRow["status"] }) =>
      advanceAttachmentStatus({ tenantId, placementId: id, status, approverUserId: session!.userId }),
    onSuccess: () => {
      setFeedback("Industrial attachment placement status updated.");
      void queryClient.invalidateQueries({ queryKey: ["attachment-placements", tenantId] });
    },
  });

  const placements = placementsQuery.data ?? [];
  const cols: ColumnDef<AttachmentPlacementRow>[] = [
    { key: "student", header: "Trainee", render: (p) => studentsQuery.data?.find((s) => s.id === p.student_id)?.admission_number ?? p.student_id },
    { key: "partner", header: "Industry Partner", render: (p) => partnersQuery.data?.find((pt) => pt.id === p.partner_id)?.company_name ?? p.partner_id },
    { key: "dates", header: "Duration", render: (p) => `${p.start_date} → ${p.end_date}` },
    { key: "status", header: "Stage", render: (p) => <Badge tone={p.status === "completed" ? "success" : "info"}>{p.status}</Badge> },
    {
      key: "action",
      header: "Workflow",
      render: (p) =>
        can("attachment.manage") && p.status === "applied" ? (
          <Button size="sm" onClick={() => statusMutation.mutate({ id: p.id, status: "approved" })}>Approve Placement</Button>
        ) : can("attachment.manage") && p.status === "evaluated" ? (
          <Button size="sm" onClick={() => statusMutation.mutate({ id: p.id, status: "completed" })}>Mark Completed</Button>
        ) : null,
    },
  ];

  return (
    <ModuleGate moduleCode="attachment" requiredPermission="attachment.manage" moduleTitle="Industrial Attachment">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">TVET Industrial Attachment Management</h1>
          <p className="text-xs text-slate-500">Industry partners, trainee placement approvals, weekly logbooks & supervisor evaluations.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Industry Partners" value={(partnersQuery.data ?? []).length} icon={<Building className="h-4 w-4" />} />
          <KpiCard title="Active Placements" value={placements.filter((p) => p.status === "active" || p.status === "approved").length} icon={<Briefcase className="h-4 w-4" />} />
          <KpiCard title="Completed" value={placements.filter((p) => p.status === "completed").length} />
        </div>

        {placementsQuery.isLoading ? <LoadingState /> : (
          <Card>
            <CardHeader><CardTitle>Industrial Attachment Placements</CardTitle></CardHeader>
            <CardContent><DataTable data={placements} columns={cols} exportFilename="industrial-attachments.csv" /></CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
