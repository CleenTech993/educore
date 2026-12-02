import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { userClient } = await authenticateRequest(req);
    const { tenant_id, application_id, admitted_programme_id, campus_id, cohort_id } = await req.json();

    if (!tenant_id || !application_id || !admitted_programme_id || !campus_id) {
      return jsonResponse({ error: "Missing required admission approval parameters" }, 400);
    }

    // Call RPC using caller's JWT context so auth.uid() and app_security.has_permission() enforce RBAC
    const { data, error } = await userClient.rpc("approve_admission_and_register_student", {
      p_tenant_id: tenant_id,
      p_application_id: application_id,
      p_admitted_programme_id: admitted_programme_id,
      p_campus_id: campus_id,
      p_cohort_id: cohort_id ?? null,
    });

    if (error) return jsonResponse({ error: error.message }, 403);

    // Queue in-app notification for student/applicant
    const admin = createServiceClient();
    const { data: appRow } = await admin
      .from("admission_applications")
      .select("applicant_user_id, email, phone, first_name")
      .eq("tenant_id", tenant_id)
      .eq("id", application_id)
      .single();

    if (appRow) {
      await admin.from("notifications_queue").insert({
        tenant_id,
        recipient_user_id: appRow.applicant_user_id,
        recipient_contact: appRow.email,
        channel: "in_app",
        subject: "Admission Approved — EduCore IMS",
        body: `Congratulations ${appRow.first_name}! Your admission has been approved. Admission Number: ${data.admission_number}.`,
        status: "delivered",
        provider_name: "educore_in_app",
        provider_confirmed_at: new Date().toISOString(),
      });
    }

    return jsonResponse({ success: true, enrollment: data }, 200);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Admission approval error" }, 500);
  }
});
