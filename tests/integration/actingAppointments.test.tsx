import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ActingAppointmentsManager } from "../../src/modules/institutions/components/ActingAppointmentsManager";
import {
  cancelInstitutionActingAppointment,
  createInstitutionActingAppointment,
  listInstitutionActingAppointments,
  type InstitutionOffice,
  type InstitutionOrgMember,
} from "../../src/modules/institutions/services/organizationStructureService";

vi.mock("../../src/modules/institutions/services/organizationStructureService", () => ({
  cancelInstitutionActingAppointment: vi.fn(),
  createInstitutionActingAppointment: vi.fn(),
  listInstitutionActingAppointments: vi.fn(),
}));

const office: InstitutionOffice = {
  office_id: "office-finance",
  code: "FIN",
  name: "Finance Office",
  description: null,
  office_type: "finance",
  parent_office_id: null,
  parent_office_name: null,
  campus_id: null,
  campus_name: null,
  is_active: true,
};

const members: InstitutionOrgMember[] = [
  {
    membership_id: "membership-alice",
    user_id: "alice",
    full_name: "Alice Staff",
    email: "alice@school.example",
    role_code: "finance_officer",
    role_name: "Finance Officer",
    status: "active",
    office_id: "office-finance",
    office_name: "Finance Office",
    reports_to_membership_id: null,
    reports_to_name: null,
  },
  {
    membership_id: "membership-bob",
    user_id: "bob",
    full_name: "Bob Manager",
    email: "bob@school.example",
    role_code: "administrator",
    role_name: "Administrator",
    status: "active",
    office_id: null,
    office_name: null,
    reports_to_membership_id: null,
    reports_to_name: null,
  },
];

const activeAppointment = {
  appointment_id: "appointment-1",
  office_id: "office-finance",
  office_name: "Finance Office",
  substantive_membership_id: "membership-alice",
  substantive_name: "Alice Staff",
  acting_membership_id: "membership-bob",
  acting_name: "Bob Manager",
  starts_on: "2026-12-01",
  ends_on: "2026-12-20",
  reason: "Office holder on leave",
  status: "active" as const,
};

function renderManager() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ActingAppointmentsManager tenantId="tenant-1" offices={[office]} members={members} />
    </QueryClientProvider>
  );
}

describe("acting office coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listInstitutionActingAppointments).mockResolvedValue([]);
    vi.mocked(createInstitutionActingAppointment).mockResolvedValue("appointment-new");
    vi.mocked(cancelInstitutionActingAppointment).mockResolvedValue(undefined);
  });

  it("records temporary office coverage without changing staff roles", async () => {
    renderManager();

    fireEvent.change(await screen.findByLabelText("Office"), {
      target: { value: "office-finance" },
    });
    fireEvent.change(screen.getByLabelText("Substantive office holder (optional)"), {
      target: { value: "membership-alice" },
    });
    fireEvent.change(screen.getByLabelText("Acting staff member"), {
      target: { value: "membership-bob" },
    });
    fireEvent.change(screen.getByLabelText("Reason for coverage"), {
      target: { value: "Office holder on leave" },
    });

    const startsOn = (screen.getByLabelText("Starts on") as HTMLInputElement).value;
    const endsOn = (screen.getByLabelText("Ends on") as HTMLInputElement).value;
    fireEvent.click(screen.getByRole("button", { name: "Record Acting Appointment" }));

    await waitFor(() => {
      expect(createInstitutionActingAppointment).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        officeId: "office-finance",
        substantiveMembershipId: "membership-alice",
        actingMembershipId: "membership-bob",
        startsOn,
        endsOn,
        reason: "Office holder on leave",
      });
    });
    expect(await screen.findByText("Acting office coverage was recorded. No role permissions were transferred.")).toBeInTheDocument();
  });

  it("requires an audited reason when cancelling scheduled or active coverage", async () => {
    vi.mocked(listInstitutionActingAppointments).mockResolvedValue([activeAppointment]);
    renderManager();

    fireEvent.change(await screen.findByLabelText("Cancellation reason (required to cancel)"), {
      target: { value: "Office holder returned early" },
    });
    fireEvent.click(screen.getByText("Cancel", { selector: "button" }));

    await waitFor(() => {
      expect(cancelInstitutionActingAppointment).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        appointmentId: "appointment-1",
        reason: "Office holder returned early",
      });
    });
  });
});
