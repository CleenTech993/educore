import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AttendancePage } from "../../src/modules/attendance/pages/AttendancePage";
import {
  createAttendanceSession,
  listAttendanceRoster,
  listAttendanceSessions,
  markStudentAttendance,
  reviewAttendanceCorrection,
} from "../../src/modules/attendance/services/attendanceService";
import { listCohorts, listUnits } from "../../src/modules/academics/services/academicsService";
import { listTimetableSlots } from "../../src/modules/timetable/services/timetableService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      activeTenantId: "tenant-1",
      userId: "trainer-1",
      activeMembership: { tenantId: "tenant-1" },
    },
    can: () => true,
    moduleActive: () => true,
  }),
}));

vi.mock("../../src/modules/attendance/services/attendanceService", () => ({
  computeAttendancePercentage: vi.fn(() => 100),
  createAttendanceSession: vi.fn(),
  listAttendanceRoster: vi.fn(),
  listAttendanceSessions: vi.fn(),
  markStudentAttendance: vi.fn(),
  reviewAttendanceCorrection: vi.fn(),
}));

vi.mock("../../src/modules/academics/services/academicsService", () => ({
  listCohorts: vi.fn(),
  listUnits: vi.fn(),
}));

vi.mock("../../src/modules/timetable/services/timetableService", () => ({
  listTimetableSlots: vi.fn(),
}));

const sessionDate = "2026-03-16";
const attendanceRow = {
  record_id: null,
  student_id: "student-1",
  admission_number: "EDU/001",
  first_name: "Ana",
  last_name: "Learner",
  status: null,
  marked_at: null,
  correction_state: "none" as const,
  correction_requested_status: null,
  correction_reason: null,
  correction_requested_by: null,
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AttendancePage />
    </QueryClientProvider>
  );
}

describe("attendance session register", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listAttendanceSessions).mockResolvedValue([]);
    vi.mocked(listAttendanceRoster).mockResolvedValue([attendanceRow]);
    vi.mocked(createAttendanceSession).mockResolvedValue("session-1");
    vi.mocked(markStudentAttendance).mockResolvedValue();
    vi.mocked(reviewAttendanceCorrection).mockResolvedValue();
    vi.mocked(listTimetableSlots).mockResolvedValue([{
      id: "slot-1",
      tenant_id: "tenant-1",
      academic_term_id: "term-1",
      cohort_id: "cohort-1",
      unit_id: "unit-1",
      trainer_staff_id: "staff-1",
      facility_id: "room-1",
      day_of_week: 1,
      start_time: "08:00",
      end_time: "09:00",
      session_type: "theory",
      is_published: true,
      conflict_override_reason: null,
      revision_number: 1,
    }]);
    vi.mocked(listCohorts).mockResolvedValue([{
      id: "cohort-1",
      tenant_id: "tenant-1",
      programme_id: "programme-1",
      curriculum_version_id: "curriculum-1",
      intake_id: "intake-1",
      campus_id: "campus-1",
      code: "ICT-1",
      name: "ICT Class",
      capacity: 30,
      stage_number: 1,
    }]);
    vi.mocked(listUnits).mockResolvedValue([{
      id: "unit-1",
      tenant_id: "tenant-1",
      department_id: "department-1",
      code: "ICT101",
      name: "Digital Skills",
      unit_type: "both",
      credit_hours: 3,
      theory_hours: 2,
      practical_hours: 1,
    }]);
  });

  it("opens a published session register and records learner attendance", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Session date"), { target: { value: sessionDate } });
    fireEvent.change(screen.getByLabelText("Published timetable session"), { target: { value: "slot-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Open attendance register" }));

    await waitFor(() => {
      expect(createAttendanceSession).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        timetableSlotId: "slot-1",
        sessionDate,
      });
    });
    fireEvent.click(await screen.findByRole("button", { name: "Record mark" }));
    await waitFor(() => {
      expect(markStudentAttendance).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        sessionId: "session-1",
        studentId: "student-1",
        status: "present",
        correctionReason: undefined,
      });
    });
  });

  it("requires a reason before submitting a correction to an existing attendance mark", async () => {
    vi.mocked(listAttendanceSessions).mockResolvedValue([{
      id: "session-1",
      tenant_id: "tenant-1",
      timetable_slot_id: "slot-1",
      cohort_id: "cohort-1",
      unit_id: "unit-1",
      trainer_user_id: "trainer-1",
      session_date: sessionDate,
      session_type: "theory",
      created_at: `${sessionDate}T08:00:00Z`,
    }]);
    vi.mocked(listAttendanceRoster).mockResolvedValue([{
      ...attendanceRow,
      record_id: "record-1",
      status: "absent",
      correction_state: "none",
    }]);
    renderPage();
    fireEvent.change(await screen.findByLabelText("Attendance status for Ana Learner"), { target: { value: "present" } });
    const requestButton = await screen.findByRole("button", { name: "Request correction" });
    expect(requestButton).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Correction reason for Ana Learner"), {
      target: { value: "The learner attended the session." },
    });
    fireEvent.click(requestButton);

    await waitFor(() => {
      expect(markStudentAttendance).toHaveBeenCalledWith({
        tenantId: "tenant-1",
        sessionId: "session-1",
        studentId: "student-1",
        status: "present",
        correctionReason: "The learner attended the session.",
      });
    });
  });
});
