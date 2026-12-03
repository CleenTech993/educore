import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { WelfarePage } from "../../src/modules/welfare/pages/WelfarePage";
import {
  createWelfareCase,
  getWelfareDashboard,
  requestStudentClubMembership,
  submitStudentWelfareRequest,
  type WelfareDashboard,
} from "../../src/modules/welfare/services/welfareService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/welfare/services/welfareService", () => ({
  createStudentClub: vi.fn(),
  createWelfareCase: vi.fn(),
  createWelfareReferral: vi.fn(),
  getWelfareDashboard: vi.fn(),
  leaveStudentClub: vi.fn(),
  manageStudentClubMembership: vi.fn(),
  requestStudentClubMembership: vi.fn(),
  submitStudentWelfareRequest: vi.fn(),
  updateStudentClub: vi.fn(),
  updateStudentWelfareRequest: vi.fn(),
  updateWelfareCase: vi.fn(),
  updateWelfareReferral: vi.fn(),
  withdrawStudentWelfareRequest: vi.fn(),
}));

const baseMembership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "student-user",
  roleCode: "student",
  roleName: "Student",
  permissions: [],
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
  enabledModules: ["welfare"],
  subscriptionStatus: "active",
};

const dashboard: WelfareDashboard = {
  can_manage: false,
  officers: [],
  staff: [],
  students: [{
    id: "student-1",
    admission_number: "TEST/001",
    first_name: "Amina",
    last_name: "Learner",
    status: "active",
  }],
  requests: [],
  request_history: [],
  cases: [],
  case_history: [],
  referrals: [],
  referral_history: [],
  clubs: [{
    id: "club-1",
    club_code: "ROBOTICS",
    name: "Robotics Society",
    category: "Technology",
    patron_staff_id: null,
    patron_name: null,
    description: "Build and program robots.",
    meeting_details: "Wednesdays after class",
    is_active: true,
  }],
  memberships: [],
  membership_history: [],
  metrics: { open_cases: 0, open_requests: 0, active_clubs: 1 },
};

function setAuth(canManage: boolean) {
  const activeMembership: TenantMembership = {
    ...baseMembership,
    userId: canManage ? "welfare-officer" : "student-user",
    roleCode: canManage ? "welfare_officer" : "student",
    permissions: canManage ? ["students.read", "welfare.confidential.manage"] : [],
  };
  vi.mocked(useAuth).mockReturnValue({
    session: {
      userId: activeMembership.userId,
      email: "welfare@school.example",
      fullName: canManage ? "Welfare Officer" : "Amina Learner",
      isPlatformSuperAdmin: false,
      memberships: [activeMembership],
      activeTenantId: "tenant-1",
      activeMembership,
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
    can: (permission) => activeMembership.permissions.includes(permission),
    moduleActive: (moduleCode) => moduleCode === "welfare" || moduleCode === "student-portal",
    reloadSession: vi.fn(),
  });
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <WelfarePage />
    </QueryClientProvider>
  );
}

describe("Welfare and student affairs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setAuth(false);
    vi.mocked(getWelfareDashboard).mockResolvedValue(dashboard);
    vi.mocked(submitStudentWelfareRequest).mockResolvedValue("request-1");
    vi.mocked(requestStudentClubMembership).mockResolvedValue("membership-2");
    vi.mocked(createWelfareCase).mockResolvedValue("case-1");
  });

  it("allows a linked student to submit a private support request and request club membership", async () => {
    renderPage();

    expect(await screen.findByText("My support requests")).toBeTruthy();
    expect(screen.queryByText("Confidential welfare & discipline casework")).toBeNull();
    fireEvent.change(screen.getByLabelText("Request summary"), { target: { value: "Need counselling support" } });
    fireEvent.change(screen.getByLabelText("Details for the Welfare Officer"), { target: { value: "I would like to speak privately with a counsellor." } });
    fireEvent.click(screen.getByRole("button", { name: "Submit confidential request" }));

    await waitFor(() => {
      expect(submitStudentWelfareRequest).toHaveBeenCalledWith("tenant-1", {
        studentId: "student-1",
        category: "counselling",
        subject: "Need counselling support",
        description: "I would like to speak privately with a counsellor.",
      });
    });
    expect(await screen.findByText("Your support request has been submitted.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Robotics Society: Request to join" }));
    await waitFor(() => {
      expect(requestStudentClubMembership).toHaveBeenCalledWith("tenant-1", {
        clubId: "club-1",
        studentId: "student-1",
      });
    });
    expect(await screen.findByText("Club membership requested.")).toBeTruthy();
  }, 15000);

  it("allows authorized Welfare Officers to open confidential cases", async () => {
    const managerDashboard: WelfareDashboard = {
      ...dashboard,
      can_manage: true,
      officers: [{ id: "welfare-officer", full_name: "Welfare Officer" }],
      staff: [],
    };
    setAuth(true);
    vi.mocked(getWelfareDashboard).mockResolvedValue(managerDashboard);
    renderPage();

    fireEvent.change(await screen.findByLabelText("Student"), { target: { value: "student-1" } });
    fireEvent.change(screen.getByLabelText("Case summary"), { target: { value: "Confidential student welfare concern" } });
    fireEvent.change(screen.getByLabelText("Confidential intake notes"), { target: { value: "Private intake detail recorded for assigned case staff." } });
    fireEvent.click(screen.getByRole("button", { name: "Open confidential case" }));

    await waitFor(() => {
      expect(createWelfareCase).toHaveBeenCalledWith("tenant-1", {
        studentId: "student-1",
        category: "counselling",
        severity: "normal",
        summary: "Confidential student welfare concern",
        confidentialNotes: "Private intake detail recorded for assigned case staff.",
        assignedOfficerId: null,
      });
    });
    expect(await screen.findByText("Confidential welfare case opened.")).toBeTruthy();
  }, 15000);
});
