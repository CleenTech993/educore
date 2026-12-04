import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { StudentsPage } from "../../src/modules/students/pages/StudentsPage";
import {
  allocateStudentToCohort,
  listAcademicTerms,
  listCohorts,
  listCurriculumUnits,
  listCurriculumVersions,
  listIntakes,
  listProgrammes,
  listUnits,
} from "../../src/modules/academics/services/academicsService";
import { listCampuses } from "../../src/modules/institutions/services/institutionService";
import {
  advanceStudentAcademicStage,
  bulkImportStudents,
  decideStudentLifecycleRequest,
  listStudentClassHistory,
  listStudentLifecycleRequests,
  listStudentProgressionCandidates,
  listStudentStatusHistory,
  listStudents,
  registerStudentForTermAndUnits,
  transitionStudentStatus,
  type StudentProgressionCandidateRow,
  type StudentRow,
} from "../../src/modules/students/services/studentsService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/academics/services/academicsService", () => ({
  allocateStudentToCohort: vi.fn(),
  listAcademicTerms: vi.fn(),
  listCohorts: vi.fn(),
  listCurriculumUnits: vi.fn(),
  listCurriculumVersions: vi.fn(),
  listIntakes: vi.fn(),
  listProgrammes: vi.fn(),
  listUnits: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/institutionService", () => ({
  listCampuses: vi.fn(),
}));

vi.mock("../../src/modules/students/services/studentsService", () => ({
  advanceStudentAcademicStage: vi.fn(),
  bulkImportStudents: vi.fn(),
  decideStudentLifecycleRequest: vi.fn(),
  listStudentClassHistory: vi.fn(),
  listStudentLifecycleRequests: vi.fn(),
  listStudentProgressionCandidates: vi.fn(),
  listStudentStatusHistory: vi.fn(),
  listStudents: vi.fn(),
  registerStudentForTermAndUnits: vi.fn(),
  transitionStudentStatus: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "registrar",
  roleName: "Registrar",
  permissions: ["students.read", "students.manage"],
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
  enabledModules: ["students"],
  subscriptionStatus: "active",
};

const student: StudentRow = {
  id: "student-1",
  tenant_id: "tenant-1",
  user_id: "user-2",
  admission_number: "TEST/001",
  first_name: "Ada",
  middle_name: null,
  last_name: "Learner",
  gender: "female",
  date_of_birth: "2005-04-03",
  national_id: null,
  photo_url: null,
  email: "ada@example.test",
  phone: "0700000000",
  county: "Nairobi",
  department_id: "department-1",
  programme_id: "programme-1",
  curriculum_version_id: "curriculum-1",
  campus_id: "campus-1",
  intake_id: "intake-1",
  cohort_id: null,
  current_stage_number: 1,
  status: "active",
  admission_date: "2025-01-15",
};

const progressionCandidate: StudentProgressionCandidateRow = {
  student_id: "student-1",
  admission_number: "TEST/001",
  first_name: "Ada",
  last_name: "Learner",
  current_stage_number: 1,
  max_stage_number: 2,
  current_cohort_id: "cohort-1",
  required_mandatory_units: 4,
  completed_mandatory_units: 4,
  can_advance: true,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <StudentsPage />
    </QueryClientProvider>
  );
}

describe("student ID card printing", () => {
  let originalPrintDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    originalPrintDescriptor = Object.getOwnPropertyDescriptor(window, "print");
    Object.defineProperty(window, "print", {
      configurable: true,
      value: vi.fn(),
    });
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "registrar@school.example",
        fullName: "Registrar",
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
      moduleActive: (moduleCode) => moduleCode === "students",
      reloadSession: vi.fn(),
    });
    vi.mocked(listStudents).mockResolvedValue([student]);
    vi.mocked(listProgrammes).mockResolvedValue([{
      id: "programme-1",
      tenant_id: "tenant-1",
      department_id: "department-1",
      code: "EE",
      name: "Electrical Engineering",
      level: "certificate",
      duration_months: 24,
      min_kcse_grade: null,
      application_fee_kes: 0,
      is_cbet: false,
      is_active: true,
    }]);
    vi.mocked(listCampuses).mockResolvedValue([{
      id: "campus-1",
      tenant_id: "tenant-1",
      code: "MAIN",
      name: "Main Campus",
      county: "Nairobi",
      is_main: true,
      is_active: true,
    }]);
    vi.mocked(listIntakes).mockResolvedValue([]);
    vi.mocked(listCohorts).mockResolvedValue([]);
    vi.mocked(listCurriculumVersions).mockResolvedValue([]);
    vi.mocked(listAcademicTerms).mockResolvedValue([]);
    vi.mocked(listCurriculumUnits).mockResolvedValue([]);
    vi.mocked(listUnits).mockResolvedValue([]);
    vi.mocked(listStudentProgressionCandidates).mockResolvedValue([]);
    vi.mocked(listStudentClassHistory).mockResolvedValue([]);
    vi.mocked(listStudentLifecycleRequests).mockResolvedValue([]);
    vi.mocked(listStudentStatusHistory).mockResolvedValue([{
      id: "status-history-1",
      tenant_id: "tenant-1",
      student_id: "student-1",
      from_status: "admitted",
      to_status: "active",
      reason: "Registration completed",
      effective_date: "2025-01-15",
      created_at: "2025-01-15T00:00:00Z",
    }]);
    vi.mocked(advanceStudentAcademicStage).mockResolvedValue("progression-1");
    vi.mocked(decideStudentLifecycleRequest).mockResolvedValue("request-1");
    vi.mocked(allocateStudentToCohort).mockResolvedValue("class-membership-1");
    vi.mocked(registerStudentForTermAndUnits).mockResolvedValue(undefined);
    vi.mocked(bulkImportStudents).mockResolvedValue({ importedCount: 0, admissionNumbers: [] });
    vi.mocked(transitionStudentStatus).mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalPrintDescriptor) {
      Object.defineProperty(window, "print", originalPrintDescriptor);
    } else {
      Reflect.deleteProperty(window, "print");
    }
  });

  it("prints a card for an active student with institution and programme details", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Print ID card" }));

    await waitFor(() => expect(window.print).toHaveBeenCalledOnce());
    const printArea = document.getElementById("student-id-card-print");
    expect(printArea).toHaveTextContent("Test Institution");
    expect(printArea).toHaveTextContent("Ada Learner");
    expect(printArea).toHaveTextContent("TEST/001");
    expect(printArea).toHaveTextContent("Electrical Engineering");
    expect(printArea).toHaveTextContent("Main Campus");
  });

  it("shows a student profile with personal details and status history", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "View profile" }));
    expect(await screen.findByText("Student profile")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Personal & guardian" }));
    expect(screen.getAllByText("ada@example.test")).toHaveLength(2);
    expect(screen.getAllByText("0700000000")).toHaveLength(2);

    fireEvent.click(screen.getByRole("tab", { name: "Academic history" }));
    expect(await screen.findByText("Registration completed")).toBeInTheDocument();
    expect(listStudentClassHistory).toHaveBeenCalledWith("tenant-1", "student-1");
  });

  it("requires a reason to approve a student lifecycle request", async () => {
    vi.mocked(listStudentLifecycleRequests).mockResolvedValue([{
      id: "request-1",
      student_id: "student-1",
      admission_number: "TEST/001",
      first_name: "Ada",
      last_name: "Learner",
      request_type: "course_change",
      from_programme_id: "programme-1",
      to_programme_id: "programme-2",
      from_campus_id: "campus-1",
      to_campus_id: null,
      reason: "Requesting transfer to a programme aligned with my career plan.",
      status: "pending",
      decision_notes: null,
      created_at: "2026-03-01T00:00:00Z",
      decided_at: null,
    }]);
    renderPage();
    const approveButton = await screen.findByRole("button", { name: "Approve" });
    expect(approveButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Decision reason for TEST/001"), {
      target: { value: "Approved following academic review." },
    });
    fireEvent.click(approveButton);

    await waitFor(() => {
      expect(decideStudentLifecycleRequest).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        requestId: "request-1",
        approve: true,
        reason: "Approved following academic review.",
      });
    });
  });

  it("advances a student only after showing all mandatory units complete", async () => {
    const academicRegistrar = {
      ...membership,
      roleCode: "academic_registrar",
      permissions: ["students.read", "academics.cohorts.manage"],
      enabledModules: ["students", "academics"] as TenantMembership["enabledModules"],
    };
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "registrar@school.example",
        fullName: "Academic Registrar",
        isPlatformSuperAdmin: false,
        memberships: [academicRegistrar],
        activeTenantId: "tenant-1",
        activeMembership: academicRegistrar,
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
      can: (permission) => academicRegistrar.permissions.includes(permission),
      moduleActive: (moduleCode) => ["students", "academics"].includes(moduleCode),
      reloadSession: vi.fn(),
    });
    vi.mocked(listStudentProgressionCandidates).mockResolvedValue([progressionCandidate]);
    vi.mocked(listCohorts).mockResolvedValue([{
      id: "cohort-2",
      tenant_id: "tenant-1",
      programme_id: "programme-1",
      curriculum_version_id: "curriculum-1",
      intake_id: "intake-1",
      campus_id: "campus-1",
      code: "CERT-Y2",
      name: "Certificate Year 2",
      capacity: 40,
      stage_number: 2,
    }]);

    renderPage();
    fireEvent.change(await screen.findByLabelText("Next-stage class for TEST/001"), { target: { value: "cohort-2" } });
    fireEvent.change(screen.getByLabelText("Progression reason for TEST/001"), { target: { value: "All mandatory units passed" } });
    fireEvent.click(screen.getByRole("button", { name: "Advance student" }));

    await waitFor(() => {
      expect(advanceStudentAcademicStage).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        studentId: "student-1",
        targetCohortId: "cohort-2",
        reason: "All mandatory units passed",
      });
    });
  });
});
