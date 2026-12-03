export interface MpesaStkPayloadInput {
  paymentMethod: "paybill" | "buygoods";
  shortcode: string;
  password: string;
  timestamp: string;
  amount: number;
  payerPhone: string;
  callbackUrl: string;
  accountReference: string;
  transactionDescription: string;
}

export function buildMpesaStkPayload(input: MpesaStkPayloadInput) {
  return {
    BusinessShortCode: input.shortcode,
    Password: input.password,
    Timestamp: input.timestamp,
    TransactionType: input.paymentMethod === "paybill" ? "CustomerPayBillOnline" : "CustomerBuyGoodsOnline",
    Amount: input.amount,
    PartyA: input.payerPhone,
    PartyB: input.shortcode,
    PhoneNumber: input.payerPhone,
    CallBackURL: input.callbackUrl,
    AccountReference: input.accountReference,
    TransactionDesc: input.transactionDescription,
  };
}
