import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TimetablePage } from "../../src/modules/timetable/pages/TimetablePage";
import {
  listTimetableSlots,
  listTimetableTrainers,
  listTrainerUnitAllocations,
  scheduleTimetableSlot,
  saveTrainerUnitAllocation,
} from "../../src/modules/timetable/services/timetableService";
import { listAcademicTerms, listCohorts, listCurriculumUnits, listUnits } from "../../src/modules/academics/services/academicsService";
import { listFacilities } from "../../src/modules/institutions/services/institutionService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      activeTenantId: "tenant-1",
      activeMembership: { tenantId: "tenant-1" },
    },
    can: () => true,
    moduleActive: () => true,
  }),
}));

vi.mock("../../src/modules/timetable/services/timetableService", () => ({
  listTimetableSlots: vi.fn(),
  listTimetableTrainers: vi.fn(),
  listTrainerUnitAllocations: vi.fn(),
  scheduleTimetableSlot: vi.fn(),
  saveTrainerUnitAllocation: vi.fn(),
}));

vi.mock("../../src/modules/academics/services/academicsService", () => ({
  listAcademicTerms: vi.fn(),
  listCohorts: vi.fn(),
  listCurriculumUnits: vi.fn(),
  listUnits: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/institutionService", () => ({
  listFacilities: vi.fn(),
}));

const allocation = {
  id: "allocation-1",
  tenant_id: "tenant-1",
  academic_term_id: "term-1",
  staff_id: "staff-1",
  trainer_user_id: "trainer-user-1",
  cohort_id: "cohort-1",
  unit_id: "unit-1",
  weekly_hours: 4,
  trainer_name: "Ada Trainer",
  staff_number: "STAFF-001",
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <TimetablePage />
    </QueryClientProvider>
  );
}

describe("timetable management", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listTimetableSlots).mockResolvedValue([]);
    vi.mocked(listAcademicTerms).mockResolvedValue([{
      id: "term-1",
      tenant_id: "tenant-1",
      academic_year_id: "year-1",
      code: "T1",
      name: "Term 1",
      term_type: "term",
      sequence_number: 1,
      start_date: "2026-01-01",
      end_date: "2026-04-30",
      is_current: true,
      registration_open: true,
    }]);
    vi.mocked(listCohorts).mockResolvedValue([{
      id: "cohort-1",
      tenant_id: "tenant-1",
      programme_id: "programme-1",
      curriculum_version_id: "curriculum-1",
      intake_id: "intake-1",
      campus_id: "campus-1",
      code: "ICT-1",
      name: "ICT Class 1",
      capacity: 40,
      stage_number: 1,
    }]);
    vi.mocked(listCurriculumUnits).mockResolvedValue([{
      id: "curriculum-unit-1",
      tenant_id: "tenant-1",
      curriculum_version_id: "curriculum-1",
      unit_id: "unit-1",
      stage_number: 1,
      term_sequence: 1,
      is_mandatory: true,
    }]);
    vi.mocked(listUnits).mockResolvedValue([{
      id: "unit-1",
      tenant_id: "tenant-1",
      department_id: "department-1",
      code: "ICT101",
      name: "Digital Skills",
      unit_type: "both",
      credit_hours: 4,
      theory_hours: 2,
      practical_hours: 2,
    }]);
    vi.mocked(listFacilities).mockResolvedValue([{
      id: "facility-1",
      tenant_id: "tenant-1",
      campus_id: "campus-1",
      code: "LAB1",
      name: "Computer Lab 1",
      facility_type: "computer_lab",
      capacity: 40,
    }]);
    vi.mocked(listTimetableTrainers).mockResolvedValue([{
      staff_id: "staff-1",
      user_id: "trainer-user-1",
      staff_number: "STAFF-001",
      first_name: "Ada",
      last_name: "Trainer",
      department_id: "department-1",
    }]);
    vi.mocked(listTrainerUnitAllocations).mockResolvedValue([allocation]);
    vi.mocked(saveTrainerUnitAllocation).mockResolvedValue("allocation-1");
    vi.mocked(scheduleTimetableSlot).mockResolvedValue({
      id: "slot-1",
      tenant_id: "tenant-1",
      academic_term_id: "term-1",
      cohort_id: "cohort-1",
      unit_id: "unit-1",
      trainer_staff_id: "staff-1",
      facility_id: "facility-1",
      day_of_week: 1,
      start_time: "08:00",
      end_time: "10:00",
      session_type: "theory",
      is_published: false,
      conflict_override_reason: null,
      revision_number: 1,
    });
  });

  it("schedules a session against an allocated trainer and class", async () => {
    renderPage();
    await screen.findByRole("option", { name: /Ada Trainer.*ICT-1.*ICT101/ });
    await screen.findByRole("option", { name: /LAB1.*Computer Lab 1/ });
    fireEvent.change(await screen.findByLabelText("Trainer / class / unit allocation"), {
      target: { value: "allocation-1" },
    });
    fireEvent.change(screen.getByLabelText("Room / workshop"), {
      target: { value: "facility-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Schedule session" }));

    await waitFor(() => {
      expect(scheduleTimetableSlot).toHaveBeenCalledWith(expect.objectContaining({
        tenantId: "tenant-1",
        academicTermId: "term-1",
        cohortId: "cohort-1",
        unitId: "unit-1",
        trainerStaffId: "staff-1",
        facilityId: "facility-1",
        isPublished: false,
      }));
    });
    expect(await screen.findByText("Timetable slot scheduled.")).toBeInTheDocument();
  });

  it("surfaces schedule conflicts returned by the server", async () => {
    vi.mocked(scheduleTimetableSlot).mockRejectedValue(new Error("Timetable conflicts require an override reason."));
    renderPage();
    await screen.findByRole("option", { name: /Ada Trainer.*ICT-1.*ICT101/ });
    await screen.findByRole("option", { name: /LAB1.*Computer Lab 1/ });
    fireEvent.change(await screen.findByLabelText("Trainer / class / unit allocation"), {
      target: { value: "allocation-1" },
    });
    fireEvent.change(screen.getByLabelText("Room / workshop"), {
      target: { value: "facility-1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Schedule session" }));

    expect(await screen.findByText("Timetable conflicts require an override reason.")).toBeInTheDocument();
  });
});
