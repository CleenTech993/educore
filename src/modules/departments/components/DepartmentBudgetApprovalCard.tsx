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
  decideDepartmentBudgetRequest,
  listDepartmentBudgetRequestsForApproval,
} from "../services/departmentResourceService";

export function DepartmentBudgetApprovalCard() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [notes, setNotes] = useState("");
  const [feedback, setFeedback] = useState("");
  const canApprove = can("finance.accounting.manage");
  const requestsQuery = useQuery({
    queryKey: ["department-budget-approval-queue", tenantId],
    queryFn: () => listDepartmentBudgetRequestsForApproval(tenantId),
    enabled: Boolean(tenantId && canApprove),
  });
  const decisionMutation = useMutation({
    mutationFn: ({ requestId, approve }: { requestId: string; approve: boolean }) =>
      decideDepartmentBudgetRequest({ tenantId, requestId, approve, notes }),
    onSuccess: async () => {
      setNotes("");
      setFeedback("Department budget request decision recorded.");
      await queryClient.invalidateQueries({ queryKey: ["department-budget-approval-queue", tenantId] });
    },
  });

  if (!canApprove) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Department budget approvals</CardTitle>
        <CardDescription>Approve or reject departmental allocation requests. Requesters cannot approve their own submissions.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {feedback && <SuccessBanner message={feedback} />}
        {requestsQuery.error instanceof Error && <ErrorState title="Budget approval queue failed" error={requestsQuery.error.message} />}
        {decisionMutation.error instanceof Error && <ErrorState title="Budget decision failed" error={decisionMutation.error.message} />}
        {requestsQuery.isLoading ? <LoadingState message="Loading department budget requests..." /> : (
          <>
            <div className="max-w-2xl">
              <Label htmlFor="department-budget-decision-notes">Decision notes (required when rejecting)</Label>
              <Input
                id="department-budget-decision-notes"
                maxLength={2000}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
            {(requestsQuery.data ?? []).length === 0 ? (
              <p className="text-sm text-slate-500">There are no pending department budget requests.</p>
            ) : (
              <ul className="space-y-3">
                {(requestsQuery.data ?? []).map((request) => {
                  const ownRequest = request.requested_by === session?.userId;
                  return (
                    <li key={request.request_id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                      <div>
                        <p className="font-medium">{request.department_name} · {request.account_code} {request.account_name}</p>
                        <p className="text-sm text-slate-500">{request.financial_year_name} · KES {request.proposed_amount_kes.toLocaleString()} · requested by {request.requester_name ?? "former user"}</p>
                        <p className="mt-1 text-sm">{request.reason}</p>
                        {ownRequest && <p className="mt-1 text-xs text-amber-700">You submitted this request and cannot decide it.</p>}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          disabled={ownRequest || decisionMutation.isPending}
                          onClick={() => decisionMutation.mutate({ requestId: request.request_id, approve: true })}
                        >
                          Approve
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={ownRequest || decisionMutation.isPending || notes.trim().length < 3}
                          onClick={() => decisionMutation.mutate({ requestId: request.request_id, approve: false })}
                        >
                          Reject
                        </Button>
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
