import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";
import { buildMpesaStkPayload } from "../_shared/mpesaStkPayload.ts";

interface StkRequest {
  tenant_id: string;
  student_id?: string;
  admission_application_id?: string;
  phone_number: string;
  amount_kes?: number;
  account_reference: string;
  idempotency_key: string;
  payment_method?: "paybill" | "buygoods";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { user } = await authenticateRequest(req);
    const admin = createServiceClient();
    const body = (await req.json()) as StkRequest;

    if (
      !body.tenant_id ||
      Boolean(body.student_id) === Boolean(body.admission_application_id) ||
      !body.phone_number ||
      !body.idempotency_key ||
      (body.payment_method && !["paybill", "buygoods"].includes(body.payment_method))
    ) {
      return jsonResponse({ error: "Invalid STK push request parameters" }, 400);
    }
    const paymentMethod = body.payment_method ?? "paybill";
    let student: { id: string; user_id: string | null; admission_number: string } | null = null;
    let admissionApplication: {
      id: string;
      application_number: string;
      status: string;
      admission_fee_required: boolean;
      admission_fee_amount_kes: number;
      admission_fee_paid: boolean;
    } | null = null;
    let chargeAmount: number;
    let accountReference: string;
    let transactionDescription: string;
    let admissionFeeTransactionId: string | null = null;

    if (body.student_id) {
      const { data, error } = await admin
        .from("students")
        .select("id, user_id, admission_number")
        .eq("tenant_id", body.tenant_id)
        .eq("id", body.student_id)
        .single();
      if (error || !data) return jsonResponse({ error: "Student not found in institution" }, 404);
      student = data;
      if (student.user_id !== user.id) {
        const { data: hasPerm, error: permissionError } = await admin.rpc("has_permission_check", {
          p_tenant_id: body.tenant_id,
          p_user_id: user.id,
          p_permission: "finance.invoices.manage",
        });
        if (permissionError) return jsonResponse({ error: "Unable to verify finance permission." }, 500);
        if (!hasPerm) return jsonResponse({ error: "Forbidden" }, 403);
      }
      if (typeof body.amount_kes !== "number" || !Number.isFinite(body.amount_kes) || body.amount_kes <= 0) {
        return jsonResponse({ error: "Payment amount must be greater than KES 0." }, 400);
      }
      chargeAmount = body.amount_kes;
      accountReference = body.account_reference || student.admission_number;
      transactionDescription = `Fee Payment ${student.admission_number}`;
    } else {
      const applicationId = body.admission_application_id;
      if (!applicationId) return jsonResponse({ error: "Admission application ID is required." }, 400);
      const { data: hasPerm, error: permissionError } = await admin.rpc("has_permission_check", {
        p_tenant_id: body.tenant_id,
        p_user_id: user.id,
        p_permission: "finance.invoices.manage",
      });
      if (permissionError) return jsonResponse({ error: "Unable to verify finance permission." }, 500);
      if (!hasPerm) return jsonResponse({ error: "Forbidden" }, 403);

      const { data, error } = await admin
        .from("admission_applications")
        .select("id, application_number, status, admission_fee_required, admission_fee_amount_kes, admission_fee_paid")
        .eq("tenant_id", body.tenant_id)
        .eq("id", applicationId)
        .single();
      if (error || !data) return jsonResponse({ error: "Admission application not found." }, 404);
      admissionApplication = data;
      if (
        !admissionApplication.admission_fee_required ||
        admissionApplication.admission_fee_paid ||
        Number(admissionApplication.admission_fee_amount_kes) <= 0 ||
        ["enrolled", "rejected", "withdrawn"].includes(admissionApplication.status)
      ) {
        return jsonResponse({ error: "This application is not eligible for an admission-fee payment." }, 409);
      }
      const { data: pendingTransactions, error: pendingError } = await admin
        .from("payment_transactions")
        .select("id")
        .eq("tenant_id", body.tenant_id)
        .eq("admission_application_id", admissionApplication.id)
        .in("status", ["initiated", "pending"])
        .limit(1);
      if (pendingError) return jsonResponse({ error: "Unable to verify pending admission-fee payments." }, 500);
      if (pendingTransactions?.length) {
        return jsonResponse({ error: "An admission-fee STK request is already pending for this application." }, 409);
      }
      chargeAmount = Number(admissionApplication.admission_fee_amount_kes);
      accountReference = admissionApplication.application_number;
      transactionDescription = `Admission Fee ${admissionApplication.application_number}`;
    }

    // Normalize Kenyan phone format to 2547XXXXXXXX
    const normalizedPhone = body.phone_number.replace(/\D/g, "").replace(/^0/, "254");
    if (!/^254[17]\d{8}$/.test(normalizedPhone)) {
      return jsonResponse({ error: "Phone number must be a valid Kenyan Safaricom/Airtel number" }, 400);
    }

    const { data: config, error: configError } = await admin.rpc("get_mpesa_provider_config", {
      p_tenant_id: body.tenant_id,
      p_payment_method: paymentMethod,
    });
    if (configError) return jsonResponse({ error: "Unable to load the institution M-Pesa profile." }, 500);
    if (!config) {
      return jsonResponse({
        error: `This institution has not configured M-Pesa ${paymentMethod === "paybill" ? "PayBill" : "Buy Goods"}.`,
        configuration_required: ["consumer_key", "consumer_secret", "business_shortcode", "passkey"],
      }, 503);
    }

    const consumerKey = config.consumer_key as string;
    const consumerSecret = config.consumer_secret as string;
    const shortcode = config.business_shortcode as string;
    const passkey = config.passkey as string;
    const callbackBase = Deno.env.get("SUPABASE_URL");

    if (!consumerKey || !consumerSecret || !shortcode || !passkey || !callbackBase) {
      return jsonResponse({ error: "The institution M-Pesa profile is incomplete." }, 503);
    }

    const baseUrl = config.environment === "production" ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
    const authRes = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
      headers: { Authorization: `Basic ${btoa(`${consumerKey}:${consumerSecret}`)}` },
    });
    const authData = await authRes.json();
    if (!authData.access_token) {
      return jsonResponse({ error: "Failed to authenticate with M-Pesa Daraja OAuth" }, 502);
    }

    const timestamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
    const password = btoa(`${shortcode}${passkey}${timestamp}`);
    const callbackUrl = new URL(`${callbackBase}/functions/v1/mpesa-callback`);
    callbackUrl.searchParams.set("tenant_id", body.tenant_id);
    const callbackSecret = Deno.env.get("MPESA_CALLBACK_SECRET");
    if (callbackSecret) callbackUrl.searchParams.set("token", callbackSecret);

    if (admissionApplication) {
      const { data: reservedTransactionId, error: reserveError } = await admin.rpc(
        "reserve_admission_fee_stk_payment",
        {
          p_tenant_id: body.tenant_id,
          p_application_id: admissionApplication.id,
          p_idempotency_key: body.idempotency_key,
          p_payer_phone: normalizedPhone,
          p_account_reference: accountReference,
        }
      );
      if (reserveError) {
        const isConflict = /already pending|not eligible|already paid/i.test(reserveError.message);
        return jsonResponse(
          isConflict
            ? { error: reserveError.message }
            : { error: "Unable to reserve the admission-fee payment. Contact Finance before retrying." },
          isConflict ? 409 : 500
        );
      }
      if (!reservedTransactionId) {
        return jsonResponse({ error: "Unable to reserve the admission-fee payment. Contact Finance before retrying." }, 500);
      }
      admissionFeeTransactionId = reservedTransactionId;
      callbackUrl.searchParams.set("transaction_id", admissionFeeTransactionId);
    }

    let stkJson;
    try {
      const stkRes = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${authData.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(
          buildMpesaStkPayload({
            paymentMethod,
            shortcode,
            password,
            timestamp,
            amount: Math.round(chargeAmount),
            payerPhone: normalizedPhone,
            callbackUrl: callbackUrl.toString(),
            accountReference,
            transactionDescription,
          })
        ),
      });
      stkJson = await stkRes.json();
    } catch (error) {
      if (admissionFeeTransactionId) {
        const { error: updateError } = await admin
          .from("payment_transactions")
          .update({ status: "failed", raw_result_desc: "Unable to complete the STK request." })
          .eq("tenant_id", body.tenant_id)
          .eq("id", admissionFeeTransactionId);
        if (updateError) {
          return jsonResponse({ error: "The STK request failed and its payment record could not be updated. Contact Finance." }, 500);
        }
      }
      throw error;
    }

    // Balance is NEVER updated until a server-verified callback arrives.
    if (admissionFeeTransactionId) {
      const { data: tx, error: txError } = await admin
        .from("payment_transactions")
        .update({
          checkout_request_id: stkJson.CheckoutRequestID ?? null,
          merchant_request_id: stkJson.MerchantRequestID ?? null,
          status: stkJson.ResponseCode === "0" ? "pending" : "failed",
          raw_result_desc: stkJson.ResponseDescription ?? stkJson.errorMessage,
        })
        .eq("tenant_id", body.tenant_id)
        .eq("id", admissionFeeTransactionId)
        .eq("status", "initiated")
        .select("id")
        .maybeSingle();
      if (txError) return jsonResponse({ error: "Unable to update the admission-fee STK request. Contact Finance." }, 500);
      if (!tx) {
        const { data: currentTransaction, error: readError } = await admin
          .from("payment_transactions")
          .select("id, status")
          .eq("tenant_id", body.tenant_id)
          .eq("id", admissionFeeTransactionId)
          .single();
        if (readError) return jsonResponse({ error: "Unable to verify the admission-fee STK request. Contact Finance." }, 500);
        return jsonResponse({
          initiated: stkJson.ResponseCode === "0" && currentTransaction.status !== "failed",
          checkout_request_id: stkJson.CheckoutRequestID,
          transaction_id: currentTransaction.id,
          message: stkJson.CustomerMessage ?? stkJson.ResponseDescription,
        });
      }
      return jsonResponse({
        initiated: stkJson.ResponseCode === "0",
        checkout_request_id: stkJson.CheckoutRequestID,
        transaction_id: tx.id,
        message: stkJson.CustomerMessage ?? stkJson.ResponseDescription,
      });
    }

    const { data: tx, error: txError } = await admin
      .from("payment_transactions")
      .insert({
        tenant_id: body.tenant_id,
        student_id: student?.id ?? null,
        provider: "mpesa_daraja",
        transaction_channel: "stk_push",
        checkout_request_id: stkJson.CheckoutRequestID ?? null,
        merchant_request_id: stkJson.MerchantRequestID ?? null,
        idempotency_key: body.idempotency_key,
        payer_phone: normalizedPhone,
        account_reference: accountReference,
        amount_kes: chargeAmount,
        status: stkJson.ResponseCode === "0" ? "pending" : "failed",
        raw_result_desc: stkJson.ResponseDescription ?? stkJson.errorMessage,
      })
      .select()
      .single();

    if (txError) return jsonResponse({ error: "Unable to record the STK request. Contact Finance before retrying." }, 500);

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
