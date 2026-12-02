import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

serve(async (req) => {
  try {
    const url = new URL(req.url);
    const tenantId = url.searchParams.get("tenant_id");
    const callbackToken = url.searchParams.get("token");
    const expectedSecret = Deno.env.get("MPESA_CALLBACK_SECRET");

    if (expectedSecret && callbackToken !== expectedSecret) {
      return jsonResponse({ error: "Invalid callback verification token" }, 401);
    }
    if (!tenantId) return jsonResponse({ error: "Missing tenant_id" }, 400);

    const rawText = await req.text();
    const payload = JSON.parse(rawText);
    const stkCallback = payload?.Body?.stkCallback;
    if (!stkCallback) return jsonResponse({ error: "Malformed Daraja callback" }, 400);

    const checkoutId = stkCallback.CheckoutRequestID as string;
    const resultCode = Number(stkCallback.ResultCode);
    const admin = createServiceClient();

    // Compute callback payload SHA-256 hash for tamper auditability
    const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rawText));
    const payloadHash = Array.from(new Uint8Array(hashBuffer)).map((b) => b.toString(16).padStart(2, "0")).join("");

    const { data: tx } = await admin
      .from("payment_transactions")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("checkout_request_id", checkoutId)
      .single();

    if (!tx) return jsonResponse({ error: "Transaction not found" }, 404);

    if (resultCode !== 0) {
      await admin
        .from("payment_transactions")
        .update({ status: "failed", raw_result_desc: stkCallback.ResultDesc, callback_payload_hash: payloadHash })
        .eq("id", tx.id);
      return jsonResponse({ ResultCode: 0, ResultDesc: "Failure acknowledged" });
    }

    const items: Array<{ Name: string; Value?: unknown }> = stkCallback.CallbackMetadata?.Item ?? [];
    const getItem = (name: string) => items.find((i) => i.Name === name)?.Value;
    const receipt = String(getItem("MpesaReceiptNumber") ?? "");
    const amount = Number(getItem("Amount") ?? tx.amount_kes);
    const phone = String(getItem("PhoneNumber") ?? tx.payer_phone ?? "");

    // Invoke idempotent PostgreSQL transactional settlement function
    const { data: settlement, error: settleErr } = await admin.rpc("settle_verified_student_payment", {
      p_tenant_id: tenantId,
      p_student_id: tx.student_id,
      p_provider: "mpesa_daraja",
      p_channel: "stk_push",
      p_external_receipt: receipt,
      p_idempotency_key: tx.idempotency_key,
      p_amount_kes: amount,
      p_payer_phone: phone,
      p_callback_hash: payloadHash,
    });

    if (settleErr) return jsonResponse({ error: settleErr.message }, 500);

    return jsonResponse({ ResultCode: 0, ResultDesc: "Accepted", settlement });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Callback processing failure" }, 500);
  }
});
