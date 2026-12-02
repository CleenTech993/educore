import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows, insertTenantRow } from "../../../shared/services/tenantQuery";

export interface AnnouncementRow {
  id: string;
  tenant_id: string;
  title: string;
  body: string;
  audience_scope: "institution" | "department" | "cohort" | "students" | "trainers" | "guardians";
  is_emergency: boolean;
  published_at: string;
}

export interface NotificationQueueRow {
  id: string;
  tenant_id: string;
  channel: "in_app" | "email" | "sms";
  recipient_contact: string | null;
  subject: string | null;
  status: "queued" | "processing" | "sent" | "delivered" | "failed";
  provider_name: string | null;
  error_message: string | null;
  created_at: string;
}

export const listAnnouncements = (tenantId: string) =>
  fetchTenantRows<AnnouncementRow>(tenantId, "announcements", "*", { column: "published_at", ascending: false });

export const listNotificationQueue = (tenantId: string) =>
  fetchTenantRows<NotificationQueueRow>(tenantId, "notifications_queue", "*", { column: "created_at", ascending: false });

export const publishAnnouncement = (
  tenantId: string,
  input: { title: string; body: string; audience_scope: AnnouncementRow["audience_scope"]; is_emergency: boolean; published_by: string }
) => insertTenantRow<AnnouncementRow>(tenantId, "announcements", input);

export async function dispatchQueuedNotification(params: {
  tenantId: string;
  channel: "in_app" | "email" | "sms";
  recipientContact: string;
  subject: string;
  body: string;
}): Promise<{ delivered: boolean; note: string }> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();

  const { data: queued, error: qErr } = await client
    .from("notifications_queue")
    .insert({
      tenant_id: params.tenantId,
      channel: params.channel,
      recipient_contact: params.recipientContact,
      subject: params.subject,
      body: params.body,
      status: "queued",
    })
    .select()
    .single();

  if (qErr) throw new Error(qErr.message);

  // Only provider-confirmed deliveries transition status to 'sent'/'delivered'
  const { data: dispatchData, error: fnErr } = await client.functions.invoke("send-notification", {
    body: { tenant_id: params.tenantId, notification_id: queued.id },
  });

  if (fnErr) return { delivered: false, note: fnErr.message };
  return {
    delivered: Boolean(dispatchData?.delivered),
    note: dispatchData?.delivered
      ? `Confirmed by ${params.channel} provider.`
      : dispatchData?.reason ?? "Queued; awaiting provider confirmation.",
  };
}
