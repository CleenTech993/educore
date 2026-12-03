import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { UserSessionContext } from "../../src/core/tenancy/types";
import { useAuth } from "../../src/core/auth/AuthContext";
import { LoginPage } from "../../src/core/auth/LoginPage";

vi.mock("../../src/core/auth/AuthContext", () => ({
  useAuth: vi.fn(),
}));

function createSession(): UserSessionContext {
  return {
    userId: "school-contact-id",
    email: "contact@school.example",
    fullName: "School Contact",
    isPlatformSuperAdmin: false,
    pendingInstitutionAdminApproval: false,
    memberships: [],
    activeTenantId: null,
    activeMembership: null,
  };
}

describe("school administrator login access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useAuth).mockReturnValue({
      session: createSession(),
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signUp: vi.fn(),
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: () => false,
      moduleActive: () => false,
      reloadSession: vi.fn(),
    });
  });

  it("explains missing school membership instead of redirecting to the public landing page", () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/i/sample-school/admin-login"]}>
          <Routes>
            <Route path="/i/:slug/admin-login" element={<LoginPage portalKind="admin" />} />
            <Route path="/" element={<div>Public landing page</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByRole("heading", { name: "No school admin access yet" })).toBeInTheDocument();
    expect(screen.getByText(/approved and provisioned/i)).toBeInTheDocument();
    expect(screen.queryByText("Public landing page")).not.toBeInTheDocument();
  });

  it("explains how to recover from confirmation email rate limits", async () => {
    const signUp = vi.fn().mockRejectedValue(new Error("email rate limit exceeded"));
    vi.mocked(useAuth).mockReturnValue({
      session: null,
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signUp,
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: () => false,
      moduleActive: () => false,
      reloadSession: vi.fn(),
    });

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <LoginPage portalKind="admin" />
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "School Contact" } });
    fireEvent.change(screen.getByLabelText("Institutional Email"), {
      target: { value: "contact@school.example" },
    });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secure-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    await waitFor(() => {
      expect(screen.getByText(/temporarily rate-limited confirmation emails/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/configure a custom SMTP provider/i)).toBeInTheDocument();
    expect(signUp).toHaveBeenCalledWith(
      "contact@school.example",
      "secure-password",
      "School Contact"
    );
  });
});
