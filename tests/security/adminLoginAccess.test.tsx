import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { TenantMembership, UserSessionContext } from "../../src/core/tenancy/types";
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

function createStaffSession(slug: string): UserSessionContext {
  const membership: TenantMembership = {
    id: "staff-membership-id",
    tenantId: "staff-tenant-id",
    userId: "staff-user-id",
    roleCode: "principal",
    roleName: "Principal",
    permissions: [],
    status: "active",
    isDefault: true,
    institution: {
      id: "staff-tenant-id",
      code: "STAFF",
      slug,
      name: "Staff Institution",
      shortName: "Staff Institution",
      educationModel: "tvet",
      status: "active",
      email: "office@staff.example",
      phone: "000",
      county: "Nairobi",
      admissionNumberTemplate: "{INST_CODE}/{SEQ}",
      branding: {
        primaryColor: "#000000",
        secondaryColor: "#111111",
        accentColor: "#222222",
      },
    },
    enabledModules: [],
    subscriptionStatus: "active",
  };
  return {
    userId: membership.userId,
    email: "staff@staff.example",
    fullName: "School Staff",
    isPlatformSuperAdmin: false,
    memberships: [membership],
    activeTenantId: membership.tenantId,
    activeMembership: membership,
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
      signInStudent: vi.fn().mockResolvedValue(null),
      signUpStudent: vi.fn().mockResolvedValue({ needsEmailConfirmation: true }),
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
      signInStudent: vi.fn().mockResolvedValue(null),
      signUpStudent: vi.fn().mockResolvedValue({ needsEmailConfirmation: true }),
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

  it("uses the school slug for staff login at the root path", () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/sample-school"]}>
          <Routes>
            <Route path="/:slug" element={<LoginPage portalKind="admin" />} />
            <Route path="/" element={<div>Public landing page</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByRole("heading", { name: "No school admin access yet" })).toBeInTheDocument();
    expect(screen.queryByText("Public landing page")).not.toBeInTheDocument();
  });

  it("rejects staff credentials for a different institution slug", async () => {
    const signOut = vi.fn();
    vi.mocked(useAuth).mockReturnValue({
      session: null,
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn().mockResolvedValue(createStaffSession("another-school")),
      signInStudent: vi.fn().mockResolvedValue(null),
      signUpStudent: vi.fn().mockResolvedValue({ needsEmailConfirmation: true }),
      signUp: vi.fn(),
      signOut,
      switchInstitution: vi.fn(),
      can: () => false,
      moduleActive: () => false,
      reloadSession: vi.fn(),
    });

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/sample-school"]}>
          <Routes>
            <Route path="/:slug" element={<LoginPage portalKind="admin" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByLabelText("Institutional Email"), {
      target: { value: "staff@staff.example" },
    });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "private-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

    expect(await screen.findByText("This account does not have staff access at this school.")).toBeInTheDocument();
    expect(signOut).toHaveBeenCalledOnce();
  });

  it("shows Supabase session errors instead of replacing them with a generic login failure", async () => {
    vi.mocked(useAuth).mockReturnValue({
      session: null,
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn().mockRejectedValue({ message: "Could not load active memberships" }),
      signInStudent: vi.fn().mockResolvedValue(null),
      signUpStudent: vi.fn().mockResolvedValue({ needsEmailConfirmation: true }),
      signUp: vi.fn(),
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

    fireEvent.change(screen.getByLabelText("Institutional Email"), {
      target: { value: "staff@staff.example" },
    });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "private-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

    expect(await screen.findByText("Could not load active memberships")).toBeInTheDocument();
    expect(screen.queryByText("Authentication failed")).not.toBeInTheDocument();
  });

  it("uses admission number as the student username, not as the password", async () => {
    const signInStudent = vi.fn().mockResolvedValue(null);
    vi.mocked(useAuth).mockReturnValue({
      session: null,
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signInStudent,
      signUpStudent: vi.fn().mockResolvedValue({ needsEmailConfirmation: true }),
      signUp: vi.fn(),
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: () => false,
      moduleActive: () => false,
      reloadSession: vi.fn(),
    });

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/i/sample-school/student-login"]}>
          <Routes>
            <Route path="/i/:slug/student-login" element={<LoginPage portalKind="student" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.change(screen.getByLabelText("Admission Number (or guardian email)"), {
      target: { value: "NORTH/ICT/2026/001" },
    });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "private-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));

    await waitFor(() => {
      expect(signInStudent).toHaveBeenCalledWith(
        "sample-school",
        "NORTH/ICT/2026/001",
        "private-password"
      );
    });
    expect(screen.getByText(/Admission numbers are never used as passwords/i)).toBeInTheDocument();
  });

  it("activates imported students through registered email confirmation", async () => {
    const signUpStudent = vi.fn().mockResolvedValue({ needsEmailConfirmation: true });
    vi.mocked(useAuth).mockReturnValue({
      session: null,
      isLoading: false,
      error: null,
      isConfigured: true,
      signIn: vi.fn(),
      signInStudent: vi.fn().mockResolvedValue(null),
      signUpStudent,
      signUp: vi.fn(),
      signOut: vi.fn(),
      switchInstitution: vi.fn(),
      can: () => false,
      moduleActive: () => false,
      reloadSession: vi.fn(),
    });

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/i/sample-school/student-login"]}>
          <Routes>
            <Route path="/i/:slug/student-login" element={<LoginPage portalKind="student" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Create account" }));
    fireEvent.change(screen.getByLabelText("Full Name"), { target: { value: "Sam Student" } });
    fireEvent.change(screen.getByLabelText("Admission Number"), {
      target: { value: "NORTH/ICT/2026/001" },
    });
    fireEvent.change(screen.getByLabelText("Student Email"), {
      target: { value: "sam@student.example" },
    });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "private-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Create Account" }));

    await waitFor(() => {
      expect(signUpStudent).toHaveBeenCalledWith(
        "sample-school",
        "NORTH/ICT/2026/001",
        "sam@student.example",
        "private-password",
        "Sam Student"
      );
    });
    expect(
      await screen.findByText(/confirm the email address listed in your student record/i)
    ).toBeInTheDocument();
  });
});
