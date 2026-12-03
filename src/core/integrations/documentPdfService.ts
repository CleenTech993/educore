import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Institution } from "../tenancy/types";

export interface DocumentVerificationMeta {
  referenceNumber: string;
  verificationHash: string;
  issuedAt: string;
}

interface InstitutionLogo {
  dataUrl: string;
  format: "PNG";
  width: number;
  height: number;
}

function buildVerificationHash(seed: string): string {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `EDU-${(hash >>> 0).toString(16).toUpperCase().padStart(8, "0")}`;
}

async function loadInstitutionLogo(institution: Institution): Promise<InstitutionLogo | null> {
  const logoUrl = institution.branding.logoUrl;
  if (!logoUrl) return null;

  const response = await fetch(logoUrl);
  if (!response.ok) throw new Error(`Could not load the institution logo (${response.status}).`);
  const blob = await response.blob();
  if (!["image/jpeg", "image/png", "image/webp"].includes(blob.type.split(";")[0].toLowerCase())) {
    throw new Error("The institution logo must be a JPEG, PNG, or WebP image.");
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read the institution logo."));
    };
    reader.onerror = () => reject(new Error("Could not read the institution logo."));
    reader.readAsDataURL(blob);
  });
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The institution logo image could not be decoded."));
    image.src = dataUrl;
  });
  if (!image.naturalWidth || !image.naturalHeight) {
    throw new Error("The institution logo has invalid image dimensions.");
  }
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare the institution logo for PDF output.");
  context.drawImage(image, 0, 0);

  return {
    dataUrl: canvas.toDataURL("image/png"),
    format: "PNG",
    width: image.naturalWidth,
    height: image.naturalHeight,
  };
}

function drawInstitutionIdentity(
  doc: jsPDF,
  institution: Institution,
  logo: InstitutionLogo | null
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const primaryColor = institution.branding.primaryColor || "#1E3A8A";
  const logoX = 14;
  const logoY = 7;
  const logoBox = 23;
  doc.setDrawColor(primaryColor);
  doc.setLineWidth(0.5);
  doc.roundedRect(logoX, logoY, logoBox, logoBox, 1, 1, "S");

  if (logo) {
    const scale = Math.min((logoBox - 2) / logo.width, (logoBox - 2) / logo.height);
    const width = logo.width * scale;
    const height = logo.height * scale;
    doc.addImage(
      logo.dataUrl,
      logo.format,
      logoX + (logoBox - width) / 2,
      logoY + (logoBox - height) / 2,
      width,
      height
    );
  } else {
    const initials = (institution.shortName || institution.name)
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word[0])
      .join("")
      .toUpperCase();
    doc.setTextColor(primaryColor);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text(initials || institution.code.slice(0, 2), logoX + logoBox / 2, logoY + logoBox / 2 + 1, { align: "center" });
  }

  const textX = logoX + logoBox + 5;
  const textWidth = pageWidth - textX - 14;
  doc.setFont("helvetica", "bold");
  doc.setTextColor(primaryColor);
  doc.setFontSize(13);
  const nameLines = doc.splitTextToSize(institution.name.toUpperCase(), textWidth);
  doc.text(nameLines, textX, 12);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor("#475569");
  const postalAddress = institution.postalAddress?.trim();
  const address = [
    postalAddress ? (/p\.?\s*o\.?\s*box/i.test(postalAddress) ? postalAddress : `P.O. Box ${postalAddress}`) : "",
    institution.physicalAddress?.trim(),
    institution.county?.trim(),
  ].filter(Boolean).join(" · ");
  const addressLines = address ? doc.splitTextToSize(address, pageWidth - 28) : [];
  const contactLines = doc.splitTextToSize(
    `Email: ${institution.email} · Tel: ${institution.phone}`,
    pageWidth - 28
  );
  const identityBottom = Math.max(logoY + logoBox, 12 + nameLines.length * 5.2);
  let detailY = identityBottom + 3;
  if (addressLines.length) {
    doc.text(addressLines, 14, detailY);
    detailY += addressLines.length * 3.8;
  }
  doc.text(contactLines, 14, detailY);
  detailY += contactLines.length * 3.8;

  doc.setDrawColor(primaryColor);
  doc.setLineWidth(0.8);
  doc.line(14, detailY + 2, pageWidth - 14, detailY + 2);
  return detailY + 2;
}

function addInstitutionHeader(
  doc: jsPDF,
  institution: Institution,
  logo: InstitutionLogo | null,
  docTitle: string,
  meta: DocumentVerificationMeta
): number {
  const identityBottom = drawInstitutionIdentity(doc, institution, logo);
  const titleY = identityBottom + 9;

  doc.setTextColor("#0F172A");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text(docTitle, 14, titleY);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor("#475569");
  doc.text(`Ref: ${meta.referenceNumber}`, 14, titleY + 6);
  doc.text(`Issued: ${new Date(meta.issuedAt).toLocaleDateString("en-KE")}`, 112, titleY + 6);
  doc.text(`Verification: ${meta.verificationHash}`, 14, titleY + 11);

  doc.setDrawColor("#CBD5E1");
  doc.line(14, titleY + 14, doc.internal.pageSize.getWidth() - 14, titleY + 14);
  return titleY + 21;
}

export function openPdfDocumentInNewTab(
  generate: () => Promise<{ blob: Blob }>,
  onError: (message: string) => void
): void {
  const popup = window.open("about:blank", "_blank");
  if (!popup) {
    onError("Allow pop-ups to open the generated PDF.");
    return;
  }
  void generate().then(({ blob }) => {
    popup.location.replace(URL.createObjectURL(blob));
  }).catch((error: unknown) => {
    popup.close();
    onError(error instanceof Error ? error.message : "The PDF could not be generated.");
  });
}

export async function generateAdmissionLetterPdf(params: {
  institution: Institution;
  applicantName: string;
  admissionNumber: string;
  programmeName: string;
  intakeName: string;
  reportingDate: string;
  referenceNumber: string;
}): Promise<{ blob: Blob; meta: DocumentVerificationMeta }> {
  const doc = new jsPDF();
  const logo = await loadInstitutionLogo(params.institution);
  const issuedAt = new Date().toISOString();
  const meta: DocumentVerificationMeta = {
    referenceNumber: params.referenceNumber,
    verificationHash: buildVerificationHash(`${params.institution.id}:${params.admissionNumber}:${params.referenceNumber}`),
    issuedAt,
  };

  let y = addInstitutionHeader(doc, params.institution, logo, "PROVISIONAL LETTER OF ADMISSION", meta);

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
    margin: { top: y },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) addInstitutionHeader(doc, params.institution, logo, "PROVISIONAL LETTER OF ADMISSION", meta);
    },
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

export async function generateFeeReceiptPdf(params: {
  institution: Institution;
  studentName: string;
  admissionNumber: string;
  receiptNumber: string;
  amountKes: number;
  channel: string;
  externalRef: string;
  balanceKes: number;
}): Promise<{ blob: Blob; meta: DocumentVerificationMeta }> {
  const doc = new jsPDF();
  const logo = await loadInstitutionLogo(params.institution);
  const issuedAt = new Date().toISOString();
  const meta: DocumentVerificationMeta = {
    referenceNumber: params.receiptNumber,
    verificationHash: buildVerificationHash(`${params.institution.id}:${params.receiptNumber}:${params.amountKes}`),
    issuedAt,
  };

  const y = addInstitutionHeader(doc, params.institution, logo, "OFFICIAL FEE PAYMENT RECEIPT", meta);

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
    margin: { top: y },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) addInstitutionHeader(doc, params.institution, logo, "OFFICIAL FEE PAYMENT RECEIPT", meta);
    },
  });

  return { blob: doc.output("blob"), meta };
}

export async function generateTranscriptPdf(params: {
  institution: Institution;
  studentName: string;
  admissionNumber: string;
  programmeName: string;
  units: Array<{ code: string; name: string; score?: number; grade?: string; cbetOutcome?: string }>;
}): Promise<{ blob: Blob; meta: DocumentVerificationMeta }> {
  const doc = new jsPDF();
  const logo = await loadInstitutionLogo(params.institution);
  const ref = `${params.institution.code}/TRN/${params.admissionNumber.replace(/\W+/g, "")}`;
  const issuedAt = new Date().toISOString();
  const meta: DocumentVerificationMeta = {
    referenceNumber: ref,
    verificationHash: buildVerificationHash(`${params.institution.id}:${ref}:${params.units.length}`),
    issuedAt,
  };

  const y = addInstitutionHeader(doc, params.institution, logo, "OFFICIAL ACADEMIC & COMPETENCY TRANSCRIPT", meta);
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
    margin: { top: y },
    didDrawPage: (data) => {
      if (data.pageNumber > 1) addInstitutionHeader(doc, params.institution, logo, "OFFICIAL ACADEMIC & COMPETENCY TRANSCRIPT", meta);
    },
  });

  return { blob: doc.output("blob"), meta };
}
