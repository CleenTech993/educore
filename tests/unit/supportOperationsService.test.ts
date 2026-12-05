import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  bookSportsFacility,
  createFarmCropCycle,
  createSupportServiceRecord,
  createSportsFacility,
  getFarmOperationsDashboard,
  getSportsOperationsDashboard,
  recordFarmActivity,
} from "../../src/modules/support-operations/services/supportOperationsService";
import { getSupabaseClient } from "../../src/core/configuration/supabaseClient";

vi.mock("../../src/core/configuration/supabaseClient", () => ({
  getSupabaseClient: vi.fn(),
}));

describe("support operations tenant-scoped service", () => {
  const rpc = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupabaseClient).mockReturnValue({ rpc } as never);
    rpc.mockResolvedValue({ data: "operation-id", error: null });
  });

  it("uses explicit tenant context for sports reads, facilities and bookings", async () => {
    rpc.mockResolvedValueOnce({ data: { facilities: [], bookings: [] }, error: null });
    await getSportsOperationsDashboard("tenant-sports");
    expect(rpc).toHaveBeenLastCalledWith("get_sports_operations_dashboard", {
      p_tenant_id: "tenant-sports",
    });

    await createSportsFacility("tenant-sports", {
      facilityCode: "court-a",
      name: "Main Court",
      sportType: "Basketball",
      location: "East campus",
      capacity: 24,
    });
    expect(rpc).toHaveBeenLastCalledWith("create_sports_facility", {
      p_tenant_id: "tenant-sports",
      p_facility_code: "court-a",
      p_name: "Main Court",
      p_sport_type: "Basketball",
      p_location: "East campus",
      p_capacity: 24,
    });

    await bookSportsFacility("tenant-sports", {
      facilityId: "facility-1",
      title: "Basketball practice",
      eventType: "training",
      startsAt: "2027-01-15T10:00:00.000Z",
      endsAt: "2027-01-15T12:00:00.000Z",
      expectedParticipants: 20,
      organizer: "Sports office",
    });
    expect(rpc).toHaveBeenLastCalledWith("book_sports_facility", expect.objectContaining({
      p_tenant_id: "tenant-sports",
      p_facility_id: "facility-1",
      p_expected_participants: 20,
    }));
  });

  it("validates dashboard response shapes and sends farm activity details to the tenant RPC", async () => {
    rpc.mockResolvedValueOnce({ data: { plots: [], cycles: [], activities: [] }, error: null });
    await expect(getFarmOperationsDashboard("tenant-farm")).resolves.toEqual({
      plots: [],
      cycles: [],
      activities: [],
    });

    rpc.mockResolvedValueOnce({ data: { plots: [], cycles: [] }, error: null });
    await expect(getFarmOperationsDashboard("tenant-farm")).rejects.toThrow("invalid response");

    await recordFarmActivity("tenant-farm", {
      cropCycleId: "cycle-1",
      activityType: "harvest",
      activityDate: "2027-01-15",
      notes: "First harvest",
      quantity: 18.5,
      quantityUnit: "kg",
      recordedCostKes: null,
    });
    expect(rpc).toHaveBeenLastCalledWith("record_farm_activity", expect.objectContaining({
      p_tenant_id: "tenant-farm",
      p_crop_cycle_id: "cycle-1",
      p_activity_type: "harvest",
      p_quantity: 18.5,
      p_quantity_unit: "kg",
    }));
  });

  it("passes structured support records and rejects missing tenant context before RPC calls", async () => {
    await createSupportServiceRecord("tenant-services", {
      serviceId: "service-1",
      recordType: "maintenance",
      title: "Repair irrigation pump",
      description: "",
      priority: "high",
      dueDate: null,
      assignedStaffId: null,
      details: { asset: "pump-2" },
    });
    expect(rpc).toHaveBeenLastCalledWith("create_institution_support_service_record", expect.objectContaining({
      p_tenant_id: "tenant-services",
      p_service_id: "service-1",
      p_priority: "high",
      p_details: { asset: "pump-2" },
    }));

    await expect(createFarmCropCycle("", {
      plotId: "plot-1",
      cropName: "Maize",
      variety: "",
      plantedOn: "2027-01-01",
      expectedHarvestOn: null,
    })).rejects.toThrow("Active tenant context is required");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});
