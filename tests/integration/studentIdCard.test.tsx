import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { StudentsPage } from "../../src/modules/students/pages/StudentsPage";
import { listCohorts, listCurriculumVersions, listIntakes, listProgrammes } from "../../src/modules/academics/services/academicsService";
import { listCampuses } from "../../src/modules/institutions/services/institutionService";
import { bulkImportStudents, listStudents, transitionStudentStatus, type StudentRow } from "../../src/modules/students/services/studentsService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/academics/services/academicsService", () => ({
  listCohorts: vi.fn(),
  listCurriculumVersions: vi.fn(),
  listIntakes: vi.fn(),
  listProgrammes: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/institutionService", () => ({
  listCampuses: vi.fn(),
}));

vi.mock("../../src/modules/students/services/studentsService", () => ({
  bulkImportStudents: vi.fn(),
  listStudents: vi.fn(),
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
  status: "active",
  admission_date: "2025-01-15",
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
});
