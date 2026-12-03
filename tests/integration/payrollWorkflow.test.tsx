import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import * as csvUtilities from "../../src/shared/utilities/cn";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { HrPage } from "../../src/modules/hr/pages/HrPage";
import {
  createPayrollRun,
  listLeaveRequests,
  listPayrollBankExport,
  listPayrollDisbursements,
  listPayrollRunPayslips,
  listPayrollRuns,
  listStaffPayoutAccounts,
  listStaffProfiles,
  recordPayrollDisbursement,
  reversePayrollDisbursement,
  submitPayrollRunForApproval,
  upsertStaffPayoutAccount,
  updatePayrollPayslipAdjustments,
  type PayrollBankExportRow,
  type PayrollDisbursementRow,
  type PayrollPayslipRow,
  type PayrollRunRow,
  type StaffPayoutAccountRow,
  type StaffProfileRow,
} from "../../src/modules/hr/services/hrService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/hr/services/hrService", () => ({
  calculateKenyaStatutoryPayroll: vi.fn(() => ({
    gross: 50000,
    nssf: 2160,
    sha: 1375,
    housingLevy: 750,
    paye: 8000,
    netPay: 37715,
  })),
  createPayrollRun: vi.fn(),
  listLeaveRequests: vi.fn(),
  listPayrollBankExport: vi.fn(),
  listPayrollDisbursements: vi.fn(),
  listPayrollRunPayslips: vi.fn(),
  listPayrollRuns: vi.fn(),
  listStaffPayoutAccounts: vi.fn(),
  listStaffProfiles: vi.fn(),
  recordPayrollDisbursement: vi.fn(),
  reversePayrollDisbursement: vi.fn(),
  submitLeaveRequestForApproval: vi.fn(),
  submitPayrollRunForApproval: vi.fn(),
  upsertStaffPayoutAccount: vi.fn(),
  updatePayrollPayslipAdjustments: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "hr_officer",
  roleName: "HR Officer",
  permissions: ["hr.staff.read", "hr.payroll.manage"],
  status: "active",
  isDefault: true,
  institution: {
    id: "tenant-1",
    code: "TEST",
    slug: "test",
    name: "Test Institution",
    shortName: "Test Institution",
    educationModel: "tvet",
    status: "active",
    email: "office@school.example",
    phone: "000",
    county: "Nairobi",
    admissionNumberTemplate: "{INST_CODE}/{SEQ}",
    branding: { primaryColor: "#000000", secondaryColor: "#111111", accentColor: "#222222" },
  },
  enabledModules: ["hr"],
  subscriptionStatus: "active",
};

const staff: StaffProfileRow = {
  id: "staff-1",
  tenant_id: "tenant-1",
  user_id: "user-2",
  staff_number: "STF-001",
  department_id: null,
  first_name: "Ada",
  last_name: "Staff",
  email: "ada@school.example",
  phone: "0700000000",
  job_title: "Instructor",
  employment_type: "permanent",
  is_trainer: true,
  basic_salary_kes: 50000,
  status: "active",
};

const payrollRun: PayrollRunRow = {
  id: "payroll-1",
  tenant_id: "tenant-1",
  payroll_month: "2026-11-01",
  status: "draft",
  total_gross_kes: 50000,
  total_net_kes: 37715,
  approved_by: null,
  created_at: "2026-11-01T00:00:00Z",
  payslip_count: 1,
  workflow_request_status: null,
  current_step_name: null,
};

const payslip: PayrollPayslipRow = {
  id: "payslip-1",
  payroll_run_id: "payroll-1",
  staff_id: "staff-1",
  staff_number: "STF-001",
  first_name: "Ada",
  last_name: "Staff",
  basic_salary_kes: 50000,
  allowances_kes: 0,
  paye_tax_kes: 8000,
  nssf_kes: 2160,
  sha_kes: 1375,
  housing_levy_kes: 750,
  other_deductions_kes: 0,
  net_pay_kes: 37715,
};

const payoutAccount: StaffPayoutAccountRow = {
  staff_id: "staff-1",
  staff_number: "STF-001",
  first_name: "Ada",
  last_name: "Staff",
  staff_status: "active",
  bank_name: null,
  branch_name: null,
  account_name: null,
  account_number_last4: null,
  updated_at: null,
};

const bankExportRow: PayrollBankExportRow = {
  payslip_id: "payslip-1",
  staff_number: "STF-001",
  first_name: "Ada",
  last_name: "Staff",
  bank_name: "Example Bank",
  branch_name: "Nairobi",
  beneficiary_name: "=HYPERLINK(\"https://example.test\")",
  account_number: "123456789",
  amount_kes: 37715,
  payment_reference: "PAY-202611-STF-001",
};

const pendingDisbursement: PayrollDisbursementRow = {
  payslip_id: "payslip-1",
  disbursement_id: null,
  staff_number: "STF-001",
  first_name: "Ada",
  last_name: "Staff",
  amount_kes: 37715,
  payout_status: null,
  bank_batch_reference: null,
  bank_transfer_reference: null,
  paid_at: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <HrPage />
    </QueryClientProvider>
  );
}

describe("payroll run sequential approvals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "hr@school.example",
        fullName: "HR Officer",
        isPlatformSuperAdmin: false,
        memberships: [membership],
        activeTenantId: "tenant-1",
        activeMembership: membership,
      },
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signInStudent: vi.fn(),
      signUpStudent: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: (permission) => membership.permissions.includes(permission),
      moduleActive: (moduleCode) => moduleCode === "hr",
      reloadSession: vi.fn(),
    });
    vi.mocked(listStaffProfiles).mockResolvedValue([staff]);
    vi.mocked(listLeaveRequests).mockResolvedValue([]);
    vi.mocked(listPayrollRuns).mockResolvedValue([]);
    vi.mocked(listPayrollRunPayslips).mockResolvedValue([]);
    vi.mocked(listStaffPayoutAccounts).mockResolvedValue([]);
    vi.mocked(listPayrollBankExport).mockResolvedValue([]);
    vi.mocked(listPayrollDisbursements).mockResolvedValue([]);
    vi.mocked(createPayrollRun).mockResolvedValue("payroll-1");
    vi.mocked(submitPayrollRunForApproval).mockResolvedValue("workflow-request-1");
    vi.mocked(updatePayrollPayslipAdjustments).mockResolvedValue(undefined);
    vi.mocked(upsertStaffPayoutAccount).mockResolvedValue(undefined);
    vi.mocked(recordPayrollDisbursement).mockResolvedValue("disbursement-1");
    vi.mocked(reversePayrollDisbursement).mockResolvedValue(undefined);
  });

  it("creates a payroll draft for the selected month", async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("Payroll month"), { target: { value: "2026-11" } });
    fireEvent.click(screen.getByRole("button", { name: "Create draft payroll" }));

    await waitFor(() => {
      expect(createPayrollRun).toHaveBeenCalledWith("tenant-1", "2026-11-01");
    });
    expect(await screen.findByText("Draft payroll run created from active staff salary records.")).toBeInTheDocument();
  });

  it("submits a draft run to the configured sequential workflow", async () => {
    vi.mocked(listPayrollRuns).mockResolvedValue([payrollRun]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      expect(submitPayrollRunForApproval).toHaveBeenCalledWith("tenant-1", "payroll-1");
    });
    expect(await screen.findByText("Payroll run submitted for sequential approval.")).toBeInTheDocument();
  });

  it("shows the approval stage and hides direct decisions while a run is pending", async () => {
    vi.mocked(listPayrollRuns).mockResolvedValue([{
      ...payrollRun,
      workflow_request_status: "pending",
      current_step_name: "Finance review",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting Finance review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for approval" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
  });

  it("does not show payroll amounts or controls to staff-only HR users", async () => {
    const staffOnlyMembership = { ...membership, permissions: ["hr.staff.read"] };
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "hr@school.example",
        fullName: "HR Officer",
        isPlatformSuperAdmin: false,
        memberships: [staffOnlyMembership],
        activeTenantId: "tenant-1",
        activeMembership: staffOnlyMembership,
      },
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signInStudent: vi.fn(),
      signUpStudent: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: (permission) => staffOnlyMembership.permissions.includes(permission),
      moduleActive: (moduleCode) => moduleCode === "hr",
      reloadSession: vi.fn(),
    });
    vi.mocked(listStaffProfiles).mockResolvedValue([{ ...staff, basic_salary_kes: null }]);
    renderPage();

    expect(await screen.findByText("Restricted")).toBeInTheDocument();
    expect(screen.queryByText("Payroll Runs")).not.toBeInTheDocument();
    expect(listPayrollRuns).not.toHaveBeenCalled();
  });

  it("saves corrected draft payslip allowances and deductions with an audit reason", async () => {
    vi.mocked(listPayrollRuns).mockResolvedValue([{
      ...payrollRun,
      workflow_request_status: "rejected",
    }]);
    vi.mocked(listPayrollRunPayslips).mockResolvedValue([payslip]);
    renderPage();

    fireEvent.change(await screen.findByRole("spinbutton", { name: "Allowances for STF-001" }), {
      target: { value: "1000" },
    });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Other deductions for STF-001" }), {
      target: { value: "200" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Adjustment reason for STF-001" }), {
      target: { value: "Corrected monthly allowance" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(updatePayrollPayslipAdjustments).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        payslipId: "payslip-1",
        allowancesKes: 1000,
        otherDeductionsKes: 200,
        reason: "Corrected monthly allowance",
      });
    });
  });

  it("saves a staff payout account with a change reason", async () => {
    vi.mocked(listStaffPayoutAccounts).mockResolvedValue([payoutAccount]);
    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Bank for STF-001" }), {
      target: { value: "Example Bank" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Account name for STF-001" }), {
      target: { value: "Ada Staff" },
    });
    fireEvent.change(screen.getByLabelText("New account number for STF-001"), {
      target: { value: "123456789" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Change reason for STF-001" }), {
      target: { value: "Staff verified bank details" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save account" }));

    await waitFor(() => {
      expect(upsertStaffPayoutAccount).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        staffId: "staff-1",
        bankName: "Example Bank",
        branchName: "",
        accountName: "Ada Staff",
        accountNumber: "123456789",
        reason: "Staff verified bank details",
      });
    });
  });

  it("exports approved bank batches safely and records confirmed transfers", async () => {
    vi.mocked(listPayrollRuns).mockResolvedValue([{ ...payrollRun, status: "approved" }]);
    vi.mocked(listPayrollBankExport).mockResolvedValue([bankExportRow]);
    vi.mocked(listPayrollDisbursements).mockResolvedValue([pendingDisbursement]);
    const downloadCsv = vi.spyOn(csvUtilities, "downloadCsv");
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Export bank batch" }));
    await waitFor(() => {
      expect(listPayrollBankExport).toHaveBeenCalledWith("tenant-1", "payroll-1");
    });
    await waitFor(() => expect(downloadCsv).toHaveBeenCalled());
    const exportedRows = downloadCsv.mock.calls[0][2];
    expect(exportedRows[0][1]).toBe(`'${bankExportRow.beneficiary_name}`);

    fireEvent.change(await screen.findByRole("textbox", { name: "Bank batch reference" }), {
      target: { value: "BATCH-2026-11" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: "Transfer reference for STF-001" }), {
      target: { value: "BANK-TRANSFER-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record confirmed payment" }));

    await waitFor(() => {
      expect(recordPayrollDisbursement).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        payslipId: "payslip-1",
        bankBatchReference: "BATCH-2026-11",
        bankTransferReference: "BANK-TRANSFER-1",
      });
    });
  });

  it("requires a reason when reversing a confirmed bank payment", async () => {
    const paidRow: PayrollDisbursementRow = {
      ...pendingDisbursement,
      disbursement_id: "disbursement-1",
      payout_status: "paid",
      bank_batch_reference: "BATCH-2026-11",
      bank_transfer_reference: "BANK-TRANSFER-1",
      paid_at: "2026-11-30T12:00:00Z",
    };
    vi.mocked(listPayrollRuns).mockResolvedValue([{ ...payrollRun, status: "paid" }]);
    vi.mocked(listPayrollDisbursements).mockResolvedValue([paidRow]);
    renderPage();

    fireEvent.change(await screen.findByRole("textbox", { name: "Reversal reason for STF-001" }), {
      target: { value: "Bank confirmed the transaction was returned" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reverse" }));

    await waitFor(() => {
      expect(reversePayrollDisbursement).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        disbursementId: "disbursement-1",
        reason: "Bank confirmed the transaction was returned",
      });
    });
  });
});
