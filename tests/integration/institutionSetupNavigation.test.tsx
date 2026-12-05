import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { InstitutionSetupPage } from "../../src/modules/institutions/pages/InstitutionSetupPage";
import {
  fetchAdmissionNumberSettings,
  saveAdmissionNumberSettings,
} from "../../src/modules/institutions/services/admissionNumberSettingsService";
import {
  createDepartment,
  createFacility,
  listCampuses,
  listDepartments,
  listFacilities,
} from "../../src/modules/institutions/services/institutionService";
import {
  fetchMpesaProfileStatus,
  saveMpesaProfile,
} from "../../src/modules/institutions/services/mpesaConfigService";
import {
  fetchPublicInstitutionWebsite,
  updateInstitutionDocumentDetails,
  updateInstitutionWebsiteAndTheme,
} from "../../src/modules/institutions/services/institutionWebsiteService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/admissionNumberSettingsService", () => ({
  fetchAdmissionNumberSettings: vi.fn(),
  saveAdmissionNumberSettings: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/institutionService", () => ({
  createDepartment: vi.fn(),
  createFacility: vi.fn(),
  listCampuses: vi.fn(),
  listDepartments: vi.fn(),
  listFacilities: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/mpesaConfigService", () => ({
  fetchMpesaProfileStatus: vi.fn(),
  saveMpesaProfile: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/institutionWebsiteService", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/modules/institutions/services/institutionWebsiteService")>();
  return {
    ...actual,
    fetchPublicInstitutionWebsite: vi.fn(),
    updateInstitutionDocumentDetails: vi.fn(),
    updateInstitutionWebsiteAndTheme: vi.fn(),
  };
});

vi.mock("../../src/modules/institutions/components/OrganizationStructureManager", () => ({
  OrganizationStructureManager: () => <div>Organization structure controls</div>,
}));

const permissions = {
  settings: ["institution.settings.update"],
  structure: ["institution.structure.manage"],
};

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "manager-1",
  roleCode: "institution_manager",
  roleName: "Institution Manager",
  permissions: [],
  status: "active",
  isDefault: true,
  institution: {
    id: "tenant-1",
    code: "TEST",
    slug: "test-institution",
    name: "Test Institution",
    shortName: "Test Institution",
    educationModel: "tvet",
    status: "active",
    email: "office@school.example",
    phone: "000",
    county: "Nairobi",
    postalAddress: "",
    physicalAddress: "",
    admissionNumberTemplate: "{INST_CODE}/{SEQ}",
    branding: { primaryColor: "#123456", secondaryColor: "#234567", accentColor: "#345678", logoUrl: "" },
  },
  enabledModules: ["institutions"],
  subscriptionStatus: "active",
};

function configureAuth(activePermissions: string[]) {
  vi.mocked(useAuth).mockReturnValue({
    session: {
      userId: membership.userId,
      email: membership.institution.email,
      fullName: membership.institution.name,
      isPlatformSuperAdmin: false,
      memberships: [membership],
      activeTenantId: membership.tenantId,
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
    can: (permission) => activePermissions.includes(permission),
    moduleActive: () => true,
    reloadSession: vi.fn(),
  });
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <InstitutionSetupPage />
      </QueryClientProvider>
    </MemoryRouter>
  );
}

describe("institution setup navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(fetchAdmissionNumberSettings).mockResolvedValue({
      admission_fee_required: false,
      admission_fee_kes: 0,
      admission_number_template: "{INST_CODE}/{INTAKE_CODE}/{YEAR}/{SEQ:4}",
      admission_sequence_start: 1,
    });
    vi.mocked(fetchMpesaProfileStatus).mockResolvedValue([]);
    vi.mocked(fetchPublicInstitutionWebsite).mockResolvedValue({ institution: null } as never);
    vi.mocked(listCampuses).mockResolvedValue([]);
    vi.mocked(listDepartments).mockResolvedValue([]);
    vi.mocked(listFacilities).mockResolvedValue([]);
    vi.mocked(createDepartment).mockResolvedValue({
      id: "department-1",
      tenant_id: "tenant-1",
      campus_id: null,
      code: "ICT",
      name: "ICT",
      description: null,
    });
    vi.mocked(createFacility).mockResolvedValue({
      id: "facility-1",
      tenant_id: "tenant-1",
      campus_id: "campus-1",
      code: "ROOM-1",
      name: "Room 1",
      facility_type: "classroom",
      capacity: 30,
    });
    vi.mocked(saveAdmissionNumberSettings).mockResolvedValue(undefined);
    vi.mocked(saveMpesaProfile).mockResolvedValue(undefined);
    vi.mocked(updateInstitutionDocumentDetails).mockResolvedValue(undefined);
    vi.mocked(updateInstitutionWebsiteAndTheme).mockResolvedValue(undefined);
  });

  it("shows only setup workspaces allowed by the user's permissions", async () => {
    configureAuth(permissions.settings);
    renderPage();

    expect(await screen.findByRole("button", { name: "Website & branding" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Official details" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Institution structure" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Official details" }));
    expect(await screen.findByRole("heading", { name: "Generated document letterhead" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "School Website & Theme Customizer" })).not.toBeInTheDocument();
  });

  it("opens institution structure for structure managers without exposing settings tabs", async () => {
    configureAuth(permissions.structure);
    renderPage();

    expect(await screen.findByRole("button", { name: "Institution structure" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Payments" })).not.toBeInTheDocument();
    expect(await screen.findByText("Organization structure controls")).toBeInTheDocument();
  });
});
