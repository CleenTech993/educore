import { describe, expect, it } from "vitest";
import { parseBankStatementCsv } from "../../src/modules/finance/services/bankStatementCsv";

describe("bank statement CSV import", () => {
  it("parses quoted descriptions, optional references, and valid line types", () => {
    const lines = parseBankStatementCsv(
      "\uFEFFtransaction_date,description,reference,amount_kes,item_type\r\n" +
      '2026-11-02,"Fee deposit, M-Pesa",MPESA-8821,1250.50,deposit\r\n' +
      "2026-11-03,Bank charge,,35,withdrawal"
    );

    expect(lines).toEqual([
      {
        transaction_date: "2026-11-02",
        description: "Fee deposit, M-Pesa",
        reference: "MPESA-8821",
        amount_kes: 1250.5,
        item_type: "deposit",
      },
      {
        transaction_date: "2026-11-03",
        description: "Bank charge",
        reference: null,
        amount_kes: 35,
        item_type: "withdrawal",
      },
    ]);
  });

  it("rejects malformed or invalid financial values with the source row", () => {
    expect(() => parseBankStatementCsv(
      "transaction_date,description,amount_kes,item_type\n2026-02-30,Fee,100,deposit"
    )).toThrow(/row 2.*real YYYY-MM-DD/i);
    expect(() => parseBankStatementCsv(
      "transaction_date,description,amount_kes,item_type\n2026-02-28,Fee,-100,deposit"
    )).toThrow(/row 2.*positive amount_kes/i);
    expect(() => parseBankStatementCsv(
      "transaction_date,description,amount_kes,item_type\n2026-02-28,Fee,100,refund"
    )).toThrow(/row 2.*deposit or withdrawal/i);
  });
});
