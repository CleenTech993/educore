import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { UserPlus } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { assignExistingStaffRole, listAssignableTenantRoles, listTenantStaff, type TenantStaffRow } from "../services/staffManagementService";

export function StaffManagementPage() {
  const { session } = useAuth();
  const tenantId = session?.activeMembership?.tenantId ?? "";
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);

  const rolesQuery = useQuery({
    queryKey: ["assignable-tenant-roles", tenantId],
    queryFn: () => listAssignableTenantRoles(tenantId),
    enabled: Boolean(tenantId),
  });
  const staffQuery = useQuery({
    queryKey: ["tenant-staff", tenantId],
    queryFn: () => listTenantStaff(tenantId),
    enabled: Boolean(tenantId),
  });

  useEffect(() => {
    if (rolesQuery.data?.length && !rolesQuery.data.some((role) => role.id === roleId)) {
      setRoleId(rolesQuery.data[0].id);
    }
  }, [roleId, rolesQuery.data]);

  const assignMutation = useMutation({
    mutationFn: () => assignExistingStaffRole({ tenantId, email, roleId }),
    onSuccess: async () => {
      setFeedback(`Staff role assigned to ${email.trim()}.`);
      setEmail("");
      await queryClient.invalidateQueries({ queryKey: ["tenant-staff", tenantId] });
    },
  });

  const columns: ColumnDef<TenantStaffRow>[] = [
    { key: "name", header: "Staff member", render: (staff) => staff.full_name },
    { key: "email", header: "Email", render: (staff) => <span className="font-mono text-xs">{staff.email}</span> },
    { key: "role", header: "Role", render: (staff) => staff.role_name },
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
    <ModuleGate moduleCode="institutions" requiredPermission="rbac.members.manage" moduleTitle="Staff & Role Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Staff &amp; Role Management</h1>
          <p className="mt-1 text-xs text-slate-500">
            Assign institution roles to existing, verified staff accounts. Staff must register and confirm their email first.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {assignMutation.error && (
          <ErrorState error={assignMutation.error instanceof Error ? assignMutation.error.message : "Could not assign staff role."} />
        )}
        {(rolesQuery.error || staffQuery.error) && (
          <ErrorState
            error={
              rolesQuery.error instanceof Error
                ? rolesQuery.error.message
                : staffQuery.error instanceof Error
                ? staffQuery.error.message
                : "Failed to load staff roles."
            }
          />
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><UserPlus className="h-4 w-4" /> Assign a staff role</CardTitle>
            <CardDescription>
              Enter the email used by the staff member&apos;s verified EduCore account. Principal, student, and guardian roles are managed separately.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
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
                <Label htmlFor="staff-role">Institution role</Label>
                <Select id="staff-role" value={roleId} onChange={(event) => setRoleId(event.target.value)} required>
                  {(rolesQuery.data ?? []).map((role) => (
                    <option key={role.id} value={role.id}>{role.name}</option>
                  ))}
                </Select>
              </div>
              <Button type="submit" disabled={!roleId || assignMutation.isPending || rolesQuery.isLoading}>
                {assignMutation.isPending ? "Assigning..." : "Assign Role"}
              </Button>
            </form>
            <p className="mt-3 text-[11px] text-slate-500">
              For security, you can only assign roles below your own authority level. Suspended or revoked accounts cannot be reassigned here.
            </p>
          </CardContent>
        </Card>

        <Card>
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
        </Card>
      </div>
    </ModuleGate>
  );
}
