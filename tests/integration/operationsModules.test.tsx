import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EventsOperationsPage } from "../../src/modules/events/pages/EventsOperationsPage";
import { UtilitiesOperationsPage } from "../../src/modules/utilities/pages/UtilitiesOperationsPage";
import { PrintingOperationsPage } from "../../src/modules/printing/pages/PrintingOperationsPage";
import {
  getEventsOperationsDashboard,
} from "../../src/modules/events/services/eventsOperationsService";
import { getUtilitiesDashboard } from "../../src/modules/utilities/services/utilitiesOperationsService";
import { getPrintingDashboard } from "../../src/modules/printing/services/printingOperationsService";

vi.mock("../../src/modules/events/services/eventsOperationsService", () => ({
  createEventProposal: vi.fn(),
  createEventVenue: vi.fn(),
  decideEventProposal: vi.fn(),
  getEventsOperationsDashboard: vi.fn(),
  recordEventAttendance: vi.fn(),
  setEventServiceNeeds: vi.fn(),
  updateEventServiceNeed: vi.fn(),
}));
vi.mock("../../src/modules/utilities/services/utilitiesOperationsService", () => ({
  createUtilityMeter: vi.fn(),
  createUtilityProvider: vi.fn(),
  getUtilitiesDashboard: vi.fn(),
  recordUtilityBill: vi.fn(),
  recordUtilityReading: vi.fn(),
}));
vi.mock("../../src/modules/printing/services/printingOperationsService", () => ({
  createPrintingJob: vi.fn(),
  createPrintingServiceRate: vi.fn(),
  getPrintingDashboard: vi.fn(),
  linkPrintingStockIssue: vi.fn(),
  updatePrintingJobStatus: vi.fn(),
  updatePrintingServiceRate: vi.fn(),
}));

function renderWithQuery(element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{element}</QueryClientProvider>);
}

describe("isolated operations pages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getEventsOperationsDashboard).mockResolvedValue({
      venues: [], proposals: [], needs: [], attendance: [],
    });
    vi.mocked(getUtilitiesDashboard).mockResolvedValue({
      providers: [], meters: [], readings: [], bills: [], monthly_consumption: [],
    });
    vi.mocked(getPrintingDashboard).mockResolvedValue({
      rates: [], jobs: [], lines: [], stock_requests: [], inventory_items: [], monthly_jobs: [],
    });
  });

  it("renders events with explicit tenant and management props", async () => {
    renderWithQuery(<EventsOperationsPage tenantId="tenant-events" canManage />);
    expect(await screen.findByText("Events & Conference Facilities")).toBeInTheDocument();
    expect(await screen.findByText("Active Venues")).toBeInTheDocument();
    expect(screen.getByLabelText("Venue name")).toBeInTheDocument();
    expect(getEventsOperationsDashboard).toHaveBeenCalledWith("tenant-events");
  });

  it("keeps utility setup controls hidden from read-only users", async () => {
    renderWithQuery(<UtilitiesOperationsPage tenantId="tenant-utilities" canManage={false} />);
    expect(await screen.findByText("Utilities & Consumption")).toBeInTheDocument();
    expect(await screen.findByText("Providers")).toBeInTheDocument();
    expect(screen.queryByLabelText("Provider")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Meter")).toBeInTheDocument();
    expect(getUtilitiesDashboard).toHaveBeenCalledWith("tenant-utilities");
  });

  it("renders print job cards and management controls only when enabled", async () => {
    renderWithQuery(<PrintingOperationsPage tenantId="tenant-print" canManage />);
    expect(await screen.findByText("Printing, Photocopy & Reprographics")).toBeInTheDocument();
    expect(await screen.findByText("Service Rates")).toBeInTheDocument();
    expect(screen.getByLabelText("Requester")).toBeInTheDocument();
    expect(getPrintingDashboard).toHaveBeenCalledWith("tenant-print");
  });
});
