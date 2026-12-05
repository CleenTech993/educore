import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { HealthUnitPage } from "../../src/modules/institutions/pages/HealthUnitPage";
import { SecurityOperationsPage } from "../../src/modules/institutions/pages/SecurityOperationsPage";
import { getHealthUnitDashboard } from "../../src/modules/institutions/services/healthUnitService";
import { getSecurityOperationsDashboard } from "../../src/modules/institutions/services/securityOperationsService";

vi.mock("../../src/modules/institutions/services/healthUnitService", () => ({
  getHealthUnitDashboard: vi.fn(),
  recordHealthEmergency: vi.fn(),
  recordHealthFirstAidStock: vi.fn(),
  recordHealthReferral: vi.fn(),
  recordHealthUnitVisit: vi.fn(),
}));

vi.mock("../../src/modules/institutions/services/securityOperationsService", () => ({
  closeSecurityAccessRecord: vi.fn(),
  createSecurityAccessRecord: vi.fn(),
  createSecurityEmergencyRecord: vi.fn(),
  createSecurityIncident: vi.fn(),
  createSecurityKeyRecord: vi.fn(),
  createSecurityLostProperty: vi.fn(),
  createSecurityPatrolRecord: vi.fn(),
  createSecurityPost: vi.fn(),
  createSecurityRosterEntry: vi.fn(),
  getSecurityOperationsDashboard: vi.fn(),
  returnSecurityKey: vi.fn(),
}));

describe("support services access boundaries", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not fetch or expose security records without security manage permission", () => {
    render(<SecurityOperationsPage tenantId="tenant-1" canManage={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent("security.operations.manage");
    expect(getSecurityOperationsDashboard).not.toHaveBeenCalled();
    expect(screen.queryByText("Visitor / vehicle entry")).not.toBeInTheDocument();
  });

  it("does not fetch or expose private health records without the explicit health permission", () => {
    render(<HealthUnitPage tenantId="tenant-1" canManage={false} />);
    expect(screen.getByRole("alert")).toHaveTextContent("health.records.manage");
    expect(getHealthUnitDashboard).not.toHaveBeenCalled();
    expect(screen.queryByText("Basic service visit")).not.toBeInTheDocument();
  });

  it("keeps the health dashboard aggregate free of person-level details", async () => {
    vi.mocked(getHealthUnitDashboard).mockResolvedValue({
      inventory_items: [],
      visits: [{
        id: "visit-1", visitor_type: "student", visitor_label: "Private Person",
        service_type: "first aid", basic_service_note: "Private note", visited_at: "2026-12-05", referred: false,
      }],
      stock: [], referrals: [], emergencies: [],
      metrics: { visits_today: 1, open_referrals: 0, emergencies_30d: 0, stock_expiring_30d: 0, stock_expired: 0 },
    });

    render(<HealthUnitPage tenantId="tenant-1" canManage />);
    const summary = await screen.findByRole("region", { name: "Privacy-safe health unit summary" });
    expect(within(summary).getByText("1")).toBeInTheDocument();
    expect(within(summary).queryByText("Private Person")).not.toBeInTheDocument();
    expect(within(summary).queryByText("Private note")).not.toBeInTheDocument();
  });

  it("submits security workflow requests only against the supplied tenant", async () => {
    vi.mocked(getSecurityOperationsDashboard).mockResolvedValue({
      staff: [], available_staff: [], posts: [], access_register: [], incidents: [],
      lost_property: [], keys: [], patrols: [], emergencies: [],
    });
    const { createSecurityPost } = await import("../../src/modules/institutions/services/securityOperationsService");
    vi.mocked(createSecurityPost).mockResolvedValue("post-1");

    render(<SecurityOperationsPage tenantId="tenant-1" canManage />);
    await waitFor(() => expect(getSecurityOperationsDashboard).toHaveBeenCalledWith("tenant-1"));
    const form = screen.getByRole("heading", { name: "Security posts" }).closest("form");
    expect(form).not.toBeNull();
    fireEvent.change(within(form!).getByLabelText("Post code"), { target: { value: "GATE-A" } });
    fireEvent.change(within(form!).getByLabelText("Post name"), { target: { value: "Main gate" } });
    fireEvent.change(within(form!).getByLabelText("Location"), { target: { value: "North entrance" } });
    fireEvent.click(screen.getByRole("button", { name: "Add post" }));
    await waitFor(() => expect(createSecurityPost).toHaveBeenCalledWith("tenant-1", {
      postCode: "GATE-A", name: "Main gate", location: "North entrance",
    }));
  });
});
