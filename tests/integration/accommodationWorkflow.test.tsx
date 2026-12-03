import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { AccommodationPage } from "../../src/modules/accommodation/pages/AccommodationPage";
import {
  checkInHostelAllocation,
  checkOutHostelAllocation,
  createHostelBed,
  createHostelBlock,
  createHostelMaintenanceRequest,
  createHostelRoom,
  decideHostelApplication,
  decideHostelTransfer,
  getAccommodationDashboard,
  requestHostelTransfer,
  submitHostelApplication,
  updateHostelClearance,
  updateHostelMaintenanceRequest,
  updateHostelRoom,
  type AccommodationDashboard,
} from "../../src/modules/accommodation/services/accommodationService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/accommodation/services/accommodationService", () => ({
  checkInHostelAllocation: vi.fn(),
  checkOutHostelAllocation: vi.fn(),
  createHostelBed: vi.fn(),
  createHostelBlock: vi.fn(),
  createHostelMaintenanceRequest: vi.fn(),
  createHostelRoom: vi.fn(),
  decideHostelApplication: vi.fn(),
  decideHostelTransfer: vi.fn(),
  getAccommodationDashboard: vi.fn(),
  requestHostelTransfer: vi.fn(),
  submitHostelApplication: vi.fn(),
  updateHostelClearance: vi.fn(),
  updateHostelMaintenanceRequest: vi.fn(),
  updateHostelRoom: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "manager-1",
  roleCode: "hostel_manager",
  roleName: "Hostel Manager",
  permissions: ["hostel.manage"],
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
  enabledModules: ["hostel"],
  subscriptionStatus: "active",
};

const dashboard: AccommodationDashboard = {
  blocks: [{
    id: "block-1",
    tenant_id: "tenant-1",
    campus_id: "campus-1",
    campus_name: "Main Campus",
    code: "A",
    name: "Block A",
    gender_restriction: "mixed",
  }],
  rooms: [{
    id: "room-1",
    hostel_block_id: "block-1",
    block_name: "Block A",
    block_code: "A",
    room_number: "101",
    floor_number: 1,
    bed_capacity: 2,
    term_fee_kes: 12000,
    status: "available",
  }],
  beds: [{
    id: "bed-1",
    room_id: "room-1",
    room_number: "101",
    block_id: "block-1",
    block_name: "Block A",
    bed_code: "A1",
    is_occupied: false,
    is_available: true,
  }],
  applications: [{
    id: "application-1",
    student_id: "student-1",
    student_name: "Ada Learner",
    admission_number: "TEST/001",
    gender: "female",
    academic_term_id: "term-1",
    term_name: "Term 1",
    preferred_block_id: null,
    preferred_block_name: null,
    applicant_notes: null,
    status: "submitted",
    submitted_at: "2026-01-01T10:00:00Z",
    decision_note: null,
  }],
  allocations: [{
    id: "allocation-1",
    student_id: "student-1",
    student_name: "Ada Learner",
    admission_number: "TEST/001",
    gender: "female",
    academic_term_id: "term-1",
    term_name: "Term 1",
    bed_id: "bed-1",
    bed_code: "A1",
    room_id: "room-1",
    room_number: "101",
    block_name: "Block A",
    status: "approved",
    allocated_at: "2026-01-01T10:00:00Z",
    checked_out_at: null,
    hostel_invoice_id: "invoice-1",
    invoice_number: "HST-1",
    invoice_amount_kes: 12000,
    invoice_balance_kes: 12000,
    invoice_status: "unpaid",
  }],
  transfers: [],
  maintenance: [],
  clearances: [],
  terms: [{
    id: "term-1",
    code: "2026-T1",
    name: "Term 1",
    start_date: "2026-01-01",
    end_date: "2026-04-30",
    is_current: true,
  }],
  campuses: [{ id: "campus-1", code: "MAIN", name: "Main Campus" }],
  students: [{
    id: "student-1",
    admission_number: "TEST/001",
    first_name: "Ada",
    last_name: "Learner",
    gender: "female",
  }],
  staff: [{
    id: "staff-1",
    staff_number: "STAFF/001",
    first_name: "Sam",
    last_name: "Technician",
    job_title: "Maintenance Technician",
  }],
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <AccommodationPage />
    </QueryClientProvider>
  );
}

describe("accommodation operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "manager-1",
        email: "hostel@school.example",
        fullName: "Hostel Manager",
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
      moduleActive: (moduleCode) => moduleCode === "hostel",
      reloadSession: vi.fn(),
    });
    vi.mocked(getAccommodationDashboard).mockResolvedValue(dashboard);
    vi.mocked(createHostelBlock).mockResolvedValue("block-2");
    vi.mocked(createHostelRoom).mockResolvedValue("room-2");
    vi.mocked(createHostelBed).mockResolvedValue("bed-2");
    vi.mocked(updateHostelRoom).mockResolvedValue(undefined);
    vi.mocked(submitHostelApplication).mockResolvedValue("application-2");
    vi.mocked(decideHostelApplication).mockResolvedValue("allocation-2");
    vi.mocked(checkInHostelAllocation).mockResolvedValue(undefined);
    vi.mocked(checkOutHostelAllocation).mockResolvedValue(undefined);
    vi.mocked(requestHostelTransfer).mockResolvedValue("transfer-2");
    vi.mocked(decideHostelTransfer).mockResolvedValue("allocation-3");
    vi.mocked(createHostelMaintenanceRequest).mockResolvedValue("maintenance-2");
    vi.mocked(updateHostelMaintenanceRequest).mockResolvedValue(undefined);
    vi.mocked(updateHostelClearance).mockResolvedValue("clearance-2");
  });

  it("submits an accommodation application for a student and academic term", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Student"), { target: { value: "student-1" } });
    fireEvent.change(screen.getByLabelText("Academic term"), { target: { value: "term-1" } });
    fireEvent.change(document.getElementById("hostel-application-notes")!, {
      target: { value: "Near the dining hall" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));

    await waitFor(() => {
      expect(submitHostelApplication).toHaveBeenCalledWith("tenant-1", {
        studentId: "student-1",
        termId: "term-1",
        preferredBlockId: null,
        notes: "Near the dining hall",
      });
    });
    expect(await screen.findByText("Accommodation application submitted.")).toBeTruthy();
  });

  it("requires a bed selection and approves an application with an assigned bed", async () => {
    renderPage();
    const approvalButton = await screen.findByRole("button", { name: "Approve & assign" });
    expect((approvalButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Bed for application decision"), { target: { value: "bed-1" } });
    fireEvent.change(document.getElementById("hostel-decision-note")!, {
      target: { value: "Eligibility confirmed" },
    });
    fireEvent.click(approvalButton);

    await waitFor(() => {
      expect(decideHostelApplication).toHaveBeenCalledWith("tenant-1", {
        applicationId: "application-1",
        decision: "approved",
        bedId: "bed-1",
        note: "Eligibility confirmed",
      });
    });
    expect(await screen.findByText(/Application approved, bed reserved/)).toBeTruthy();
  });

  it("checks a student into an approved allocation", async () => {
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Check in" }));

    await waitFor(() => expect(checkInHostelAllocation).toHaveBeenCalledWith("tenant-1", "allocation-1"));
    expect(await screen.findByText("Student checked in.")).toBeTruthy();
  });

  it("surfaces server errors instead of showing a successful application message", async () => {
    vi.mocked(submitHostelApplication).mockRejectedValueOnce(new Error("Student already has an application."));
    renderPage();
    fireEvent.change(await screen.findByLabelText("Student"), { target: { value: "student-1" } });
    fireEvent.change(screen.getByLabelText("Academic term"), { target: { value: "term-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit application" }));

    expect(await screen.findByText("Student already has an application.")).toBeTruthy();
    expect(screen.queryByText("Accommodation application submitted.")).toBeNull();
  });
});
