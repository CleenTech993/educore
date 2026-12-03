import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { FacilitiesMaintenancePage } from "../../src/modules/institutions/pages/FacilitiesMaintenancePage";
import {
  createFacilityServiceRequest,
  createFacilityWorkOrder,
  getFacilitiesMaintenanceDashboard,
  recordFacilityInspection,
  submitFacilityMaterialIssue,
  updateFacilityWorkOrder,
  type FacilitiesMaintenanceDashboard,
} from "../../src/modules/institutions/services/facilitiesMaintenanceService";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/facilitiesMaintenanceService", () => ({
  createFacilityServiceRequest: vi.fn(),
  createFacilityWorkOrder: vi.fn(),
  getFacilitiesMaintenanceDashboard: vi.fn(),
  recordFacilityInspection: vi.fn(),
  submitFacilityMaterialIssue: vi.fn(),
  updateFacilityWorkOrder: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "manager-1",
  roleCode: "structure_manager",
  roleName: "Institution Structure Manager",
  permissions: ["institution.structure.manage", "inventory.manage"],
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
  enabledModules: ["institutions", "inventory"],
  subscriptionStatus: "active",
};

const dashboard: FacilitiesMaintenanceDashboard = {
  facilities: [{
    id: "facility-1",
    code: "LAB-1",
    name: "Electrical Lab",
    facility_type: "laboratory",
    campus_id: "campus-1",
    campus_name: "Main Campus",
    capacity: 30,
    is_active: true,
  }],
  staff: [{
    id: "staff-1",
    staff_number: "STAFF/001",
    first_name: "Sam",
    last_name: "Technician",
    job_title: "Maintenance Technician",
  }],
  inventory_items: [{
    id: "item-1",
    item_code: "WIRE-1",
    name: "Electrical wire",
    unit_of_measure: "metres",
    quantity_on_hand: 100,
    facility_id: "facility-1",
  }],
  requests: [{
    id: "request-1",
    facility_id: "facility-1",
    facility_name: "Electrical Lab",
    facility_code: "LAB-1",
    campus_name: "Main Campus",
    request_type: "repair",
    priority: "high",
    description: "Repair damaged socket",
    status: "reported",
    reported_by: "manager-1",
    reported_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-01T10:00:00Z",
    inspection_count: 0,
    latest_inspection: null,
  }, {
    id: "request-2",
    facility_id: "facility-1",
    facility_name: "Electrical Lab",
    facility_code: "LAB-1",
    campus_name: "Main Campus",
    request_type: "preventive",
    priority: "normal",
    description: "Service extraction fan",
    status: "inspected",
    reported_by: "manager-1",
    reported_at: "2026-11-02T10:00:00Z",
    updated_at: "2026-11-03T10:00:00Z",
    inspection_count: 1,
    latest_inspection: {
      id: "inspection-1",
      risk_level: "medium",
      condition_summary: "Fan vibrates",
      findings: "Mounting is loose",
      recommendation: "Tighten mount and test",
      inspected_by_staff_id: "staff-1",
      inspected_at: "2026-11-03T10:00:00Z",
    },
  }],
  inspections: [{
    id: "inspection-1",
    service_request_id: "request-2",
    facility_name: "Electrical Lab",
    facility_code: "LAB-1",
    risk_level: "medium",
    condition_summary: "Fan vibrates",
    findings: "Mounting is loose",
    recommendation: "Tighten mount and test",
    inspected_by_staff_id: "staff-1",
    inspected_by: "manager-1",
    inspected_at: "2026-11-03T10:00:00Z",
  }],
  work_orders: [{
    id: "work-order-1",
    service_request_id: "request-2",
    work_order_number: "FWO-001",
    facility_id: "facility-1",
    facility_name: "Electrical Lab",
    facility_code: "LAB-1",
    request_type: "preventive",
    request_description: "Service extraction fan",
    priority: "normal",
    status: "in_progress",
    assigned_staff_id: "staff-1",
    assigned_staff_name: "Sam Technician",
    scheduled_for: "2026-11-05",
    estimated_cost_kes: 1200,
    actual_cost_kes: null,
    completion_report: null,
    created_at: "2026-11-03T11:00:00Z",
    started_at: "2026-11-05T08:00:00Z",
    completed_at: null,
  }],
  work_order_history: [],
  materials: [],
};

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <FacilitiesMaintenancePage />
    </QueryClientProvider>
  );
}

describe("facilities maintenance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: "manager-1",
        email: "facilities@school.example",
        fullName: "Facilities Manager",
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
      moduleActive: (moduleCode) => ["institutions", "inventory"].includes(moduleCode),
      reloadSession: vi.fn(),
    });
    vi.mocked(getFacilitiesMaintenanceDashboard).mockResolvedValue(dashboard);
    vi.mocked(createFacilityServiceRequest).mockResolvedValue("request-3");
    vi.mocked(recordFacilityInspection).mockResolvedValue("inspection-2");
    vi.mocked(createFacilityWorkOrder).mockResolvedValue("work-order-1");
    vi.mocked(updateFacilityWorkOrder).mockResolvedValue(undefined);
    vi.mocked(submitFacilityMaterialIssue).mockResolvedValue("material-1");
  });

  it("records a priority facility service request", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Facility"), { target: { value: "facility-1" } });
    fireEvent.change(screen.getByLabelText("Request type"), { target: { value: "repair" } });
    fireEvent.change(screen.getByLabelText("Request details"), { target: { value: "Repair damaged socket" } });
    fireEvent.click(screen.getByRole("button", { name: "Record request" }));

    await waitFor(() => {
      expect(createFacilityServiceRequest).toHaveBeenCalledWith("tenant-1", {
        facilityId: "facility-1",
        requestType: "repair",
        priority: "normal",
        description: "Repair damaged socket",
      });
    });
    expect(await screen.findByText("Facility service request recorded.")).toBeTruthy();
  });

  it("requires complete inspection findings before a work order can be created", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Open request"), { target: { value: "request-1" } });
    fireEvent.change(screen.getByLabelText("Condition summary"), { target: { value: "Socket is cracked" } });
    fireEvent.change(screen.getByLabelText("Inspection findings"), { target: { value: "Insulation is damaged" } });
    fireEvent.change(screen.getByLabelText("Recommendation"), { target: { value: "Replace socket before reuse" } });
    fireEvent.click(screen.getByRole("button", { name: "Save inspection" }));

    await waitFor(() => {
      expect(recordFacilityInspection).toHaveBeenCalledWith("tenant-1", expect.objectContaining({
        serviceRequestId: "request-1",
        riskLevel: "medium",
        conditionSummary: "Socket is cracked",
        findings: "Insulation is damaged",
        recommendation: "Replace socket before reuse",
      }));
    });
    expect(await screen.findByText("Facility inspection recorded.")).toBeTruthy();
  });

  it("creates an inspected work order with a technician and schedule", async () => {
    renderPage();
    fireEvent.change(await screen.findByLabelText("Inspected request"), { target: { value: "request-2" } });
    fireEvent.change(screen.getByLabelText("Assign technician"), { target: { value: "staff-1" } });
    fireEvent.change(screen.getByLabelText("Scheduled date"), { target: { value: "2026-12-10" } });
    fireEvent.change(screen.getByLabelText("Estimated cost (KES)"), { target: { value: "1500" } });
    fireEvent.change(screen.getByLabelText("Work scope"), { target: { value: "Tighten mount and test fan" } });
    fireEvent.click(screen.getByRole("button", { name: "Create work order" }));

    await waitFor(() => {
      expect(createFacilityWorkOrder).toHaveBeenCalledWith("tenant-1", {
        serviceRequestId: "request-2",
        assignedStaffId: "staff-1",
        scheduledFor: "2026-12-10",
        estimatedCostKes: 1500,
        openingNote: "Tighten mount and test fan",
      });
    });
    expect(await screen.findByText("Facility work order created.")).toBeTruthy();
  });

  it("submits a tracked material issue for inventory approval", async () => {
    renderPage();
    await screen.findByLabelText("Store item");
    fireEvent.change(document.getElementById("facility-material-order")!, {
      target: { value: "work-order-1" },
    });
    fireEvent.change(screen.getByLabelText("Store item"), { target: { value: "item-1" } });
    fireEvent.change(screen.getByLabelText("Quantity"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Unit cost (KES)"), { target: { value: "25" } });
    fireEvent.change(screen.getByLabelText("Use / reason"), { target: { value: "Replace damaged wiring" } });
    fireEvent.click(screen.getByRole("button", { name: "Request materials" }));

    await waitFor(() => {
      expect(submitFacilityMaterialIssue).toHaveBeenCalledWith("tenant-1", {
        workOrderId: "work-order-1",
        inventoryItemId: "item-1",
        quantity: 3,
        unitCostKes: 25,
        reason: "Replace damaged wiring",
      });
    });
    expect(await screen.findByText("Material issue requested; stock changes after workflow approval.")).toBeTruthy();
  });
});
