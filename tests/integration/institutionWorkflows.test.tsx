import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { InstitutionWorkflowsPage } from "../../src/modules/institutions/pages/InstitutionWorkflowsPage";
import { listInstitutionOffices } from "../../src/modules/institutions/services/organizationStructureService";
import {
  cancelInstitutionWorkflowRequest,
  createInstitutionWorkflowRequest,
  decideInstitutionWorkflowRequest,
  listInstitutionWorkflowInbox,
  listInstitutionWorkflows,
  listMyInstitutionWorkflowRequests,
  listWorkflowPermissionCatalog,
  saveInstitutionWorkflow,
} from "../../src/modules/institutions/services/institutionWorkflowService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/organizationStructureService", () => ({
  listInstitutionOffices: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/institutionWorkflowService", () => ({
  cancelInstitutionWorkflowRequest: vi.fn(),
  createInstitutionWorkflowRequest: vi.fn(),
  decideInstitutionWorkflowRequest: vi.fn(),
  listInstitutionWorkflowInbox: vi.fn(),
  listInstitutionWorkflows: vi.fn(),
  listMyInstitutionWorkflowRequests: vi.fn(),
  listWorkflowPermissionCatalog: vi.fn(),
  saveInstitutionWorkflow: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-manager",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "principal",
  roleName: "Principal",
  permissions: ["*"],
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
  enabledModules: ["institutions"],
  subscriptionStatus: "active",
};

function authContext(canManage: boolean) {
  return {
    session: {
      userId: "user-1",
      email: "user@school.example",
      fullName: "Institution User",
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
    can: (permission: string) => canManage && permission === "institution.workflows.manage",
    moduleActive: () => true,
    reloadSession: vi.fn(),
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <InstitutionWorkflowsPage />
    </QueryClientProvider>
  );
}

describe("institution approval workflows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue(authContext(true));
    vi.mocked(listInstitutionOffices).mockResolvedValue([]);
    vi.mocked(listWorkflowPermissionCatalog).mockResolvedValue([
      { code: "finance.read", module_code: "finance", description: "Read finance records" },
      { code: "finance.accounting.manage", module_code: "finance", description: "Manage accounting" },
    ]);
    vi.mocked(listInstitutionWorkflows).mockResolvedValue([]);
    vi.mocked(listInstitutionWorkflowInbox).mockResolvedValue([]);
    vi.mocked(listMyInstitutionWorkflowRequests).mockResolvedValue([]);
    vi.mocked(saveInstitutionWorkflow).mockResolvedValue("workflow-1");
    vi.mocked(createInstitutionWorkflowRequest).mockResolvedValue("request-1");
    vi.mocked(decideInstitutionWorkflowRequest).mockResolvedValue({ status: "approved" });
    vi.mocked(cancelInstitutionWorkflowRequest).mockResolvedValue(undefined);
  });

  it("lets a workflow manager configure ordered permission-gated steps", async () => {
    renderPage();

    fireEvent.change(await screen.findByLabelText("Workflow code"), {
      target: { value: "purchase_approval" },
    });
    fireEvent.change(screen.getByLabelText("Workflow name"), {
      target: { value: "Purchase approval" },
    });
    fireEvent.change(screen.getByLabelText("Who may submit"), {
      target: { value: "finance.read" },
    });
    fireEvent.change(screen.getByLabelText("Required permission"), {
      target: { value: "finance.accounting.manage" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Create Workflow" }));

    await waitFor(() => {
      expect(saveInstitutionWorkflow).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        workflowId: null,
        code: "purchase_approval",
        name: "Purchase approval",
        description: "",
        requestPermissionCode: "finance.read",
        steps: [{
          step_order: 1,
          step_name: "First approval",
          permission_code: "finance.accounting.manage",
          office_id: null,
        }],
        isActive: true,
      });
    });
  });

  it("submits a request through a workflow available to the user's permission", async () => {
    vi.mocked(useAuth).mockReturnValue(authContext(false));
    vi.mocked(listInstitutionWorkflows).mockResolvedValue([{
      workflow_id: "workflow-1",
      code: "purchase_approval",
      name: "Purchase approval",
      description: null,
      request_permission_code: "finance.read",
      steps: [{
        step_order: 1,
        step_name: "Finance approval",
        permission_code: "finance.accounting.manage",
        office_id: null,
      }],
      version: 1,
      is_active: true,
    }]);
    renderPage();

    fireEvent.change(await screen.findByLabelText("Request title"), {
      target: { value: "Workshop tools" },
    });
    fireEvent.change(screen.getByLabelText("Request details"), {
      target: { value: "Purchase tools for the electrical workshop." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit for Approval" }));

    await waitFor(() => {
      expect(createInstitutionWorkflowRequest).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        workflowId: "workflow-1",
        title: "Workshop tools",
        description: "Purchase tools for the electrical workshop.",
      });
    });
  });

  it("requires a decision comment before an approver can act", async () => {
    vi.mocked(useAuth).mockReturnValue(authContext(false));
    vi.mocked(listInstitutionWorkflowInbox).mockResolvedValue([{
      request_id: "request-1",
      workflow_name: "Purchase approval",
      title: "Workshop tools",
      description: "Estimated total: KES 12000. Items: workshop tools.",
      submitted_by: "requester-id",
      submitter_name: "Requester",
      submitted_at: "2026-12-03T08:00:00Z",
      current_step_order: 1,
      current_step_name: "Finance approval",
      entity_type: "general_request",
      entity_id: null,
    }]);
    renderPage();

    expect(await screen.findByText("Estimated total: KES 12000. Items: workshop tools.")).toBeInTheDocument();
    const approveButton = await screen.findByRole("button", { name: "Approve" });
    expect(approveButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Decision comment for Workshop tools"), {
      target: { value: "Approved for this term." },
    });
    fireEvent.click(approveButton);

    await waitFor(() => {
      expect(decideInstitutionWorkflowRequest).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        requestId: "request-1",
        decision: "approved",
        comment: "Approved for this term.",
      });
    });
  });
});
