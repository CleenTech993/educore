import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

interface SendNotificationPayload {
  tenant_id: string;
  notification_id: string;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    await authenticateRequest(req);
    const admin = createServiceClient();
    const { tenant_id, notification_id } = (await req.json()) as SendNotificationPayload;

    const { data: item } = await admin
      .from("notifications_queue")
      .select("*")
      .eq("tenant_id", tenant_id)
      .eq("id", notification_id)
      .single();

    if (!item) return jsonResponse({ error: "Notification record not found" }, 404);

    if (item.channel === "in_app") {
      await admin
        .from("notifications_queue")
        .update({ status: "delivered", provider_name: "educore_in_app", provider_confirmed_at: new Date().toISOString() })
        .eq("id", item.id);
      return jsonResponse({ delivered: true, channel: "in_app" });
    }

    if (item.channel === "sms") {
      const apiKey = Deno.env.get("AFRICASTALKING_API_KEY");
      const username = Deno.env.get("AFRICASTALKING_USERNAME");
      if (!apiKey || !username) {
        await admin
          .from("notifications_queue")
          .update({ status: "failed", error_message: "SMS provider credentials not configured" })
          .eq("id", item.id);
        return jsonResponse({ delivered: false, reason: "SMS provider credentials not configured" }, 503);
      }

      const form = new URLSearchParams({ username, to: item.recipient_contact, message: item.body });
      const res = await fetch("https://api.africastalking.com/version1/messaging", {
        method: "POST",
        headers: { apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      });
      const json = await res.json();
      const recipient = json?.SMSMessageData?.Recipients?.[0];
      const ok = res.ok && recipient?.statusCode === 101;

      await admin
        .from("notifications_queue")
        .update({
          status: ok ? "sent" : "failed",
          provider_name: "africastalking",
          provider_message_id: recipient?.messageId ?? null,
          provider_confirmed_at: ok ? new Date().toISOString() : null,
          error_message: ok ? null : JSON.stringify(json),
        })
        .eq("id", item.id);

      return jsonResponse({ delivered: ok, provider_response: recipient });
    }

    if (item.channel === "email") {
      const resendKey = Deno.env.get("RESEND_API_KEY");
      const fromEmail = Deno.env.get("EMAIL_FROM") ?? "noreply@educore.ac.ke";
      if (!resendKey) {
        await admin
          .from("notifications_queue")
          .update({ status: "failed", error_message: "Email provider credentials not configured" })
          .eq("id", item.id);
        return jsonResponse({ delivered: false, reason: "Email provider credentials not configured" }, 503);
      }

      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: fromEmail,
          to: [item.recipient_contact],
          subject: item.subject ?? "EduCore IMS Notification",
          text: item.body,
        }),
      });
      const json = await res.json();
      await admin
        .from("notifications_queue")
        .update({
          status: res.ok ? "sent" : "failed",
          provider_name: "resend",
          provider_message_id: json?.id ?? null,
          provider_confirmed_at: res.ok ? new Date().toISOString() : null,
          error_message: res.ok ? null : JSON.stringify(json),
        })
        .eq("id", item.id);

      return jsonResponse({ delivered: res.ok, id: json?.id });
    }

    return jsonResponse({ error: "Unsupported channel" }, 400);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Notification error" }, 500);
  }
});
