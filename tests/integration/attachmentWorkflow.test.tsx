import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { AttachmentPage } from "../../src/modules/attachment/pages/AttachmentPage";
import {
  completeAttachmentPlacement,
  listAttachmentPlacements,
  listIndustryPartners,
  submitAttachmentPlacementForApproval,
  type AttachmentPlacementRow,
} from "../../src/modules/attachment/services/attachmentService";
import { listStudents } from "../../src/modules/students/services/studentsService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/attachment/services/attachmentService", () => ({
  completeAttachmentPlacement: vi.fn(),
  listAttachmentPlacements: vi.fn(),
  listIndustryPartners: vi.fn(),
  submitAttachmentPlacementForApproval: vi.fn(),
}));

vi.mock("../../src/modules/students/services/studentsService", () => ({
  listStudents: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "attachment_coordinator",
  roleName: "Attachment Coordinator",
  permissions: ["attachment.manage"],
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
  enabledModules: ["attachment"],
  subscriptionStatus: "active",
};

const placement: AttachmentPlacementRow = {
  id: "placement-1",
  tenant_id: "tenant-1",
  student_id: "student-1",
  partner_id: "partner-1",
  industry_supervisor_name: "Industry Supervisor",
  start_date: "2026-01-01",
  end_date: "2026-03-31",
  status: "applied",
  final_score: null,
  workflow_request_status: null,
  current_step_name: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AttachmentPage />
    </QueryClientProvider>
  );
}

describe("industrial attachment sequential approvals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "coordinator@school.example",
        fullName: "Attachment Coordinator",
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
      moduleActive: (moduleCode) => moduleCode === "attachment",
      reloadSession: vi.fn(),
    });
    vi.mocked(listAttachmentPlacements).mockResolvedValue([placement]);
    vi.mocked(listIndustryPartners).mockResolvedValue([]);
    vi.mocked(listStudents).mockResolvedValue([]);
    vi.mocked(submitAttachmentPlacementForApproval).mockResolvedValue("workflow-request-1");
    vi.mocked(completeAttachmentPlacement).mockResolvedValue();
  });

  it("submits an applied placement to the configured approval workflow", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      expect(submitAttachmentPlacementForApproval).toHaveBeenCalledWith("tenant-1", "placement-1");
    });
    expect(await screen.findByText("Placement submitted for sequential approval.")).toBeInTheDocument();
  });

  it("shows the current workflow step and removes direct placement approval", async () => {
    vi.mocked(listAttachmentPlacements).mockResolvedValue([{
      ...placement,
      workflow_request_status: "pending",
      current_step_name: "Attachment coordinator",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting Attachment coordinator")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve Placement" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Submit for approval" })).not.toBeInTheDocument();
  });

  it("preserves the evaluated-to-completed action", async () => {
    vi.mocked(listAttachmentPlacements).mockResolvedValue([{
      ...placement,
      status: "evaluated",
    }]);
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Mark Completed" }));

    await waitFor(() => {
      expect(completeAttachmentPlacement).toHaveBeenCalledWith("tenant-1", "placement-1");
    });
  });

  it("displays workflow configuration errors", async () => {
    vi.mocked(submitAttachmentPlacementForApproval).mockRejectedValue(
      new Error("Configure an active workflow with code attachment_placement_approval before submitting placements.")
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    expect(await screen.findByText(/Configure an active workflow with code attachment_placement_approval/)).toBeInTheDocument();
  });
});
