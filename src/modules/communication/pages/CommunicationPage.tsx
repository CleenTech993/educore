import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Send } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe } from "../../../shared/utilities/cn";
import {
  listAnnouncements,
  listNotificationQueue,
  publishAnnouncement,
  type AnnouncementRow,
  type NotificationQueueRow,
} from "../services/communicationService";

export function CommunicationPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [scope, setScope] = useState<AnnouncementRow["audience_scope"]>("institution");
  const [feedback, setFeedback] = useState<string | null>(null);

  const annQuery = useQuery({ queryKey: ["announcements", tenantId], queryFn: () => listAnnouncements(tenantId), enabled: Boolean(tenantId) });
  const queueQuery = useQuery({ queryKey: ["notif-queue", tenantId], queryFn: () => listNotificationQueue(tenantId), enabled: Boolean(tenantId) });

  const pubMutation = useMutation({
    mutationFn: () => publishAnnouncement(tenantId, { title, body, audience_scope: scope, is_emergency: false, published_by: session!.userId }),
    onSuccess: () => {
      setFeedback("Announcement published.");
      setTitle("");
      setBody("");
      void queryClient.invalidateQueries({ queryKey: ["announcements", tenantId] });
    },
  });

  const queueCols: ColumnDef<NotificationQueueRow>[] = [
    { key: "ch", header: "Channel", render: (n) => <Badge tone="info">{n.channel.toUpperCase()}</Badge> },
    { key: "to", header: "Recipient", render: (n) => n.recipient_contact ?? "-" },
    { key: "subj", header: "Subject", render: (n) => n.subject ?? "-" },
    {
      key: "status",
      header: "Delivery Status",
      render: (n) => <Badge tone={n.status === "delivered" || n.status === "sent" ? "success" : n.status === "failed" ? "danger" : "warning"}>{n.status}</Badge>,
    },
    { key: "date", header: "Created", render: (n) => formatDateKe(n.created_at) },
  ];

  return (
    <ModuleGate moduleCode="communication" requiredPermission="communication.manage" moduleTitle="Communication & Notifications">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Communication & Notification Engine</h1>
          <p className="text-xs text-slate-500">Institution announcements, SMS/Email dispatch queue & verified delivery logs.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Bell className="h-4 w-4" /> Broadcast Announcement</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label>Audience Scope</Label>
                <Select value={scope} onChange={(e) => setScope(e.target.value as AnnouncementRow["audience_scope"])}>
                  <option value="institution">All Institution</option>
                  <option value="students">Students Only</option>
                  <option value="trainers">Trainers Only</option>
                  <option value="guardians">Parents / Guardians</option>
                </Select>
              </div>
              <div><Label>Title</Label><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Term Opening & Registration Deadline" /></div>
              <div><Label>Message</Label><Input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Notice details..." /></div>
              <Button onClick={() => pubMutation.mutate()} disabled={!title || !body || pubMutation.isPending}>
                <Send className="h-4 w-4" /> Publish Announcement
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent Announcements</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {(annQuery.data ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No announcements published yet.</p>
              ) : (
                (annQuery.data ?? []).slice(0, 5).map((a) => (
                  <div key={a.id} className="rounded border border-slate-200 p-3 text-xs dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">{a.title}</span>
                      <Badge tone="neutral">{a.audience_scope}</Badge>
                    </div>
                    <p className="mt-1 text-slate-600 dark:text-slate-400">{a.body}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {queueQuery.isLoading ? <LoadingState /> : (
          <Card>
            <CardHeader>
              <CardTitle>Notification Delivery Queue</CardTitle>
              <CardDescription>Statuses transition to Sent/Delivered only upon provider confirmation.</CardDescription>
            </CardHeader>
            <CardContent><DataTable data={queueQuery.data ?? []} columns={queueCols} /></CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
