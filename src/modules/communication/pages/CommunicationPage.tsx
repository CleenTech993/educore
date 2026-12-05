import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Mail, RefreshCw, Send } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, PageHeader, Select, Textarea } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe } from "../../../shared/utilities/cn";
import {
  dispatchQueuedNotification,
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
  const [channel, setChannel] = useState<NotificationQueueRow["channel"]>("email");
  const [recipientContact, setRecipientContact] = useState("");
  const [subject, setSubject] = useState("");
  const [messageBody, setMessageBody] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [feedback, setFeedback] = useState<string | null>(null);

  const annQuery = useQuery({ queryKey: ["announcements", tenantId], queryFn: () => listAnnouncements(tenantId), enabled: Boolean(tenantId) });
  const queueQuery = useQuery({ queryKey: ["notif-queue", tenantId], queryFn: () => listNotificationQueue(tenantId), enabled: Boolean(tenantId) });

  const pubMutation = useMutation({
    mutationFn: () => {
      if (!session?.userId) throw new Error("Active session required to publish an announcement.");
      return publishAnnouncement(tenantId, {
        title: title.trim(),
        body: body.trim(),
        audience_scope: scope,
        is_emergency: false,
        published_by: session.userId,
      });
    },
    onSuccess: () => {
      setFeedback("Announcement published.");
      setTitle("");
      setBody("");
      void queryClient.invalidateQueries({ queryKey: ["announcements", tenantId] });
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: () =>
      dispatchQueuedNotification({
        tenantId,
        channel,
        recipientContact: recipientContact.trim(),
        subject: subject.trim(),
        body: messageBody.trim(),
      }),
    onSuccess: (res) => {
      setFeedback(res.note);
      setRecipientContact("");
      setSubject("");
      setMessageBody("");
      void queryClient.invalidateQueries({ queryKey: ["notif-queue", tenantId] });
    },
  });

  const filteredQueue = useMemo(() => {
    const rows = queueQuery.data ?? [];
    if (statusFilter === "all") return rows;
    return rows.filter((row) => row.status === statusFilter);
  }, [queueQuery.data, statusFilter]);

  const queueCols: ColumnDef<NotificationQueueRow>[] = [
    { key: "ch", header: "Channel", render: (n) => <Badge tone="info">{n.channel.toUpperCase()}</Badge>, sortValue: (n) => n.channel },
    { key: "to", header: "Recipient", render: (n) => n.recipient_contact ?? "-", sortValue: (n) => n.recipient_contact ?? "" },
    { key: "subj", header: "Subject", render: (n) => n.subject ?? "-", sortValue: (n) => n.subject ?? "" },
    {
      key: "status",
      header: "Delivery Status",
      render: (n) => <Badge tone={n.status === "delivered" || n.status === "sent" ? "success" : n.status === "failed" ? "danger" : "warning"}>{n.status}</Badge>,
      sortValue: (n) => n.status,
    },
    { key: "err", header: "Provider Note", render: (n) => n.error_message ?? (n.provider_name ? `Via ${n.provider_name}` : "-") },
    { key: "date", header: "Created", render: (n) => formatDateKe(n.created_at), sortValue: (n) => n.created_at },
  ];

  const activeError = pubMutation.error ?? dispatchMutation.error ?? annQuery.error ?? queueQuery.error;
  const canDispatch = Boolean(recipientContact.trim() && subject.trim() && messageBody.trim() && !dispatchMutation.isPending);

  return (
    <ModuleGate moduleCode="communication" requiredPermission="communication.manage" moduleTitle="Communication & Notifications">
      <div className="space-y-6">
        <PageHeader
          title="Communication & Notification Engine"
          description="Institution announcements, SMS/Email dispatch queue & verified delivery logs."
          actions={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void annQuery.refetch();
                void queueQuery.refetch();
              }}
              disabled={annQuery.isFetching || queueQuery.isFetching}
            >
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
          }
        />

        {feedback && <SuccessBanner message={feedback} onDismiss={() => setFeedback(null)} />}
        {activeError && (
          <ErrorState
            error={activeError instanceof Error ? activeError.message : "Communication request failed."}
            onRetry={() => {
              void annQuery.refetch();
              void queueQuery.refetch();
            }}
          />
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Bell className="h-4 w-4" /> Broadcast Announcement</CardTitle>
              <CardDescription>Publish notices targeted at the entire institution or specific audiences.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <Label required>Audience Scope</Label>
                <Select value={scope} onChange={(e) => setScope(e.target.value as AnnouncementRow["audience_scope"])}>
                  <option value="institution">All Institution</option>
                  <option value="students">Students Only</option>
                  <option value="trainers">Trainers Only</option>
                  <option value="guardians">Parents / Guardians</option>
                </Select>
              </div>
              <div>
                <Label required>Title</Label>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Term Opening & Registration Deadline" />
              </div>
              <div>
                <Label required>Message</Label>
                <Textarea value={body} onChange={(e) => setBody(e.target.value)} placeholder="Notice details..." />
              </div>
              <Button onClick={() => pubMutation.mutate()} disabled={!title.trim() || !body.trim() || pubMutation.isPending}>
                <Send className="h-4 w-4" /> {pubMutation.isPending ? "Publishing..." : "Publish Announcement"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Mail className="h-4 w-4" /> Dispatch Direct Notification</CardTitle>
              <CardDescription>Queue and dispatch an Email, SMS, or in-app alert via configured delivery providers.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label required>Channel</Label>
                  <Select value={channel} onChange={(e) => setChannel(e.target.value as NotificationQueueRow["channel"])}>
                    <option value="email">Email</option>
                    <option value="sms">SMS</option>
                    <option value="in_app">In-App</option>
                  </Select>
                </div>
                <div>
                  <Label required>{channel === "sms" ? "Phone Number" : channel === "email" ? "Email Address" : "Recipient ID"}</Label>
                  <Input
                    value={recipientContact}
                    onChange={(e) => setRecipientContact(e.target.value)}
                    placeholder={channel === "sms" ? "+254712345678" : channel === "email" ? "recipient@school.ac.ke" : "User or admission reference"}
                  />
                </div>
              </div>
              <div>
                <Label required>Subject</Label>
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Fee statement reminder" />
              </div>
              <div>
                <Label required>Notification Body</Label>
                <Textarea value={messageBody} onChange={(e) => setMessageBody(e.target.value)} placeholder="Message content..." />
              </div>
              <Button onClick={() => dispatchMutation.mutate()} disabled={!canDispatch}>
                <Send className="h-4 w-4" /> {dispatchMutation.isPending ? "Dispatching..." : "Queue & Send"}
              </Button>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Recent Announcements</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {annQuery.isLoading ? (
              <LoadingState message="Loading announcements..." />
            ) : (annQuery.data ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">No announcements published yet.</p>
            ) : (
              (annQuery.data ?? []).slice(0, 6).map((a) => (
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

        {queueQuery.isLoading ? (
          <LoadingState message="Loading notification delivery queue..." />
        ) : (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>Notification Delivery Queue</CardTitle>
                  <CardDescription>Statuses transition to Sent/Delivered only upon provider confirmation.</CardDescription>
                </div>
                <Select
                  aria-label="Filter delivery status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="w-40"
                >
                  <option value="all">All Statuses</option>
                  <option value="queued">Queued</option>
                  <option value="processing">Processing</option>
                  <option value="sent">Sent</option>
                  <option value="delivered">Delivered</option>
                  <option value="failed">Failed</option>
                </Select>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                data={filteredQueue}
                columns={queueCols}
                emptyMessage="No notifications match the selected delivery status."
              />
            </CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
