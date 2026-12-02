export interface PaymentInitiationRequest {
  tenantId: string;
  studentId: string;
  phoneNumber: string;
  amountKes: number;
  accountReference: string;
  idempotencyKey: string;
}

export interface PaymentInitiationResponse {
  initiated: boolean;
  checkoutRequestId?: string;
  transactionId?: string;
  message: string;
  configurationRequired?: string[];
}

export interface PaymentProviderAdapter {
  readonly providerCode: string;
  initiatePayment(request: PaymentInitiationRequest): Promise<PaymentInitiationResponse>;
}

export interface NotificationDispatchRequest {
  tenantId: string;
  channel: "in_app" | "email" | "sms";
  recipientUserId?: string;
  recipientContact?: string;
  subject?: string;
  body: string;
}

export interface NotificationDispatchResult {
  queued: boolean;
  delivered: boolean;
  providerName?: string;
  errorMessage?: string;
}

export interface AiInsightResult<T> {
  advisoryOnly: true;
  requiresHumanReview: true;
  generatedAt: string;
  findings: T[];
  disclaimer: string;
}

export function normalizeKenyanPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 10) {
    return `254${digits.slice(1)}`;
  }
  if (digits.startsWith("254") && digits.length === 12) {
    return digits;
  }
  if ((digits.startsWith("7") || digits.startsWith("1")) && digits.length === 9) {
    return `254${digits}`;
  }
  throw new Error("Invalid Kenyan phone number. Expected 07XXXXXXXX, 01XXXXXXXX, or 254XXXXXXXXX.");
}
