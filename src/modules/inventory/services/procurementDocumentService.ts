import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Institution } from "../../../core/tenancy/types";

export async function buildProcurementPdf(params: {
  institution: Institution;
  title: string;
  referenceNumber: string;
  snapshot: Record<string, unknown>;
}): Promise<Blob> {
  const document = new jsPDF();
  const { institution, snapshot } = params;
  const pageWidth = document.internal.pageSize.getWidth();
  const primaryColor = institution.branding.primaryColor || "#1E3A8A";

  document.setFont("helvetica", "bold");
  document.setFontSize(15);
  document.setTextColor(primaryColor);
  document.text(institution.name, 14, 18, { maxWidth: pageWidth - 28 });
  document.setFont("helvetica", "normal");
  document.setFontSize(8);
  document.setTextColor("#475569");
  const address = [
    institution.physicalAddress,
    institution.postalAddress ? `P.O. Box ${institution.postalAddress}` : "",
    institution.county,
    institution.email,
    institution.phone,
  ].filter(Boolean).join(" · ");
  document.text(document.splitTextToSize(address, pageWidth - 28), 14, 25);
  document.setDrawColor(primaryColor);
  document.line(14, 34, pageWidth - 14, 34);

  document.setFont("helvetica", "bold");
  document.setFontSize(12);
  document.setTextColor("#0F172A");
  document.text(params.title.toUpperCase(), 14, 43);
  document.setFont("helvetica", "normal");
  document.setFontSize(8);
  document.text(`Reference: ${params.referenceNumber}`, 14, 49);
  document.text(`Generated: ${new Date().toLocaleString("en-KE")}`, pageWidth - 14, 49, { align: "right" });

  const details = Object.entries(snapshot)
    .filter(([key]) => !["lines", "suppliers", "quotations", "members", "evaluations", "receipts"].includes(key))
    .map(([key, value]) => [
      key.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()),
      typeof value === "string" || typeof value === "number" || typeof value === "boolean"
        ? String(value)
        : JSON.stringify(value ?? ""),
    ]);

  autoTable(document, {
    startY: 55,
    head: [["Field", "Details"]],
    body: details,
    theme: "grid",
    headStyles: { fillColor: [30, 58, 138] },
    styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak" },
    columnStyles: { 0: { cellWidth: 48 }, 1: { cellWidth: "auto" } },
    margin: { left: 14, right: 14 },
  });

  const sections = ["lines", "suppliers", "quotations", "members", "evaluations", "receipts"] as const;
  let startY = (document as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 55;
  for (const section of sections) {
    const records = snapshot[section];
    if (!Array.isArray(records) || records.length === 0) continue;
    const rows = records.map((item) => {
      if (typeof item !== "object" || item === null) return [String(item)];
      return Object.entries(item as Record<string, unknown>).map(([key, value]) =>
        `${key.replace(/_/g, " ")}: ${typeof value === "string" ? value : JSON.stringify(value ?? "")}`
      ).join("\n");
    });
    autoTable(document, {
      startY: startY + 8,
      head: [[section.replace(/_/g, " ").toUpperCase()]],
      body: rows.map((row) => [row]),
      theme: "striped",
      headStyles: { fillColor: [51, 65, 85] },
      styles: { fontSize: 7.5, cellPadding: 2, overflow: "linebreak" },
      margin: { left: 14, right: 14 },
    });
    startY = (document as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? startY + 12;
  }

  const finalY = (document as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 65;
  document.setFont("helvetica", "bold");
  document.setFontSize(9);
  document.text("Prepared by:", 14, Math.min(finalY + 14, 270));
  document.setFont("helvetica", "normal");
  document.text("_______________________________", 14, Math.min(finalY + 23, 279));
  document.text("Authorized signature", 14, Math.min(finalY + 28, 284));

  return document.output("blob");
}
