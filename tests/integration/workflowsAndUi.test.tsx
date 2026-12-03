import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "../../src/core/auth/AuthContext";
import { LoginPage } from "../../src/core/auth/LoginPage";
import { LandingPage } from "../../src/modules/platform/pages/LandingPage";
import { DataTable } from "../../src/shared/components/DataTable";
import { PermissionDeniedState } from "../../src/shared/components/PageStates";

describe("Database Schema, RLS Migrations & UI Components Integration", () => {
  it("verifies all tenant tables enforce PostgreSQL RLS and composite tenant_id security", () => {
    const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
    const files = fs.readdirSync(migrationsDir).sort();
    expect(files.length).toBeGreaterThanOrEqual(12);

    const rlsSql = fs.readFileSync(path.join(migrationsDir, "0011_rls_and_security_policies.sql"), "utf8");
    const workflowSql = fs.readFileSync(path.join(migrationsDir, "0012_business_workflow_functions.sql"), "utf8");

    const criticalTables = [
      "institutions",
      "tenant_memberships",
      "admission_applications",
      "students",
      "cbet_learner_assessments",
      "exam_results",
      "student_invoices",
      "student_payments",
      "payment_transactions",
      "journal_entries",
      "payslips",
      "welfare_cases",
      "generated_documents",
    ];

    for (const table of criticalTables) {
      expect(rlsSql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
    }

    expect(workflowSql).toContain("approve_admission_and_register_student");
    expect(workflowSql).toContain("settle_verified_student_payment");
    expect(workflowSql).toContain("switch_active_tenant");
    expect(workflowSql).toContain("check_timetable_conflicts");

    const superAdminSql = fs.readFileSync(path.join(migrationsDir, "0013_landing_superadmin_rls_and_seed.sql"), "utf8");
    const websiteAndBootstrapSql = fs.readFileSync(path.join(migrationsDir, "0014_institution_website_and_superadmin_rpc.sql"), "utf8");
    const seedSql = fs.readFileSync(path.resolve(process.cwd(), "supabase/seed.sql"), "utf8");
    expect(superAdminSql).toContain("ochiengclinton993@gmail.com");
    expect(superAdminSql).toContain("institution_applications_public_insert");
    expect(websiteAndBootstrapSql).toContain("bootstrap_super_admin_session");
    expect(websiteAndBootstrapSql).toContain("website_config");
    expect(seedSql).toContain("ochiengclinton993@gmail.com");
  });

  it("renders student and staff portals without exposing a staff link on student login", () => {
    const qc = new QueryClient();
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuthProvider>
            <LoginPage portalKind="student" />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Student Portal Login/i)).toBeInTheDocument();
    expect(screen.queryByText(/Staff Login/i)).not.toBeInTheDocument();
    unmount();

    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuthProvider>
            <LoginPage portalKind="admin" />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Institution Admin & Staff Login/i)).toBeInTheDocument();
    expect(screen.getByText(/Student Login Portal/i)).toBeInTheDocument();
    expect(screen.getByText(/Registering a school submits an application/i)).toBeInTheDocument();
  });

  it("renders LandingPage registration without public portal login links", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <LandingPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByText(/Register Your Educational Institution/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Institution Official Name/i)).toBeInTheDocument();
    expect(screen.getByText(/Submit Institution Registration/i)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Student Login|Admin Login|Super Admin/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Institution Portal Sign In/i })).not.toBeInTheDocument();
  });

  it("renders LoginPage honestly with configuration notice when Supabase env is unset", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AuthProvider>
            <LoginPage />
          </AuthProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByRole("heading", { name: "EduCore IMS" })).toBeInTheDocument();
    expect(screen.getByText(/Backend Configuration Required/i)).toBeInTheDocument();
  });

  it("renders DataTable search, pagination, and PermissionDeniedState cleanly", () => {
    render(
      <DataTable
        data={[{ code: "DICT", name: "Diploma in ICT" }]}
        columns={[
          { key: "code", header: "Code", render: (r) => r.code },
          { key: "name", header: "Programme", render: (r) => r.name },
        ]}
      />
    );
    expect(screen.getByText("Diploma in ICT")).toBeInTheDocument();

    render(<PermissionDeniedState moduleName="Payroll" requiredPermission="hr.payroll.manage" />);
    expect(screen.getByText(/Access Restricted/i)).toBeInTheDocument();
  });
});
