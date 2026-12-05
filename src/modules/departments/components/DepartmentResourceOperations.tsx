import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
} from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  createDepartmentAssetRequest,
  createDepartmentBudgetRequest,
  createDepartmentPurchaseRequisition,
  decideDepartmentAssetRequest,
  decideDepartmentBudgetRequest,
  listDepartmentResourceWorkspace,
  submitDepartmentPurchaseRequisition,
} from "../services/departmentResourceService";

interface DepartmentResourceOperationsProps {
  tenantId: string;
  departmentId: string;
  canViewBudget: boolean;
  canSubmitBudget: boolean;
  canApproveBudget: boolean;
  canManageProcurement: boolean;
  canViewAssets: boolean;
  canRequestAssets: boolean;
  canManageAssetRequests: boolean;
}

interface RequisitionLineDraft {
  description: string;
  specification: string;
  quantity: string;
  estimatedUnitCost: string;
  justification: string;
}

const blankLine = (): RequisitionLineDraft => ({
  description: "",
  specification: "",
  quantity: "1",
  estimatedUnitCost: "",
  justification: "",
});

const inputClass = "w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950";
const assetRequestStatuses = ["pending", "approved", "rejected", "in_progress", "completed", "cancelled"];

function canTransitionAssetRequest(current: string, next: string): boolean {
  const allowed: Record<string, string[]> = {
    pending: ["approved", "rejected", "cancelled"],
    approved: ["in_progress", "completed", "cancelled"],
    in_progress: ["completed", "cancelled"],
  };
  return allowed[current]?.includes(next) ?? false;
}

export function DepartmentResourceOperations({
  tenantId,
  departmentId,
  canViewBudget,
  canSubmitBudget,
  canApproveBudget,
  canManageProcurement,
  canViewAssets,
  canRequestAssets,
  canManageAssetRequests,
}: DepartmentResourceOperationsProps) {
  type ResourceView = "budget" | "procurement" | "assets";
  const views: Array<{ id: ResourceView; label: string; visible: boolean }> = [
    { id: "budget", label: "Budget", visible: canViewBudget || canSubmitBudget || canApproveBudget },
    { id: "procurement", label: "Procurement", visible: canManageProcurement },
    { id: "assets", label: "Assets & stores", visible: canViewAssets || canRequestAssets || canManageAssetRequests },
  ];
  const visibleViews = views.filter((view) => view.visible);
  const initialView: ResourceView = canViewBudget || canSubmitBudget || canApproveBudget
    ? "budget"
    : canManageProcurement
      ? "procurement"
      : "assets";
  const [selectedView, setSelectedView] = useState<ResourceView>(initialView);
  const activeView = visibleViews.some((view) => view.id === selectedView)
    ? selectedView
    : visibleViews[0]?.id ?? initialView;
  const queryClient = useQueryClient();
  const queryKey = ["department-resource-workspace", tenantId, departmentId];
  const [feedback, setFeedback] = useState("");
  const [budgetDraft, setBudgetDraft] = useState({ financialYearId: "", accountId: "", amount: "", reason: "" });
  const [budgetDecisionNotes, setBudgetDecisionNotes] = useState("");
  const [requisitionDraft, setRequisitionDraft] = useState({
    budgetLineId: "",
    planLineId: "",
    deliveryDate: "",
    justification: "",
  });
  const [requisitionLines, setRequisitionLines] = useState<RequisitionLineDraft[]>([blankLine()]);
  const [assetDraft, setAssetDraft] = useState({
    requestType: "maintenance",
    inventoryItemId: "",
    itemReference: "",
    details: "",
    quantity: "1",
    priority: "normal",
  });
  const [assetDecisionNotes, setAssetDecisionNotes] = useState("");

  const canLoad = canViewBudget || canSubmitBudget || canApproveBudget
    || canManageProcurement || canViewAssets || canRequestAssets || canManageAssetRequests;
  const workspaceQuery = useQuery({
    queryKey,
    queryFn: () => listDepartmentResourceWorkspace(tenantId, departmentId),
    enabled: Boolean(tenantId && departmentId && canLoad),
  });
  const refresh = async (message: string) => {
    setFeedback(message);
    await queryClient.invalidateQueries({ queryKey });
  };
  const budgetMutation = useMutation({
    mutationFn: () => createDepartmentBudgetRequest({
      tenantId,
      departmentId,
      financialYearId: budgetDraft.financialYearId,
      accountId: budgetDraft.accountId,
      amount: Number(budgetDraft.amount),
      reason: budgetDraft.reason,
    }),
    onSuccess: () => {
      setBudgetDraft({ financialYearId: "", accountId: "", amount: "", reason: "" });
      return refresh("Department budget request submitted for finance approval.");
    },
  });
  const budgetDecisionMutation = useMutation({
    mutationFn: ({ requestId, approve }: { requestId: string; approve: boolean }) =>
      decideDepartmentBudgetRequest({
        tenantId,
        requestId,
        approve,
        notes: budgetDecisionNotes,
      }),
    onSuccess: () => {
      setBudgetDecisionNotes("");
      return refresh("Department budget request decision recorded.");
    },
  });
  const requisitionMutation = useMutation({
    mutationFn: () => createDepartmentPurchaseRequisition({
      tenantId,
      departmentId,
      budgetLineId: requisitionDraft.budgetLineId,
      planLineId: requisitionDraft.planLineId || null,
      deliveryDate: requisitionDraft.deliveryDate,
      justification: requisitionDraft.justification,
      lines: requisitionLines.map((line) => ({
        description: line.description,
        specification: line.specification,
        quantity: Number(line.quantity),
        estimated_unit_cost_kes: Number(line.estimatedUnitCost),
        justification: line.justification || requisitionDraft.justification,
      })),
    }),
    onSuccess: () => {
      setRequisitionDraft({ budgetLineId: "", planLineId: "", deliveryDate: "", justification: "" });
      setRequisitionLines([blankLine()]);
      return refresh("Purchase requisition submitted into the institutional approval workflow.");
    },
  });
  const submitRequisitionMutation = useMutation({
    mutationFn: (requisitionId: string) =>
      submitDepartmentPurchaseRequisition({ tenantId, departmentId, requisitionId }),
    onSuccess: () => refresh("Purchase requisition submitted into the institutional approval workflow."),
  });
  const assetMutation = useMutation({
    mutationFn: () => createDepartmentAssetRequest({
      tenantId,
      departmentId,
      requestType: assetDraft.requestType,
      inventoryItemId: assetDraft.inventoryItemId || null,
      itemReference: assetDraft.itemReference,
      details: assetDraft.details,
      quantity: Number(assetDraft.quantity),
      priority: assetDraft.priority,
    }),
    onSuccess: () => {
      setAssetDraft({ requestType: "maintenance", inventoryItemId: "", itemReference: "", details: "", quantity: "1", priority: "normal" });
      return refresh("Department asset request submitted for inventory review.");
    },
  });
  const assetDecisionMutation = useMutation({
    mutationFn: ({ requestId, status }: { requestId: string; status: string }) =>
      decideDepartmentAssetRequest({ tenantId, requestId, status, notes: assetDecisionNotes }),
    onSuccess: () => {
      setAssetDecisionNotes("");
      return refresh("Asset request status updated.");
    },
  });

  const errors = [
    workspaceQuery.error, budgetMutation.error, budgetDecisionMutation.error,
    requisitionMutation.error, submitRequisitionMutation.error, assetMutation.error, assetDecisionMutation.error,
  ].filter((error): error is Error => error instanceof Error);
  const workspace = workspaceQuery.data;
  const lineTotal = requisitionLines.reduce((total, line) => {
    const quantity = Number(line.quantity);
    const unitCost = Number(line.estimatedUnitCost);
    return total + (Number.isFinite(quantity) && Number.isFinite(unitCost) ? quantity * unitCost : 0);
  }, 0);

  if (!canLoad) return null;

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-lg font-semibold">Department budgets, procurement and assets</h2>
        <p className="mt-1 text-sm text-slate-500">Choose a resource area. Requests continue through the institution’s normal approval controls.</p>
      </div>
      <div className="sticky top-28 z-10 flex flex-wrap gap-2 border-b border-slate-200 bg-white/95 py-2 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95" role="group" aria-label="Department resource workspaces">
        {visibleViews.map((view) => (
          <Button
            key={view.id}
            type="button"
            size="sm"
            variant={activeView === view.id ? "default" : "outline"}
            aria-pressed={activeView === view.id}
            onClick={() => setSelectedView(view.id)}
          >
            {view.label}
          </Button>
        ))}
      </div>
      {feedback && <SuccessBanner message={feedback} />}
      {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} title="Department resource operation failed" error={error.message} />)}
      {workspaceQuery.isLoading && <LoadingState message="Loading authorized department resource records..." />}

      {(canViewBudget || canSubmitBudget || canApproveBudget) && workspace && (
        <Card hidden={activeView !== "budget"}>
          <CardHeader><CardTitle>Department budget allocations</CardTitle><CardDescription>Requests become budget allocations only after finance approval; budget revisions remain under central finance control.</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            {canSubmitBudget && (
              <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={(event) => {
                event.preventDefault();
                budgetMutation.mutate();
              }}>
                <div><Label>Open financial year</Label><Select required value={budgetDraft.financialYearId} onChange={(event) => setBudgetDraft((current) => ({ ...current, financialYearId: event.target.value }))}><option value="">Select year</option>{workspace.open_financial_years.map((year) => <option key={year.id} value={year.id}>{year.year_name}</option>)}</Select></div>
                <div><Label>Account</Label><Select required value={budgetDraft.accountId} onChange={(event) => setBudgetDraft((current) => ({ ...current, accountId: event.target.value }))}><option value="">Select account</option>{workspace.budget_accounts.map((account) => <option key={account.id} value={account.id}>{account.account_code} · {account.account_name}</option>)}</Select></div>
                <div><Label>Requested amount (KES)</Label><Input type="number" min="0.01" step="0.01" required value={budgetDraft.amount} onChange={(event) => setBudgetDraft((current) => ({ ...current, amount: event.target.value }))} /></div>
                <div><Label>Justification</Label><Input minLength={5} maxLength={2000} required value={budgetDraft.reason} onChange={(event) => setBudgetDraft((current) => ({ ...current, reason: event.target.value }))} /></div>
                <div className="flex items-end"><Button type="submit" disabled={budgetMutation.isPending || !budgetDraft.financialYearId || !budgetDraft.accountId || Number(budgetDraft.amount) <= 0 || budgetDraft.reason.trim().length < 5}>Request allocation</Button></div>
              </form>
            )}
            {canApproveBudget && workspace.budget_requests.some((request) => request.status === "pending") && (
              <div className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                <div><Label>Finance decision notes</Label><Input maxLength={2000} value={budgetDecisionNotes} onChange={(event) => setBudgetDecisionNotes(event.target.value)} /></div>
                {workspace.budget_requests.filter((request) => request.status === "pending").map((request) => (
                  <article key={request.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <div><p className="font-medium">{request.account_name} · KES {request.proposed_amount_kes.toLocaleString()}</p><p className="text-sm text-slate-500">{request.financial_year_name} · {request.reason}</p></div>
                    <div className="flex gap-2"><Button type="button" size="sm" disabled={budgetDecisionMutation.isPending} onClick={() => budgetDecisionMutation.mutate({ requestId: request.id, approve: true })}>Approve</Button><Button type="button" size="sm" variant="outline" disabled={budgetDecisionMutation.isPending || budgetDecisionNotes.trim().length < 3} onClick={() => budgetDecisionMutation.mutate({ requestId: request.id, approve: false })}>Reject</Button></div>
                  </article>
                ))}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 dark:border-slate-800"><th className="px-3 py-2">Financial year</th><th className="px-3 py-2">Account</th><th className="px-3 py-2">Allocation (KES)</th></tr></thead>
                <tbody>{workspace.budget_allocations.map((budget) => <tr key={budget.id} className="border-b border-slate-100 dark:border-slate-900"><td className="px-3 py-2">{budget.financial_year_name}</td><td className="px-3 py-2">{budget.account_code} · {budget.account_name}</td><td className="px-3 py-2">{budget.allocated_amount_kes.toLocaleString()}</td></tr>)}
                  {workspace.budget_allocations.length === 0 && <tr><td className="px-3 py-4 text-slate-500" colSpan={3}>No approved departmental budget allocations.</td></tr>}</tbody>
              </table>
            </div>
            {workspace.budget_requests.length > 0 && <ul className="space-y-2 text-sm">{workspace.budget_requests.map((request) => <li key={request.id} className="rounded border border-slate-200 p-3 dark:border-slate-800"><strong>{request.account_name} · KES {request.proposed_amount_kes.toLocaleString()}</strong> — {request.financial_year_name} — <span className="capitalize">{request.status}</span>{request.decision_notes ? ` · ${request.decision_notes}` : ""}</li>)}</ul>}
          </CardContent>
        </Card>
      )}

      {canManageProcurement && workspace && (
        <Card hidden={activeView !== "procurement"}>
          <CardHeader><CardTitle>Department procurement</CardTitle><CardDescription>Raise multi-line requisitions against an approved departmental budget allocation and follow institution-wide approval progress.</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            {canManageProcurement && (
              <form className="space-y-4" onSubmit={(event) => {
                event.preventDefault();
                requisitionMutation.mutate();
              }}>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <div><Label>Budget allocation</Label><Select required value={requisitionDraft.budgetLineId} onChange={(event) => setRequisitionDraft((current) => ({ ...current, budgetLineId: event.target.value }))}><option value="">Select allocation</option>{workspace.budget_allocations.map((budget) => <option key={budget.id} value={budget.id}>{budget.financial_year_name} · {budget.account_code} · KES {budget.allocated_amount_kes.toLocaleString()}</option>)}</Select></div>
                  <div><Label>Approved plan line (optional)</Label><Select value={requisitionDraft.planLineId} onChange={(event) => setRequisitionDraft((current) => ({ ...current, planLineId: event.target.value }))}><option value="">Not linked to a plan</option>{workspace.procurement_plan_lines.map((line) => <option key={line.id} value={line.id}>{line.plan_name} · {line.description}</option>)}</Select></div>
                  <div><Label>Required delivery date</Label><Input type="date" required value={requisitionDraft.deliveryDate} onChange={(event) => setRequisitionDraft((current) => ({ ...current, deliveryDate: event.target.value }))} /></div>
                  <div><Label>Overall justification</Label><Input minLength={3} maxLength={2000} required value={requisitionDraft.justification} onChange={(event) => setRequisitionDraft((current) => ({ ...current, justification: event.target.value }))} /></div>
                </div>
                {requisitionLines.map((line, index) => (
                  <fieldset key={index} className="grid gap-3 rounded-lg border border-slate-200 p-4 sm:grid-cols-2 xl:grid-cols-6 dark:border-slate-800">
                    <legend className="px-2 text-sm font-medium">Item {index + 1}</legend>
                    <div><Label>Description</Label><Input required minLength={3} maxLength={500} value={line.description} onChange={(event) => setRequisitionLines((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, description: event.target.value } : row))} /></div>
                    <div><Label>Specification</Label><Input maxLength={1000} value={line.specification} onChange={(event) => setRequisitionLines((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, specification: event.target.value } : row))} /></div>
                    <div><Label>Quantity</Label><Input type="number" min="0.01" step="0.01" required value={line.quantity} onChange={(event) => setRequisitionLines((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, quantity: event.target.value } : row))} /></div>
                    <div><Label>Estimated unit cost (KES)</Label><Input type="number" min="0" step="0.01" required value={line.estimatedUnitCost} onChange={(event) => setRequisitionLines((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, estimatedUnitCost: event.target.value } : row))} /></div>
                    <div><Label>Item justification</Label><Input maxLength={1000} value={line.justification} onChange={(event) => setRequisitionLines((rows) => rows.map((row, rowIndex) => rowIndex === index ? { ...row, justification: event.target.value } : row))} /></div>
                    {requisitionLines.length > 1 && <div className="sm:col-span-2 xl:col-span-6"><Button type="button" size="sm" variant="outline" onClick={() => setRequisitionLines((rows) => rows.filter((_, rowIndex) => rowIndex !== index))}>Remove item</Button></div>}
                  </fieldset>
                ))}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex gap-2"><Button type="button" variant="outline" onClick={() => setRequisitionLines((rows) => [...rows, blankLine()])}>Add line item</Button><Button type="submit" disabled={requisitionMutation.isPending || !requisitionDraft.budgetLineId || !requisitionDraft.deliveryDate || !requisitionDraft.justification.trim() || requisitionLines.some((line) => line.description.trim().length < 3 || Number(line.quantity) <= 0 || Number(line.estimatedUnitCost) < 0 || !Number.isFinite(Number(line.estimatedUnitCost)))}>Submit requisition</Button></div>
                  <span className="text-sm font-medium">Estimated total: KES {lineTotal.toLocaleString()}</span>
                </div>
              </form>
            )}
            <div className="grid gap-4 lg:grid-cols-2">
              <div><h3 className="mb-2 font-medium">Approved procurement plan lines</h3>{workspace.procurement_plan_lines.length ? <ul className="space-y-2">{workspace.procurement_plan_lines.map((line) => <li key={line.id} className="rounded border border-slate-200 p-3 text-sm dark:border-slate-800"><strong>{line.plan_name}</strong> · {line.description}<p className="text-slate-500">{line.category_name} · {line.quantity} units · KES {line.estimated_unit_cost_kes.toLocaleString()} each · delivery {line.planned_delivery_date} · {line.progress_status.replace("_", " ")}</p></li>)}</ul> : <p className="text-sm text-slate-500">No approved procurement plan lines are assigned to this department.</p>}</div>
              <div><h3 className="mb-2 font-medium">Purchase requisitions</h3>{workspace.requisitions.length ? <ul className="space-y-2">{workspace.requisitions.map((req) => <li key={req.id} className="rounded border border-slate-200 p-3 text-sm dark:border-slate-800"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{req.requisition_number}</strong><span className="capitalize">{req.status}</span>{req.status === "pending" && (!req.approval_status || req.approval_status === "cancelled") && <Button type="button" size="sm" disabled={submitRequisitionMutation.isPending} onClick={() => submitRequisitionMutation.mutate(req.id)}>Submit for approval</Button>}</div><p className="text-slate-500">KES {req.estimated_total_kes.toLocaleString()} · {req.justification} · delivery {req.required_delivery_date || "not set"} · approval {req.approval_status || "not started"}{req.current_step_name ? ` · ${req.current_step_name}` : ""}</p><ul className="mt-2 list-inside list-disc text-xs text-slate-500">{req.lines.map((line, index) => <li key={`${req.id}-${index}`}>{line.description} — {line.quantity} × KES {line.estimated_unit_cost_kes.toLocaleString()}</li>)}</ul></li>)}</ul> : <p className="text-sm text-slate-500">No departmental requisitions.</p>}</div>
            </div>
          </CardContent>
        </Card>
      )}

      {(canViewAssets || canRequestAssets || canManageAssetRequests) && workspace && (
        <Card hidden={activeView !== "assets"}>
          <CardHeader><CardTitle>Department asset and stores requests</CardTitle><CardDescription>Submit transfer, maintenance or replenishment requests for the central inventory team to approve and track.</CardDescription></CardHeader>
          <CardContent className="space-y-5">
            {canRequestAssets && (
              <form className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" onSubmit={(event) => { event.preventDefault(); assetMutation.mutate(); }}>
                <div><Label>Request type</Label><Select value={assetDraft.requestType} onChange={(event) => setAssetDraft((current) => ({ ...current, requestType: event.target.value }))}><option value="maintenance">Maintenance</option><option value="transfer">Transfer</option><option value="replenishment">Stock replenishment</option></Select></div>
                <div><Label>Department asset / stock item</Label><Select value={assetDraft.inventoryItemId} onChange={(event) => {
                  const item = workspace.department_assets.find((asset) => asset.id === event.target.value);
                  setAssetDraft((current) => ({
                    ...current,
                    inventoryItemId: event.target.value,
                    itemReference: item ? `${item.item_code} · ${item.name}` : event.target.value ? current.itemReference : "",
                  }));
                }}><option value="">Other / identify in request</option>{workspace.department_assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.item_code} · {asset.name}</option>)}</Select></div>
                <div><Label>Item reference</Label><Input required maxLength={180} value={assetDraft.itemReference} onChange={(event) => setAssetDraft((current) => ({ ...current, itemReference: event.target.value }))} /></div>
                <div><Label>Quantity</Label><Input type="number" min="0.01" step="0.01" required value={assetDraft.quantity} onChange={(event) => setAssetDraft((current) => ({ ...current, quantity: event.target.value }))} /></div>
                <div><Label>Priority</Label><Select value={assetDraft.priority} onChange={(event) => setAssetDraft((current) => ({ ...current, priority: event.target.value }))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></div>
                <div className="sm:col-span-2 xl:col-span-4"><Label>Request details</Label><textarea required minLength={5} maxLength={2000} rows={2} className={inputClass} value={assetDraft.details} onChange={(event) => setAssetDraft((current) => ({ ...current, details: event.target.value }))} /></div>
                <div className="flex items-end"><Button type="submit" disabled={assetMutation.isPending || assetDraft.itemReference.trim().length < 1 || assetDraft.details.trim().length < 5 || Number(assetDraft.quantity) <= 0}>Submit request</Button></div>
              </form>
            )}
            {canViewAssets && (
              <div><h3 className="mb-2 font-medium">Assets and stock assigned through departmental facilities</h3>{workspace.department_assets.length ? <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead><tr className="border-b border-slate-200 dark:border-slate-800"><th className="px-3 py-2">Code</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Category</th><th className="px-3 py-2">On hand</th><th className="px-3 py-2">Type</th></tr></thead><tbody>{workspace.department_assets.map((asset) => <tr key={asset.id} className="border-b border-slate-100 dark:border-slate-900"><td className="px-3 py-2">{asset.item_code}</td><td className="px-3 py-2">{asset.name}</td><td className="px-3 py-2">{asset.category}</td><td className="px-3 py-2">{asset.quantity_on_hand}</td><td className="px-3 py-2">{asset.is_fixed_asset ? "Fixed asset" : "Consumable"}</td></tr>)}</tbody></table></div> : <p className="text-sm text-slate-500">No inventory items are linked to a facility in this department.</p>}</div>
            )}
            <div>
              <h3 className="mb-2 font-medium">Department asset requests</h3>
              {workspace.asset_requests.length ? (
                <ul className="space-y-2">
                  {workspace.asset_requests.map((request) => (
                    <li key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-200 p-3 text-sm dark:border-slate-800">
                      <div>
                        <strong>{request.item_reference}</strong> · {request.request_type.replace("_", " ")} · qty {request.quantity} · <span className="capitalize">{request.status.replace("_", " ")}</span>
                        <p className="text-slate-500">{request.details}{request.decision_notes ? ` · ${request.decision_notes}` : ""}</p>
                      </div>
                      {canManageAssetRequests && !["completed", "cancelled", "rejected"].includes(request.status) && (
                        <Select
                          aria-label={`Status for asset request ${request.item_reference}`}
                          value={request.status}
                          onChange={(event) => assetDecisionMutation.mutate({ requestId: request.id, status: event.target.value })}
                        >
                          {assetRequestStatuses
                            .filter((status) => status === request.status || canTransitionAssetRequest(request.status, status))
                            .map((status) => (
                              <option
                                key={status}
                                value={status}
                                disabled={status === "rejected" && assetDecisionNotes.trim().length < 3}
                              >
                                {status.replace("_", " ")}
                              </option>
                            ))}
                        </Select>
                      )}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-slate-500">No department asset requests have been submitted.</p>}
            </div>
            {canManageAssetRequests &&             <div className="max-w-xl"><Label>Inventory decision / progress notes (required when rejecting)</Label><Input maxLength={2000} value={assetDecisionNotes} onChange={(event) => setAssetDecisionNotes(event.target.value)} /></div>}
          </CardContent>
        </Card>
      )}
    </section>
  );
}
