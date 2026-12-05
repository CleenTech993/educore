import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  authenticateRequest,
  corsHeaders,
  createServiceClient,
  jsonResponse,
} from "../_shared/supabaseAdmin.ts";

interface InviteStaffPayload {
  tenant_id: string;
  email: string;
  full_name: string;
  primary_role_id: string;
  additional_role_ids?: string[];
  staff_profile_id?: string | null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const { userClient } = await authenticateRequest(req);
    const payload = (await req.json()) as InviteStaffPayload;
    if (
      typeof payload.tenant_id !== "string" ||
      typeof payload.email !== "string" ||
      typeof payload.full_name !== "string" ||
      typeof payload.primary_role_id !== "string" ||
      (payload.additional_role_ids !== undefined &&
        (!Array.isArray(payload.additional_role_ids) ||
          payload.additional_role_ids.some((roleId) => typeof roleId !== "string"))) ||
      (payload.staff_profile_id !== undefined &&
        payload.staff_profile_id !== null &&
        typeof payload.staff_profile_id !== "string")
    ) {
      return jsonResponse({ error: "Invalid staff invitation request." }, 400);
    }

    const email = payload.email.trim().toLowerCase();
    const { data: invitationId, error: prepareError } = await userClient.rpc(
      "prepare_staff_account_invitation",
      {
        p_tenant_id: payload.tenant_id,
        p_email: email,
        p_full_name: payload.full_name.trim(),
        p_primary_role_id: payload.primary_role_id,
        p_additional_role_ids: payload.additional_role_ids ?? [],
        p_staff_profile_id: payload.staff_profile_id ?? null,
      },
    );
    if (prepareError) return jsonResponse({ error: prepareError.message }, 400);
    if (typeof invitationId !== "string") {
      return jsonResponse({ error: "The staff invitation could not be prepared." }, 500);
    }

    const admin = createServiceClient();
    const { data: inviteData, error: inviteError } = await admin.auth.admin.inviteUserByEmail(
      email,
      { data: { full_name: payload.full_name.trim() } },
    );
    if (inviteError || !inviteData.user) {
      const failureReason = inviteError?.message ?? "The authentication provider did not return an invited user.";
      const { error: failureUpdateError } = await admin.rpc("fail_staff_account_invitation", {
        p_invitation_id: invitationId,
        p_failure_reason: failureReason,
      });
      if (failureUpdateError) {
        return jsonResponse({
          error: `Invitation failed (${failureReason}); recording the failure also failed (${failureUpdateError.message}).`,
        }, 500);
      }
      return jsonResponse({ error: failureReason }, 400);
    }

    const { data: completion, error: completionError } = await admin.rpc(
      "complete_staff_account_invitation",
      {
        p_invitation_id: invitationId,
        p_user_id: inviteData.user.id,
      },
    );
    if (completionError) {
      const { error: deleteError } = await admin.auth.admin.deleteUser(inviteData.user.id);
      const { error: failureUpdateError } = await admin.rpc("fail_staff_account_invitation", {
        p_invitation_id: invitationId,
        p_failure_reason: completionError.message,
      });
      const cleanupErrors = [
        deleteError ? `invited account cleanup failed: ${deleteError.message}` : null,
        failureUpdateError ? `failure recording failed: ${failureUpdateError.message}` : null,
      ].filter((message): message is string => message !== null);
      return jsonResponse({
        error: `The invitation could not be completed: ${completionError.message}${cleanupErrors.length ? `; ${cleanupErrors.join("; ")}` : ""}`,
      }, 500);
    }

    return jsonResponse({ invitation: completion }, 201);
  } catch (error) {
    return jsonResponse({
      error: error instanceof Error ? error.message : "The staff invitation failed.",
    }, 500);
  }
});
