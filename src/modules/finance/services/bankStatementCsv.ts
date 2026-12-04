import { parseCsvTable } from "../../../shared/utilities/csv";

export interface BankStatementLineInput {
  transaction_date: string;
  description: string;
  reference: string | null;
  amount_kes: number;
  item_type: "deposit" | "withdrawal";
}

function isRealIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

export function parseBankStatementCsv(csv: string): BankStatementLineInput[] {
  const rows = parseCsvTable(csv.replace(/^\uFEFF/, ""));
  if (rows.length < 2) throw new Error("CSV must include headers and at least one statement line.");

  const headers = rows[0].map((header) => header.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  const headerIndexes = new Map<string, number>();
  headers.forEach((header, index) => {
    if (!header) throw new Error(`CSV header column ${index + 1} is blank.`);
    if (headerIndexes.has(header)) throw new Error(`CSV contains a duplicate '${header}' column.`);
    headerIndexes.set(header, index);
  });

  const requiredHeaders = ["transaction_date", "description", "amount_kes", "item_type"];
  const missingHeaders = requiredHeaders.filter((header) => !headerIndexes.has(header));
  if (missingHeaders.length) {
    throw new Error(`CSV is missing required columns: ${missingHeaders.join(", ")}.`);
  }
  if (rows.length - 1 > 500) throw new Error("Import no more than 500 statement lines at a time.");

  return rows.slice(1).map((cells, rowIndex) => {
    if (cells.length > headers.length && cells.slice(headers.length).some((cell) => cell.trim())) {
      throw new Error(`CSV row ${rowIndex + 2} has more values than the header.`);
    }
    const value = (name: string) => cells[headerIndexes.get(name) ?? -1]?.trim() ?? "";
    const transactionDate = value("transaction_date");
    const description = value("description");
    const rawAmount = value("amount_kes");
    const amountKes = Number(rawAmount);
    const itemType = value("item_type").toLowerCase();
    const reference = value("reference");

    if (!isRealIsoDate(transactionDate)) {
      throw new Error(`CSV row ${rowIndex + 2} needs a real YYYY-MM-DD transaction_date.`);
    }
    if (!description || description.length > 500) {
      throw new Error(`CSV row ${rowIndex + 2} needs a description of at most 500 characters.`);
    }
    if (!/^\d+(?:\.\d{1,2})?$/.test(rawAmount) || !Number.isFinite(amountKes) || amountKes <= 0) {
      throw new Error(`CSV row ${rowIndex + 2} needs a positive amount_kes with no more than two decimals.`);
    }
    if (itemType !== "deposit" && itemType !== "withdrawal") {
      throw new Error(`CSV row ${rowIndex + 2} item_type must be deposit or withdrawal.`);
    }
    if (reference.length > 120) {
      throw new Error(`CSV row ${rowIndex + 2} reference must not exceed 120 characters.`);
    }

    return {
      transaction_date: transactionDate,
      description,
      reference: reference || null,
      amount_kes: amountKes,
      item_type: itemType,
    };
  });
}
