import React, { useMemo, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bus,
  Briefcase,
  Building2,
  CalendarClock,
  CheckSquare,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  FileText,
  GitBranch,
  GraduationCap,
  HeartHandshake,
  Home,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  Moon,
  Network,
  Package,
  Search,
  Shield,
  ScrollText,
  Sprout,
  Sun,
  Trophy,
  UserCheck,
  Users,
  Wallet,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "../../core/auth/AuthContext";
import type { ModuleCode } from "../../core/tenancy/types";
import { MODULE_METADATA, type PermissionCode } from "../../core/permissions/permissions";
import { Button, Input, Select } from "../components/ui";
import { cn } from "../utilities/cn";

interface NavItem {
  to: string;
  label: string;
  moduleCode: ModuleCode;
  icon: React.ReactNode;
  requiredPermission?: PermissionCode | PermissionCode[];
  requiredRoleCodes?: string[];
}

const NAV_ITEMS: NavItem[] = [
  { to: "/app/dashboard", label: "Dashboard", moduleCode: "institutions", icon: <LayoutDashboard className="h-4 w-4" /> },
  {
    to: "/app/leadership",
    label: "Leadership & Governance",
    moduleCode: "institutions",
    icon: <Building2 className="h-4 w-4" />,
    requiredPermission: [
      "leadership.dashboard.view",
      "leadership.executive.view",
      "leadership.administration.view",
      "leadership.academics.view",
      "leadership.student_affairs.view",
      "leadership.decisions.manage",
      "leadership.directives.manage",
      "leadership.correspondence.manage",
      "leadership.meetings.manage",
      "leadership.meetings.secretariat",
      "leadership.meetings.approve",
      "leadership.secretariat.manage",
    ],
  },
  { to: "/app/admissions", label: "Admissions", moduleCode: "admissions", icon: <UserCheck className="h-4 w-4" /> },
  { to: "/app/students", label: "Students", moduleCode: "students", icon: <Users className="h-4 w-4" /> },
  { to: "/app/academics", label: "Academics & Curriculum", moduleCode: "academics", icon: <BookOpen className="h-4 w-4" /> },
  { to: "/app/cbet", label: "TVET & CBET", moduleCode: "cbet", icon: <Award className="h-4 w-4" /> },
  { to: "/app/attendance", label: "Attendance", moduleCode: "attendance", icon: <CheckSquare className="h-4 w-4" /> },
  { to: "/app/examinations", label: "Examinations", moduleCode: "examinations", icon: <ClipboardCheck className="h-4 w-4" /> },
  { to: "/app/timetable", label: "Timetable", moduleCode: "timetable", icon: <CalendarClock className="h-4 w-4" /> },
  { to: "/app/finance", label: "Finance & M-Pesa", moduleCode: "finance", icon: <Wallet className="h-4 w-4" /> },
  { to: "/app/hr", label: "HR & Payroll", moduleCode: "hr", icon: <Briefcase className="h-4 w-4" /> },
  { to: "/app/reports", label: "Reports & Analytics", moduleCode: "reports", icon: <BarChart3 className="h-4 w-4" /> },
  { to: "/app/workflows", label: "Approvals & Workflows", moduleCode: "institutions", icon: <GitBranch className="h-4 w-4" />, requiredPermission: "institution.workflows.manage" },
  { to: "/app/communication", label: "Communication", moduleCode: "communication", icon: <Bell className="h-4 w-4" /> },
  { to: "/app/welfare", label: "Welfare & Discipline", moduleCode: "welfare", icon: <HeartHandshake className="h-4 w-4" /> },
  { to: "/app/library", label: "Library", moduleCode: "library", icon: <FileText className="h-4 w-4" /> },
  { to: "/app/hostel", label: "Accommodation", moduleCode: "hostel", icon: <Home className="h-4 w-4" /> },
  { to: "/app/attachment", label: "Industrial Attachment", moduleCode: "attachment", icon: <Briefcase className="h-4 w-4" /> },
  { to: "/app/graduation", label: "Graduation & Alumni", moduleCode: "graduation", icon: <GraduationCap className="h-4 w-4" /> },
  { to: "/app/student-portal", label: "Student Portal", moduleCode: "student-portal", icon: <CreditCard className="h-4 w-4" />, requiredRoleCodes: ["student"] },
  { to: "/app/trainer-portal", label: "Trainer Portal", moduleCode: "trainer-portal", icon: <BookOpen className="h-4 w-4" />, requiredPermission: ["cbet.assess", "attendance.mark"], requiredRoleCodes: ["trainer"] },
  { to: "/app/guardian-portal", label: "Guardian Portal", moduleCode: "guardian-portal", icon: <Users className="h-4 w-4" />, requiredRoleCodes: ["guardian"] },
  { to: "/app/inventory", label: "Procurement & Stores", moduleCode: "inventory", icon: <Package className="h-4 w-4" /> },
  { to: "/app/kitchen", label: "Kitchen & Catering", moduleCode: "kitchen", icon: <Package className="h-4 w-4" />, requiredPermission: ["kitchen.view", "kitchen.manage"] },
  { to: "/app/cleaning", label: "Cleaning & Sanitation", moduleCode: "institutions", icon: <Wrench className="h-4 w-4" />, requiredPermission: "cleaning.manage" },
  { to: "/app/laundry", label: "Laundry Operations", moduleCode: "institutions", icon: <Wrench className="h-4 w-4" />, requiredPermission: "laundry.manage" },
  { to: "/app/security", label: "Security Operations", moduleCode: "institutions", icon: <Shield className="h-4 w-4" />, requiredPermission: "security.operations.manage" },
  { to: "/app/health", label: "Health Unit", moduleCode: "institutions", icon: <LifeBuoy className="h-4 w-4" />, requiredPermission: "health.records.manage" },
  { to: "/app/events", label: "Events & Conferences", moduleCode: "events", icon: <CalendarClock className="h-4 w-4" />, requiredPermission: ["events.view", "events.proposals.submit", "events.proposals.approve", "events.venues.manage", "events.operations.manage"] },
  { to: "/app/utilities", label: "Utilities", moduleCode: "utilities", icon: <Wallet className="h-4 w-4" />, requiredPermission: ["utilities.view", "utilities.manage", "utilities.readings.record"] },
  { to: "/app/printing", label: "Printing & Reprographics", moduleCode: "printing", icon: <FileText className="h-4 w-4" />, requiredPermission: ["printing.view", "printing.jobs.manage", "printing.rates.manage"] },
  { to: "/app/sports", label: "Sports & Recreation", moduleCode: "sports", icon: <Trophy className="h-4 w-4" />, requiredPermission: ["sports.view", "sports.manage"] },
  { to: "/app/farm", label: "Institutional Farm", moduleCode: "farm", icon: <Sprout className="h-4 w-4" />, requiredPermission: ["farm.view", "farm.manage"] },
  { to: "/app/support-services", label: "Support Service Registry", moduleCode: "institutions", icon: <Wrench className="h-4 w-4" />, requiredPermission: "support_services.manage" },
  { to: "/app/facilities", label: "Facilities & Maintenance", moduleCode: "institutions", icon: <Wrench className="h-4 w-4" />, requiredPermission: "institution.structure.manage" },
  { to: "/app/transport", label: "Transport", moduleCode: "institutions", icon: <Bus className="h-4 w-4" />, requiredPermission: "institution.structure.manage" },
  { to: "/app/ict", label: "ICT & Helpdesk", moduleCode: "institutions", icon: <LifeBuoy className="h-4 w-4" />, requiredPermission: "institution.structure.manage" },
  { to: "/app/staff", label: "Staff & Roles", moduleCode: "institutions", icon: <Users className="h-4 w-4" />, requiredPermission: ["rbac.members.manage", "rbac.roles.manage"] },
  { to: "/app/admin", label: "Administration", moduleCode: "institutions", icon: <Shield className="h-4 w-4" />, requiredPermission: "rbac.members.read" },
  { to: "/app/audit", label: "Audit Log", moduleCode: "institutions", icon: <ScrollText className="h-4 w-4" />, requiredPermission: "audit.read" },
  { to: "/app/institution", label: "Institution Setup", moduleCode: "institutions", icon: <Building2 className="h-4 w-4" />, requiredPermission: ["institution.settings.update", "institution.structure.manage"] },
  { to: "/app/departments", label: "Departments", moduleCode: "institutions", icon: <Network className="h-4 w-4" />, requiredPermission: ["departments.view", "departments.manage_reports", "institution.structure.manage"] },
];

export function AppShell() {
  const { session, signOut, switchInstitution, moduleActive, can } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [globalSearch, setGlobalSearch] = useState("");
  const [switchError, setSwitchError] = useState<string | null>(null);
  const hasActiveInstitutionMembership = Boolean(session?.activeMembership);

  const visibleNav = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return NAV_ITEMS.filter((item) => {
      if (!hasActiveInstitutionMembership) return false;
      if (item.moduleCode !== "institutions" && !moduleActive(item.moduleCode)) return false;
      const requiredPermissions = item.requiredPermission
        ? Array.isArray(item.requiredPermission) ? item.requiredPermission : [item.requiredPermission]
        : MODULE_METADATA[item.moduleCode].requiredPermissions;
      const roleCodes = new Set([
        session?.activeMembership?.roleCode,
        ...(session?.activeMembership?.roleCodes ?? []),
      ]);
      const hasPermission = requiredPermissions.some((permission) => can(permission));
      const hasRole = item.requiredRoleCodes?.some((roleCode) => roleCodes.has(roleCode)) ?? false;
      if (item.to !== "/app/dashboard" && !hasPermission && !hasRole) return false;
      if (!q) return true;
      return item.label.toLowerCase().includes(q);
    });
  }, [can, globalSearch, hasActiveInstitutionMembership, moduleActive, session?.activeMembership]);

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.classList.toggle("dark", next);
  };

  const handleSwitchTenant = async (tenantId: string) => {
    try {
      setSwitchError(null);
      await switchInstitution(tenantId);
      navigate("/app/dashboard");
    } catch (err) {
      setSwitchError(err instanceof Error ? err.message : "Failed to switch institution");
    }
  };

  const breadcrumbs = location.pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => segment.replace(/-/g, " "));

  const activeInst = session?.activeMembership?.institution;

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 flex flex-col border-r border-slate-200 bg-slate-900 text-slate-100 transition-all duration-200 lg:static",
          sidebarCollapsed ? "w-16" : "w-64",
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-slate-800 px-3">
          {!sidebarCollapsed && (
            <div className="flex items-center gap-2 overflow-hidden">
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md font-bold text-white"
                style={{ backgroundColor: activeInst?.branding.primaryColor ?? "#1E3A8A" }}
              >
                {activeInst?.code?.slice(0, 2) ?? "EC"}
              </div>
              <div className="truncate">
                <p className="truncate text-sm font-semibold">{activeInst?.shortName ?? "EduCore IMS"}</p>
                <p className="truncate text-[10px] text-slate-400">
                  {session?.activeMembership?.roleName ?? "Platform"}
                </p>
              </div>
            </div>
          )}
          <button
            type="button"
            aria-label="Toggle sidebar"
            onClick={() => setSidebarCollapsed((v) => !v)}
            className="hidden rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white lg:inline-flex"
          >
            <Menu className="h-4 w-4" />
          </button>
          <button
            type="button"
            aria-label="Close mobile menu"
            onClick={() => setMobileOpen(false)}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
          {session?.isPlatformSuperAdmin && (
            <Link
              to="/super-admin"
              className={cn(
                "mb-2 flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-semibold transition-colors",
                location.pathname.startsWith("/super-admin") || location.pathname.startsWith("/platform")
                  ? "bg-blue-700 text-white"
                  : "bg-slate-800/80 text-blue-300 hover:bg-slate-800"
              )}
            >
              <Shield className="h-4 w-4 shrink-0" />
              {!sidebarCollapsed && <span>Platform Super Admin</span>}
            </Link>
          )}

          {visibleNav.map((item) => {
            const active = location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-medium transition-colors",
                  active
                    ? "bg-blue-700 text-white"
                    : "text-slate-300 hover:bg-slate-800 hover:text-white"
                )}
                title={item.label}
              >
                <span className="shrink-0">{item.icon}</span>
                {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-800 p-2">
          <Button
            variant="ghost"
            className="w-full justify-start text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
            onClick={() => void signOut()}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </Button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
              className="rounded p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300"
            >
              <Menu className="h-5 w-5" />
            </button>

            {/* Breadcrumbs */}
            <div className="hidden items-center gap-1.5 text-xs capitalize text-slate-500 sm:flex">
              {breadcrumbs.map((seg, i) => (
                <React.Fragment key={i}>
                  {i > 0 && <ChevronRight className="h-3.5 w-3.5" />}
                  <span className={i === breadcrumbs.length - 1 ? "font-semibold text-slate-900 dark:text-white" : ""}>
                    {seg}
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Global module search */}
            <div className="relative hidden w-48 md:block">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Filter modules..."
                className="h-8 pl-8 text-xs"
              />
            </div>

            {/* Multi-Institution Switcher */}
            {session && session.memberships.length > 0 && (
              <Select
                aria-label="Institution Switcher"
                value={session.activeTenantId ?? ""}
                onChange={(e) => void handleSwitchTenant(e.target.value)}
                className="h-8 w-44 text-xs"
              >
                {session.memberships.map((m) => (
                  <option key={m.tenantId} value={m.tenantId}>
                    {m.institution.code} — {m.roleName}
                  </option>
                ))}
              </Select>
            )}

            <Button variant="ghost" size="icon" aria-label="Toggle theme" onClick={toggleTheme}>
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <div className="hidden text-right text-xs sm:block">
              <p className="font-semibold text-slate-800 dark:text-slate-100">{session?.fullName}</p>
              <p className="text-[11px] text-slate-500">{session?.email}</p>
            </div>
          </div>
        </header>

        {switchError && (
          <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700">
            {switchError}
          </div>
        )}

        <main className="flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
