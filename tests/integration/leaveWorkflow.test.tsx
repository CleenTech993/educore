import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { HrPage } from "../../src/modules/hr/pages/HrPage";
import {
  listLeaveRequests,
  listStaffProfiles,
  submitLeaveRequestForApproval,
} from "../../src/modules/hr/services/hrService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/hr/services/hrService", () => ({
  calculateKenyaStatutoryPayroll: vi.fn(),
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
  submitPayrollRunForApproval: vi.fn(),
  submitLeaveRequestForApproval: vi.fn(),
  upsertStaffPayoutAccount: vi.fn(),
  updatePayrollPayslipAdjustments: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "hr_officer",
  roleName: "HR Officer",
  permissions: ["hr.staff.read"],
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

const pendingLeave = {
  id: "leave-1",
  tenant_id: "tenant-1",
  staff_id: "staff-1",
  leave_type: "annual",
  start_date: "2026-12-10",
  end_date: "2026-12-12",
  days_count: 3,
  reason: "Annual leave for family care.",
  status: "pending" as const,
  workflow_request_status: null,
  current_step_name: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <HrPage />
    </QueryClientProvider>
  );
}

describe("staff leave sequential approvals", () => {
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
      can: (permission) => permission === "hr.staff.read",
      moduleActive: (moduleCode) => moduleCode === "hr",
      reloadSession: vi.fn(),
    });
    vi.mocked(listStaffProfiles).mockResolvedValue([]);
    vi.mocked(listLeaveRequests).mockResolvedValue([pendingLeave]);
    vi.mocked(submitLeaveRequestForApproval).mockResolvedValue("workflow-request-1");
  });

  it("submits a pending leave request to the configured approval workflow", async () => {
    renderPage();

    expect(await screen.findByText("Annual leave for family care.")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      expect(submitLeaveRequestForApproval).toHaveBeenCalledWith("tenant-1", "leave-1");
    });
    expect(await screen.findByText("Leave request submitted for sequential approval.")).toBeInTheDocument();
  });

  it("shows the current workflow step and removes direct decision actions", async () => {
    vi.mocked(listLeaveRequests).mockResolvedValue([{
      ...pendingLeave,
      workflow_request_status: "pending",
      current_step_name: "HR review",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting HR review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for approval" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
  });

  it("shows configuration errors returned by the approval workflow", async () => {
    vi.mocked(submitLeaveRequestForApproval).mockRejectedValue(
      new Error("Configure an active workflow with code staff_leave before submitting leave requests.")
    );
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    expect(
      await screen.findByText("Configure an active workflow with code staff_leave before submitting leave requests.")
    ).toBeInTheDocument();
  });
});
