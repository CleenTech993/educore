import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider, useAuth } from "../core/auth/AuthContext";
import { LoginPage } from "../core/auth/LoginPage";
import { ProtectedRoute } from "../core/auth/ProtectedRoute";
import { LoadingState } from "../shared/components/PageStates";
import { AppShell } from "../shared/layouts/AppShell";

import { LandingPage } from "../modules/platform/pages/LandingPage";
import { InstitutionWebsitePage } from "../modules/institutions/pages/InstitutionWebsitePage";
import type { ModuleCode } from "../core/tenancy/types";
import type { PermissionCode } from "../core/permissions/permissions";

const PlatformDashboardPage = lazy(() =>
  import("../modules/platform/pages/PlatformDashboardPage").then((m) => ({ default: m.PlatformDashboardPage }))
);
const InstitutionDashboardPage = lazy(() =>
  import("../modules/institutions/pages/InstitutionDashboardPage").then((m) => ({ default: m.InstitutionDashboardPage }))
);
const InstitutionSetupPage = lazy(() =>
  import("../modules/institutions/pages/InstitutionSetupPage").then((m) => ({ default: m.InstitutionSetupPage }))
);
const DepartmentsPage = lazy(() =>
  import("../modules/departments/pages/DepartmentsPage").then((m) => ({ default: m.DepartmentsPage }))
);
const FacilitiesMaintenancePage = lazy(() =>
  import("../modules/institutions/pages/FacilitiesMaintenancePage").then((m) => ({ default: m.FacilitiesMaintenancePage }))
);
const TransportPage = lazy(() =>
  import("../modules/institutions/pages/TransportPage").then((m) => ({ default: m.TransportPage }))
);
const IctHelpdeskPage = lazy(() =>
  import("../modules/institutions/pages/IctHelpdeskPage").then((m) => ({ default: m.IctHelpdeskPage }))
);
const StaffManagementPage = lazy(() =>
  import("../modules/institutions/pages/StaffManagementPage").then((m) => ({ default: m.StaffManagementPage }))
);
const InstitutionAuditLogsPage = lazy(() =>
  import("../modules/institutions/pages/InstitutionAuditLogsPage").then((m) => ({ default: m.InstitutionAuditLogsPage }))
);
const InstitutionAdminDashboardPage = lazy(() =>
  import("../modules/institutions/pages/InstitutionAdminDashboardPage").then((m) => ({ default: m.InstitutionAdminDashboardPage }))
);
const InstitutionWorkflowsPage = lazy(() =>
  import("../modules/institutions/pages/InstitutionWorkflowsPage").then((m) => ({ default: m.InstitutionWorkflowsPage }))
);
const AdmissionsPage = lazy(() =>
  import("../modules/admissions/pages/AdmissionsPage").then((m) => ({ default: m.AdmissionsPage }))
);
const PublicAdmissionPortalPage = lazy(() =>
  import("../modules/admissions/pages/PublicAdmissionPortalPage").then((m) => ({ default: m.PublicAdmissionPortalPage }))
);
const StudentsPage = lazy(() =>
  import("../modules/students/pages/StudentsPage").then((m) => ({ default: m.StudentsPage }))
);
const AcademicsPage = lazy(() =>
  import("../modules/academics/pages/AcademicsPage").then((m) => ({ default: m.AcademicsPage }))
);
const CbetPage = lazy(() =>
  import("../modules/cbet/pages/CbetPage").then((m) => ({ default: m.CbetPage }))
);
const ExaminationsPage = lazy(() =>
  import("../modules/examinations/pages/ExaminationsPage").then((m) => ({ default: m.ExaminationsPage }))
);
const FinancePage = lazy(() =>
  import("../modules/finance/pages/FinancePage").then((m) => ({ default: m.FinancePage }))
);
const HrPage = lazy(() =>
  import("../modules/hr/pages/HrPage").then((m) => ({ default: m.HrPage }))
);
const TimetablePage = lazy(() =>
  import("../modules/timetable/pages/TimetablePage").then((m) => ({ default: m.TimetablePage }))
);
const AttendancePage = lazy(() =>
  import("../modules/attendance/pages/AttendancePage").then((m) => ({ default: m.AttendancePage }))
);
const AccommodationPage = lazy(() =>
  import("../modules/accommodation/pages/AccommodationPage").then((m) => ({ default: m.AccommodationPage }))
);
const LibraryPage = lazy(() =>
  import("../modules/library/pages/LibraryPage").then((m) => ({ default: m.LibraryPage }))
);
const AttachmentPage = lazy(() =>
  import("../modules/attachment/pages/AttachmentPage").then((m) => ({ default: m.AttachmentPage }))
);
const InventoryProcurementPage = lazy(() =>
  import("../modules/inventory/pages/InventoryProcurementPage").then((m) => ({ default: m.InventoryProcurementPage }))
);
const WelfarePage = lazy(() =>
  import("../modules/welfare/pages/WelfarePage").then((m) => ({ default: m.WelfarePage }))
);
const CommunicationPage = lazy(() =>
  import("../modules/communication/pages/CommunicationPage").then((m) => ({ default: m.CommunicationPage }))
);
const GraduationAlumniPage = lazy(() =>
  import("../modules/graduation/pages/GraduationAlumniPage").then((m) => ({ default: m.GraduationAlumniPage }))
);
const ReportsPage = lazy(() =>
  import("../modules/reports/pages/ReportsPage").then((m) => ({ default: m.ReportsPage }))
);
const StudentPortalPage = lazy(() =>
  import("../modules/student-portal/pages/StudentPortalPage").then((m) => ({ default: m.StudentPortalPage }))
);
const TrainerPortalPage = lazy(() =>
  import("../modules/trainer-portal/pages/TrainerPortalPage").then((m) => ({ default: m.TrainerPortalPage }))
);
const GuardianPortalPage = lazy(() =>
  import("../modules/guardian-portal/pages/GuardianPortalPage").then((m) => ({ default: m.GuardianPortalPage }))
);
const LeadershipWorkspacePage = lazy(() =>
  import("../modules/institutions/pages/LeadershipWorkspacePage").then((m) => ({ default: m.LeadershipWorkspacePage }))
);
const KitchenOperationsPage = lazy(() =>
  import("../modules/kitchen/pages/KitchenOperationsPage").then((m) => ({ default: m.KitchenOperationsPage }))
);
const CleaningSanitationPage = lazy(() =>
  import("../modules/cleaning/pages/CleaningSanitationPage").then((m) => ({ default: m.CleaningSanitationPage }))
);
const LaundryOperationsPage = lazy(() =>
  import("../modules/cleaning/pages/LaundryOperationsPage").then((m) => ({ default: m.LaundryOperationsPage }))
);
const SecurityOperationsPage = lazy(() =>
  import("../modules/institutions/pages/SecurityOperationsPage").then((m) => ({ default: m.SecurityOperationsPage }))
);
const HealthUnitPage = lazy(() =>
  import("../modules/institutions/pages/HealthUnitPage").then((m) => ({ default: m.HealthUnitPage }))
);
const EventsOperationsPage = lazy(() =>
  import("../modules/events/pages/EventsOperationsPage").then((m) => ({ default: m.EventsOperationsPage }))
);
const UtilitiesOperationsPage = lazy(() =>
  import("../modules/utilities/pages/UtilitiesOperationsPage").then((m) => ({ default: m.UtilitiesOperationsPage }))
);
const PrintingOperationsPage = lazy(() =>
  import("../modules/printing/pages/PrintingOperationsPage").then((m) => ({ default: m.PrintingOperationsPage }))
);
const SportsRecreationPage = lazy(() =>
  import("../modules/support-operations/pages/SportsRecreationPage").then((m) => ({ default: m.SportsRecreationPage }))
);
const InstitutionalFarmPage = lazy(() =>
  import("../modules/support-operations/pages/InstitutionalFarmPage").then((m) => ({ default: m.InstitutionalFarmPage }))
);
const SupportServiceRegistryPage = lazy(() =>
  import("../modules/support-operations/pages/SupportServiceRegistryPage").then((m) => ({ default: m.SupportServiceRegistryPage }))
);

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
          <Suspense fallback={<div className="p-8"><LoadingState message="Loading module..." /></div>}>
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
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
export default App;
