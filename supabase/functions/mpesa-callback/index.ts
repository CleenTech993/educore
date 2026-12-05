import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

serve(async (req) => {
  try {
    const url = new URL(req.url);
    const tenantId = url.searchParams.get("tenant_id");
    const callbackToken = url.searchParams.get("token");
    const expectedSecret = Deno.env.get("MPESA_CALLBACK_SECRET");
    const mpesaEnv = Deno.env.get("MPESA_ENVIRONMENT") ?? "sandbox";

    if (mpesaEnv === "production" && !expectedSecret) {
      return jsonResponse({ error: "MPESA_CALLBACK_SECRET must be configured in production" }, 503);
    }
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

    const transactionId = url.searchParams.get("transaction_id");
    const transactionQuery = admin
      .from("payment_transactions")
      .select("*")
      .eq("tenant_id", tenantId);
    const transactionLookup = transactionId
      ? await transactionQuery.eq("id", transactionId).maybeSingle()
      : await transactionQuery.eq("checkout_request_id", checkoutId).maybeSingle();
    if (transactionLookup.error) return jsonResponse({ error: "Unable to look up the M-Pesa transaction." }, 500);
    const tx = transactionLookup.data;

    if (!tx) return jsonResponse({ error: "Transaction not found" }, 404);
    if (tx.checkout_request_id && tx.checkout_request_id !== checkoutId) {
      return jsonResponse({ error: "M-Pesa callback does not match the transaction request." }, 409);
    }

    if (tx.status === "completed") {
      return jsonResponse({ ResultCode: 0, ResultDesc: "Completed transaction replay acknowledged" });
    }

    if (resultCode !== 0) {
      const { error: updateError } = await admin
        .from("payment_transactions")
        .update({ status: "failed", raw_result_desc: stkCallback.ResultDesc, callback_payload_hash: payloadHash })
        .eq("id", tx.id)
        .neq("status", "completed");
      if (updateError) return jsonResponse({ error: "Unable to record the failed M-Pesa callback." }, 500);
      return jsonResponse({ ResultCode: 0, ResultDesc: "Failure acknowledged" });
    }

    const items: Array<{ Name: string; Value?: unknown }> = stkCallback.CallbackMetadata?.Item ?? [];
    const getItem = (name: string) => items.find((i) => i.Name === name)?.Value;
    const receipt = String(getItem("MpesaReceiptNumber") ?? "");
    const amount = Number(getItem("Amount") ?? tx.amount_kes);
    const phone = String(getItem("PhoneNumber") ?? tx.payer_phone ?? "");

    // Invoke idempotent PostgreSQL transactional settlement function
    const settlementResult = tx.admission_application_id
      ? await admin.rpc("settle_verified_admission_fee_payment", {
          p_tenant_id: tenantId,
          p_application_id: tx.admission_application_id,
          p_transaction_id: tx.id,
          p_external_receipt: receipt,
          p_amount_kes: amount,
          p_payer_phone: phone,
          p_callback_hash: payloadHash,
        })
      : tx.student_id
        ? await admin.rpc("settle_verified_student_payment", {
            p_tenant_id: tenantId,
            p_student_id: tx.student_id,
            p_provider: "mpesa_daraja",
            p_channel: "stk_push",
            p_external_receipt: receipt,
            p_idempotency_key: tx.idempotency_key,
            p_amount_kes: amount,
            p_payer_phone: phone,
            p_callback_hash: payloadHash,
          })
        : { data: null, error: new Error("Payment transaction has no student or admission application.") };
    const { data: settlement, error: settleErr } = settlementResult;

    if (settleErr) return jsonResponse({ error: settleErr.message }, 500);

    return jsonResponse({ ResultCode: 0, ResultDesc: "Accepted", settlement });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Callback processing failure" }, 500);
  }
});
