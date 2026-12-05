import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DepartmentReportsPanel } from "../../src/modules/departments/components/DepartmentReportsPanel";
import { downloadCsv } from "../../src/shared/utilities/cn";
import { getDepartmentReportWorkspace } from "../../src/modules/departments/services/departmentResourceService";

vi.mock("../../src/modules/departments/services/departmentResourceService", () => ({
  getDepartmentReportWorkspace: vi.fn(),
}));

vi.mock("../../src/shared/utilities/cn", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/shared/utilities/cn")>();
  return { ...actual, downloadCsv: vi.fn() };
});

const report = {
  department: { code: "SCI", name: "Applied Science" },
  from_date: "2026-01-01",
  to_date: "2026-06-07",
  operations: {
    meetings_total: 4,
    meetings_completed: 3,
    actions_open: 2,
    actions_overdue: 1,
    work_plans_total: 2,
    work_plans_active: 1,
    tasks_total: 8,
    tasks_completed: 6,
    quality_reviews: 2,
    quality_findings_open: 3,
    quality_findings_overdue: 1,
    documents_uploaded: 5,
  },
  finance: {
    allocation_total_kes: 125000,
    actual_spend_kes: 35000,
    committed_total_kes: 15000,
    available_budget_kes: 75000,
    budget_requests: 3,
    budget_requests_pending: 1,
    budget_requests_amount_kes: 45000,
  },
  procurement: {
    requisitions_total: 2,
    requisitions_pending: 1,
    requisition_value_kes: 25000,
  },
  assets: {
    assigned_inventory_items: 12,
    asset_requests_total: 2,
    asset_requests_open: 1,
  },
};

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DepartmentReportsPanel tenantId="tenant-1" departmentId="department-1" />
    </QueryClientProvider>
  );
}

describe("department report workspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getDepartmentReportWorkspace).mockResolvedValue(report);
  });

  it("shows scoped aggregate metrics and exports only report values", async () => {
    renderPanel();

    expect(await screen.findByText("SCI · Applied Science · 2026-01-01 to 2026-06-07")).toBeInTheDocument();
    expect(screen.getByText("3 / 4 completed")).toBeInTheDocument();
    expect(screen.getByText("KES 125,000")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));

    expect(downloadCsv).toHaveBeenCalledWith(
      "department-summary-report.csv",
      ["Metric", "Value"],
      expect.arrayContaining([
        ["Overdue meeting actions", 1],
        ["Department budget allocation (KES)", 125000],
        ["Department financial-year-to-date actual spend (KES)", 35000],
        ["Requisition value (KES)", 25000],
        ["Open asset requests", 1],
      ])
    );
  });

  it("does not fetch an invalid date range", async () => {
    renderPanel();
    await screen.findByText("SCI · Applied Science · 2026-01-01 to 2026-06-07");

    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-03-01" } });
    await waitFor(() => {
      expect(getDepartmentReportWorkspace).toHaveBeenCalledTimes(2);
    });
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-04-01" } });
    expect(screen.getByRole("alert")).toHaveTextContent("must be on or before");
    await waitFor(() => {
      expect(getDepartmentReportWorkspace).toHaveBeenCalledTimes(2);
    });
  });
});
