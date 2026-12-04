import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { generateAdmissionLetterPdf } from "../../src/core/integrations/documentPdfService";
import { AdmissionsPage } from "../../src/modules/admissions/pages/AdmissionsPage";
import {
  listAdmissionOffers,
  listAdmissionApplications,
  listAdmissionSelectionRecords,
  recordAdmissionSelection,
  submitAdmissionApplicationForApproval,
  updateApplicationWorkflowStatus,
  type AdmissionApplicationRow,
} from "../../src/modules/admissions/services/admissionsService";
import { listIntakes, listProgrammes } from "../../src/modules/academics/services/academicsService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/core/integrations/documentPdfService", () => ({
  generateAdmissionLetterPdf: vi.fn(() => ({ blob: new Blob() })),
  openPdfDocumentInNewTab: (generate: () => Promise<{ blob: Blob }>) => {
    void generate();
  },
}));

vi.mock("../../src/modules/admissions/services/admissionsService", () => ({
  listAdmissionOffers: vi.fn(),
  listAdmissionApplications: vi.fn(),
  listAdmissionSelectionRecords: vi.fn(),
  recordAdmissionSelection: vi.fn(),
  submitOnlineApplication: vi.fn(),
  submitAdmissionApplicationForApproval: vi.fn(),
  updateApplicationWorkflowStatus: vi.fn(),
}));

vi.mock("../../src/modules/academics/services/academicsService", () => ({
  listIntakes: vi.fn().mockResolvedValue([]),
  listProgrammes: vi.fn().mockResolvedValue([]),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "admissions_officer",
  roleName: "Admissions Officer",
  permissions: ["admissions.read", "admissions.approve", "admissions.review"],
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
  enabledModules: ["admissions"],
  subscriptionStatus: "active",
};

const application: AdmissionApplicationRow = {
  id: "application-1",
  tenant_id: "tenant-1",
  intake_id: "intake-1",
  application_number: "TEST/APP/2026/12345",
  first_name: "Ada",
  middle_name: null,
  last_name: "Applicant",
  gender: "female",
  date_of_birth: "2000-01-01",
  national_id_or_birth_cert: "12345678",
  email: "ada@example.com",
  phone: "0700000000",
  county: "Nairobi",
  guardian_name: "Grace Applicant",
  guardian_phone: "0700000001",
  guardian_relationship: "Parent",
  previous_school: null,
  kcse_index_number: null,
  kcse_year: null,
  kcse_mean_grade: "B",
  first_choice_programme_id: "programme-1",
  second_choice_programme_id: null,
  admitted_programme_id: null,
  application_fee_kes: 0,
  application_fee_paid: false,
  admission_fee_required: false,
  admission_fee_amount_kes: 0,
  admission_fee_paid: false,
  admission_fee_payment_method: null,
  admission_fee_paid_at: null,
  status: "submitted",
  departmental_review_status: "pending",
  submitted_at: "2026-01-01T00:00:00.000Z",
  workflow_request_status: null,
  current_step_name: null,
  student_admission_number: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdmissionsPage />
    </QueryClientProvider>
  );
}

describe("admissions sequential approvals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "admissions@school.example",
        fullName: "Admissions Officer",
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
      moduleActive: (moduleCode) => moduleCode === "admissions",
      reloadSession: vi.fn(),
    });
    vi.mocked(listAdmissionApplications).mockResolvedValue([application]);
    vi.mocked(listAdmissionOffers).mockResolvedValue([]);
    vi.mocked(listAdmissionSelectionRecords).mockResolvedValue([]);
    vi.mocked(listIntakes).mockResolvedValue([]);
    vi.mocked(listProgrammes).mockResolvedValue([]);
    vi.mocked(recordAdmissionSelection).mockResolvedValue("selection-1");
    vi.mocked(submitAdmissionApplicationForApproval).mockResolvedValue("workflow-request-1");
    vi.mocked(updateApplicationWorkflowStatus).mockResolvedValue();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("submits eligible applications to the approval workflow", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      expect(submitAdmissionApplicationForApproval).toHaveBeenCalledWith("tenant-1", "application-1");
    });
    expect(await screen.findByText("Application submitted for sequential admission approval.")).toBeInTheDocument();
  });

  it("records selection rationale and committee declarations", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Selection" }));
    fireEvent.change(screen.getByLabelText("Committee members (one per line)"), {
      target: { value: "Registrar\nDepartment Head" },
    });
    fireEvent.change(screen.getByLabelText("Rationale"), {
      target: { value: "Meets the programme entry requirements." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Record selection" }));

    await waitFor(() => {
      expect(recordAdmissionSelection).toHaveBeenCalledWith(expect.objectContaining({
        tenantId: "tenant-1",
        applicationId: "application-1",
        programmeId: "programme-1",
        recommendation: "offer",
        rationale: "Meets the programme entry requirements.",
        committeeMembers: ["Registrar", "Department Head"],
      }));
    });
    expect(await screen.findByText(/selection recommendation recorded/)).toBeInTheDocument();
  });

  it("shows the current approval step without exposing direct decision actions", async () => {
    vi.mocked(listAdmissionApplications).mockResolvedValue([{
      ...application,
      workflow_request_status: "pending",
      current_step_name: "Registrar review",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting Registrar review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for approval" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enroll" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
  });

  it("shows the configured admission fee without exposing payment actions to admissions-only staff", async () => {
    vi.mocked(listAdmissionApplications).mockResolvedValue([{
      ...application,
      admission_fee_required: true,
      admission_fee_amount_kes: 1200,
    }]);
    renderPage();

    expect(await screen.findByText(/1,200/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Admission fee" })).not.toBeInTheDocument();
  });

  it("uses the enrolled student's admission number on the admission letter", async () => {
    vi.mocked(listAdmissionApplications).mockResolvedValue([{
      ...application,
      status: "enrolled",
      workflow_request_status: "approved",
      student_admission_number: "TEST/ICT/2026/0001",
    }]);
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:test") });
    vi.spyOn(window, "open").mockImplementation(() => null);
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: /Letter/ }));
    await waitFor(() => {
      expect(generateAdmissionLetterPdf).toHaveBeenCalledWith(expect.objectContaining({
        admissionNumber: "TEST/ICT/2026/0001",
      }));
    });
  });

  it("shows errors returned by the approval workflow", async () => {
    vi.mocked(submitAdmissionApplicationForApproval).mockRejectedValue(
      new Error("Configure an active workflow with code admissions_approval before submitting applications.")
    );
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));
    expect(await screen.findByText(/Configure an active workflow with code admissions_approval/)).toBeInTheDocument();
  });
});
