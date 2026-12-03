import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { UserSessionContext } from "../../src/core/tenancy/types";
import { useAuth } from "../../src/core/auth/AuthContext";
import { fetchPlatformOverview, updateInstitutionRegistrationDetails } from "../../src/modules/platform/services/platformService";
import { PlatformDashboardPage } from "../../src/modules/platform/pages/PlatformDashboardPage";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/platform/services/platformService", () => ({
  approveInitialInstitutionAdmin: vi.fn(),
  fetchPlatformOverview: vi.fn(),
  grantAuditedSupportAccess: vi.fn(),
  provisionInstitutionFromApplication: vi.fn(),
  rejectInitialInstitutionAdmin: vi.fn(),
  rejectInstitutionApplication: vi.fn(),
  updateInstitutionLifecycleStatus: vi.fn(),
  updateInstitutionRegistrationDetails: vi.fn(),
}));

function platformAdminSession(): UserSessionContext {
  return {
    userId: "platform-admin",
    email: "platform@example.com",
    fullName: "Platform Admin",
    isPlatformSuperAdmin: true,
    memberships: [],
    activeTenantId: null,
    activeMembership: null,
  };
}

describe("Platform Super Admin institution registration editor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: platformAdminSession(),
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signInStudent: vi.fn().mockResolvedValue(null),
      signUpStudent: vi.fn().mockResolvedValue({ needsEmailConfirmation: true }),
      signUp: vi.fn(),
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: () => false,
      moduleActive: () => false,
      reloadSession: vi.fn(),
    });
    vi.mocked(fetchPlatformOverview).mockResolvedValue({
      stats: {
        totalInstitutions: 0,
        activeInstitutions: 0,
        pendingApplications: 1,
        suspendedInstitutions: 0,
        activeSubscriptions: 0,
        totalRevenueKes: 0,
        openTickets: 0,
      },
      institutions: [],
      applications: [
        {
          id: "application-1",
          institution_name: "Ziwa Training Institute",
          proposed_code: "ZTI",
          proposed_slug: "ziwa",
          education_model: "tvet",
          tvet_registration_no: "TVET-123",
          county: "Nairobi",
          contact_name: "Contact Person",
          contact_email: "info@ziwa.example",
          contact_phone: "0712345678",
          requested_plan_code: "professional",
          status: "pending",
          created_at: "2026-12-03T08:00:00Z",
        },
      ],
      initialAdminApprovals: [],
      plans: [],
      tickets: [],
    });
    vi.mocked(updateInstitutionRegistrationDetails).mockResolvedValue({
      contactEmailChanged: false,
      institutionId: null,
    });
  });

  it("allows a Super Admin to update registration details", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <PlatformDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(await screen.findByRole("button", { name: "Edit Details" }));
    fireEvent.change(screen.getByLabelText("Institution name"), {
      target: { value: "Ziwa Technical Institute" },
    });
    fireEvent.change(screen.getByLabelText("Contact email"), {
      target: { value: "admin@ziwa.example" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save School Details" }));

    await waitFor(() => {
      expect(updateInstitutionRegistrationDetails).toHaveBeenCalled();
    });
    expect(vi.mocked(updateInstitutionRegistrationDetails).mock.calls[0][0]).toEqual(
      expect.objectContaining({
        applicationId: "application-1",
        institutionName: "Ziwa Technical Institute",
        contactEmail: "admin@ziwa.example",
      })
    );
  });
});
