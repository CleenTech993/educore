import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { normalizeKenyanPhone, type PaymentInitiationResponse } from "../../../core/integrations/providerAdapters";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";
import type { MpesaPaymentMethod } from "../../institutions/services/mpesaConfigService";

export interface StudentInvoiceRow {
  id: string;
  tenant_id: string;
  student_id: string;
  academic_term_id: string | null;
  invoice_number: string;
  total_amount_kes: number;
  paid_amount_kes: number;
  balance_kes: number;
  status: "unpaid" | "partial" | "paid" | "void";
  due_date: string;
}

export interface StudentPaymentRow {
  id: string;
  tenant_id: string;
  student_id: string;
  receipt_number: string;
  amount_kes: number;
  funding_source: "self" | "mpesa" | "helb" | "cdf_bursary" | "scholarship" | "sponsor" | "bank";
  sponsor_name: string | null;
  is_reversed: boolean;
  paid_at: string;
}

export interface JournalLineInput {
  accountId: string;
  debitKes: number;
  creditKes: number;
}

export function validateDoubleEntryJournal(lines: JournalLineInput[]): { balanced: boolean; totalDebits: number; totalCredits: number } {
  const totalDebits = Math.round(lines.reduce((s, l) => s + l.debitKes, 0) * 100) / 100;
  const totalCredits = Math.round(lines.reduce((s, l) => s + l.creditKes, 0) * 100) / 100;
  return {
    balanced: lines.length >= 2 && totalDebits > 0 && totalDebits === totalCredits,
    totalDebits,
    totalCredits,
  };
}

export function calculateStudentBalanceSummary(
  invoices: Array<{ total_amount_kes: number; status: string }>,
  payments: Array<{ amount_kes: number; is_reversed: boolean }>
) {
  const totalInvoiced = invoices
    .filter((i) => i.status !== "void")
    .reduce((sum, i) => sum + Number(i.total_amount_kes), 0);
  const totalPaid = payments
    .filter((p) => !p.is_reversed)
    .reduce((sum, p) => sum + Number(p.amount_kes), 0);
  return {
    totalInvoiced,
    totalPaid,
    balance: Math.round((totalInvoiced - totalPaid) * 100) / 100,
  };
}

export const listInvoices = (tenantId: string) =>
  fetchTenantRows<StudentInvoiceRow>(tenantId, "student_invoices", "*", { column: "issued_at", ascending: false });

export const listPayments = (tenantId: string) =>
  fetchTenantRows<StudentPaymentRow>(tenantId, "student_payments", "*", { column: "paid_at", ascending: false });

export async function initiateMpesaStkPush(params: {
  tenantId: string;
  studentId?: string;
  applicationId?: string;
  phoneNumber: string;
  amountKes: number;
  accountReference: string;
  paymentMethod?: MpesaPaymentMethod;
}): Promise<PaymentInitiationResponse> {
  assertTenantContext(params.tenantId);
  if (Boolean(params.studentId) === Boolean(params.applicationId)) {
    throw new Error("Provide either a student or an admission application for the STK request.");
  }
  const normalizedPhone = normalizeKenyanPhone(params.phoneNumber);
  if (params.amountKes <= 0) throw new Error("Payment amount must be greater than KES 0.");

  const client = getSupabaseClient();
  const subjectId = params.studentId ?? params.applicationId;
  if (!subjectId) throw new Error("The STK request has no payment subject.");
  const idempotencyKey = `STK-${params.tenantId.slice(0, 8)}-${subjectId.slice(0, 8)}-${Date.now()}`;

  const { data, error } = await client.functions.invoke("mpesa-stk-push", {
    body: {
      tenant_id: params.tenantId,
      student_id: params.studentId,
      admission_application_id: params.applicationId,
      phone_number: normalizedPhone,
      amount_kes: params.amountKes,
      account_reference: params.accountReference,
      idempotency_key: idempotencyKey,
      payment_method: params.paymentMethod ?? "paybill",
    },
  });

  if (error) throw new Error(error.message);
  return {
    initiated: Boolean(data.initiated),
    checkoutRequestId: data.checkout_request_id,
    transactionId: data.transaction_id,
    message: data.message ?? "STK Push request submitted. Balance will update upon verified M-Pesa callback.",
    configurationRequired: data.configuration_required,
  };
}

export async function recordVerifiedNonMpesaPayment(params: {
  tenantId: string;
  studentId: string;
  channel: "bank_deposit" | "helb" | "bursary" | "sponsor" | "cash_office";
  externalReceipt: string;
  amountKes: number;
}): Promise<{ receiptNumber: string }> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("settle_verified_student_payment", {
    p_tenant_id: params.tenantId,
    p_student_id: params.studentId,
    p_provider: params.channel === "bank_deposit" ? "bank_kcb" : params.channel,
    p_channel: params.channel,
    p_external_receipt: params.externalReceipt,
    p_idempotency_key: `MAN-${params.channel}-${params.externalReceipt}`,
    p_amount_kes: params.amountKes,
  });

  if (error) throw new Error(error.message);
  return { receiptNumber: String(data.receipt_number) };
}
