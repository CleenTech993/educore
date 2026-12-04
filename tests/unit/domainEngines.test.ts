import { describe, expect, it } from "vitest";
import { computeCompetencyProgress } from "../../src/modules/cbet/services/cbetService";
import { computeCombinedScore } from "../../src/modules/examinations/services/examinationsService";
import {
  calculateStudentBalanceSummary,
  validateDoubleEntryJournal,
} from "../../src/modules/finance/services/financeService";
import { calculateKenyaStatutoryPayroll } from "../../src/modules/hr/services/hrService";
import { detectSlotConflictsLocally } from "../../src/modules/timetable/services/timetableService";
import { computeAttendancePercentage } from "../../src/modules/attendance/services/attendanceService";
import { isFullyClearedForGraduation } from "../../src/modules/graduation/services/graduationService";
import { normalizeKenyanPhone } from "../../src/core/integrations/providerAdapters";
import { generateAdmissionLetterPdf, generateFeeReceiptPdf, generateTranscriptPdf } from "../../src/core/integrations/documentPdfService";
import { EDUCATION_MODEL_PROFILES, resolveGrade } from "../../src/education-models/common/educationModelRegistry";
import type { Institution } from "../../src/core/tenancy/types";
import { buildProcurementPdf } from "../../src/modules/inventory/services/procurementDocumentService";

const SAMPLE_INST: Institution = {
  id: "a0000000-0000-0000-0000-000000000001",
  code: "NTTI",
  slug: "nairobi-tti",
  name: "Nairobi Technical Training Institute",
  shortName: "NTTI",
  educationModel: "tvet",
  status: "active",
  email: "registrar@nairobitti.ac.ke",
  phone: "+254711000101",
  county: "Nairobi",
  physicalAddress: "Technical Road, Nairobi",
  postalAddress: "12345-00100, Nairobi",
  admissionNumberTemplate: "{INST_CODE}/{PROG_CODE}/{YEAR}/{SEQ:4}",
  branding: { primaryColor: "#1E3A8A", secondaryColor: "#0F172A", accentColor: "#0284C7" },
};

describe("EduCore Domain Engines (CBET, Exams, Finance, HR, Timetable, Graduation, PDFs)", () => {
  it("computes CBET competency progress distinctly from numerical scores", () => {
    const progress = computeCompetencyProgress([
      { outcome: "competent" },
      { outcome: "competent" },
      { outcome: "not_yet_competent" },
      { outcome: "in_progress" },
      { outcome: "not_assessed" },
    ]);
    expect(progress.total).toBe(5);
    expect(progress.competent).toBe(2);
    expect(progress.notYetCompetent).toBe(1);
    expect(progress.completionPct).toBe(40);
  });

  it("supports configurable grading frameworks across TVET, Secondary CBC, and University", () => {
    const tvetResult = computeCombinedScore(70, 80, "tvet"); // 70*0.4 + 80*0.6 = 76
    expect(tvetResult.total).toBe(76);
    expect(tvetResult.grade).toBe("A");

    const cbcBand = resolveGrade(82, EDUCATION_MODEL_PROFILES.secondary.gradingBands);
    expect(cbcBand.grade).toBe("EE");

    const uniBand = resolveGrade(45, EDUCATION_MODEL_PROFILES.university.gradingBands);
    expect(uniBand.grade).toBe("D");
  });

  it("reconciles student fee balances accurately and ignores void invoices / reversed payments", () => {
    const summary = calculateStudentBalanceSummary(
      [
        { total_amount_kes: 25000, status: "partial" },
        { total_amount_kes: 10000, status: "unpaid" },
        { total_amount_kes: 5000, status: "void" },
      ],
      [
        { amount_kes: 15000, is_reversed: false },
        { amount_kes: 5000, is_reversed: true },
      ]
    );
    expect(summary.totalInvoiced).toBe(35000);
    expect(summary.totalPaid).toBe(15000);
    expect(summary.balance).toBe(20000);
  });

  it("enforces balanced double-entry accounting journal validation", () => {
    expect(
      validateDoubleEntryJournal([
        { accountId: "1010", debitKes: 12000, creditKes: 0 },
        { accountId: "1200", debitKes: 0, creditKes: 12000 },
      ]).balanced
    ).toBe(true);

    expect(
      validateDoubleEntryJournal([
        { accountId: "1010", debitKes: 12000, creditKes: 0 },
        { accountId: "1200", debitKes: 0, creditKes: 10000 },
      ]).balanced
    ).toBe(false);

    expect(
      validateDoubleEntryJournal([
        { accountId: "1010", debitKes: Number.NaN, creditKes: 0 },
        { accountId: "1200", debitKes: 0, creditKes: Number.NaN },
      ]).balanced
    ).toBe(false);
    expect(
      validateDoubleEntryJournal([
        { accountId: "1010", debitKes: 100, creditKes: 100 },
        { accountId: "1200", debitKes: 0, creditKes: 200 },
      ]).balanced
    ).toBe(false);
  });

  it("normalizes Kenyan phone numbers for M-Pesa Daraja STK Push", () => {
    expect(normalizeKenyanPhone("0712345678")).toBe("254712345678");
    expect(normalizeKenyanPhone("+254712345678")).toBe("254712345678");
    expect(() => normalizeKenyanPhone("12345")).toThrow();
  });

  it("calculates Kenyan statutory payroll deductions (NSSF, SHA, Housing Levy, PAYE)", () => {
    const pay = calculateKenyaStatutoryPayroll(60000, 5000);
    expect(pay.gross).toBe(65000);
    expect(pay.nssf).toBe(2160);
    expect(pay.sha).toBe(1787.5);
    expect(pay.housingLevy).toBe(975);
    expect(pay.paye).toBeGreaterThan(0);
    expect(pay.netPay).toBeLessThan(65000);
  });

  it("generates printable institution-branded procurement documents", async () => {
    const pdf = await buildProcurementPdf({
      institution: SAMPLE_INST,
      title: "Purchase Order",
      referenceNumber: "PO-2025-00001",
      snapshot: {
        supplier: "Test Supplier",
        total_kes: 12500,
        lines: [{ description: "Laboratory equipment", quantity: 2 }],
      },
    });

    expect(pdf.type).toBe("application/pdf");
    expect(pdf.size).toBeGreaterThan(0);
  });

  it("detects facility, trainer, and cohort timetable overlaps", () => {
    const existing = [
      {
        id: "slot-1",
        tenant_id: SAMPLE_INST.id,
        academic_term_id: "term-1",
        cohort_id: "coh-1",
        unit_id: "unit-1",
        trainer_staff_id: "tr-1",
        facility_id: "wks-1",
        day_of_week: 1,
        start_time: "08:00",
        end_time: "10:00",
        session_type: "practical" as const,
        is_published: true,
        conflict_override_reason: null,
        revision_number: 1,
      },
    ];

    const roomClash = detectSlotConflictsLocally(existing, {
      tenant_id: SAMPLE_INST.id,
      academic_term_id: "term-1",
      cohort_id: "coh-2",
      unit_id: "unit-2",
      trainer_staff_id: "tr-2",
      facility_id: "wks-1",
      day_of_week: 1,
      start_time: "09:00",
      end_time: "11:00",
      session_type: "workshop",
    });
    expect(roomClash.hasConflict).toBe(true);
    expect(roomClash.conflicts[0].conflictType).toBe("facility_conflict");

    const noClash = detectSlotConflictsLocally(existing, {
      tenant_id: SAMPLE_INST.id,
      academic_term_id: "term-1",
      cohort_id: "coh-2",
      unit_id: "unit-2",
      trainer_staff_id: "tr-2",
      facility_id: "wks-2",
      day_of_week: 1,
      start_time: "10:00",
      end_time: "12:00",
      session_type: "theory",
    });
    expect(noClash.hasConflict).toBe(false);
  });

  it("computes attendance percentage and 5-department graduation clearance", () => {
    expect(
      computeAttendancePercentage([
        { status: "present" },
        { status: "late" },
        { status: "absent" },
        { status: "present" },
      ])
    ).toBe(75);

    expect(
      isFullyClearedForGraduation({
        id: "clr-1",
        tenant_id: SAMPLE_INST.id,
        student_id: "st-1",
        admission_number: "TEST/0001",
        academic_status: "cleared",
        finance_status: "cleared",
        library_status: "cleared",
        hostel_status: "cleared",
        department_status: "cleared",
        registrar_final_status: "pending",
      })
    ).toBe(true);

    expect(
      isFullyClearedForGraduation({
        id: "clr-2",
        tenant_id: SAMPLE_INST.id,
        student_id: "st-2",
        admission_number: "TEST/0002",
        academic_status: "cleared",
        finance_status: "pending",
        library_status: "cleared",
        hostel_status: "cleared",
        department_status: "cleared",
        registrar_final_status: "pending",
      })
    ).toBe(false);
  });

  it("generates verifiable PDFs for Admission Letters, Fee Receipts, and Transcripts", async () => {
    const admPdf = await generateAdmissionLetterPdf({
      institution: SAMPLE_INST,
      applicantName: "Jane Wanjiku",
      admissionNumber: "NTTI/DICT/2026/0001",
      programmeName: "Diploma in ICT",
      intakeName: "September 2026",
      reportingDate: "2026-09-07",
      referenceNumber: "NTTI/ADM/2026/0001",
    });
    expect(admPdf.meta.verificationHash).toMatch(/^EDU-/);
    expect(admPdf.blob.size).toBeGreaterThan(500);
    const admissionPdfText = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read generated admission PDF."));
      reader.readAsText(admPdf.blob);
    });
    expect(admissionPdfText).toContain("P.O. Box 12345-00100, Nairobi");
    expect(admissionPdfText).toContain("registrar@nairobitti.ac.ke");
    expect(admissionPdfText).toContain("+254711000101");

    const rctPdf = await generateFeeReceiptPdf({
      institution: SAMPLE_INST,
      studentName: "Jane Wanjiku",
      admissionNumber: "NTTI/DICT/2026/0001",
      receiptNumber: "RCT-12345678",
      amountKes: 15000,
      channel: "mpesa",
      externalRef: "UAB89KLM21",
      balanceKes: 10000,
    });
    expect(rctPdf.blob.size).toBeGreaterThan(500);

    const trnPdf = await generateTranscriptPdf({
      institution: SAMPLE_INST,
      studentName: "Jane Wanjiku",
      admissionNumber: "NTTI/DICT/2026/0001",
      programmeName: "Diploma in ICT",
      units: [{ code: "ICT-101", name: "Computer Applications", score: 78, grade: "A", cbetOutcome: "Competent" }],
    });
    expect(trnPdf.blob.size).toBeGreaterThan(500);
  });
});
