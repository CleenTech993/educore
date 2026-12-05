import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CleaningSanitationPage } from "../../src/modules/cleaning/pages/CleaningSanitationPage";
import { LaundryOperationsPage } from "../../src/modules/cleaning/pages/LaundryOperationsPage";
import {
  assignCleaningSchedule,
  completeCleaningAssignment,
  createCleaningZone,
  getCleaningDashboard,
  getLaundryDashboard,
  recordLaundryLinenMovement,
  setCleaningAssignmentCheck,
  setLaundryChargeRate,
  type CleaningDashboard,
  type LaundryDashboard,
} from "../../src/modules/cleaning/services/cleaningLaundryService";

vi.mock("../../src/modules/cleaning/services/cleaningLaundryService", () => ({
  assignCleaningSchedule: vi.fn(),
  completeCleaningAssignment: vi.fn(),
  createCleaningZone: vi.fn(),
  getCleaningDashboard: vi.fn(),
  getLaundryDashboard: vi.fn(),
  recordLaundryLinenMovement: vi.fn(),
  setCleaningAssignmentCheck: vi.fn(),
  setLaundryChargeRate: vi.fn(),
  createLaundryRequest: vi.fn(),
  createLaundryBatch: vi.fn(),
  updateLaundryBatchStatus: vi.fn(),
  updateLaundryRequestStatus: vi.fn(),
  recordCleaningInspection: vi.fn(),
  recordCleaningSupplyUsage: vi.fn(),
  recordCleaningWaste: vi.fn(),
  createCleaningSchedule: vi.fn(),
  verifyCleaningAssignment: vi.fn(),
}));

const cleaningDashboard: CleaningDashboard = {
  campuses: [{ id: "campus-a", name: "Main Campus" }],
  facilities: [{ id: "facility-a", campus_id: "campus-a", name: "Library" }],
  zones: [{
    id: "zone-a", campus_id: "campus-a", campus_name: "Main Campus", facility_id: "facility-a",
    facility_name: "Library", name: "Library floor", location_details: null, is_active: true,
  }],
  schedules: [{
    id: "schedule-a", zone_id: "zone-a", zone_name: "Library floor", title: "Daily clean",
    frequency: "daily", starts_on: "2026-12-01", due_time: "08:00", is_active: true,
    checklist_items: [{ id: "check-a", position: 1, item_text: "Mop floor", is_done: false, note: null }],
  }],
  assignments: [{
    id: "assignment-a", schedule_id: "schedule-a", zone_id: "zone-a", zone_name: "Library floor",
    schedule_title: "Daily clean", staff_id: "staff-a", staff_name: "A. Cleaner",
    scheduled_for: "2026-12-05", status: "assigned", completion_note: null, verification_note: null,
    checklist_items: [{ id: "check-a", position: 1, item_text: "Mop floor", is_done: false, note: null }],
  }],
  staff: [{ id: "staff-a", staff_number: "S-001", first_name: "A.", last_name: "Cleaner" }],
  inventory_items: [{ id: "item-a", item_code: "SOAP", name: "Detergent", unit_of_measure: "litre", quantity_on_hand: 5 }],
  supplies: [],
  waste_records: [],
  inspections: [],
};

const laundryDashboard: LaundryDashboard = {
  requests: [{
    id: "request-a", request_number: "LR-001", requester_name: "Sam Student", requester_type: "student",
    items_summary: "Bed linen", quantity: 2, due_date: null, charge_rate_id: null, charge_code: null,
    charge_amount_kes: 0, status: "received", created_at: "2026-12-05",
  }],
  batches: [],
  movements: [],
  charge_rates: [{ id: "rate-a", code: "DAMAGE", description: "Damaged linen", amount_kes: 250, is_active: true }],
  inventory_items: [{ id: "linen-a", item_code: "SHEET", name: "Single sheet", unit_of_measure: "pcs" }],
};

function renderWithQuery(element: React.ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
}

describe("cleaning and laundry operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCleaningDashboard).mockResolvedValue(cleaningDashboard);
    vi.mocked(getLaundryDashboard).mockResolvedValue(laundryDashboard);
    vi.mocked(createCleaningZone).mockResolvedValue("zone-b");
    vi.mocked(assignCleaningSchedule).mockResolvedValue("assignment-b");
    vi.mocked(setCleaningAssignmentCheck).mockResolvedValue(undefined);
    vi.mocked(completeCleaningAssignment).mockResolvedValue(undefined);
    vi.mocked(recordLaundryLinenMovement).mockResolvedValue("movement-a");
    vi.mocked(setLaundryChargeRate).mockResolvedValue("rate-b");
  });

  it("uses the supplied tenant for cleaning setup and completion records", async () => {
    renderWithQuery(<CleaningSanitationPage tenantId="tenant-a" canManage />);
    fireEvent.change(await screen.findByLabelText("Campus"), { target: { value: "campus-a" } });
    fireEvent.change(screen.getByLabelText("Facility (optional)"), { target: { value: "facility-a" } });
    fireEvent.change(screen.getByPlaceholderText("e.g. Science block washrooms"), { target: { value: "Library lobby" } });
    fireEvent.click(screen.getByRole("button", { name: "Save zone" }));

    await waitFor(() => expect(createCleaningZone).toHaveBeenCalledWith("tenant-a", {
      campusId: "campus-a", facilityId: "facility-a", name: "Library lobby", locationDetails: "",
    }));

    fireEvent.change(await screen.findByLabelText("Open assignment"), { target: { value: "assignment-a" } });
    fireEvent.click(screen.getByLabelText("Mop floor"));
    await waitFor(() => expect(setCleaningAssignmentCheck).toHaveBeenCalledWith("tenant-a", {
      assignmentId: "assignment-a", checklistItemId: "check-a", isDone: true, note: "",
    }));
    fireEvent.click(screen.getByRole("button", { name: "Submit completion" }));
    await waitFor(() => expect(completeCleaningAssignment).toHaveBeenCalledWith("tenant-a", "assignment-a", "Checklist completed."));
  });

  it("prevents cleaning mutations from a read-only page", async () => {
    renderWithQuery(<CleaningSanitationPage tenantId="tenant-b" canManage={false} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save zone" }).hasAttribute("disabled")).toBe(true));
    expect(createCleaningZone).not.toHaveBeenCalled();
  });

  it("records damage charges and permits updating charge rates in the tenant", async () => {
    renderWithQuery(<LaundryOperationsPage tenantId="tenant-laundry" canManage />);
    fireEvent.change(await screen.findByLabelText("Request (optional)"), { target: { value: "request-a" } });
    fireEvent.change(screen.getByLabelText("Linen inventory item (optional)"), { target: { value: "linen-a" } });
    fireEvent.change(screen.getByLabelText("Movement"), { target: { value: "damage" } });
    fireEvent.change(screen.getAllByLabelText("Quantity")[1], { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Charge rate (optional)"), { target: { value: "rate-a" } });
    fireEvent.click(screen.getByRole("button", { name: "Record movement" }));
    await waitFor(() => expect(recordLaundryLinenMovement).toHaveBeenCalledWith("tenant-laundry", {
      requestId: "request-a", batchId: null, inventoryItemId: "linen-a", movementType: "damage",
      quantity: 1, chargeRateId: "rate-a", note: "",
    }));

    fireEvent.change(screen.getByLabelText("Edit existing rate (optional)"), { target: { value: "rate-a" } });
    fireEvent.change(screen.getByLabelText("KES per unit"), { target: { value: "300" } });
    fireEvent.click(screen.getByRole("button", { name: "Save charge rate" }));
    await waitFor(() => expect(setLaundryChargeRate).toHaveBeenCalledWith("tenant-laundry", {
      rateId: "rate-a", code: "DAMAGE", description: "Damaged linen", amountKes: 300, isActive: true,
    }));
  });
});
