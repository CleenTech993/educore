import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { IctHelpdeskPage } from "../../src/modules/institutions/pages/IctHelpdeskPage";
import {
  createIctAsset,
  createIctSupportTicket,
  getIctHelpdeskDashboard,
  type IctHelpdeskDashboard,
} from "../../src/modules/institutions/services/ictHelpdeskService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/ictHelpdeskService", () => ({
  createIctAsset: vi.fn(),
  createIctIncidentCategory: vi.fn(),
  createIctSoftwareLicense: vi.fn(),
  createIctSupportTicket: vi.fn(),
  getIctHelpdeskDashboard: vi.fn(),
  recordIctAssetService: vi.fn(),
  updateIctAsset: vi.fn(),
  updateIctSoftwareLicense: vi.fn(),
  updateIctSupportTicket: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "staff-user",
  roleCode: "staff",
  roleName: "Staff",
  permissions: [],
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

const dashboard: IctHelpdeskDashboard = {
  categories: [{
    id: "category-1",
    category_code: "HARDWARE",
    name: "Hardware",
    description: "Computer and printer issues",
    is_active: true,
  }],
  staff: [{
    id: "staff-1",
    staff_number: "STAFF/001",
    first_name: "Sam",
    last_name: "User",
    job_title: "Trainer",
  }],
  assets: [],
  licenses: [],
  tickets: [{
    id: "ticket-1",
    ticket_number: "ICT-0001",
    category_id: "category-1",
    category_name: "Hardware",
    requester_staff_id: "staff-1",
    requester_name: "Sam User",
    subject: "My laptop will not start",
    description: "The screen remains blank.",
    priority: "normal",
    status: "open",
    assigned_technician_staff_id: null,
    technician_name: null,
    created_at: "2026-01-01T10:00:00Z",
    updated_at: "2026-01-01T10:00:00Z",
    first_response_at: null,
    resolved_at: null,
    closed_at: null,
    resolution_summary: null,
    response_minutes: null,
    resolution_minutes: null,
  }],
  ticket_history: [],
  asset_history: [],
  asset_services: [],
  metrics: { assets_in_service: 0, assets_under_repair: 0 },
  ticket_metrics: {
    open_tickets: 1,
    urgent_tickets: 0,
    avg_response_minutes: null,
    avg_resolution_minutes: null,
    resolved_last_30d: 0,
  },
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <IctHelpdeskPage />
    </QueryClientProvider>
  );
}

function setAuth(canManage: boolean) {
  const activeMembership: TenantMembership = {
    ...membership,
    userId: canManage ? "manager-user" : "staff-user",
    permissions: canManage ? ["institution.structure.manage"] : [],
  };
  vi.mocked(useAuth).mockReturnValue({
    session: {
      userId: activeMembership.userId,
      email: "staff@school.example",
      fullName: "Sam User",
      isPlatformSuperAdmin: false,
      memberships: [activeMembership],
      activeTenantId: "tenant-1",
      activeMembership,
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
    can: (permission) => activeMembership.permissions.includes(permission),
    moduleActive: (moduleCode) => moduleCode === "institutions",
    reloadSession: vi.fn(),
  });
}

describe("ICT and helpdesk operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAuth(false);
    vi.mocked(getIctHelpdeskDashboard).mockResolvedValue(dashboard);
    vi.mocked(createIctAsset).mockResolvedValue("asset-2");
    vi.mocked(createIctSupportTicket).mockResolvedValue("ticket-2");
  });

  it("allows an institution manager to register ICT assets", async () => {
    setAuth(true);
    renderPage();

    fireEvent.click(await screen.findByRole("button", { name: "ICT assets" }));
    fireEvent.change(await screen.findByLabelText("Asset tag"), { target: { value: "ICT-001" } });
    fireEvent.change(screen.getByLabelText("Asset name"), { target: { value: "Core switch" } });
    fireEvent.change(screen.getByLabelText("Physical location"), { target: { value: "Server room" } });
    fireEvent.change(screen.getByLabelText("Asset type"), { target: { value: "network_equipment" } });
    fireEvent.change(screen.getByLabelText("IP address"), { target: { value: "192.0.2.10" } });
    fireEvent.click(screen.getByRole("button", { name: "Register ICT asset" }));

    await waitFor(() => {
      expect(createIctAsset).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
        assetTag: "ICT-001",
        assetType: "network_equipment",
        assetName: "Core switch",
        ipAddress: "192.0.2.10",
        physicalLocation: "Server room",
      }));
    });
    expect(await screen.findByText("ICT asset registered.")).toBeTruthy();
  }, 15000);

  it("lets staff submit a ticket for their linked profile without showing manager records", async () => {
    renderPage();

    expect(await screen.findByRole("button", { name: "My tickets" })).toBeInTheDocument();
    expect(screen.queryByText("ICT and network asset register")).toBeNull();
    expect(screen.queryByText("Incident categories")).toBeNull();
    expect(screen.queryByRole("button", { name: "ICT assets" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Software licenses" })).toBeNull();
    expect(screen.getByLabelText("Requester")).toHaveProperty("disabled", true);
    expect(screen.getByLabelText("Requester")).toHaveValue("staff-1");

    fireEvent.change(screen.getByLabelText("Incident category"), { target: { value: "category-1" } });
    fireEvent.change(screen.getByLabelText("Issue summary"), { target: { value: "Projector will not connect" } });
    fireEvent.change(screen.getByLabelText("Issue details"), { target: { value: "The classroom projector does not appear on my laptop." } });
    fireEvent.click(screen.getByRole("button", { name: "Submit ticket" }));

    await waitFor(() => {
      expect(createIctSupportTicket).toHaveBeenCalledWith("tenant-1", {
        categoryId: "category-1",
        requesterStaffId: "staff-1",
        subject: "Projector will not connect",
        description: "The classroom projector does not appear on my laptop.",
        priority: "normal",
      });
    });
    expect(await screen.findByText("ICT support ticket submitted.")).toBeTruthy();
  }, 15000);
});
