import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OrganizationStructureManager } from "../../src/modules/institutions/components/OrganizationStructureManager";
import { listCampuses } from "../../src/modules/institutions/services/institutionService";
import {
  assignTenantMemberOrg,
  listInstitutionActingAppointments,
  listInstitutionOffices,
  listTenantOrgMembers,
  saveInstitutionOffice,
} from "../../src/modules/institutions/services/organizationStructureService";

vi.mock("../../src/modules/institutions/services/institutionService", () => ({
  listCampuses: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/organizationStructureService", () => ({
  assignTenantMemberOrg: vi.fn(),
  listInstitutionActingAppointments: vi.fn(),
  listInstitutionOffices: vi.fn(),
  listTenantOrgMembers: vi.fn(),
  saveInstitutionOffice: vi.fn(),
}));

const office = {
  office_id: "office-finance",
  code: "FIN",
  name: "Finance Office",
  description: null,
  office_type: "finance" as const,
  parent_office_id: null,
  parent_office_name: null,
  campus_id: null,
  campus_name: null,
  is_active: true,
};

const members = [
  {
    membership_id: "membership-alice",
    user_id: "alice",
    full_name: "Alice Staff",
    email: "alice@school.example",
    role_code: "finance_officer",
    role_name: "Finance Officer",
    status: "active" as const,
    office_id: null,
    office_name: null,
    reports_to_membership_id: null,
    reports_to_name: null,
  },
  {
    membership_id: "membership-bob",
    user_id: "bob",
    full_name: "Bob Manager",
    email: "bob@school.example",
    role_code: "principal",
    role_name: "Principal",
    status: "active" as const,
    office_id: null,
    office_name: null,
    reports_to_membership_id: null,
    reports_to_name: null,
  },
];

function renderManager() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <OrganizationStructureManager tenantId="tenant-1" />
    </QueryClientProvider>
  );
}

describe("institution office and reporting structure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listCampuses).mockResolvedValue([]);
    vi.mocked(listInstitutionOffices).mockResolvedValue([]);
    vi.mocked(listTenantOrgMembers).mockResolvedValue(members);
    vi.mocked(listInstitutionActingAppointments).mockResolvedValue([]);
    vi.mocked(saveInstitutionOffice).mockResolvedValue("office-new");
    vi.mocked(assignTenantMemberOrg).mockResolvedValue(undefined);
  });

  it("creates an office under the active tenant", async () => {
    renderManager();

    fireEvent.change(await screen.findByLabelText("Office code"), { target: { value: "FIN" } });
    fireEvent.change(screen.getByLabelText("Office name"), { target: { value: "Finance Office" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Office" }));

    await waitFor(() => {
      expect(saveInstitutionOffice).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        officeId: null,
        code: "FIN",
        name: "Finance Office",
        officeType: "other",
        description: "",
        parentOfficeId: null,
        campusId: null,
      });
    });
  });

  it("assigns an office and direct supervisor to a staff member", async () => {
    vi.mocked(listInstitutionOffices).mockResolvedValue([office]);
    renderManager();

    fireEvent.change(await screen.findByLabelText("Staff member"), {
      target: { value: "membership-alice" },
    });
    fireEvent.change(screen.getByLabelText("Office", { selector: "#org-member-office" }), {
      target: { value: "office-finance" },
    });
    fireEvent.change(screen.getByLabelText("Reports directly to"), {
      target: { value: "membership-bob" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save Reporting Assignment" }));

    await waitFor(() => {
      expect(assignTenantMemberOrg).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        membershipId: "membership-alice",
        officeId: "office-finance",
        reportsToMembershipId: "membership-bob",
      });
    });
  });
});
