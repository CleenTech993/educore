import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { AcademicsPage } from "../../src/modules/academics/pages/AcademicsPage";
import {
  createCurriculumVersion,
  createProgramme,
  getAcademicDashboard,
  listAcademicCalendarEvents,
  listAcademicTerms,
  listAcademicYears,
  listCohorts,
  listCurriculumVersions,
  listIntakes,
  listProgrammes,
  listUnits,
} from "../../src/modules/academics/services/academicsService";
import { listCampuses, listDepartments } from "../../src/modules/institutions/services/institutionService";

const departmentId = "11111111-1111-4111-8111-111111111111";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      activeTenantId: "tenant-1",
      userId: "user-1",
      activeMembership: { tenantId: "tenant-1" },
    },
    can: () => true,
    moduleActive: () => true,
  }),
}));

vi.mock("../../src/modules/institutions/services/institutionService", () => ({
  listCampuses: vi.fn(),
  listDepartments: vi.fn(),
}));

vi.mock("../../src/modules/academics/services/academicsService", () => ({
  addUnitToCurriculum: vi.fn(),
  addUnitPrerequisite: vi.fn(),
  createAcademicCalendarEvent: vi.fn(),
  createAcademicTerm: vi.fn(),
  createAcademicYear: vi.fn(),
  createClassCohort: vi.fn(),
  createIntake: vi.fn(),
  createCurriculumVersion: vi.fn(),
  createProgramme: vi.fn(),
  createUnit: vi.fn(),
  getAcademicDashboard: vi.fn(),
  listAcademicCalendarEvents: vi.fn(),
  listAcademicTerms: vi.fn(),
  listAcademicYears: vi.fn(),
  listCohorts: vi.fn(),
  listCurriculumVersions: vi.fn(),
  listIntakes: vi.fn(),
  listProgrammes: vi.fn(),
  listUnits: vi.fn(),
}));

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AcademicsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("academic registrar dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createProgramme).mockResolvedValue({
      id: "programme-1",
      tenant_id: "tenant-1",
      department_id: departmentId,
      code: "ICT-DIP",
      name: "Diploma in ICT",
      level: "diploma",
      duration_months: 24,
      min_kcse_grade: null,
      qualification_title: "Diploma",
      qualification_framework: "Institutional framework",
      awarding_body: "Institutional examination body",
      programme_description: "A configurable programme.",
      delivery_mode: "hybrid",
      programme_capacity: 80,
      accreditation_reference: "REF-2026",
      application_fee_kes: 0,
      is_cbet: false,
      is_active: true,
    });
    vi.mocked(createCurriculumVersion).mockResolvedValue({
      id: "curriculum-1",
      tenant_id: "tenant-1",
      programme_id: "programme-1",
      version_code: "ICT-2026",
      effective_from: "2026-01-01",
      status: "active",
    });
    vi.mocked(listCampuses).mockResolvedValue([]);
    vi.mocked(listDepartments).mockResolvedValue([{
      id: departmentId,
      tenant_id: "tenant-1",
      campus_id: null,
      code: "ICT",
      name: "Information Technology",
      description: null,
    }]);
    vi.mocked(listAcademicYears).mockResolvedValue([{
      id: "year-1",
      tenant_id: "tenant-1",
      code: "2026",
      name: "Academic Year 2026",
      start_date: "2026-01-01",
      end_date: "2026-12-31",
      is_current: true,
    }]);
    vi.mocked(listAcademicTerms).mockResolvedValue([]);
    vi.mocked(listIntakes).mockResolvedValue([]);
    vi.mocked(listCohorts).mockResolvedValue([]);
    vi.mocked(listAcademicCalendarEvents).mockResolvedValue([]);
    vi.mocked(listProgrammes).mockResolvedValue([]);
    vi.mocked(listUnits).mockResolvedValue([]);
    vi.mocked(listCurriculumVersions).mockResolvedValue([]);
    vi.mocked(getAcademicDashboard).mockResolvedValue({
      total_active_students: 12,
      new_applicants: 3,
      applications_awaiting_review: 2,
      approved_applications: 5,
      students_awaiting_registration: 1,
      students_awaiting_class_allocation: 1,
      total_departments: 1,
      total_programmes: 2,
      total_active_classes: 2,
      pending_academic_clearances: 0,
      pending_results_approvals: 1,
      students_with_retake_units: 1,
      students_missing_current_term_registration: 0,
      students_by_programme: [{ id: "programme-1", name: "Diploma ICT", student_count: 12 }],
      students_by_department: [{ id: departmentId, name: "Information Technology", student_count: 12 }],
      upcoming_examinations: [],
      calendar_alerts: [],
    });
  });

  it("shows filtered academic metrics and sends selected filters to the dashboard query", async () => {
    renderPage();
    expect(await screen.findByText("Active students")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Dashboard academic year"), { target: { value: "year-1" } });
    fireEvent.change(screen.getByLabelText("Dashboard department"), { target: { value: departmentId } });

    await waitFor(() => {
      expect(getAcademicDashboard).toHaveBeenLastCalledWith("tenant-1", {
        academicYearId: "year-1",
        departmentId,
        intakeId: "",
        programmeId: "",
      });
    });
    expect(await screen.findByText("Diploma ICT")).toBeInTheDocument();
  });

  it("creates programmes with institution-supplied qualification metadata and curriculum version", async () => {
    renderPage();
    await screen.findByRole("button", { name: "Create Programme & Curriculum" });
    await waitFor(() => expect(screen.getAllByRole("option", { name: "Information Technology" }).length).toBeGreaterThan(0));
    fireEvent.change(screen.getByLabelText("Department"), { target: { value: departmentId } });
    fireEvent.change(screen.getByPlaceholderText("DICT-6"), { target: { value: "ICT-DIP" } });
    fireEvent.change(screen.getByPlaceholderText("Diploma in Information Communication Technology"), {
      target: { value: "Diploma in ICT" },
    });
    fireEvent.change(screen.getByLabelText("Qualification title"), { target: { value: "Diploma" } });
    fireEvent.change(screen.getByLabelText("Qualification framework"), { target: { value: "Institutional framework" } });
    fireEvent.change(screen.getByLabelText("Awarding / examining body"), { target: { value: "Institutional examination body" } });
    fireEvent.change(screen.getByLabelText("Curriculum version"), { target: { value: "ICT-2026" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Programme & Curriculum" }));

    await waitFor(() => {
      expect(createProgramme).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
        code: "ICT-DIP",
        qualification_title: "Diploma",
        qualification_framework: "Institutional framework",
        awarding_body: "Institutional examination body",
      }));
      expect(createCurriculumVersion).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
        version_code: "ICT-2026",
      }));
    });
  });
});
