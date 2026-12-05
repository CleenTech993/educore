import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Shield, UserPlus } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, PermissionDeniedState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  assignExistingStaffRoles,
  changeStaffAccountStatus,
  inviteStaffAccount,
  listAssignableTenantRoles,
  listManageableTenantRoles,
  listRolePermissionCatalog,
  listTenantStaff,
  listUnlinkedStaffProfiles,
  saveCustomTenantRole,
  type TenantStaffRow,
} from "../services/staffManagementService";

export function StaffManagementPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeMembership?.tenantId ?? "";
  const canManageStaff = can("rbac.members.manage");
  const canManageRoles = can("rbac.roles.manage");
  const [activeSection, setActiveSection] = useState<"staff" | "roles">(
    canManageStaff ? "staff" : "roles"
  );
  const [activeStaffView, setActiveStaffView] = useState<"assign" | "directory">("assign");
  const heldPermissions = new Set<string>(session?.activeMembership?.permissions ?? []);
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [staffProfileId, setStaffProfileId] = useState("");
  const [roleId, setRoleId] = useState("");
  const [additionalRoleIds, setAdditionalRoleIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [managedRoleId, setManagedRoleId] = useState("");
  const [managedRoleName, setManagedRoleName] = useState("");
  const [managedRoleDescription, setManagedRoleDescription] = useState("");
  const [managedRoleHierarchy, setManagedRoleHierarchy] = useState("50");
  const [managedRolePermissions, setManagedRolePermissions] = useState<string[]>([]);

  const rolesQuery = useQuery({
    queryKey: ["assignable-tenant-roles", tenantId],
    queryFn: () => listAssignableTenantRoles(tenantId),
    enabled: Boolean(tenantId && canManageStaff),
  });
  const unlinkedStaffProfilesQuery = useQuery({
    queryKey: ["unlinked-staff-profiles", tenantId],
    queryFn: () => listUnlinkedStaffProfiles(tenantId),
    enabled: Boolean(tenantId && canManageStaff),
  });
  const staffQuery = useQuery({
    queryKey: ["tenant-staff", tenantId],
    queryFn: () => listTenantStaff(tenantId),
    enabled: Boolean(tenantId && canManageStaff),
  });
  const managedRolesQuery = useQuery({
    queryKey: ["manageable-tenant-roles", tenantId],
    queryFn: () => listManageableTenantRoles(tenantId),
    enabled: Boolean(tenantId && canManageRoles),
  });
  const permissionCatalogQuery = useQuery({
    queryKey: ["role-permission-catalog", tenantId],
    queryFn: () => listRolePermissionCatalog(tenantId),
    enabled: Boolean(tenantId && canManageRoles),
  });

  useEffect(() => {
    if (rolesQuery.data?.length && !rolesQuery.data.some((role) => role.id === roleId)) {
      setRoleId(rolesQuery.data[0].id);
    }
  }, [roleId, rolesQuery.data]);

  const assignMutation = useMutation({
    mutationFn: () => assignExistingStaffRoles({ tenantId, email, primaryRoleId: roleId, additionalRoleIds }),
    onSuccess: async () => {
      setFeedback(`Staff role assigned to ${email.trim()}.`);
      setEmail("");
      setAdditionalRoleIds([]);
      await queryClient.invalidateQueries({ queryKey: ["tenant-staff", tenantId] });
    },
  });
  const inviteMutation = useMutation({
    mutationFn: () =>
      inviteStaffAccount({
        tenantId,
        email,
        fullName,
        primaryRoleId: roleId,
        additionalRoleIds,
        staffProfileId: staffProfileId || null,
      }),
    onSuccess: async () => {
      setFeedback(`Invitation sent to ${email.trim()}. The account activates after email confirmation.`);
      setEmail("");
      setFullName("");
      setStaffProfileId("");
      setAdditionalRoleIds([]);
      await queryClient.invalidateQueries({ queryKey: ["tenant-staff", tenantId] });
    },
  });
  const statusMutation = useMutation({
    mutationFn: (params: { membershipId: string; status: "active" | "suspended" | "revoked" }) =>
      changeStaffAccountStatus({ tenantId, ...params, reason: statusReason }),
    onSuccess: async () => {
      setFeedback("Staff institution access status updated and recorded in the audit history.");
      setStatusReason("");
      await queryClient.invalidateQueries({ queryKey: ["tenant-staff", tenantId] });
    },
  });

  const roleMutation = useMutation({
    mutationFn: () =>
      saveCustomTenantRole({
        tenantId,
        roleId: managedRoleId || null,
        name: managedRoleName,
        description: managedRoleDescription,
        hierarchyLevel: Number(managedRoleHierarchy),
        permissionCodes: managedRolePermissions,
      }),
    onSuccess: async () => {
      setFeedback(managedRoleId ? "Custom role updated." : "Custom role created.");
      setManagedRoleId("");
      setManagedRoleName("");
      setManagedRoleDescription("");
      setManagedRoleHierarchy("50");
      setManagedRolePermissions([]);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["manageable-tenant-roles", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["assignable-tenant-roles", tenantId] }),
      ]);
    },
  });

  const selectManagedRole = (id: string) => {
    const selected = managedRolesQuery.data?.find((role) => role.id === id);
    setManagedRoleId(id);
    setManagedRoleName(selected?.name ?? "");
    setManagedRoleDescription(selected?.description ?? "");
    setManagedRoleHierarchy(String(selected?.hierarchy_level ?? 50));
    setManagedRolePermissions(selected?.permission_codes ?? []);
    setFeedback(null);
  };

  const togglePermission = (code: string) => {
    setManagedRolePermissions((current) =>
      current.includes(code) ? current.filter((permission) => permission !== code) : [...current, code]
    );
  };

  const columns: ColumnDef<TenantStaffRow>[] = [
    { key: "name", header: "Staff member", render: (staff) => staff.full_name },
    { key: "email", header: "Email", render: (staff) => <span className="font-mono text-xs">{staff.email}</span> },
    { key: "role", header: "Roles", render: (staff) => (staff.role_names ?? [staff.role_name]).join(", ") },
    {
      key: "status",
      header: "Status",
      render: (staff) => (
        <span className={staff.status === "active" ? "text-emerald-700" : "text-amber-700"}>
            {{
              active: "Active",
              invited: "Awaiting account activation",
              suspended: "Suspended",
              revoked: "Revoked",
            }[staff.status]}
        </span>
      ),
    },
    {
        key: "access",
        header: "Access controls",
        render: (staff) => {
          const protectedRoles = [
            "institution_administrator",
            "principal",
            "deputy_principal",
            "student",
            "guardian",
          ];
          if (protectedRoles.includes(staff.role_code)) {
            return <span className="text-xs text-slate-500">Managed separately</span>;
          }
          return (
            <div className="flex flex-wrap gap-1">
              {staff.status === "active" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!statusReason.trim() || statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ membershipId: staff.membership_id, status: "suspended" })}
                >
                  Suspend
                </Button>
              )}
              {staff.status === "suspended" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!statusReason.trim() || statusMutation.isPending}
                  onClick={() => statusMutation.mutate({ membershipId: staff.membership_id, status: "active" })}
                >
                  Reactivate
                </Button>
              )}
              {staff.status !== "revoked" && (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={!statusReason.trim() || statusMutation.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Revoke ${staff.full_name}'s institution membership? This does not delete their account or historical records.`
                      )
                    ) {
                      statusMutation.mutate({ membershipId: staff.membership_id, status: "revoked" });
                    }
                  }}
                >
                  Revoke institution access
                </Button>
              )}
            </div>
          );
        },
    },
  ];

  return (
    <ModuleGate moduleCode="institutions" moduleTitle="Staff & Role Management">
      {!canManageStaff && !canManageRoles ? (
        <PermissionDeniedState
          moduleName="Staff & Role Management"
          requiredPermission="rbac.members.manage or rbac.roles.manage"
        />
      ) : (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Staff &amp; Role Management</h1>
          <p className="mt-1 text-xs text-slate-500">
            Manage institution roles, existing staff access, and secure account invitations.
          </p>
        </div>

        {(canManageStaff || canManageRoles) && (
          <div className="rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-2 sm:flex-row" role="group" aria-label="Staff management sections">
              {canManageStaff && (
                <Button
                  type="button"
                  variant={activeSection === "staff" ? "default" : "outline"}
                  className="flex-1 justify-start"
                  aria-pressed={activeSection === "staff"}
                  onClick={() => setActiveSection("staff")}
                >
                  <UserPlus className="h-4 w-4" />
                  Staff access
                </Button>
              )}
              {canManageRoles && (
                <Button
                  type="button"
                  variant={activeSection === "roles" ? "default" : "outline"}
                  className="flex-1 justify-start"
                  aria-pressed={activeSection === "roles"}
                  onClick={() => setActiveSection("roles")}
                >
                  <Shield className="h-4 w-4" />
                  Custom roles
                </Button>
              )}
            </div>
          </div>
        )}

        {feedback && <SuccessBanner message={feedback} />}
        {(assignMutation.error || inviteMutation.error || statusMutation.error || roleMutation.error) && (
          <ErrorState
            error={
              assignMutation.error instanceof Error
                ? assignMutation.error.message
                : inviteMutation.error instanceof Error
                ? inviteMutation.error.message
                : statusMutation.error instanceof Error
                ? statusMutation.error.message
                : roleMutation.error instanceof Error
                ? roleMutation.error.message
                : "Could not complete the staff or role operation."
            }
          />
        )}
        {(rolesQuery.error || staffQuery.error || unlinkedStaffProfilesQuery.error || managedRolesQuery.error || permissionCatalogQuery.error) && (
          <ErrorState
            error={
              rolesQuery.error instanceof Error
                ? rolesQuery.error.message
                : staffQuery.error instanceof Error
                ? staffQuery.error.message
                : unlinkedStaffProfilesQuery.error instanceof Error
                ? unlinkedStaffProfilesQuery.error.message
                : managedRolesQuery.error instanceof Error
                ? managedRolesQuery.error.message
                : permissionCatalogQuery.error instanceof Error
                ? permissionCatalogQuery.error.message
                : "Failed to load staff roles."
            }
          />
        )}

        {activeSection === "roles" && canManageRoles && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Shield className="h-4 w-4" /> Custom roles &amp; permissions</CardTitle>
              <CardDescription>
                Define permissions independently of job titles. System roles are protected; custom roles must have lower authority than your own.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="managed-role-select">Edit an existing custom role</Label>
                  <Select
                    id="managed-role-select"
                    value={managedRoleId}
                    onChange={(event) => selectManagedRole(event.target.value)}
                    disabled={managedRolesQuery.isLoading}
                  >
                    <option value="">Create a new role</option>
                    {(managedRolesQuery.data ?? []).map((role) => (
                      <option key={role.id} value={role.id}>{role.name} ({role.code})</option>
                    ))}
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="managed-role-name">Role name</Label>
                  <Input
                    id="managed-role-name"
                    required
                    maxLength={120}
                    value={managedRoleName}
                    onChange={(event) => setManagedRoleName(event.target.value)}
                    placeholder="e.g. Student Finance Officer"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="managed-role-description">Responsibilities / description</Label>
                  <Input
                    id="managed-role-description"
                    maxLength={500}
                    value={managedRoleDescription}
                    onChange={(event) => setManagedRoleDescription(event.target.value)}
                    placeholder="Describe this role's responsibilities"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="managed-role-hierarchy">Authority level (1–99)</Label>
                  <Input
                    id="managed-role-hierarchy"
                    type="number"
                    min={1}
                    max={99}
                    required
                    value={managedRoleHierarchy}
                    onChange={(event) => setManagedRoleHierarchy(event.target.value)}
                  />
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold">Permission grants</h3>
                {permissionCatalogQuery.isLoading ? (
                  <LoadingState message="Loading permission catalog..." />
                ) : (
                  <div className="grid max-h-80 gap-2 overflow-y-auto rounded-md border border-slate-200 p-3 sm:grid-cols-2 dark:border-slate-800">
                    {(permissionCatalogQuery.data ?? []).map((permission) => (
                      <label
                        key={permission.code}
                        className="flex cursor-pointer items-start gap-2 rounded p-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <input
                          type="checkbox"
                          checked={managedRolePermissions.includes(permission.code)}
                          onChange={() => togglePermission(permission.code)}
                          disabled={!heldPermissions.has(permission.code) && !managedRolePermissions.includes(permission.code)}
                          title={
                            heldPermissions.has(permission.code)
                              ? undefined
                              : "You can only grant permissions that you currently hold."
                          }
                          className="mt-0.5"
                        />
                        <span>
                          <span className="block font-medium">{permission.description}</span>
                          <span className="text-slate-500">{permission.module_code} · {permission.action}</span>
                          {permission.is_sensitive && (
                            <span className="ml-2 font-semibold text-amber-700">Sensitive</span>
                          )}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  onClick={() => roleMutation.mutate()}
                  disabled={
                    !managedRoleName.trim() ||
                    !Number.isInteger(Number(managedRoleHierarchy)) ||
                    Number(managedRoleHierarchy) < 1 ||
                    Number(managedRoleHierarchy) > 99 ||
                    roleMutation.isPending ||
                    permissionCatalogQuery.isLoading ||
                    Boolean(permissionCatalogQuery.error)
                  }
                >
                  <Plus className="h-4 w-4" />
                  {roleMutation.isPending ? "Saving..." : managedRoleId ? "Save Role Changes" : "Create Custom Role"}
                </Button>
                {managedRoleId && (
                  <Button type="button" variant="outline" onClick={() => selectManagedRole("")}>
                    Cancel editing
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {activeSection === "staff" && canManageStaff && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Staff access views">
              <Button
                type="button"
                size="sm"
                variant={activeStaffView === "assign" ? "default" : "outline"}
                aria-pressed={activeStaffView === "assign"}
                onClick={() => setActiveStaffView("assign")}
              >
                <UserPlus className="h-4 w-4" />
                Assign or invite
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeStaffView === "directory" ? "default" : "outline"}
                aria-pressed={activeStaffView === "directory"}
                onClick={() => setActiveStaffView("directory")}
              >
                Staff directory
                {staffQuery.data && (
                  <span className="ml-1 rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                    {staffQuery.data.length}
                  </span>
                )}
              </Button>
            </div>
          </>
        )}

        {activeSection === "staff" && activeStaffView === "assign" && canManageStaff && <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><UserPlus className="h-4 w-4" /> Assign a staff role</CardTitle>
            <CardDescription>
              Assign roles to a verified account or invite a new staff member. Institution Administrator, Principal, deputy principal, student, and guardian roles require separate approval workflows.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
              onSubmit={(event) => {
                event.preventDefault();
                setFeedback(null);
                assignMutation.mutate();
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="staff-email">Staff email</Label>
                <Input
                  id="staff-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="staff@school.ac.ke"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="staff-full-name">Full name (required for invitations)</Label>
                <Input
                  id="staff-full-name"
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Staff member name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="staff-role">Primary institution role</Label>
                <Select
                  id="staff-role"
                  value={roleId}
                  onChange={(event) => {
                    setRoleId(event.target.value);
                    setAdditionalRoleIds((current) => current.filter((id) => id !== event.target.value));
                  }}
                  required
                >
                  {(rolesQuery.data ?? []).map((role) => (
                    <option key={role.id} value={role.id}>{role.name}</option>
                  ))}
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="staff-additional-roles">Additional roles (optional)</Label>
                <Select
                  id="staff-additional-roles"
                  multiple
                  value={additionalRoleIds}
                  onChange={(event) =>
                    setAdditionalRoleIds(
                      Array.from(event.currentTarget.selectedOptions, (option) => option.value)
                    )
                  }
                  className="min-h-24"
                  disabled={!roleId}
                >
                  {(rolesQuery.data ?? [])
                    .filter((role) => role.id !== roleId)
                    .map((role) => (
                      <option key={role.id} value={role.id}>{role.name}</option>
                    ))}
                </Select>
                <p className="text-[11px] text-slate-500">Use Ctrl or Command to select multiple roles.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="staff-profile">Link existing HR staff record (optional)</Label>
                <Select
                  id="staff-profile"
                  value={staffProfileId}
                  onChange={(event) => setStaffProfileId(event.target.value)}
                  disabled={unlinkedStaffProfilesQuery.isLoading}
                >
                  <option value="">Do not link an HR record</option>
                  {(unlinkedStaffProfilesQuery.data ?? []).map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.staff_number} · {staff.full_name} · {staff.job_title}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <Button type="submit" disabled={!roleId || assignMutation.isPending || rolesQuery.isLoading}>
                  {assignMutation.isPending ? "Assigning..." : "Assign Existing Account"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    !roleId ||
                    !email.trim() ||
                    !fullName.trim() ||
                    inviteMutation.isPending ||
                    rolesQuery.isLoading ||
                    unlinkedStaffProfilesQuery.isLoading
                  }
                  onClick={() => {
                    setFeedback(null);
                    inviteMutation.mutate();
                  }}
                >
                  {inviteMutation.isPending ? "Sending invitation..." : "Invite New Staff"}
                </Button>
              </div>
            </form>
            <p className="mt-3 text-[11px] text-slate-500">
              Invitations are sent through Supabase Auth and activate after email confirmation. Role assignments must be below your own authority level; suspended or revoked accounts cannot be reassigned here.
            </p>
          </CardContent>
        </Card>}

        {activeSection === "staff" && activeStaffView === "directory" && canManageStaff && <Card>
          <CardHeader>
            <CardTitle>Institution staff</CardTitle>
            <CardDescription>
              Staff accounts, including suspended and revoked access. Access changes require a reason and are audited. Revoking removes institution membership access but does not delete the user's account or records.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="mb-4 max-w-xl space-y-1.5">
              <Label htmlFor="staff-status-reason">Reason for access changes</Label>
              <Input
                id="staff-status-reason"
                maxLength={500}
                value={statusReason}
                onChange={(event) => setStatusReason(event.target.value)}
                placeholder="Required for suspension, reactivation, or revocation"
              />
            </div>
            {staffQuery.isLoading ? (
              <LoadingState message="Loading institution staff..." />
            ) : (
              <DataTable
                data={staffQuery.data ?? []}
                columns={columns}
                searchPlaceholder="Search staff by name or email..."
                searchFilter={(staff, query) =>
                  staff.full_name.toLowerCase().includes(query) || staff.email.toLowerCase().includes(query)
                }
                emptyMessage="No institution staff memberships yet."
              />
            )}
          </CardContent>
        </Card>}
      </div>
      )}
    </ModuleGate>
  );
}
