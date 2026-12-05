import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useAuth } from "../../src/core/auth/AuthContext";
import type { TenantMembership } from "../../src/core/tenancy/types";
import { FinancePage } from "../../src/modules/finance/pages/FinancePage";

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({
    data: undefined,
    error: null,
    isLoading: false,
    isFetching: false,
    isPending: false,
    refetch: vi.fn(),
  }),
  useMutation: () => ({
    mutate: vi.fn(),
    mutateAsync: vi.fn().mockResolvedValue(undefined),
    isPending: false,
    isSuccess: false,
  }),
  useQueryClient: () => ({
    invalidateQueries: vi.fn(),
    setQueryData: vi.fn(),
  }),
}));

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

const membership: TenantMembership = {
  id: "membership-1",
  tenantId: "tenant-1",
  userId: "finance-user",
  roleCode: "finance_officer",
  roleName: "Finance Officer",
  permissions: ["finance.read", "finance.accounting.manage", "finance.invoices.manage"],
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
  enabledModules: ["finance"],
  subscriptionStatus: "active",
};

describe("finance workspace navigation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: {
        userId: membership.userId,
        email: "finance@school.example",
        fullName: "Finance Officer",
        isPlatformSuperAdmin: false,
        memberships: [membership],
        activeTenantId: membership.tenantId,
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
      moduleActive: () => true,
      reloadSession: vi.fn(),
    });
  });

  it("shows one workspace at a time and retains drafts when switching", () => {
    render(<FinancePage />);

    expect(screen.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("heading", { name: "Accounting periods & general ledger" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Accounting" }));
    expect(screen.getByRole("heading", { name: "Accounting periods & general ledger" })).toBeInTheDocument();
    const financialYearName = screen.getByPlaceholderText("FY 2026/27");
    fireEvent.change(financialYearName, { target: { value: "FY Draft" } });

    fireEvent.click(screen.getByRole("button", { name: "Student fees" }));
    expect(screen.getByRole("heading", { name: "Student finance controls" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Accounting periods & general ledger" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Accounting" }));
    expect(screen.getByPlaceholderText("FY 2026/27")).toHaveValue("FY Draft");
  });
});
