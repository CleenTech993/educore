import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DepartmentOperationsWorkspace } from "../../src/modules/departments/components/DepartmentOperationsWorkspace";
import {
  listDepartmentDocuments,
  listDepartmentMeetingActions,
  listDepartmentMeetings,
  listDepartmentQualityFindings,
  listDepartmentQualityReviews,
  listDepartmentWorkPlanStatusHistory,
  listDepartmentWorkPlanTasks,
  listDepartmentWorkPlans,
} from "../../src/modules/departments/services/departmentOperationsService";

vi.mock("../../src/modules/departments/services/departmentOperationsService", () => ({
  createDepartmentMeeting: vi.fn(),
  createDepartmentMeetingAction: vi.fn(),
  createDepartmentQualityFinding: vi.fn(),
  createDepartmentQualityReview: vi.fn(),
  createDepartmentWorkPlan: vi.fn(),
  createDepartmentWorkPlanTask: vi.fn(),
  getDepartmentDocumentUrl: vi.fn(),
  listDepartmentDocuments: vi.fn(),
  listDepartmentMeetingActions: vi.fn(),
  listDepartmentMeetings: vi.fn(),
  listDepartmentQualityFindings: vi.fn(),
  listDepartmentQualityReviews: vi.fn(),
  listDepartmentWorkPlanStatusHistory: vi.fn(),
  listDepartmentWorkPlanTasks: vi.fn(),
  listDepartmentWorkPlans: vi.fn(),
  transitionDepartmentWorkPlan: vi.fn(),
  updateDepartmentMeetingAction: vi.fn(),
  updateDepartmentMeetingMinutes: vi.fn(),
  updateDepartmentQualityFinding: vi.fn(),
  updateDepartmentQualityReviewStatus: vi.fn(),
  updateDepartmentWorkPlanTask: vi.fn(),
  uploadDepartmentDocument: vi.fn(),
}));

describe("department operations navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listDepartmentDocuments).mockResolvedValue([]);
    vi.mocked(listDepartmentMeetingActions).mockResolvedValue([]);
    vi.mocked(listDepartmentMeetings).mockResolvedValue([]);
    vi.mocked(listDepartmentQualityFindings).mockResolvedValue([]);
    vi.mocked(listDepartmentQualityReviews).mockResolvedValue([]);
    vi.mocked(listDepartmentWorkPlanStatusHistory).mockResolvedValue([]);
    vi.mocked(listDepartmentWorkPlanTasks).mockResolvedValue([]);
    vi.mocked(listDepartmentWorkPlans).mockResolvedValue([]);
  });

  it("shows one operational workspace at a time and keeps the others accessible", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <DepartmentOperationsWorkspace
          tenantId="tenant-1"
          departmentId="department-1"
          userId="user-1"
          assignments={[]}
          canViewWorkspace
          canManageMeetings
          canManageWorkplans
          canApproveWorkplans
          canViewQuality
          canManageQuality
          canManageDocuments
        />
      </QueryClientProvider>
    );

    expect(await screen.findByRole("heading", { name: "Meetings and action tracking" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Work plans and tasks" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Work plans" }));
    expect(await screen.findByRole("heading", { name: "Work plans and tasks" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Meetings and action tracking" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Quality" }));
    expect(await screen.findByRole("heading", { name: "Quality reviews and corrective actions" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Work plans and tasks" })).not.toBeInTheDocument();
  });

  it("shows only the operational workspaces permitted for the user", async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <DepartmentOperationsWorkspace
          tenantId="tenant-1"
          departmentId="department-1"
          userId="user-1"
          assignments={[]}
          canViewWorkspace={false}
          canManageMeetings={false}
          canManageWorkplans={false}
          canApproveWorkplans={false}
          canViewQuality={false}
          canManageQuality
          canManageDocuments={false}
        />
      </QueryClientProvider>
    );

    expect(await screen.findByRole("heading", { name: "Quality reviews and corrective actions" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Quality" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Meetings & actions" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Work plans" })).not.toBeInTheDocument();
  });
});
