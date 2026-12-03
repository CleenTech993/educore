import { describe, expect, it } from "vitest";
import { buildMpesaStkPayload } from "../../supabase/functions/_shared/mpesaStkPayload";

describe("buildMpesaStkPayload", () => {
  it.each([
    ["paybill", "CustomerPayBillOnline"],
    ["buygoods", "CustomerBuyGoodsOnline"],
  ] as const)("builds the %s payload with payer as Party A and merchant as Party B", (paymentMethod, transactionType) => {
    const payload = buildMpesaStkPayload({
      paymentMethod,
      shortcode: "123456",
      password: "encoded-password",
      timestamp: "20250601123456",
      amount: 1250,
      payerPhone: "254712345678",
      callbackUrl: "https://example.supabase.co/functions/v1/mpesa-callback?tenant_id=tenant",
      accountReference: "ADM-001",
      transactionDescription: "Fee Payment ADM-001",
    });

    expect(payload.TransactionType).toBe(transactionType);
    expect(payload.PartyA).toBe("254712345678");
    expect(payload.PartyB).toBe("123456");
    expect(payload.BusinessShortCode).toBe("123456");
  });
});
