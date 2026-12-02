import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

interface StkRequest {
  tenant_id: string;
  student_id: string;
  phone_number: string;
  amount_kes: number;
  account_reference: string;
  idempotency_key: string;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { user } = await authenticateRequest(req);
    const admin = createServiceClient();
    const body = (await req.json()) as StkRequest;

    if (!body.tenant_id || !body.student_id || body.amount_kes <= 0 || !body.idempotency_key) {
      return jsonResponse({ error: "Invalid STK push request parameters" }, 400);
    }

    // Verify caller is either the student themselves or an authorized finance officer
    const { data: student } = await admin
      .from("students")
      .select("id, user_id, admission_number")
      .eq("tenant_id", body.tenant_id)
      .eq("id", body.student_id)
      .single();

    if (!student) return jsonResponse({ error: "Student not found in institution" }, 404);

    if (student.user_id !== user.id) {
      const { data: hasPerm } = await admin.rpc("has_permission_check", {
        p_tenant_id: body.tenant_id,
        p_user_id: user.id,
        p_permission: "finance.invoices.manage",
      });
      if (!hasPerm) return jsonResponse({ error: "Forbidden" }, 403);
    }

    // Normalize Kenyan phone format to 2547XXXXXXXX
    const normalizedPhone = body.phone_number.replace(/\D/g, "").replace(/^0/, "254");
    if (!/^254[17]\d{8}$/.test(normalizedPhone)) {
      return jsonResponse({ error: "Phone number must be a valid Kenyan Safaricom/Airtel number" }, 400);
    }

    // Read Daraja secrets strictly on server side
    const consumerKey = Deno.env.get("MPESA_CONSUMER_KEY");
    const consumerSecret = Deno.env.get("MPESA_CONSUMER_SECRET");
    const shortcode = Deno.env.get("MPESA_SHORTCODE");
    const passkey = Deno.env.get("MPESA_PASSKEY");
    const callbackBase = Deno.env.get("SUPABASE_URL");
    const mpesaEnv = Deno.env.get("MPESA_ENVIRONMENT") ?? "sandbox";

    if (!consumerKey || !consumerSecret || !shortcode || !passkey) {
      return jsonResponse(
        {
          error: "M-Pesa Daraja credentials are not configured on this server environment.",
          configuration_required: ["MPESA_CONSUMER_KEY", "MPESA_CONSUMER_SECRET", "MPESA_SHORTCODE", "MPESA_PASSKEY"],
        },
        503
      );
    }

    const baseUrl = mpesaEnv === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
    const authRes = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}` },
    });
    const authData = await authRes.json();
    if (!authData.access_token) {
      return jsonResponse({ error: "Failed to authenticate with M-Pesa Daraja OAuth" }, 502);
    }

    const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const password = btoa(`${shortcode}${passkey}${timestamp}`);

    const stkRes = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${authData.access_token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: Math.round(body.amount_kes),
        PartyA: normalizedPhone,
        PartyB: shortcode,
        PhoneNumber: normalizedPhone,
        CallBackURL: `${callbackBase}/functions/v1/mpesa-callback?tenant_id=${body.tenant_id}`,
        AccountReference: body.account_reference || student.admission_number,
        TransactionDesc: `Fee Payment ${student.admission_number}`,
      }),
    });

    const stkJson = await stkRes.json();

    // Persist pending transaction; balance is NEVER updated until server-verified callback arrives!
    const { data: tx } = await admin
      .from("payment_transactions")
      .insert({
        tenant_id: body.tenant_id,
        student_id: body.student_id,
        provider: "mpesa_daraja",
        transaction_channel: "stk_push",
        checkout_request_id: stkJson.CheckoutRequestID ?? null,
        merchant_request_id: stkJson.MerchantRequestID ?? null,
        idempotency_key: body.idempotency_key,
        payer_phone: normalizedPhone,
        account_reference: body.account_reference || student.admission_number,
        amount_kes: body.amount_kes,
        status: stkJson.ResponseCode === "0" ? "pending" : "failed",
        raw_result_desc: stkJson.ResponseDescription ?? stkJson.errorMessage,
      })
      .select()
      .single();

    return jsonResponse({
      initiated: stkJson.ResponseCode === "0",
      checkout_request_id: stkJson.CheckoutRequestID,
      transaction_id: tx?.id,
      message: stkJson.CustomerMessage ?? stkJson.ResponseDescription,
    });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "STK push error" }, 500);
  }
});
