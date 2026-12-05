import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  Select,
} from "../../../shared/components/ui";
import { ErrorState, LoadingState } from "../../../shared/components/PageStates";
import {
  listDepartmentPositionPermissions,
  setDepartmentPositionPermissions,
  type DepartmentPositionRow,
} from "../services/departmentService";

const DEPARTMENT_PERMISSION_OPTIONS = [
  ["departments.view", "View department workspace"],
  ["departments.manage_programmes", "Coordinate programmes"],
  ["departments.view_students", "View departmental students"],
  ["departments.manage_classes", "Manage departmental class activities"],
  ["departments.assign_trainers", "Manage trainer assignments"],
  ["departments.view_attendance", "View departmental attendance"],
  ["departments.view_results", "View departmental results"],
  ["departments.review_results", "Review results and submit recommendations"],
  ["departments.manage_workplans", "Manage work plans and tasks"],
  ["departments.approve_workplans", "Approve or return submitted work plans"],
  ["departments.meetings.secretariat", "Schedule departmental meetings and maintain minutes and action items"],
  ["departments.manage_meetings", "Manage meetings and action items"],
  ["departments.manage_documents", "Manage departmental documents"],
  ["departments.view_quality", "View quality reviews and findings"],
  ["departments.manage_quality", "Manage quality reviews and corrective actions"],
  ["departments.submit_budget", "Prepare and submit budget requests"],
  ["departments.view_budget", "View departmental budget data"],
  ["departments.submit_requisitions", "Submit procurement requests"],
  ["departments.approve_requisitions", "Approve delegated procurement requests"],
  ["departments.view_assets", "View departmental assets"],
  ["departments.request_asset_transfer", "Request asset transfers and maintenance"],
  ["departments.manage_reports", "Generate departmental reports"],
] as const;

interface DepartmentPositionPermissionsCardProps {
  tenantId: string;
  departmentId: string;
  positions: DepartmentPositionRow[];
  canManage: boolean;
}

export function DepartmentPositionPermissionsCard({
  tenantId,
  departmentId,
  positions,
  canManage,
}: DepartmentPositionPermissionsCardProps) {
  const queryClient = useQueryClient();
  const [positionId, setPositionId] = useState("");
  const [permissionCodes, setPermissionCodes] = useState<string[]>([]);
  const profileQuery = useQuery({
    queryKey: ["department-position-permissions", tenantId, departmentId],
    queryFn: () => listDepartmentPositionPermissions(tenantId, departmentId),
    enabled: Boolean(tenantId && departmentId),
  });
  const selectedPosition = positions.find((position) => position.id === positionId);
  const selectedCodes = useMemo(
    () => new Set(
      (profileQuery.data ?? [])
        .filter((row) => row.position_id === positionId && row.permission_code)
        .map((row) => row.permission_code as string)
    ),
    [positionId, profileQuery.data]
  );

  useEffect(() => {
    if (!positions.some((position) => position.id === positionId)) {
      setPositionId(positions[0]?.id ?? "");
    }
  }, [positionId, positions]);

  useEffect(() => {
    setPermissionCodes([...selectedCodes]);
  }, [selectedCodes]);

  const saveMutation = useMutation({
    mutationFn: () => setDepartmentPositionPermissions({
      tenantId,
      departmentId,
      positionId,
      permissionCodes,
    }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["department-position-permissions", tenantId, departmentId] });
    },
  });

  const error = profileQuery.error ?? saveMutation.error;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Position permission profile</CardTitle>
        <CardDescription>
          Assign department-scoped capabilities to positions. Institutional role and approval controls remain separate.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error instanceof Error && <ErrorState title="Permission profile failed" error={error.message} />}
        {positions.length === 0 ? (
          <p className="text-sm text-slate-500">Create a position before configuring its permission profile.</p>
        ) : (
          <>
            <div className="max-w-md">
              <Label htmlFor="department-permission-position">Position</Label>
              <Select
                id="department-permission-position"
                value={positionId}
                onChange={(event) => setPositionId(event.target.value)}
              >
                {positions.map((position) => (
                  <option key={position.id} value={position.id}>{position.name}</option>
                ))}
              </Select>
            </div>
            {profileQuery.isLoading ? <LoadingState message="Loading position permissions..." /> : (
              <>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {DEPARTMENT_PERMISSION_OPTIONS.map(([code, label]) => (
                    <label key={code} className="flex items-start gap-2 rounded border border-slate-200 p-3 text-sm dark:border-slate-800">
                      <input
                        type="checkbox"
                        checked={permissionCodes.includes(code)}
                        disabled={!canManage || !selectedPosition}
                        onChange={(event) => {
                          setPermissionCodes((current) => event.target.checked
                            ? [...new Set([...current, code])]
                            : current.filter((value) => value !== code));
                        }}
                      />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>
                {canManage && (
                  <Button
                    type="button"
                    disabled={saveMutation.isPending || !positionId}
                    onClick={() => saveMutation.mutate()}
                  >
                    {saveMutation.isPending ? "Saving permissions..." : "Save position profile"}
                  </Button>
                )}
              </>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
