import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEventProposal,
  getEventsOperationsDashboard,
} from "../../src/modules/events/services/eventsOperationsService";
import { recordUtilityReading } from "../../src/modules/utilities/services/utilitiesOperationsService";
import { createPrintingJob } from "../../src/modules/printing/services/printingOperationsService";
import { getSupabaseClient } from "../../src/core/configuration/supabaseClient";

vi.mock("../../src/core/configuration/supabaseClient", () => ({
  getSupabaseClient: vi.fn(),
}));

describe("events, utilities and printing service tenant context", () => {
  const rpc = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupabaseClient).mockReturnValue({ rpc } as never);
    rpc.mockResolvedValue({ data: "operation-id", error: null });
  });

  it("always passes the explicit tenant to event reads and proposal mutations", async () => {
    rpc.mockResolvedValueOnce({
      data: { venues: [], proposals: [], needs: [], attendance: [] },
      error: null,
    });
    await getEventsOperationsDashboard("tenant-events");
    expect(rpc).toHaveBeenLastCalledWith("get_events_operations_dashboard", {
      p_tenant_id: "tenant-events",
    });

    await createEventProposal("tenant-events", {
      venueId: "venue-1",
      title: "Annual conference",
      eventType: "conference",
      startsAt: "2026-12-10T09:00:00Z",
      endsAt: "2026-12-10T16:00:00Z",
      expectedAttendance: 40,
      audience: "Staff and students",
      objectives: "Planning",
      estimatedCostKes: null,
    });
    expect(rpc).toHaveBeenLastCalledWith("create_event_proposal", expect.objectContaining({
      p_tenant_id: "tenant-events",
      p_venue_id: "venue-1",
    }));
  });

  it("passes the tenant to meter-reading and print job RPCs", async () => {
    await recordUtilityReading("tenant-utilities", {
      meterId: "meter-1",
      readingDate: "2026-12-01",
      readingValue: 120,
      notes: "",
    });
    expect(rpc).toHaveBeenLastCalledWith("record_utility_meter_reading", expect.objectContaining({
      p_tenant_id: "tenant-utilities",
      p_meter_id: "meter-1",
    }));

    await createPrintingJob("tenant-print", {
      requesterName: "Department",
      requesterReference: "REQ-22",
      departmentName: "Electrical",
      description: "Course handouts",
      lines: [{ rate_id: "rate-1", quantity: 50 }],
    });
    expect(rpc).toHaveBeenLastCalledWith("create_printing_job", expect.objectContaining({
      p_tenant_id: "tenant-print",
      p_lines: [{ rate_id: "rate-1", quantity: 50 }],
    }));
  });

  it("rejects missing tenant context before attempting any database call", async () => {
    await expect(getEventsOperationsDashboard("")).rejects.toThrow("Active tenant context is required");
    await expect(recordUtilityReading("", {
      meterId: "meter-1",
      readingDate: "2026-12-01",
      readingValue: 1,
      notes: "",
    })).rejects.toThrow("Active tenant context is required");
    await expect(createPrintingJob("", {
      requesterName: "Requester",
      requesterReference: "",
      departmentName: "",
      description: "",
      lines: [{ rate_id: "rate-1", quantity: 1 }],
    })).rejects.toThrow("Active tenant context is required");
    expect(rpc).not.toHaveBeenCalled();
  });
});
