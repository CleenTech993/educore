import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Institution } from "../tenancy/types";

export interface DocumentVerificationMeta {
  referenceNumber: string;
  verificationHash: string;
  issuedAt: string;
}

function buildVerificationHash(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `EDU-${(hash >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

function addInstitutionHeader(
  doc: jsPDF,
  institution: Institution,
  docTitle: string,
  meta: DocumentVerificationMeta
): number {
  doc.setFillColor(institution.branding.primaryColor || "#1E3A8A");
  doc.rect(0, 0, 210, 28, "F");

  doc.setTextColor("#FFFFFF");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(institution.name.toUpperCase(), 14, 13);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    `${institution.county} | ${institution.email} | ${institution.phone}`,
    14,
    20
  );

  doc.setTextColor("#0F172A");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(docTitle, 14, 38);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor("#475569");
  doc.text(`Ref: ${meta.referenceNumber}`, 14, 44);
  doc.text(`Issued: ${new Date(meta.issuedAt).toLocaleDateString("en-KE")}`, 90, 44);
  doc.text(`Verify Code: ${meta.verificationHash}`, 145, 44);

  doc.setDrawColor("#CBD5E1");
  doc.line(14, 47, 196, 47);
  return 54;
}

export function generateAdmissionLetterPdf(params: {
  institution: Institution;
  applicantName: string;
  admissionNumber: string;
  programmeName: string;
  intakeName: string;
  reportingDate: string;
  referenceNumber: string;
}): { blob: Blob; meta: DocumentVerificationMeta } {
  const doc = new jsPDF();
  const issuedAt = new Date().toISOString();
  const meta: DocumentVerificationMeta = {
    referenceNumber: params.referenceNumber,
    verificationHash: buildVerificationHash(`${params.institution.id}:${params.admissionNumber}:${params.referenceNumber}`),
    issuedAt,
  };

  let y = addInstitutionHeader(doc, params.institution, "PROVISIONAL LETTER OF ADMISSION", meta);

  doc.setTextColor("#0F172A");
  doc.setFontSize(10.5);
  doc.text(`Dear ${params.applicantName},`, 14, y);
  y += 8;

  const body = `Following your application for admission, ${params.institution.name} is pleased to offer you admission to pursue ${params.programmeName} for the ${params.intakeName} intake.`;
  const lines = doc.splitTextToSize(body, 182);
  doc.text(lines, 14, y);
  y += lines.length * 6 + 6;

  autoTable(doc, {
    startY: y,
    head: [["Admission Detail", "Assigned Record"]],
    body: [
      ["Student Admission Number", params.admissionNumber],
      ["Programme", params.programmeName],
      ["Intake", params.intakeName],
      ["Expected Reporting Date", params.reportingDate],
      ["Institution Code", params.institution.code],
    ],
    theme: "grid",
    headStyles: { fillColor: [30, 58, 138] },
  });

  const finalY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 50;
  doc.setFontSize(9.5);
  doc.text("Signed electronically by Office of the Registrar.", 14, finalY + 14);
  doc.setFontSize(8);
  doc.setTextColor("#64748B");
  doc.text(
    `Verification: Confirm authenticity at ${params.institution.code} Registrar Portal using ${meta.verificationHash}.`,
    14,
    285
  );

  return { blob: doc.output("blob"), meta };
}

export function generateFeeReceiptPdf(params: {
  institution: Institution;
  studentName: string;
  admissionNumber: string;
  receiptNumber: string;
  amountKes: number;
  channel: string;
  externalRef: string;
  balanceKes: number;
}): { blob: Blob; meta: DocumentVerificationMeta } {
  const doc = new jsPDF();
  const issuedAt = new Date().toISOString();
  const meta: DocumentVerificationMeta = {
    referenceNumber: params.receiptNumber,
    verificationHash: buildVerificationHash(`${params.institution.id}:${params.receiptNumber}:${params.amountKes}`),
    issuedAt,
  };

  const y = addInstitutionHeader(doc, params.institution, "OFFICIAL FEE PAYMENT RECEIPT", meta);

  autoTable(doc, {
    startY: y,
    head: [["Field", "Details"]],
    body: [
      ["Student Name", params.studentName],
      ["Admission Number", params.admissionNumber],
      ["Receipt Number", params.receiptNumber],
      ["Payment Channel", params.channel.toUpperCase()],
      ["Transaction Reference", params.externalRef],
      ["Amount Paid", `KES ${params.amountKes.toLocaleString("en-KE", { minimumFractionDigits: 2 })}`],
      ["Outstanding Balance", `KES ${params.balanceKes.toLocaleString("en-KE", { minimumFractionDigits: 2 })}`],
    ],
    theme: "striped",
    headStyles: { fillColor: [30, 58, 138] },
  });

  return { blob: doc.output("blob"), meta };
}

export function generateTranscriptPdf(params: {
  institution: Institution;
  studentName: string;
  admissionNumber: string;
  programmeName: string;
  units: Array<{ code: string; name: string; score?: number; grade?: string; cbetOutcome?: string }>;
}): { blob: Blob; meta: DocumentVerificationMeta } {
  const doc = new jsPDF();
  const ref = `${params.institution.code}/TRN/${params.admissionNumber.replace(/\W+/g, "")}`;
  const issuedAt = new Date().toISOString();
  const meta: DocumentVerificationMeta = {
    referenceNumber: ref,
    verificationHash: buildVerificationHash(`${params.institution.id}:${ref}:${params.units.length}`),
    issuedAt,
  };

  const y = addInstitutionHeader(doc, params.institution, "OFFICIAL ACADEMIC & COMPETENCY TRANSCRIPT", meta);
  doc.setFontSize(10);
  doc.text(`Learner: ${params.studentName} (${params.admissionNumber})`, 14, y);
  doc.text(`Programme: ${params.programmeName}`, 14, y + 6);

  autoTable(doc, {
    startY: y + 12,
    head: [["Unit Code", "Unit Title", "Score (%)", "Grade", "CBET Outcome"]],
    body: params.units.map((u) => [
      u.code,
      u.name,
      u.score !== undefined ? String(u.score) : "N/A",
      u.grade ?? "-",
      u.cbetOutcome ?? "Not Assessed",
    ]),
    theme: "grid",
    headStyles: { fillColor: [15, 23, 42] },
  });

  return { blob: doc.output("blob"), meta };
}
