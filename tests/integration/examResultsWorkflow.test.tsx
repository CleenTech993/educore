import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { ExaminationsPage } from "../../src/modules/examinations/pages/ExaminationsPage";
import {
  createExamSession,
  createExamTimetableSlot,
  listExamFacilities,
  listExamInvigilators,
  listExamResults,
  listExamRegistrations,
  listExamSessions,
  listExamTimetable,
  registerExamCandidates,
  submitExamResultForApproval,
  type ExamResultRow,
  type ExamSessionRow,
} from "../../src/modules/examinations/services/examinationsService";
import { listAcademicTerms, listUnits } from "../../src/modules/academics/services/academicsService";
import { listStudents } from "../../src/modules/students/services/studentsService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/examinations/services/examinationsService", () => ({
  createExamSession: vi.fn(),
  createExamTimetableSlot: vi.fn(),
  listExamFacilities: vi.fn(),
  listExamInvigilators: vi.fn(),
  listExamResults: vi.fn(),
  listExamRegistrations: vi.fn(),
  listExamSessions: vi.fn(),
  listExamTimetable: vi.fn(),
  registerExamCandidates: vi.fn(),
  submitExamResultForApproval: vi.fn(),
  updateExamScores: vi.fn(),
}));

vi.mock("../../src/modules/academics/services/academicsService", () => ({
  listAcademicTerms: vi.fn(),
  listUnits: vi.fn(),
}));

vi.mock("../../src/modules/students/services/studentsService", () => ({
  listStudents: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "user-1",
  roleCode: "exam_officer",
  roleName: "Exam Officer",
  permissions: ["exams.results.read", "exams.results.approve"],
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
  enabledModules: ["examinations"],
  subscriptionStatus: "active",
};

const result: ExamResultRow = {
  id: "result-1",
  tenant_id: "tenant-1",
  exam_session_id: "session-1",
  student_id: "student-1",
  unit_id: "unit-1",
  theory_score: 70,
  practical_score: 80,
  total_score: 76,
  grade: "A",
  points: 4,
  status: "submitted",
  workflow_request_status: null,
  current_step_name: null,
};

const examSession: ExamSessionRow = {
  id: "session-1",
  tenant_id: "tenant-1",
  academic_term_id: "term-1",
  code: "EXAM-2027",
  name: "2027 End Term Examination",
  start_date: "2027-06-01",
  end_date: "2027-06-10",
  status: "registration_open",
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ExaminationsPage />
    </QueryClientProvider>
  );
}

describe("examination result sequential approvals", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "exam.officer@school.example",
        fullName: "Exam Officer",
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
      moduleActive: (moduleCode) => moduleCode === "examinations",
      reloadSession: vi.fn(),
    });
    vi.mocked(listExamResults).mockResolvedValue([result]);
    vi.mocked(listExamSessions).mockResolvedValue([]);
    vi.mocked(listStudents).mockResolvedValue([]);
    vi.mocked(listUnits).mockResolvedValue([]);
    vi.mocked(listAcademicTerms).mockResolvedValue([{
      id: "term-1",
      tenant_id: "tenant-1",
      academic_year_id: "year-1",
      code: "T1",
      name: "Term 1",
      term_type: "term",
      sequence_number: 1,
      start_date: "2027-01-01",
      end_date: "2027-12-31",
      is_current: true,
      registration_open: true,
    }]);
    vi.mocked(listExamRegistrations).mockResolvedValue([]);
    vi.mocked(createExamSession).mockResolvedValue("session-1");
    vi.mocked(createExamTimetableSlot).mockResolvedValue("slot-1");
    vi.mocked(listExamFacilities).mockResolvedValue([]);
    vi.mocked(listExamInvigilators).mockResolvedValue([]);
    vi.mocked(listExamTimetable).mockResolvedValue([]);
    vi.mocked(registerExamCandidates).mockResolvedValue(2);
    vi.mocked(submitExamResultForApproval).mockResolvedValue("workflow-request-1");
  });

  it("creates an exam session within the selected academic term", async () => {
    const examOfficer = {
      ...membership,
      permissions: ["exams.results.read", "academics.configure"],
    };
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "exam.officer@school.example",
        fullName: "Exam Officer",
        isPlatformSuperAdmin: false,
        memberships: [examOfficer],
        activeTenantId: "tenant-1",
        activeMembership: examOfficer,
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
      can: (permission) => examOfficer.permissions.includes(permission),
      moduleActive: (moduleCode) => moduleCode === "examinations",
      reloadSession: vi.fn(),
    });

    renderPage();
    await screen.findByRole("option", { name: /Term 1/ });
    fireEvent.change(await screen.findByLabelText("Academic term"), { target: { value: "term-1" } });
    fireEvent.change(screen.getByLabelText("Session code"), { target: { value: "EXAM-2027" } });
    fireEvent.change(screen.getByLabelText("Session name"), { target: { value: "June Examination" } });
    fireEvent.change(screen.getByLabelText("Exam start date"), { target: { value: "2027-06-01" } });
    fireEvent.change(screen.getByLabelText("Exam end date"), { target: { value: "2027-06-10" } });
    const createButton = screen.getByRole("button", { name: "Create session" });
    expect(createButton).not.toBeDisabled();
    fireEvent.submit(createButton.closest("form")!);

    await waitFor(() => {
      expect(createExamSession).toHaveBeenCalledWith("tenant-1", {
        academicTermId: "term-1",
        code: "EXAM-2027",
        name: "June Examination",
        startDate: "2027-06-01",
        endDate: "2027-06-10",
      });
    });
  });

  it("registers eligible candidates for an open session and refreshes the register", async () => {
    const examOfficer = {
      ...membership,
      permissions: ["exams.results.read", "academics.configure"],
    };
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "exam.officer@school.example",
        fullName: "Exam Officer",
        isPlatformSuperAdmin: false,
        memberships: [examOfficer],
        activeTenantId: "tenant-1",
        activeMembership: examOfficer,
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
      can: (permission) => examOfficer.permissions.includes(permission),
      moduleActive: (moduleCode) => moduleCode === "examinations",
      reloadSession: vi.fn(),
    });
    vi.mocked(listExamSessions).mockResolvedValue([examSession]);
    vi.mocked(listUnits).mockResolvedValue([{
      id: "unit-1",
      tenant_id: "tenant-1",
      department_id: "department-1",
      code: "ICT101",
      name: "Computer Applications",
      unit_type: "both",
      credit_hours: 3,
      theory_hours: 30,
      practical_hours: 45,
    }]);

    renderPage();
    await screen.findByRole("option", { name: /EXAM-2027/ });
    await screen.findAllByRole("option", { name: /ICT101/ });
    fireEvent.change(await screen.findByLabelText("Exam session"), { target: { value: "session-1" } });
    fireEvent.change(screen.getByLabelText("Registration unit"), { target: { value: "unit-1" } });
    const registerButton = screen.getByRole("button", { name: "Register eligible candidates" });
    expect(registerButton).not.toBeDisabled();
    fireEvent.click(registerButton);

    await waitFor(() => {
      expect(registerExamCandidates).toHaveBeenCalledWith("tenant-1", "session-1", "unit-1");
    });
    expect(await screen.findByText(/2 eligible candidates registered/)).toBeInTheDocument();
  });

  it("creates a timetable slot with a facility and active staff invigilator", async () => {
    const examOfficer = {
      ...membership,
      permissions: ["exams.results.read", "academics.configure"],
    };
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "user-1",
        email: "exam.officer@school.example",
        fullName: "Exam Officer",
        isPlatformSuperAdmin: false,
        memberships: [examOfficer],
        activeTenantId: "tenant-1",
        activeMembership: examOfficer,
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
      can: (permission) => examOfficer.permissions.includes(permission),
      moduleActive: (moduleCode) => moduleCode === "examinations",
      reloadSession: vi.fn(),
    });
    vi.mocked(listExamSessions).mockResolvedValue([examSession]);
    vi.mocked(listUnits).mockResolvedValue([{
      id: "unit-1",
      tenant_id: "tenant-1",
      department_id: "department-1",
      code: "ICT101",
      name: "Computer Applications",
      unit_type: "both",
      credit_hours: 3,
      theory_hours: 30,
      practical_hours: 45,
    }]);
    vi.mocked(listExamFacilities).mockResolvedValue([{
      id: "facility-1",
      code: "ROOM1",
      name: "Examination Hall",
      facility_type: "exam_room",
      capacity: 100,
    }]);
    vi.mocked(listExamInvigilators).mockResolvedValue([{
      user_id: "invigilator-1",
      staff_number: "STAFF-1",
      first_name: "Pat",
      last_name: "Trainer",
    }]);

    renderPage();
    await screen.findByRole("option", { name: /EXAM-2027/ });
    await screen.findAllByRole("option", { name: /ICT101/ });
    await screen.findByRole("option", { name: /Examination Hall/ });
    await screen.findByRole("option", { name: /Pat Trainer/ });
    fireEvent.change(screen.getByLabelText("Exam session"), { target: { value: "session-1" } });
    fireEvent.change(screen.getByLabelText("Timetable unit"), { target: { value: "unit-1" } });
    fireEvent.change(screen.getByLabelText("Facility"), { target: { value: "facility-1" } });
    fireEvent.change(screen.getByLabelText("Invigilator"), { target: { value: "invigilator-1" } });
    fireEvent.change(screen.getByLabelText("Timetable date"), { target: { value: "2027-06-02" } });
    fireEvent.change(screen.getByLabelText("Timetable start time"), { target: { value: "09:00" } });
    fireEvent.change(screen.getByLabelText("Timetable end time"), { target: { value: "12:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Add timetable slot" }));

    await waitFor(() => {
      expect(createExamTimetableSlot).toHaveBeenCalledWith("tenant-1", {
        examSessionId: "session-1",
        unitId: "unit-1",
        facilityId: "facility-1",
        examDate: "2027-06-02",
        startTime: "09:00",
        endTime: "12:00",
        paperType: "theory",
        invigilatorUserId: "invigilator-1",
      });
    });
  });

  it("submits a result to the configured sequential workflow", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    await waitFor(() => {
      expect(submitExamResultForApproval).toHaveBeenCalledWith("tenant-1", "result-1");
    });
    expect(await screen.findByText("Examination result submitted for sequential approval.")).toBeInTheDocument();
  });

  it("shows the current approval step without direct moderation, approval, or publication actions", async () => {
    vi.mocked(listExamResults).mockResolvedValue([{
      ...result,
      status: "moderated",
      workflow_request_status: "pending",
      current_step_name: "Senate review",
    }]);
    renderPage();

    expect(await screen.findByText("Awaiting Senate review")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Moderate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
  });

  it("surfaces workflow configuration errors", async () => {
    vi.mocked(submitExamResultForApproval).mockRejectedValue(
      new Error("Configure an active workflow with code exam_results_approval before submitting results.")
    );
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Submit for approval" }));

    expect(await screen.findByText(/Configure an active workflow with code exam_results_approval/)).toBeInTheDocument();
  });
});
