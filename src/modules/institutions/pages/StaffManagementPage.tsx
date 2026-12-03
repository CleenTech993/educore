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
  listAssignableTenantRoles,
  listManageableTenantRoles,
  listRolePermissionCatalog,
  listTenantStaff,
  saveCustomTenantRole,
  type TenantStaffRow,
} from "../services/staffManagementService";

export function StaffManagementPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeMembership?.tenantId ?? "";
  const canManageStaff = can("rbac.members.manage");
  const canManageRoles = can("rbac.roles.manage");
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState("");
  const [additionalRoleIds, setAdditionalRoleIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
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
          {staff.status === "active" ? "Active" : "Awaiting account activation"}
        </span>
      ),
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
            Manage institution role definitions and assign roles to verified staff accounts.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {(assignMutation.error || roleMutation.error) && (
          <ErrorState
            error={
              assignMutation.error instanceof Error
                ? assignMutation.error.message
                : roleMutation.error instanceof Error
                ? roleMutation.error.message
                : "Could not complete the staff or role operation."
            }
          />
        )}
        {(rolesQuery.error || staffQuery.error || managedRolesQuery.error || permissionCatalogQuery.error) && (
          <ErrorState
            error={
              rolesQuery.error instanceof Error
                ? rolesQuery.error.message
                : staffQuery.error instanceof Error
                ? staffQuery.error.message
                : managedRolesQuery.error instanceof Error
                ? managedRolesQuery.error.message
                : permissionCatalogQuery.error instanceof Error
                ? permissionCatalogQuery.error.message
                : "Failed to load staff roles."
            }
          />
        )}

        {canManageRoles && (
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

        {canManageStaff && <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><UserPlus className="h-4 w-4" /> Assign a staff role</CardTitle>
            <CardDescription>
              Enter the email used by the staff member&apos;s verified EduCore account. Choose a primary role and any additional roles. Principal, deputy principal, student, and guardian roles are managed separately.
              Assigning an existing staff account replaces its current primary and additional role set.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto] lg:items-end"
              onSubmit={(event) => {
                event.preventDefault();
                setFeedback(null);
                assignMutation.mutate();
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="staff-email">Staff account email</Label>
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
              <Button type="submit" disabled={!roleId || assignMutation.isPending || rolesQuery.isLoading}>
                {assignMutation.isPending ? "Assigning..." : "Assign Roles"}
              </Button>
            </form>
            <p className="mt-3 text-[11px] text-slate-500">
              For security, you can only assign roles below your own authority level. Suspended or revoked accounts cannot be reassigned here.
            </p>
          </CardContent>
        </Card>}

        {canManageStaff && <Card>
          <CardHeader>
            <CardTitle>Institution staff</CardTitle>
            <CardDescription>Active and invited staff memberships for this institution.</CardDescription>
          </CardHeader>
          <CardContent>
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
