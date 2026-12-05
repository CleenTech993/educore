import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../core/auth/AuthContext";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  decideDepartmentAssetRequest,
  listDepartmentAssetRequestsForApproval,
} from "../services/departmentResourceService";

export function DepartmentAssetApprovalCard() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState("");
  const canManage = can("inventory.manage");
  const requestsQuery = useQuery({
    queryKey: ["department-asset-approval-queue", tenantId],
    queryFn: () => listDepartmentAssetRequestsForApproval(tenantId),
    enabled: Boolean(tenantId && canManage),
  });
  const updateMutation = useMutation({
    mutationFn: ({ requestId, status }: { requestId: string; status: string }) =>
      decideDepartmentAssetRequest({ tenantId, requestId, status, notes }),
    onSuccess: async () => {
      setNotes("");
      setFeedback("Department asset request updated.");
      await queryClient.invalidateQueries({ queryKey: ["department-asset-approval-queue", tenantId] });
    },
  });

  if (!canManage) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Department asset request queue</CardTitle>
        <CardDescription>Review transfer, maintenance and replenishment requests from departments and record each decision or fulfilment step.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {feedback && <SuccessBanner message={feedback} />}
        {requestsQuery.error instanceof Error && <ErrorState title="Asset request queue failed" error={requestsQuery.error.message} />}
        {updateMutation.error instanceof Error && <ErrorState title="Asset request update failed" error={updateMutation.error.message} />}
        {requestsQuery.isLoading ? <LoadingState message="Loading department asset requests..." /> : (
          <>
            <div className="max-w-2xl"><Label htmlFor="department-asset-decision-notes">Decision / progress notes</Label><Input id="department-asset-decision-notes" maxLength={2000} value={notes} onChange={(event) => setNotes(event.target.value)} /></div>
            {(requestsQuery.data ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">There are no active department asset requests.</p>
            ) : (
              <ul className="space-y-3">
                {(requestsQuery.data ?? []).map((request) => {
                  const ownRequest = request.requested_by === session?.userId;
                  return (
                    <li key={request.request_id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                      <div>
                        <p className="font-medium">{request.department_name} · {request.item_reference}</p>
                        <p className="text-sm text-slate-500">{request.request_type.replace("_", " ")} · qty {request.quantity} · priority {request.priority} · {request.status.replace("_", " ")}</p>
                        <p className="mt-1 text-sm">{request.details}</p>
                        <p className="text-xs text-slate-500">Requested by {request.requester_name ?? "former user"} · {new Date(request.created_at).toLocaleString()}</p>
                        {ownRequest && request.status === "pending" && <p className="mt-1 text-xs text-amber-700">You cannot approve or reject your own request.</p>}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {request.status === "pending" && <>
                          <Button type="button" size="sm" disabled={ownRequest || updateMutation.isPending} onClick={() => updateMutation.mutate({ requestId: request.request_id, status: "approved" })}>Approve</Button>
                          <Button type="button" size="sm" variant="outline" disabled={ownRequest || updateMutation.isPending || notes.trim().length < 3} onClick={() => updateMutation.mutate({ requestId: request.request_id, status: "rejected" })}>Reject</Button>
                        </>}
                        {request.status === "approved" && <>
                          <Button type="button" size="sm" disabled={updateMutation.isPending} onClick={() => updateMutation.mutate({ requestId: request.request_id, status: "in_progress" })}>Start</Button>
                          <Button type="button" size="sm" variant="outline" disabled={updateMutation.isPending} onClick={() => updateMutation.mutate({ requestId: request.request_id, status: "completed" })}>Complete</Button>
                        </>}
                        {request.status === "in_progress" && <Button type="button" size="sm" disabled={updateMutation.isPending} onClick={() => updateMutation.mutate({ requestId: request.request_id, status: "completed" })}>Complete</Button>}
                        {request.status !== "cancelled" && <Button type="button" size="sm" variant="outline" disabled={updateMutation.isPending} onClick={() => updateMutation.mutate({ requestId: request.request_id, status: "cancelled" })}>Cancel</Button>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
