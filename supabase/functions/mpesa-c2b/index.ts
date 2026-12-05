import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

serve(async (req) => {
  try {
    if (req.method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405);
    const url = new URL(req.url);
    const tenantId = url.searchParams.get("tenant_id");
    const callbackToken = url.searchParams.get("token");
    const expectedSecret = Deno.env.get("MPESA_CALLBACK_SECRET");
    const mpesaEnv = Deno.env.get("MPESA_ENVIRONMENT") ?? "sandbox";

    if (!tenantId) return jsonResponse({ error: "Missing tenant_id" }, 400);
    if (mpesaEnv === "production" && !expectedSecret) {
      return jsonResponse({ error: "MPESA_CALLBACK_SECRET must be configured in production" }, 503);
    }
    if (expectedSecret && callbackToken !== expectedSecret) {
      return jsonResponse({ error: "Invalid callback verification token" }, 401);
    }

    const rawText = await req.text();
    const payload = JSON.parse(rawText);
    const admin = createServiceClient();
    const receipt = String(payload.TransID ?? payload.BillRefNumber ?? "");
    const accountReference = String(payload.BillRefNumber ?? payload.AccountReference ?? "");
    const amount = Number(payload.TransAmount ?? payload.amount_kes ?? 0);
    const phone = String(payload.MSISDN ?? payload.PayerPhone ?? "");
    const isConfirmation =
      url.searchParams.get("type") === "confirmation"
      || /Confirmation/i.test(url.pathname)
      || Boolean(payload.TransID);

    if (!accountReference || !Number.isFinite(amount) || amount <= 0) {
      await admin.from("payment_exception_logs").insert({
        tenant_id: tenantId,
        provider: "mpesa_daraja",
        exception_type: "malformed_c2b_payload",
        external_reference: receipt || null,
        amount_kes: amount > 0 ? amount : null,
        payer_phone: phone || null,
        raw_payload_json: payload,
      });
      return jsonResponse({ ResultCode: 1, ResultDesc: "Rejected" });
    }

    const { data: student, error: studentError } = await admin
      .from("students")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("admission_number", accountReference)
      .maybeSingle();

    if (studentError) return jsonResponse({ error: "Unable to verify C2B account reference." }, 500);

    if (!student) {
      await admin.from("payment_exception_logs").insert({
        tenant_id: tenantId,
        provider: "mpesa_daraja",
        exception_type: "unmatched_c2b_account",
        external_reference: receipt,
        amount_kes: amount,
        payer_phone: phone,
        raw_payload_json: payload,
      });
      return isConfirmation
        ? jsonResponse({ ResultCode: 1, ResultDesc: "Unmatched account reference" })
        : jsonResponse({ ResultCode: 1, ResultDesc: "Account reference not found" });
    }

    if (!isConfirmation) {
      return jsonResponse({ ResultCode: 0, ResultDesc: "Accepted" });
    }

    const idempotencyKey = `C2B-${tenantId.slice(0, 8)}-${receipt}`;
    const settlement = await admin.rpc("settle_verified_student_payment", {
      p_tenant_id: tenantId,
      p_student_id: student.id,
      p_provider: "mpesa_daraja",
      p_channel: "c2b",
      p_external_receipt: receipt,
      p_idempotency_key: idempotencyKey,
      p_amount_kes: amount,
      p_payer_phone: phone,
      p_callback_hash: null,
    });

    if (settlement.error) {
      await admin.from("payment_exception_logs").insert({
        tenant_id: tenantId,
        provider: "mpesa_daraja",
        exception_type: "c2b_settlement_failed",
        external_reference: receipt,
        amount_kes: amount,
        payer_phone: phone,
        raw_payload_json: payload,
        resolution_notes: settlement.error.message,
      });
      return jsonResponse({ ResultCode: 1, ResultDesc: "Settlement rejected" });
    }

    return jsonResponse({ ResultCode: 0, ResultDesc: "Accepted", settlement: settlement.data });
  } catch (error) {
    return jsonResponse({
      ResultCode: 1,
      ResultDesc: error instanceof Error ? error.message : "C2B processing failure",
    });
  }
});
