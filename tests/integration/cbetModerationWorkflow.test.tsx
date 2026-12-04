import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { CbetPage } from "../../src/modules/cbet/pages/CbetPage";
import {
  listLearnerCompetencies,
  listOccupationalStandards,
  listUnitsOfCompetency,
  recordCompetencyOutcome,
  submitCompetencyForModeration,
  type LearnerCompetencyAssessmentRow,
} from "../../src/modules/cbet/services/cbetService";
import { listStudents } from "../../src/modules/students/services/studentsService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/cbet/services/cbetService", () => ({
  computeCompetencyProgress: vi.fn(() => ({
    total: 1,
    competent: 1,
    notYetCompetent: 0,
    inProgress: 0,
    notAssessed: 0,
    completionPct: 100,
  })),
  listLearnerCompetencies: vi.fn(),
  listOccupationalStandards: vi.fn(),
  listUnitsOfCompetency: vi.fn(),
  recordCompetencyOutcome: vi.fn(),
  submitCompetencyForModeration: vi.fn(),
}));

vi.mock("../../src/modules/students/services/studentsService", () => ({
  listStudents: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "cbet_assessor",
  roleName: "CBET Assessor",
  permissions: ["cbet.assess", "cbet.moderate"],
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
  enabledModules: ["cbet"],
  subscriptionStatus: "active",
};

const assessment: LearnerCompetencyAssessmentRow = {
  id: "assessment-1",
  tenant_id: "tenant-1",
  assessment_id: "unit-assessment-1",
  student_id: "student-1",
  element_id: "element-1",
  attempt_number: 1,
  evidence_description: "Practical demonstration",
  outcome: "competent",
  trainer_remarks: "Assessed as competent",
  moderation_status: "pending",
  assessed_at: "2025-01-01T00:00:00Z",
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <CbetPage />
    </QueryClientProvider>
  );
}

describe("CBET sequential moderation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "assessor@school.example",
        fullName: "CBET Assessor",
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
      moduleActive: (moduleCode) => moduleCode === "cbet",
      reloadSession: vi.fn(),
    });
    vi.mocked(listLearnerCompetencies).mockResolvedValue([assessment]);
    vi.mocked(listOccupationalStandards).mockResolvedValue([]);
    vi.mocked(listUnitsOfCompetency).mockResolvedValue([]);
    vi.mocked(listStudents).mockResolvedValue([]);
    vi.mocked(recordCompetencyOutcome).mockResolvedValue(undefined);
    vi.mocked(submitCompetencyForModeration).mockResolvedValue("workflow-request-1");
  });

  it("submits a competent outcome to the configured moderation workflow", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for moderation" }));

    await waitFor(() => {
      expect(submitCompetencyForModeration).toHaveBeenCalledWith("tenant-1", "assessment-1");
    });
    expect(await screen.findByText("Competency assessment submitted for sequential moderation.")).toBeInTheDocument();
  });

  it("routes trainer outcome changes through the assessment RPC", async () => {
    renderPage();
    fireEvent.change(await screen.findByRole("combobox"), {
      target: { value: "not_yet_competent" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save evidence & outcome" }));

    await waitFor(() => {
      expect(recordCompetencyOutcome).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        recordId: "assessment-1",
        outcome: "not_yet_competent",
        evidenceDescription: "Practical demonstration",
        trainerRemarks: "Assessed as competent",
      });
    });
  });

  it("shows the current workflow stage and prevents edits while moderation is pending", async () => {
    vi.mocked(listLearnerCompetencies).mockResolvedValue([{
      ...assessment,
      workflow_request_status: "pending",
      current_step_name: "Department review",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting Department review")).toBeInTheDocument();
    expect(screen.getByRole("combobox")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Verify" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for moderation" })).not.toBeInTheDocument();
  });

  it("allows a returned competent outcome to be resubmitted and surfaces workflow errors", async () => {
    vi.mocked(listLearnerCompetencies).mockResolvedValue([{
      ...assessment,
      moderation_status: "returned",
      workflow_request_status: "rejected",
    }]);
    vi.mocked(submitCompetencyForModeration).mockRejectedValue(
      new Error("Configure an active workflow with code cbet_moderation_approval before submitting assessments.")
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Resubmit for moderation" }));

    await waitFor(() => {
      expect(submitCompetencyForModeration).toHaveBeenCalledWith("tenant-1", "assessment-1");
    });
    expect(await screen.findByRole("alert")).toHaveTextContent(/Configure an active workflow with code cbet_moderation_approval/);
  });
});
