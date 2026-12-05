import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createKitchenMenuItem,
  getKitchenDashboard,
  type KitchenDashboard,
} from "../../src/modules/kitchen/services/kitchenService";
import { KitchenOperationsPage } from "../../src/modules/kitchen/pages/KitchenOperationsPage";

vi.mock("../../src/modules/kitchen/services/kitchenService", () => ({
  addKitchenMenuPlanItem: vi.fn(),
  completeKitchenCorrectiveAction: vi.fn(),
  createKitchenMealEntitlement: vi.fn(),
  createKitchenMenuItem: vi.fn(),
  createKitchenMenuPlan: vi.fn(),
  createKitchenRecipe: vi.fn(),
  getKitchenDashboard: vi.fn(),
  publishKitchenMenuPlan: vi.fn(),
  recordKitchenMealService: vi.fn(),
  recordKitchenProduction: vi.fn(),
  recordKitchenSafetyCheck: vi.fn(),
}));

const dashboard: KitchenDashboard = {
  menu_items: [],
  recipes: [],
  plans: [],
  production: [],
  checks: [],
  services: [],
  inventory_items: [],
};

function renderPage(canManage: boolean) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <KitchenOperationsPage tenantId="tenant-1" canManage={canManage} />
    </QueryClientProvider>
  );
}

describe("kitchen and catering operations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getKitchenDashboard).mockResolvedValue(dashboard);
    vi.mocked(createKitchenMenuItem).mockResolvedValue("dish-1");
  });

  it("supports a read-only tenant-scoped workspace without showing mutation forms", async () => {
    renderPage(false);
    expect(await screen.findByRole("heading", { name: "Kitchen & Catering Operations" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export operations CSV" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Create menu item" })).toBeNull();
    expect(getKitchenDashboard).toHaveBeenCalledWith("tenant-1");
  });

  it("submits a menu item from the manager workspace", async () => {
    renderPage(true);
    fireEvent.change(await screen.findByLabelText("Dish name"), { target: { value: "Vegetable stew" } });
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "main" } });
    fireEvent.click(screen.getByRole("button", { name: "Create menu item" }));
    await waitFor(() => expect(createKitchenMenuItem).toHaveBeenCalledWith("tenant-1", {
      name: "Vegetable stew",
      category: "main",
      dietaryNotes: "",
    }));
    expect(await screen.findByRole("status")).toBeTruthy();
  });
});
