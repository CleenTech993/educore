import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { ExaminationsPage } from "../../src/modules/examinations/pages/ExaminationsPage";
import {
  listExamResults,
  listExamSessions,
  submitExamResultForApproval,
  type ExamResultRow,
} from "../../src/modules/examinations/services/examinationsService";
import { listUnits } from "../../src/modules/academics/services/academicsService";
import { listStudents } from "../../src/modules/students/services/studentsService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/examinations/services/examinationsService", () => ({
  listExamResults: vi.fn(),
  listExamSessions: vi.fn(),
  submitExamResultForApproval: vi.fn(),
}));

vi.mock("../../src/modules/academics/services/academicsService", () => ({
  listUnits: vi.fn(),
}));

vi.mock("../../src/modules/students/services/studentsService", () => ({
  listStudents: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "exam_officer",
  roleName: "Exam Officer",
  permissions: ["exams.results.read", "exams.results.approve"],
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
  enabledModules: ["examinations"],
  subscriptionStatus: "active",
};

const result: ExamResultRow = {
  id: "result-1",
  tenant_id: "tenant-1",
  exam_session_id: "session-1",
  student_id: "student-1",
  unit_id: "unit-1",
  theory_score: 70,
  practical_score: 80,
  total_score: 76,
  grade: "A",
  points: 4,
  status: "submitted",
  workflow_request_status: null,
  current_step_name: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ExaminationsPage />
    </QueryClientProvider>
  );
}

describe("examination result sequential approvals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "exam.officer@school.example",
        fullName: "Exam Officer",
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
      moduleActive: (moduleCode) => moduleCode === "examinations",
      reloadSession: vi.fn(),
    });
    vi.mocked(listExamResults).mockResolvedValue([result]);
    vi.mocked(listExamSessions).mockResolvedValue([]);
    vi.mocked(listStudents).mockResolvedValue([]);
    vi.mocked(listUnits).mockResolvedValue([]);
    vi.mocked(submitExamResultForApproval).mockResolvedValue("workflow-request-1");
  });

  it("submits a result to the configured sequential workflow", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      expect(submitExamResultForApproval).toHaveBeenCalledWith("tenant-1", "result-1");
    });
    expect(await screen.findByText("Examination result submitted for sequential approval.")).toBeInTheDocument();
  });

  it("shows the current approval step without direct moderation, approval, or publication actions", async () => {
    vi.mocked(listExamResults).mockResolvedValue([{
      ...result,
      status: "moderated",
      workflow_request_status: "pending",
      current_step_name: "Senate review",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting Senate review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Moderate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
  });

  it("surfaces workflow configuration errors", async () => {
    vi.mocked(submitExamResultForApproval).mockRejectedValue(
      new Error("Configure an active workflow with code exam_results_approval before submitting results.")
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    expect(await screen.findByText(/Configure an active workflow with code exam_results_approval/)).toBeInTheDocument();
  });
});
