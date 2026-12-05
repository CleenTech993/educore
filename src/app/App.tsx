import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "../core/auth/AuthContext";
import { LoginPage } from "../core/auth/LoginPage";
import { ProtectedRoute } from "../core/auth/ProtectedRoute";
import { AppShell } from "../shared/layouts/AppShell";

import { LandingPage } from "../modules/platform/pages/LandingPage";
import { PlatformDashboardPage } from "../modules/platform/pages/PlatformDashboardPage";
import { InstitutionDashboardPage } from "../modules/institutions/pages/InstitutionDashboardPage";
import { InstitutionSetupPage } from "../modules/institutions/pages/InstitutionSetupPage";
import { DepartmentsPage } from "../modules/departments/pages/DepartmentsPage";
import { FacilitiesMaintenancePage } from "../modules/institutions/pages/FacilitiesMaintenancePage";
import { TransportPage } from "../modules/institutions/pages/TransportPage";
import { IctHelpdeskPage } from "../modules/institutions/pages/IctHelpdeskPage";
import { StaffManagementPage } from "../modules/institutions/pages/StaffManagementPage";
import { InstitutionAuditLogsPage } from "../modules/institutions/pages/InstitutionAuditLogsPage";
import { InstitutionAdminDashboardPage } from "../modules/institutions/pages/InstitutionAdminDashboardPage";
import { InstitutionWorkflowsPage } from "../modules/institutions/pages/InstitutionWorkflowsPage";
import { InstitutionWebsitePage } from "../modules/institutions/pages/InstitutionWebsitePage";
import { AdmissionsPage } from "../modules/admissions/pages/AdmissionsPage";
import { PublicAdmissionPortalPage } from "../modules/admissions/pages/PublicAdmissionPortalPage";
import { StudentsPage } from "../modules/students/pages/StudentsPage";
import { AcademicsPage } from "../modules/academics/pages/AcademicsPage";
import { CbetPage } from "../modules/cbet/pages/CbetPage";
import { ExaminationsPage } from "../modules/examinations/pages/ExaminationsPage";
import { FinancePage } from "../modules/finance/pages/FinancePage";
import { HrPage } from "../modules/hr/pages/HrPage";
import { TimetablePage } from "../modules/timetable/pages/TimetablePage";
import { AttendancePage } from "../modules/attendance/pages/AttendancePage";
import { AccommodationPage } from "../modules/accommodation/pages/AccommodationPage";
import { LibraryPage } from "../modules/library/pages/LibraryPage";
import { AttachmentPage } from "../modules/attachment/pages/AttachmentPage";
import { InventoryProcurementPage } from "../modules/inventory/pages/InventoryProcurementPage";
import { WelfarePage } from "../modules/welfare/pages/WelfarePage";
import { CommunicationPage } from "../modules/communication/pages/CommunicationPage";
import { GraduationAlumniPage } from "../modules/graduation/pages/GraduationAlumniPage";
import { ReportsPage } from "../modules/reports/pages/ReportsPage";
import { StudentPortalPage } from "../modules/student-portal/pages/StudentPortalPage";
import { TrainerPortalPage } from "../modules/trainer-portal/pages/TrainerPortalPage";
import { GuardianPortalPage } from "../modules/guardian-portal/pages/GuardianPortalPage";
import { LeadershipWorkspacePage } from "../modules/institutions/pages/LeadershipWorkspacePage";
import { KitchenOperationsPage } from "../modules/kitchen/pages/KitchenOperationsPage";
import { CleaningSanitationPage } from "../modules/cleaning/pages/CleaningSanitationPage";
import { LaundryOperationsPage } from "../modules/cleaning/pages/LaundryOperationsPage";
import { SecurityOperationsPage } from "../modules/institutions/pages/SecurityOperationsPage";
import { HealthUnitPage } from "../modules/institutions/pages/HealthUnitPage";
import { EventsOperationsPage } from "../modules/events/pages/EventsOperationsPage";
import { UtilitiesOperationsPage } from "../modules/utilities/pages/UtilitiesOperationsPage";
import { PrintingOperationsPage } from "../modules/printing/pages/PrintingOperationsPage";
import { SportsRecreationPage } from "../modules/support-operations/pages/SportsRecreationPage";
import { InstitutionalFarmPage } from "../modules/support-operations/pages/InstitutionalFarmPage";
import { SupportServiceRegistryPage } from "../modules/support-operations/pages/SupportServiceRegistryPage";
import type { ModuleCode } from "../core/tenancy/types";
import type { PermissionCode } from "../core/permissions/permissions";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

function SupportServiceRoute({
  moduleCode,
  permissions,
  managePermissions,
  children,
}: {
  moduleCode: ModuleCode;
  permissions: PermissionCode[];
  managePermissions: PermissionCode[];
  children: (props: { tenantId: string; canManage: boolean }) => ReactNode;
}) {
  const { session, can, moduleActive } = useAuth();
  const canManage = managePermissions.some((permission) => can(permission));
  const canView = permissions.some((permission) => can(permission));
  if (!moduleActive(moduleCode) || (!canView && !canManage)) {
    return <p role="alert" className="p-6 text-sm text-red-700">This support service is unavailable for your role or institution plan.</p>;
  }
  return <>{children({ tenantId: session?.activeTenantId ?? "", canManage })}</>;
}

function InstitutionHomeRedirect() {
  const { can } = useAuth();
  const leadershipPermissions = [
    "leadership.dashboard.view",
    "leadership.executive.view",
    "leadership.administration.view",
    "leadership.academics.view",
    "leadership.student_affairs.view",
    "leadership.decisions.manage",
    "leadership.directives.manage",
    "leadership.meetings.manage",
    "leadership.meetings.secretariat",
    "leadership.meetings.approve",
    "leadership.secretariat.manage",
    "leadership.correspondence.manage",
  ] as const;
  const hasLeadershipAccess = leadershipPermissions.some((permission) => can(permission));
  return <Navigate to={hasLeadershipAccess ? "/app/leadership" : "/app/dashboard"} replace />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage portalKind="general" />} />
            <Route path="/student-login" element={<LoginPage portalKind="student" />} />
            <Route path="/admin-login" element={<LoginPage portalKind="admin" />} />
            <Route path="/super-admin/login" element={<LoginPage portalKind="super_admin" />} />
            <Route path="/i/:slug" element={<InstitutionWebsitePage />} />
            <Route path="/i/:slug/student-login" element={<LoginPage portalKind="student" />} />
            <Route path="/i/:slug/admin-login" element={<LoginPage portalKind="admin" />} />
            <Route path="/:slug" element={<LoginPage portalKind="admin" />} />
            <Route path="/apply/:slug" element={<PublicAdmissionPortalPage />} />

            <Route
              path="/super-admin"
              element={
                <ProtectedRoute redirectPath="/super-admin">
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route index element={<PlatformDashboardPage />} />
            </Route>

            <Route
              path="/platform"
              element={
                <ProtectedRoute redirectPath="/platform">
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route index element={<PlatformDashboardPage />} />
            </Route>

            <Route
              path="/app"
              element={
                <ProtectedRoute>
                  <AppShell />
                </ProtectedRoute>
              }
            >
              <Route path="dashboard" element={<InstitutionDashboardPage />} />
              <Route path="leadership" element={<LeadershipWorkspacePage />} />
              <Route path="institution" element={<InstitutionSetupPage />} />
              <Route path="departments" element={<DepartmentsPage />} />
              <Route path="facilities" element={<FacilitiesMaintenancePage />} />
              <Route path="transport" element={<TransportPage />} />
              <Route path="ict" element={<IctHelpdeskPage />} />
              <Route path="staff" element={<StaffManagementPage />} />
              <Route path="audit" element={<InstitutionAuditLogsPage />} />
              <Route path="admin" element={<InstitutionAdminDashboardPage />} />
              <Route path="workflows" element={<InstitutionWorkflowsPage />} />
              <Route path="admissions" element={<AdmissionsPage />} />
              <Route path="students" element={<StudentsPage />} />
              <Route path="academics" element={<AcademicsPage />} />
              <Route path="cbet" element={<CbetPage />} />
              <Route path="examinations" element={<ExaminationsPage />} />
              <Route path="finance" element={<FinancePage />} />
              <Route path="hr" element={<HrPage />} />
              <Route path="timetable" element={<TimetablePage />} />
              <Route path="attendance" element={<AttendancePage />} />
              <Route path="hostel" element={<AccommodationPage />} />
              <Route path="library" element={<LibraryPage />} />
              <Route path="kitchen" element={
                <SupportServiceRoute moduleCode="kitchen" permissions={["kitchen.view", "kitchen.manage"]} managePermissions={["kitchen.manage"]}>
                  {(props) => <KitchenOperationsPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="cleaning" element={
                <SupportServiceRoute moduleCode="institutions" permissions={["cleaning.manage"]} managePermissions={["cleaning.manage"]}>
                  {(props) => <CleaningSanitationPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="laundry" element={
                <SupportServiceRoute moduleCode="institutions" permissions={["laundry.manage"]} managePermissions={["laundry.manage"]}>
                  {(props) => <LaundryOperationsPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="security" element={
                <SupportServiceRoute moduleCode="institutions" permissions={["security.operations.manage"]} managePermissions={["security.operations.manage"]}>
                  {(props) => <SecurityOperationsPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="health" element={
                <SupportServiceRoute moduleCode="institutions" permissions={["health.records.manage"]} managePermissions={["health.records.manage"]}>
                  {(props) => <HealthUnitPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="events" element={
                <SupportServiceRoute
                  moduleCode="events"
                  permissions={["events.view", "events.proposals.submit", "events.proposals.approve", "events.venues.manage", "events.operations.manage"]}
                  managePermissions={["events.proposals.submit", "events.proposals.approve", "events.venues.manage", "events.operations.manage"]}
                >
                  {(props) => <EventsOperationsPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="utilities" element={
                <SupportServiceRoute
                  moduleCode="utilities"
                  permissions={["utilities.view", "utilities.manage", "utilities.readings.record"]}
                  managePermissions={["utilities.manage", "utilities.readings.record"]}
                >
                  {(props) => <UtilitiesOperationsPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="printing" element={
                <SupportServiceRoute
                  moduleCode="printing"
                  permissions={["printing.view", "printing.jobs.manage", "printing.rates.manage"]}
                  managePermissions={["printing.jobs.manage", "printing.rates.manage"]}
                >
                  {(props) => <PrintingOperationsPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="sports" element={
                <SupportServiceRoute
                  moduleCode="sports"
                  permissions={["sports.view", "sports.manage"]}
                  managePermissions={["sports.manage"]}
                >
                  {(props) => <SportsRecreationPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="farm" element={
                <SupportServiceRoute
                  moduleCode="farm"
                  permissions={["farm.view", "farm.manage"]}
                  managePermissions={["farm.manage"]}
                >
                  {(props) => <InstitutionalFarmPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="support-services" element={
                <SupportServiceRoute
                  moduleCode="institutions"
                  permissions={["support_services.manage"]}
                  managePermissions={["support_services.manage"]}
                >
                  {(props) => <SupportServiceRegistryPage {...props} />}
                </SupportServiceRoute>
              } />
              <Route path="attachment" element={<AttachmentPage />} />
              <Route path="inventory" element={<InventoryProcurementPage />} />
              <Route path="welfare" element={<WelfarePage />} />
              <Route path="communication" element={<CommunicationPage />} />
              <Route path="graduation" element={<GraduationAlumniPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="student-portal" element={<StudentPortalPage />} />
              <Route path="trainer-portal" element={<TrainerPortalPage />} />
              <Route path="guardian-portal" element={<GuardianPortalPage />} />
              <Route index element={<InstitutionHomeRedirect />} />
            </Route>

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
export default App;
