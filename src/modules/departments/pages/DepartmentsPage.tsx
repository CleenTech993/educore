import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CalendarClock, ClipboardCheck, GraduationCap, Users, Wallet } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { listCampuses } from "../../institutions/services/institutionService";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  KpiCard,
  Label,
  Select,
} from "../../../shared/components/ui";
import { ErrorState, LoadingState, PermissionDeniedState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  assignDepartmentStaff,
  createDepartment,
  createDepartmentCategory,
  createDepartmentPosition,
  endDepartmentStaffAssignment,
  listDepartmentCategories,
  listDepartmentHeadHistory,
  listDepartmentPositions,
  listDepartmentStaffAssignments,
  listDepartmentStaffOptions,
  listDepartmentWorkspaces,
  setDepartmentHead,
  updateDepartmentProfile,
  type DepartmentHeadHistoryRow,
  type DepartmentStaffAssignmentRow,
} from "../services/departmentService";
import { DepartmentPositionPermissionsCard } from "../components/DepartmentPositionPermissionsCard";
import { DepartmentOperationsWorkspace } from "../components/DepartmentOperationsWorkspace";
import { DepartmentCorrespondencePanel } from "../components/DepartmentCorrespondencePanel";
import { DepartmentReportsPanel } from "../components/DepartmentReportsPanel";
import { DepartmentResourceOperations } from "../components/DepartmentResourceOperations";

type DepartmentSection = "overview" | "profile" | "people" | "operations" | "correspondence" | "resources" | "reports";
type DepartmentPeopleView = "appointments" | "positions" | "head";

const today = () => new Date().toISOString().slice(0, 10);

export function DepartmentsPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [selectedDepartmentId, setSelectedDepartmentId] = useState("");
  const [selectedSection, setSelectedSection] = useState<DepartmentSection>("overview");
  const [selectedPeopleView, setSelectedPeopleView] = useState<DepartmentPeopleView>("appointments");
  const [showCreateDepartment, setShowCreateDepartment] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [departmentDraft, setDepartmentDraft] = useState({ code: "", name: "", description: "", campusId: "", categoryId: "" });
  const [categoryDraft, setCategoryDraft] = useState({ code: "", name: "", description: "" });
  const [positionDraft, setPositionDraft] = useState({ code: "", name: "", description: "" });
  const [staffDraft, setStaffDraft] = useState({
    staffId: "",
    positionId: "",
    reportsToAssignmentId: "",
    responsibilities: "",
    startsOn: today(),
    isActing: false,
  });
  const [headDraft, setHeadDraft] = useState({ userId: "", effectiveDate: today(), reason: "" });
  const [endingDraft, setEndingDraft] = useState({ assignmentId: "", endsOn: today(), reason: "" });
  const [profileDraft, setProfileDraft] = useState({
    name: "",
    description: "",
    categoryId: "",
    campusId: "",
    location: "",
    officialEmail: "",
    telephone: "",
    establishedOn: "",
    logoUrl: "",
    mission: "",
    objectives: "",
    responsibilities: "",
  });

  const workspacesQuery = useQuery({
    queryKey: ["department-workspaces", tenantId],
    queryFn: () => listDepartmentWorkspaces(tenantId),
    enabled: Boolean(tenantId),
  });
  const categoriesQuery = useQuery({
    queryKey: ["department-categories", tenantId],
    queryFn: () => listDepartmentCategories(tenantId),
    enabled: Boolean(tenantId),
  });
  const campusesQuery = useQuery({
    queryKey: ["campuses", tenantId],
    queryFn: () => listCampuses(tenantId),
    enabled: Boolean(tenantId && (can("departments.create") || can("departments.update") || can("institution.structure.manage"))),
  });
  const activeDepartment = (workspacesQuery.data ?? []).find((row) => row.department_id === selectedDepartmentId) ?? null;
  const departmentId = activeDepartment?.department_id ?? "";
  const canCreateDepartment = can("departments.create") || can("institution.structure.manage");
  const canUpdateDepartment = can("departments.update") || can("institution.structure.manage");
  const canAssignStaff = can("departments.assign_staff") || can("institution.structure.manage");
  const canAssignHead = can("departments.assign_head") || can("institution.structure.manage");
  const canViewWorkspace = can("departments.view") || can("institution.structure.manage");
  const canManageReports = can("departments.manage_reports") || can("institution.structure.manage");
  const canManageDepartmentDocuments = can("departments.manage_documents") || can("institution.structure.manage");
  const canManageMeetings = can("departments.meetings.secretariat") || can("departments.manage_meetings") || can("institution.structure.manage");
  const canManageWorkplans = can("departments.manage_workplans") || can("institution.structure.manage");
  const canApproveWorkplans = can("departments.approve_workplans") || can("institution.structure.manage");
  const canViewQuality = can("departments.view_quality") || can("institution.structure.manage");
  const canManageQuality = can("departments.manage_quality") || can("institution.structure.manage");
  const canAccessResources =
    can("departments.view_budget") ||
    can("departments.submit_budget") ||
    can("finance.accounting.manage") ||
    can("departments.submit_requisitions") ||
    can("inventory.manage") ||
    can("departments.view_assets") ||
    can("departments.request_asset_transfer") ||
    can("institution.structure.manage");
  const allDepartmentSections: Array<{ id: DepartmentSection; label: string; visible: boolean }> = [
    { id: "overview", label: "Overview", visible: canViewWorkspace },
    { id: "profile", label: "Profile & categories", visible: canViewWorkspace || canUpdateDepartment || canCreateDepartment },
    { id: "people", label: "People & structure", visible: canViewWorkspace || canAssignStaff || canAssignHead },
    {
      id: "operations",
      label: "Operations",
      visible: canViewWorkspace || canManageMeetings || canManageWorkplans || canApproveWorkplans || canViewQuality || canManageQuality || canManageDepartmentDocuments,
    },
    { id: "correspondence", label: "Correspondence", visible: canViewWorkspace || canManageDepartmentDocuments },
    { id: "resources", label: "Resources", visible: canAccessResources },
    { id: "reports", label: "Reports", visible: canManageReports },
  ];
  const departmentSections = allDepartmentSections.filter((section) => section.visible);
  const activeSection = departmentSections.some((section) => section.id === selectedSection)
    ? selectedSection
    : departmentSections[0]?.id ?? "overview";
  const allPeopleViews: Array<{ id: DepartmentPeopleView; label: string; visible: boolean }> = [
    { id: "appointments", label: "Appointments", visible: canViewWorkspace || canAssignStaff },
    { id: "positions", label: "Positions & permissions", visible: canViewWorkspace || canAssignStaff },
    { id: "head", label: "Department head", visible: canViewWorkspace || canAssignHead },
  ];
  const peopleViews = allPeopleViews.filter((view) => view.visible);
  const activePeopleView = peopleViews.some((view) => view.id === selectedPeopleView)
    ? selectedPeopleView
    : peopleViews[0]?.id ?? "appointments";
  const canAccessPage = canViewWorkspace || canCreateDepartment || canManageReports;

  const positionsQuery = useQuery({
    queryKey: ["department-positions", tenantId, departmentId],
    queryFn: () => listDepartmentPositions(tenantId, departmentId),
    enabled: Boolean(tenantId && departmentId && (canViewWorkspace || canAssignStaff)),
  });
  const staffOptionsQuery = useQuery({
    queryKey: ["department-staff-options", tenantId, departmentId],
    queryFn: () => listDepartmentStaffOptions(tenantId, departmentId),
    enabled: Boolean(tenantId && departmentId && (canViewWorkspace || canAssignStaff || canAssignHead)),
  });
  const staffAssignmentsQuery = useQuery({
    queryKey: ["department-staff-assignments", tenantId, departmentId],
    queryFn: () => listDepartmentStaffAssignments(tenantId, departmentId),
    enabled: Boolean(tenantId && departmentId && (canViewWorkspace || canAssignStaff)),
  });
  const headHistoryQuery = useQuery<DepartmentHeadHistoryRow[]>({
    queryKey: ["department-head-history", tenantId, departmentId],
    queryFn: () => listDepartmentHeadHistory(tenantId, departmentId),
    enabled: Boolean(tenantId && departmentId && (canViewWorkspace || canAssignHead)),
  });

  useEffect(() => {
    const rows = workspacesQuery.data ?? [];
    if (!rows.length) {
      setSelectedDepartmentId("");
      return;
    }
    if (!rows.some((row) => row.department_id === selectedDepartmentId)) {
      setSelectedDepartmentId(rows[0].department_id);
    }
  }, [selectedDepartmentId, workspacesQuery.data]);

  useEffect(() => {
    if (!activeDepartment) return;
    setProfileDraft({
      name: activeDepartment.name,
      description: activeDepartment.description ?? "",
      categoryId: activeDepartment.category_id ?? "",
      campusId: activeDepartment.campus_id ?? "",
      location: activeDepartment.location ?? "",
      officialEmail: activeDepartment.official_email ?? "",
      telephone: activeDepartment.telephone ?? "",
      establishedOn: activeDepartment.established_on ?? "",
      logoUrl: activeDepartment.logo_url ?? "",
      mission: activeDepartment.mission ?? "",
      objectives: (activeDepartment.objectives ?? []).join("\n"),
      responsibilities: activeDepartment.responsibilities ?? "",
    });
    setHeadDraft((current) => ({ ...current, userId: activeDepartment.hod_user_id ?? "" }));
  }, [activeDepartment]);

  const refreshWorkspace = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["department-workspaces", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["department-categories", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["department-positions", tenantId, departmentId] }),
      queryClient.invalidateQueries({ queryKey: ["department-staff-options", tenantId, departmentId] }),
      queryClient.invalidateQueries({ queryKey: ["department-staff-assignments", tenantId, departmentId] }),
      queryClient.invalidateQueries({ queryKey: ["department-head-history", tenantId, departmentId] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: () => createDepartment({
      tenantId,
      code: departmentDraft.code,
      name: departmentDraft.name,
      description: departmentDraft.description,
      campusId: departmentDraft.campusId || null,
      categoryId: departmentDraft.categoryId || null,
    }),
    onSuccess: async () => {
      setFeedback("Department created.");
      setDepartmentDraft({ code: "", name: "", description: "", campusId: "", categoryId: "" });
      setShowCreateDepartment(false);
      await queryClient.invalidateQueries({ queryKey: ["department-workspaces", tenantId] });
    },
  });
  const categoryMutation = useMutation({
    mutationFn: () => createDepartmentCategory({ tenantId, ...categoryDraft }),
    onSuccess: async () => {
      setFeedback("Department category created.");
      setCategoryDraft({ code: "", name: "", description: "" });
      await queryClient.invalidateQueries({ queryKey: ["department-categories", tenantId] });
    },
  });
  const positionMutation = useMutation({
    mutationFn: () => createDepartmentPosition({
      tenantId,
      departmentId,
      ...positionDraft,
    }),
    onSuccess: async () => {
      setFeedback("Department position created.");
      setPositionDraft({ code: "", name: "", description: "" });
      await queryClient.invalidateQueries({ queryKey: ["department-positions", tenantId, departmentId] });
    },
  });
  const profileMutation = useMutation({
    mutationFn: () => updateDepartmentProfile({
      tenantId,
      departmentId,
      name: profileDraft.name,
      description: profileDraft.description,
      categoryId: profileDraft.categoryId || null,
      campusId: profileDraft.campusId || null,
      location: profileDraft.location,
      officialEmail: profileDraft.officialEmail,
      telephone: profileDraft.telephone,
      establishedOn: profileDraft.establishedOn || null,
      logoUrl: profileDraft.logoUrl,
      mission: profileDraft.mission,
      objectives: profileDraft.objectives.split(/\r?\n/).map((objective) => objective.trim()).filter(Boolean),
      responsibilities: profileDraft.responsibilities,
    }),
    onSuccess: async () => {
      setFeedback("Department profile updated.");
      await queryClient.invalidateQueries({ queryKey: ["department-workspaces", tenantId] });
    },
  });
  const assignmentMutation = useMutation({
    mutationFn: () => assignDepartmentStaff({
      tenantId,
      departmentId,
      staffId: staffDraft.staffId,
      positionId: staffDraft.positionId,
      reportsToAssignmentId: staffDraft.reportsToAssignmentId || null,
      responsibilities: staffDraft.responsibilities,
      startsOn: staffDraft.startsOn,
      isActing: staffDraft.isActing,
    }),
    onSuccess: async () => {
      setFeedback("Staff assignment saved to departmental history.");
      setStaffDraft({
        staffId: "",
        positionId: "",
        reportsToAssignmentId: "",
        responsibilities: "",
        startsOn: today(),
        isActing: false,
      });
      await refreshWorkspace();
    },
  });
  const headMutation = useMutation({
    mutationFn: () => setDepartmentHead({
      tenantId,
      departmentId,
      headUserId: headDraft.userId || null,
      effectiveDate: headDraft.effectiveDate,
      reason: headDraft.reason,
    }),
    onSuccess: async () => {
      setFeedback("Department head appointment recorded.");
      setHeadDraft((current) => ({ ...current, reason: "" }));
      await refreshWorkspace();
    },
  });
  const endAssignmentMutation = useMutation({
    mutationFn: () => endDepartmentStaffAssignment({
      tenantId,
      assignmentId: endingDraft.assignmentId,
      endsOn: endingDraft.endsOn,
      reason: endingDraft.reason,
    }),
    onSuccess: async () => {
      setFeedback("Departmental assignment end date recorded.");
      setEndingDraft({ assignmentId: "", endsOn: today(), reason: "" });
      await refreshWorkspace();
    },
  });

  const assignmentColumns = useMemo<ColumnDef<DepartmentStaffAssignmentRow>[]>(() => [
    { key: "staff", header: "Staff member", render: (row) => `${row.first_name} ${row.last_name}`, exportValue: (row) => `${row.first_name} ${row.last_name}` },
    { key: "staff_number", header: "Staff number", render: (row) => row.staff_number, exportValue: (row) => row.staff_number },
    { key: "position", header: "Position", render: (row) => row.position_name, exportValue: (row) => row.position_name },
    { key: "job_title", header: "Job title", render: (row) => row.job_title, exportValue: (row) => row.job_title },
    { key: "period", header: "Appointment", render: (row) => `${row.starts_on} — ${row.ends_on ?? "Current"}${row.is_acting ? " (Acting)" : ""}`, exportValue: (row) => `${row.starts_on} — ${row.ends_on ?? "Current"}` },
  ], []);
  const historyColumns = useMemo<ColumnDef<DepartmentHeadHistoryRow>[]>(() => [
    { key: "date", header: "Effective", render: (row) => row.effective_date, exportValue: (row) => row.effective_date },
    { key: "change", header: "Appointment change", render: (row) => `${row.previous_head_user_id ?? "No previous head"} → ${row.new_head_user_id ?? "Vacant"}`, exportValue: (row) => `${row.previous_head_user_id ?? "No previous head"} → ${row.new_head_user_id ?? "Vacant"}` },
    { key: "reason", header: "Reason", render: (row) => row.reason, exportValue: (row) => row.reason },
  ], []);

  const errorMessage = [
    workspacesQuery.error,
    categoriesQuery.error,
    positionsQuery.error,
    staffOptionsQuery.error,
    staffAssignmentsQuery.error,
    headHistoryQuery.error,
    createMutation.error,
    categoryMutation.error,
    positionMutation.error,
    profileMutation.error,
    assignmentMutation.error,
    headMutation.error,
    endAssignmentMutation.error,
  ].find((error) => error instanceof Error);

  return (
    <ModuleGate moduleCode="institutions" moduleTitle="Department Management">
      {!canAccessPage ? (
        <PermissionDeniedState moduleName="Department Management" requiredPermission="departments.view or institution.structure.manage" />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold">Department Management</h1>
              <p className="mt-1 text-xs text-slate-500">A department workspace connected to central academic, finance, procurement and operations records.</p>
            </div>
            {workspacesQuery.data && workspacesQuery.data.length > 0 && (
              <div className="min-w-64">
                <Label htmlFor="department-workspace-selector">Department workspace</Label>
                <Select
                  id="department-workspace-selector"
                  value={selectedDepartmentId}
                  onChange={(event) => setSelectedDepartmentId(event.target.value)}
                >
                  {workspacesQuery.data.map((department) => (
                    <option key={department.department_id} value={department.department_id}>{department.code} — {department.name}</option>
                  ))}
                </Select>
              </div>
            )}
          </div>

          {feedback && <SuccessBanner message={feedback} />}
          {errorMessage instanceof Error && <ErrorState title="Department operation failed" error={errorMessage.message} />}
          {workspacesQuery.isLoading ? <LoadingState message="Loading authorized department workspaces..." /> : null}

          {canCreateDepartment && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                aria-expanded={showCreateDepartment}
                aria-controls="create-department-form"
                onClick={() => setShowCreateDepartment((current) => !current)}
              >
                {showCreateDepartment ? "Close department form" : "Create department"}
              </Button>
            </div>
          )}

          {canCreateDepartment && showCreateDepartment && (
            <Card id="create-department-form">
              <CardHeader>
                <CardTitle>Create department</CardTitle>
                <CardDescription>Use institution-defined department names and categories; codes are unique within the institution.</CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
                  onSubmit={(event) => {
                    event.preventDefault();
                    createMutation.mutate();
                  }}
                >
                  <div><Label htmlFor="new-department-code">Department code</Label><Input id="new-department-code" maxLength={24} required value={departmentDraft.code} onChange={(event) => setDepartmentDraft((current) => ({ ...current, code: event.target.value }))} /></div>
                  <div><Label htmlFor="new-department-name">Name</Label><Input id="new-department-name" maxLength={150} required value={departmentDraft.name} onChange={(event) => setDepartmentDraft((current) => ({ ...current, name: event.target.value }))} /></div>
                  <div><Label>Category</Label><Select value={departmentDraft.categoryId} onChange={(event) => setDepartmentDraft((current) => ({ ...current, categoryId: event.target.value }))}><option value="">Uncategorized</option>{(categoriesQuery.data ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></div>
                  <div><Label>Campus</Label><Select value={departmentDraft.campusId} onChange={(event) => setDepartmentDraft((current) => ({ ...current, campusId: event.target.value }))}><option value="">Institution-wide</option>{(campusesQuery.data ?? []).map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}</Select></div>
                  <div className="flex items-end"><Button type="submit" disabled={createMutation.isPending || !departmentDraft.code.trim() || !departmentDraft.name.trim()}>Create department</Button></div>
                  <div className="sm:col-span-2 lg:col-span-5"><Label htmlFor="new-department-description">Description</Label><Input id="new-department-description" maxLength={2000} value={departmentDraft.description} onChange={(event) => setDepartmentDraft((current) => ({ ...current, description: event.target.value }))} /></div>
                </form>
              </CardContent>
            </Card>
          )}

          {activeDepartment ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <KpiCard title="Students" value={activeDepartment.total_students} icon={<Users className="h-4 w-4" />} />
                <KpiCard title="Active students" value={activeDepartment.active_students} />
                <KpiCard title="New in 30 days" value={activeDepartment.new_students_30_days} />
                <KpiCard title="Active programmes" value={activeDepartment.total_programmes} icon={<GraduationCap className="h-4 w-4" />} />
                <KpiCard title="Classes · staff" value={`${activeDepartment.active_classes} · ${activeDepartment.staff_count}`} icon={<Building2 className="h-4 w-4" />} />
              </div>

              <div className="sticky top-14 z-10 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <div className="flex min-w-max gap-2" role="group" aria-label="Department workspaces">
                  {departmentSections.map((section) => (
                    <Button
                      key={section.id}
                      type="button"
                      size="sm"
                      variant={activeSection === section.id ? "default" : "outline"}
                      aria-pressed={activeSection === section.id}
                      onClick={() => setSelectedSection(section.id)}
                    >
                      {section.label}
                    </Button>
                  ))}
                </div>
              </div>

              <section hidden={activeSection !== "profile"} className="space-y-6">
              <div className="grid gap-6 xl:grid-cols-2">
                <Card>
                  <CardHeader><CardTitle>Department profile</CardTitle><CardDescription>Institution-controlled metadata; changes are validated in the database.</CardDescription></CardHeader>
                  <CardContent>
                    <form
                      className="grid gap-3 sm:grid-cols-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        profileMutation.mutate();
                      }}
                    >
                      <div><Label>Name</Label><Input maxLength={150} required disabled={!canUpdateDepartment} value={profileDraft.name} onChange={(event) => setProfileDraft((current) => ({ ...current, name: event.target.value }))} /></div>
                      <div><Label>Category</Label><Select disabled={!canUpdateDepartment} value={profileDraft.categoryId} onChange={(event) => setProfileDraft((current) => ({ ...current, categoryId: event.target.value }))}><option value="">Uncategorized</option>{(categoriesQuery.data ?? []).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></div>
                      <div><Label>Campus</Label><Select disabled={!canUpdateDepartment} value={profileDraft.campusId} onChange={(event) => setProfileDraft((current) => ({ ...current, campusId: event.target.value }))}><option value="">Institution-wide</option>{(campusesQuery.data ?? []).map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}</Select></div>
                      <div><Label>Location</Label><Input maxLength={300} disabled={!canUpdateDepartment} value={profileDraft.location} onChange={(event) => setProfileDraft((current) => ({ ...current, location: event.target.value }))} /></div>
                      <div><Label>Official email</Label><Input type="email" maxLength={180} disabled={!canUpdateDepartment} value={profileDraft.officialEmail} onChange={(event) => setProfileDraft((current) => ({ ...current, officialEmail: event.target.value }))} /></div>
                      <div><Label>Telephone</Label><Input maxLength={40} disabled={!canUpdateDepartment} value={profileDraft.telephone} onChange={(event) => setProfileDraft((current) => ({ ...current, telephone: event.target.value }))} /></div>
                      <div><Label>Establishment date</Label><Input type="date" disabled={!canUpdateDepartment} value={profileDraft.establishedOn} onChange={(event) => setProfileDraft((current) => ({ ...current, establishedOn: event.target.value }))} /></div>
                      <div><Label>Logo URL</Label><Input type="url" maxLength={2000} disabled={!canUpdateDepartment} value={profileDraft.logoUrl} onChange={(event) => setProfileDraft((current) => ({ ...current, logoUrl: event.target.value }))} /></div>
                      <div className="sm:col-span-2"><Label>Description</Label><textarea rows={2} maxLength={2000} disabled={!canUpdateDepartment} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950" value={profileDraft.description} onChange={(event) => setProfileDraft((current) => ({ ...current, description: event.target.value }))} /></div>
                      <div className="sm:col-span-2"><Label>Mission</Label><textarea rows={2} maxLength={2000} disabled={!canUpdateDepartment} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950" value={profileDraft.mission} onChange={(event) => setProfileDraft((current) => ({ ...current, mission: event.target.value }))} /></div>
                      <div className="sm:col-span-2"><Label>Objectives (one per line)</Label><textarea rows={3} disabled={!canUpdateDepartment} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950" value={profileDraft.objectives} onChange={(event) => setProfileDraft((current) => ({ ...current, objectives: event.target.value }))} /></div>
                      <div className="sm:col-span-2"><Label>Responsibilities</Label><textarea rows={3} maxLength={4000} disabled={!canUpdateDepartment} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950" value={profileDraft.responsibilities} onChange={(event) => setProfileDraft((current) => ({ ...current, responsibilities: event.target.value }))} /></div>
                      {canUpdateDepartment && <div className="sm:col-span-2"><Button type="submit" disabled={profileMutation.isPending}>Save department profile</Button></div>}
                    </form>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader><CardTitle>Department categories</CardTitle><CardDescription>Create institution-specific categories; academic and administrative examples are not hardcoded.</CardDescription></CardHeader>
                  <CardContent className="space-y-4">
                    {(categoriesQuery.data ?? []).length > 0 ? <div className="flex flex-wrap gap-2">{categoriesQuery.data?.map((category) => <Badge key={category.id} tone="info">{category.name}</Badge>)}</div> : <p className="text-sm text-slate-500">No department categories configured.</p>}
                    {(can("departments.create") || can("departments.update") || can("institution.structure.manage")) && (
                      <form className="grid gap-3 sm:grid-cols-3" onSubmit={(event) => { event.preventDefault(); categoryMutation.mutate(); }}>
                        <div><Label>Category code</Label><Input required maxLength={40} value={categoryDraft.code} onChange={(event) => setCategoryDraft((current) => ({ ...current, code: event.target.value }))} /></div>
                        <div><Label>Category name</Label><Input required maxLength={120} value={categoryDraft.name} onChange={(event) => setCategoryDraft((current) => ({ ...current, name: event.target.value }))} /></div>
                        <div className="flex items-end"><Button type="submit" disabled={categoryMutation.isPending}>Add category</Button></div>
                      </form>
                    )}
                  </CardContent>
                </Card>
              </div>
              </section>

              <section hidden={activeSection !== "people"} className="space-y-6">
              <div className="sticky top-28 z-10 flex flex-wrap gap-2 border-b border-slate-200 bg-white/95 py-2 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95" role="group" aria-label="People and structure workspaces">
                {peopleViews.map((view) => (
                  <Button
                    key={view.id}
                    type="button"
                    size="sm"
                    variant={activePeopleView === view.id ? "default" : "outline"}
                    aria-pressed={activePeopleView === view.id}
                    onClick={() => setSelectedPeopleView(view.id)}
                  >
                    {view.label}
                  </Button>
                ))}
              </div>

              <Card hidden={activePeopleView !== "appointments"}>
                <CardHeader><CardTitle>Staff appointments</CardTitle><CardDescription>Assign staff to department positions, set reporting lines and record appointment dates. Previous appointments remain in the history.</CardDescription></CardHeader>
                <CardContent className="space-y-5">
                  {canAssignStaff && (
                    <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" onSubmit={(event) => { event.preventDefault(); assignmentMutation.mutate(); }}>
                      <div><Label>Existing staff member</Label><Select required value={staffDraft.staffId} onChange={(event) => setStaffDraft((current) => ({ ...current, staffId: event.target.value }))}><option value="">Select staff</option>{(staffOptionsQuery.data ?? []).map((staff) => <option key={staff.staff_id} value={staff.staff_id}>{staff.staff_number} — {staff.first_name} {staff.last_name}</option>)}</Select></div>
                      <div><Label>Departmental position</Label><Select required value={staffDraft.positionId} onChange={(event) => setStaffDraft((current) => ({ ...current, positionId: event.target.value }))}><option value="">Select position</option>{(positionsQuery.data ?? []).map((position) => <option key={position.id} value={position.id}>{position.name}</option>)}</Select></div>
                      <div><Label>Reports to</Label><Select value={staffDraft.reportsToAssignmentId} onChange={(event) => setStaffDraft((current) => ({ ...current, reportsToAssignmentId: event.target.value }))}><option value="">No assigned supervisor</option>{(staffAssignmentsQuery.data ?? []).filter((assignment) => assignment.ends_on === null).map((assignment) => <option key={assignment.assignment_id} value={assignment.assignment_id}>{assignment.first_name} {assignment.last_name} — {assignment.position_name}</option>)}</Select></div>
                      <div><Label>Appointment starts</Label><Input type="date" required value={staffDraft.startsOn} onChange={(event) => setStaffDraft((current) => ({ ...current, startsOn: event.target.value }))} /></div>
                      <div className="sm:col-span-2 xl:col-span-3"><Label>Responsibilities</Label><Input maxLength={2000} value={staffDraft.responsibilities} onChange={(event) => setStaffDraft((current) => ({ ...current, responsibilities: event.target.value }))} /></div>
                      <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" checked={staffDraft.isActing} onChange={(event) => setStaffDraft((current) => ({ ...current, isActing: event.target.checked }))} /> Acting appointment</label>
                      <div className="sm:col-span-2 xl:col-span-4"><Button type="submit" disabled={assignmentMutation.isPending || !staffDraft.staffId || !staffDraft.positionId}>Assign staff</Button></div>
                    </form>
                  )}
                  {staffAssignmentsQuery.isLoading ? <LoadingState /> : (
                    <DataTable
                      data={staffAssignmentsQuery.data ?? []}
                      columns={assignmentColumns}
                      searchPlaceholder="Search departmental appointments..."
                      searchFilter={(row, query) => `${row.staff_number} ${row.first_name} ${row.last_name} ${row.position_name}`.toLowerCase().includes(query)}
                      exportFilename="department-staff-assignments.csv"
                      emptyMessage="No departmental staff appointments have been recorded."
                    />
                  )}
                  {canAssignStaff && (staffAssignmentsQuery.data ?? []).some((assignment) => assignment.ends_on === null) && (
                    <form className="grid gap-3 sm:grid-cols-3" onSubmit={(event) => { event.preventDefault(); endAssignmentMutation.mutate(); }}>
                      <div><Label>End assignment</Label><Select required value={endingDraft.assignmentId} onChange={(event) => setEndingDraft((current) => ({ ...current, assignmentId: event.target.value }))}><option value="">Select appointment</option>{(staffAssignmentsQuery.data ?? []).filter((assignment) => assignment.ends_on === null).map((assignment) => <option key={assignment.assignment_id} value={assignment.assignment_id}>{assignment.first_name} {assignment.last_name} — {assignment.position_name}</option>)}</Select></div>
                      <div><Label>Effective end date</Label><Input type="date" required value={endingDraft.endsOn} onChange={(event) => setEndingDraft((current) => ({ ...current, endsOn: event.target.value }))} /></div>
                      <div><Label>Reason</Label><Input minLength={5} required value={endingDraft.reason} onChange={(event) => setEndingDraft((current) => ({ ...current, reason: event.target.value }))} /></div>
                      <div className="sm:col-span-3"><Button type="submit" variant="outline" disabled={endAssignmentMutation.isPending || !endingDraft.assignmentId || endingDraft.reason.trim().length < 5}>Record end of appointment</Button></div>
                    </form>
                  )}
                </CardContent>
              </Card>

              <Card hidden={activePeopleView !== "positions"}>
                <CardHeader><CardTitle>Department positions &amp; permissions</CardTitle><CardDescription>Create department-specific positions and manage position-scoped permissions where authorized.</CardDescription></CardHeader>
                <CardContent className="space-y-5">
                  {canAssignStaff && (
                    <form className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 xl:grid-cols-4 dark:border-slate-800" onSubmit={(event) => { event.preventDefault(); positionMutation.mutate(); }}>
                      <div><Label>New position code</Label><Input required maxLength={40} value={positionDraft.code} onChange={(event) => setPositionDraft((current) => ({ ...current, code: event.target.value }))} /></div>
                      <div><Label>Position name</Label><Input required maxLength={120} value={positionDraft.name} onChange={(event) => setPositionDraft((current) => ({ ...current, name: event.target.value }))} /></div>
                      <div><Label>Description</Label><Input maxLength={1000} value={positionDraft.description} onChange={(event) => setPositionDraft((current) => ({ ...current, description: event.target.value }))} /></div>
                      <div className="flex items-end"><Button type="submit" variant="outline" disabled={positionMutation.isPending}>Add custom position</Button></div>
                    </form>
                  )}
                  <DepartmentPositionPermissionsCard
                    tenantId={tenantId}
                    departmentId={departmentId}
                    positions={positionsQuery.data ?? []}
                    canManage={can("institution.structure.manage")}
                  />
                </CardContent>
              </Card>
              </section>

              <section hidden={activeSection !== "operations"}>
                <DepartmentOperationsWorkspace
                tenantId={tenantId}
                departmentId={departmentId}
                userId={session?.userId ?? ""}
                assignments={staffAssignmentsQuery.data ?? []}
                canViewWorkspace={canViewWorkspace}
                canManageMeetings={canManageMeetings}
                canManageWorkplans={canManageWorkplans}
                canApproveWorkplans={canApproveWorkplans}
                canViewQuality={canViewQuality}
                canManageQuality={canManageQuality}
                canManageDocuments={canManageDepartmentDocuments}
                />
              </section>

              <section hidden={activeSection !== "correspondence"}>
                {(canViewWorkspace || canManageDepartmentDocuments) && (
                <DepartmentCorrespondencePanel
                  tenantId={tenantId}
                  departmentId={departmentId}
                  canView={canViewWorkspace}
                  canManage={canManageDepartmentDocuments}
                />
                )}
              </section>

              <section hidden={activeSection !== "resources"}>
                <DepartmentResourceOperations
                tenantId={tenantId}
                departmentId={departmentId}
                canViewBudget={can("departments.view_budget") || can("institution.structure.manage")}
                canSubmitBudget={can("departments.submit_budget") || can("institution.structure.manage")}
                canApproveBudget={can("finance.accounting.manage") || can("institution.structure.manage")}
                canManageProcurement={can("departments.submit_requisitions") || can("inventory.manage") || can("institution.structure.manage")}
                canViewAssets={can("departments.view_assets") || can("institution.structure.manage")}
                canRequestAssets={can("departments.request_asset_transfer") || can("institution.structure.manage")}
                canManageAssetRequests={can("inventory.manage") || can("institution.structure.manage")}
                />
              </section>

              <section hidden={activeSection !== "reports"}>
                {canManageReports && <DepartmentReportsPanel tenantId={tenantId} departmentId={departmentId} />}
              </section>

              <section hidden={activeSection !== "people"} className="space-y-6">
                <Card hidden={activePeopleView !== "head"}>
                  <CardHeader><CardTitle>Head of Department</CardTitle><CardDescription>Appointments require an active staff profile assigned to this department and retain a decision reason/history.</CardDescription></CardHeader>
                  <CardContent className="space-y-4">
                    {canAssignHead ? (
                      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); headMutation.mutate(); }}>
                        <div><Label>Department head</Label><Select value={headDraft.userId} onChange={(event) => setHeadDraft((current) => ({ ...current, userId: event.target.value }))}><option value="">Vacant</option>{(staffOptionsQuery.data ?? []).filter((staff) => staff.user_id).map((staff) => <option key={staff.user_id} value={staff.user_id ?? ""}>{staff.first_name} {staff.last_name} · {staff.staff_number}</option>)}</Select></div>
                        <div><Label>Effective date</Label><Input type="date" required value={headDraft.effectiveDate} onChange={(event) => setHeadDraft((current) => ({ ...current, effectiveDate: event.target.value }))} /></div>
                        <div className="sm:col-span-2"><Label>Appointment reason</Label><Input minLength={5} maxLength={1000} required value={headDraft.reason} onChange={(event) => setHeadDraft((current) => ({ ...current, reason: event.target.value }))} /></div>
                        <div className="sm:col-span-2"><Button type="submit" disabled={headMutation.isPending || headDraft.reason.trim().length < 5}>Record HOD appointment</Button></div>
                      </form>
                    ) : (
                      <p className="text-sm text-slate-600 dark:text-slate-300">{(staffOptionsQuery.data ?? []).find((staff) => staff.user_id === activeDepartment.hod_user_id)?.first_name ?? "Head appointment"}{activeDepartment.hod_user_id ? ` · assigned user ${activeDepartment.hod_user_id}` : "Vacant"}</p>
                    )}
                    <DataTable
                      data={headHistoryQuery.data ?? []}
                      columns={historyColumns}
                      searchPlaceholder="Search HOD history..."
                      exportFilename="department-head-history.csv"
                      emptyMessage="No HOD appointment changes have been recorded."
                    />
                  </CardContent>
                </Card>
              </section>

              <section hidden={activeSection !== "overview"}>
                <Card>
                  <CardHeader><CardTitle>Department snapshot</CardTitle><CardDescription>Use the workspaces above to manage department profiles, staff, operations and resources. Related academic and finance records remain in their central systems.</CardDescription></CardHeader>
                  <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    <Link className="rounded border p-3 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800" to="/app/students"><Users className="mr-2 inline h-4 w-4" />Student records</Link>
                    <Link className="rounded border p-3 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800" to="/app/academics"><GraduationCap className="mr-2 inline h-4 w-4" />Programmes and classes</Link>
                    <Link className="rounded border p-3 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800" to="/app/timetable"><CalendarClock className="mr-2 inline h-4 w-4" />Timetable</Link>
                    <Link className="rounded border p-3 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800" to="/app/attendance"><ClipboardCheck className="mr-2 inline h-4 w-4" />Attendance</Link>
                    <Link className="rounded border p-3 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800" to="/app/finance"><Wallet className="mr-2 inline h-4 w-4" />Finance and budgets</Link>
                    <Link className="rounded border p-3 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800" to="/app/inventory"><Building2 className="mr-2 inline h-4 w-4" />Procurement and stores</Link>
                  </CardContent>
                </Card>
              </section>
            </>
          ) : !workspacesQuery.isLoading && (workspacesQuery.data ?? []).length === 0 && (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 py-8">
                <p className="text-sm text-slate-500">{canCreateDepartment ? "No departments yet. Create one to start a workspace." : "No department workspace is assigned to your account."}</p>
                {canCreateDepartment && (
                  <Button type="button" onClick={() => setShowCreateDepartment(true)}>Create first department</Button>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </ModuleGate>
  );
}
