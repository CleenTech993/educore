import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DepartmentCorrespondencePanel } from "../../src/modules/departments/components/DepartmentCorrespondencePanel";
import {
  createDepartmentCorrespondence,
  listDepartmentCorrespondence,
  listDepartmentDocuments,
  updateDepartmentCorrespondence,
} from "../../src/modules/departments/services/departmentOperationsService";

vi.mock("../../src/modules/departments/services/departmentOperationsService", () => ({
  createDepartmentCorrespondence: vi.fn(),
  listDepartmentCorrespondence: vi.fn(),
  listDepartmentDocuments: vi.fn(),
  updateDepartmentCorrespondence: vi.fn(),
}));

const record = {
  id: "correspondence-1",
  reference_number: "COR-001",
  direction: "incoming" as const,
  subject: "Workshop schedule",
  counterparty: "Regional Office",
  classification: "internal" as const,
  correspondence_date: "2026-03-01",
  response_due_date: "2026-03-10",
  status: "open" as const,
  summary: "Confirm the workshop schedule and attendance.",
  response_summary: null,
  linked_document_id: null,
  updated_at: "2026-03-01T10:00:00Z",
};

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DepartmentCorrespondencePanel
        tenantId="tenant-1"
        departmentId="department-1"
        canView
        canManage
      />
    </QueryClientProvider>
  );
}

describe("department correspondence register", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listDepartmentCorrespondence).mockResolvedValue([record]);
    vi.mocked(listDepartmentDocuments).mockResolvedValue([]);
    vi.mocked(createDepartmentCorrespondence).mockResolvedValue(undefined);
    vi.mocked(updateDepartmentCorrespondence).mockResolvedValue(undefined);
  });

  it("records correspondence and captures a response status update", async () => {
    renderPanel();
    expect(await screen.findByText("COR-001 · Workshop schedule")).toBeInTheDocument();

    const textboxes = screen.getAllByRole("textbox");
    fireEvent.change(textboxes[0], { target: { value: "COR-002" } });
    fireEvent.change(textboxes[1], { target: { value: "Budget clarification" } });
    fireEvent.change(textboxes[2], { target: { value: "Finance Office" } });
    fireEvent.change(textboxes[3], { target: { value: "Please confirm the revised departmental allocation." } });
    fireEvent.click(screen.getByRole("button", { name: "Record correspondence" }));

    await waitFor(() => {
      expect(createDepartmentCorrespondence).toHaveBeenCalledWith(expect.objectContaining({
        tenantId: "tenant-1",
        departmentId: "department-1",
        referenceNumber: "COR-002",
        direction: "incoming",
        subject: "Budget clarification",
        classification: "internal",
      }));
    });

    const selects = screen.getAllByRole("combobox");
    fireEvent.change(selects[selects.length - 1], { target: { value: "responded" } });
    fireEvent.change(screen.getAllByRole("textbox")[4], { target: { value: "Allocation details sent to the regional office." } });
    fireEvent.click(screen.getByRole("button", { name: "Save update" }));

    await waitFor(() => {
      expect(updateDepartmentCorrespondence).toHaveBeenCalledWith(expect.objectContaining({
        correspondenceId: "correspondence-1",
        status: "responded",
        responseSummary: "Allocation details sent to the regional office.",
      }));
    });
  });

  it("preserves restricted classification when recording correspondence", async () => {
    renderPanel();
    await screen.findByText("COR-001 · Workshop schedule");

    const textboxes = screen.getAllByRole("textbox");
    fireEvent.change(textboxes[0], { target: { value: "COR-003" } });
    fireEvent.change(textboxes[1], { target: { value: "Confidential review" } });
    fireEvent.change(textboxes[2], { target: { value: "Quality Office" } });
    fireEvent.change(textboxes[3], { target: { value: "Restricted findings for the committee." } });
    fireEvent.change(screen.getAllByRole("combobox")[1], { target: { value: "restricted" } });
    fireEvent.click(screen.getByRole("button", { name: "Record correspondence" }));

    await waitFor(() => {
      expect(createDepartmentCorrespondence).toHaveBeenCalledWith(expect.objectContaining({
        referenceNumber: "COR-003",
        classification: "restricted",
      }));
    });
  });
});
