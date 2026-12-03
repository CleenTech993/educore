import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

type PaymentMethod = "paybill" | "buygoods";
type Environment = "sandbox" | "production";

interface ConfigureRequest {
  action: "status" | "save";
  tenant_id: string;
  payment_method?: PaymentMethod;
  environment?: Environment;
  business_shortcode?: string;
  consumer_key?: string;
  consumer_secret?: string;
  passkey?: string;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  let authenticated: Awaited<ReturnType<typeof authenticateRequest>>;
  try {
    authenticated = await authenticateRequest(req);
  } catch {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  const { user } = authenticated;
  try {
    const body = (await req.json()) as ConfigureRequest;
    if (!body.tenant_id || !["status", "save"].includes(body.action)) {
      return jsonResponse({ error: "Invalid M-Pesa configuration request." }, 400);
    }

    const admin = createServiceClient();
    const { data: hasPermission, error: permissionError } = await admin.rpc("has_permission_check", {
      p_tenant_id: body.tenant_id,
      p_user_id: user.id,
      p_permission: "institution.settings.update",
    });
    if (permissionError) {
      return jsonResponse({ error: "Unable to verify institution settings permission." }, 500);
    }
    if (!hasPermission) return jsonResponse({ error: "Forbidden" }, 403);

    if (body.action === "status") {
      const { data, error } = await admin
        .from("payment_provider_configs")
        .select("payment_method, environment, business_shortcode, vault_secret_ref")
        .eq("tenant_id", body.tenant_id)
        .eq("provider", "mpesa_daraja")
        .eq("is_active", true);
      if (error) return jsonResponse({ error: "Unable to load M-Pesa configuration status." }, 500);

      return jsonResponse({
        profiles: (data ?? []).map((profile) => ({
          payment_method: profile.payment_method,
          environment: profile.environment,
          business_shortcode: profile.business_shortcode,
          configured: Boolean(profile.vault_secret_ref),
        })),
      });
    }

    if (
      !body.payment_method ||
      !["paybill", "buygoods"].includes(body.payment_method) ||
      !body.environment ||
      !["sandbox", "production"].includes(body.environment) ||
      !body.business_shortcode?.trim() ||
      !/^\d{1,32}$/.test(body.business_shortcode.trim()) ||
      !body.consumer_key?.trim() ||
      body.consumer_key.trim().length > 1024 ||
      !body.consumer_secret?.trim() ||
      body.consumer_secret.trim().length > 4096 ||
      !body.passkey?.trim() ||
      body.passkey.trim().length > 4096
    ) {
      return jsonResponse({ error: "Complete every credential field before saving this payment profile." }, 400);
    }

    const { error: saveError } = await admin.rpc("store_mpesa_provider_config", {
      p_tenant_id: body.tenant_id,
      p_actor_user_id: user.id,
      p_payment_method: body.payment_method,
      p_environment: body.environment,
      p_business_shortcode: body.business_shortcode.trim(),
      p_consumer_key: body.consumer_key.trim(),
      p_consumer_secret: body.consumer_secret.trim(),
      p_passkey: body.passkey.trim(),
    });
    if (saveError) {
      const message = saveError.message.includes("Forbidden")
        ? "Forbidden"
        : "Unable to save the M-Pesa credentials securely.";
      return jsonResponse({ error: message }, message === "Forbidden" ? 403 : 500);
    }

    return jsonResponse({ saved: true, payment_method: body.payment_method });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "M-Pesa configuration request failed." }, 500);
  }
});
