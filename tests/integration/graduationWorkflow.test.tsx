import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { GraduationAlumniPage } from "../../src/modules/graduation/pages/GraduationAlumniPage";
import {
  listAlumniProfiles,
  listStudentClearances,
  submitGraduationForApproval,
  type StudentClearanceRow,
} from "../../src/modules/graduation/services/graduationService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/graduation/services/graduationService", () => ({
  isFullyClearedForGraduation: vi.fn((clearance: StudentClearanceRow) =>
    clearance.academic_status === "cleared" &&
    clearance.finance_status === "cleared" &&
    clearance.library_status === "cleared" &&
    clearance.hostel_status === "cleared" &&
    clearance.department_status === "cleared"
  ),
  listAlumniProfiles: vi.fn(),
  listStudentClearances: vi.fn(),
  submitGraduationForApproval: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "academic_registrar",
  roleName: "Academic Registrar",
  permissions: ["graduation.manage"],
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
  enabledModules: ["graduation"],
  subscriptionStatus: "active",
};

const clearance: StudentClearanceRow = {
  id: "clearance-1",
  tenant_id: "tenant-1",
  student_id: "student-1",
  admission_number: "TEST/0001",
  academic_status: "cleared",
  finance_status: "cleared",
  library_status: "cleared",
  hostel_status: "cleared",
  department_status: "cleared",
  registrar_final_status: "pending",
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <GraduationAlumniPage />
    </QueryClientProvider>
  );
}

describe("graduation conferment sequential approvals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "registrar@school.example",
        fullName: "Academic Registrar",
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
      moduleActive: (moduleCode) => moduleCode === "graduation",
      reloadSession: vi.fn(),
    });
    vi.mocked(listStudentClearances).mockResolvedValue([clearance]);
    vi.mocked(listAlumniProfiles).mockResolvedValue([]);
    vi.mocked(submitGraduationForApproval).mockResolvedValue("workflow-request-1");
  });

  it("submits a fully cleared candidate for sequential conferment approval", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      expect(submitGraduationForApproval).toHaveBeenCalledWith("tenant-1", "clearance-1");
    });
    expect(await screen.findByText("Graduation conferment submitted for sequential approval.")).toBeInTheDocument();
  });

  it("shows the current approval step without exposing a direct conferment action", async () => {
    vi.mocked(listStudentClearances).mockResolvedValue([{
      ...clearance,
      registrar_final_status: "in_review",
      workflow_request_status: "pending",
      current_step_name: "Senate review",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting Senate review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Confer & Convert" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for approval" })).not.toBeInTheDocument();
  });

  it("allows a rejected candidate to be resubmitted and surfaces workflow errors", async () => {
    vi.mocked(listStudentClearances).mockResolvedValue([{
      ...clearance,
      registrar_final_status: "rejected",
      workflow_request_status: "rejected",
    }]);
    vi.mocked(submitGraduationForApproval).mockRejectedValue(
      new Error("Configure an active workflow with code graduation_conferment_approval before submitting candidates.")
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Resubmit for approval" }));

    await waitFor(() => {
      expect(submitGraduationForApproval).toHaveBeenCalledWith("tenant-1", "clearance-1");
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/Configure an active workflow with code graduation_conferment_approval/);
  });

  it("does not allow incomplete departmental clearances to be submitted", async () => {
    vi.mocked(listStudentClearances).mockResolvedValue([{
      ...clearance,
      department_status: "pending",
    }]);
    renderPage();

    await screen.findByText("TEST/0001");
    expect(screen.queryByRole("button", { name: "Submit for approval" })).not.toBeInTheDocument();
  });
});
