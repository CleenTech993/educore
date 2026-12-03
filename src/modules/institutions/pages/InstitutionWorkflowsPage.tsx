import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle, GitBranch, Plus, Send, Shield } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, PermissionDeniedState, SuccessBanner } from "../../../shared/components/PageStates";
import { listInstitutionOffices } from "../services/organizationStructureService";
import {
  cancelInstitutionWorkflowRequest,
  createInstitutionWorkflowRequest,
  decideInstitutionWorkflowRequest,
  listInstitutionWorkflowInbox,
  listInstitutionWorkflows,
  listMyInstitutionWorkflowRequests,
  listWorkflowPermissionCatalog,
  saveInstitutionWorkflow,
  type InstitutionWorkflowDefinition,
  type MyWorkflowRequest,
  type WorkflowInboxItem,
  type WorkflowPermissionOption,
  type WorkflowStepDefinition,
} from "../services/institutionWorkflowService";

interface WorkflowStepDraft {
  step_name: string;
  permission_code: string;
  office_id: string;
}

export function InstitutionWorkflowsPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeMembership?.tenantId ?? "";
  const canManageWorkflows = can("institution.workflows.manage");
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [workflowId, setWorkflowId] = useState("");
  const [workflowCode, setWorkflowCode] = useState("");
  const [workflowName, setWorkflowName] = useState("");
  const [workflowDescription, setWorkflowDescription] = useState("");
  const [requestPermissionCode, setRequestPermissionCode] = useState("");
  const [workflowSteps, setWorkflowSteps] = useState<WorkflowStepDraft[]>([
    { step_name: "First approval", permission_code: "", office_id: "" },
  ]);
  const [workflowActive, setWorkflowActive] = useState(true);
  const [requestWorkflowId, setRequestWorkflowId] = useState("");
  const [requestTitle, setRequestTitle] = useState("");
  const [requestDescription, setRequestDescription] = useState("");
  const [decisionComments, setDecisionComments] = useState<Record<string, string>>({});
  const [cancellationReason, setCancellationReason] = useState("");

  const workflowsQuery = useQuery({
    queryKey: ["institution-workflows", tenantId],
    queryFn: () => listInstitutionWorkflows(tenantId),
    enabled: Boolean(tenantId),
  });
  const inboxQuery = useQuery({
    queryKey: ["institution-workflow-inbox", tenantId],
    queryFn: () => listInstitutionWorkflowInbox(tenantId),
    enabled: Boolean(tenantId),
  });
  const requestsQuery = useQuery({
    queryKey: ["my-institution-workflow-requests", tenantId],
    queryFn: () => listMyInstitutionWorkflowRequests(tenantId),
    enabled: Boolean(tenantId),
  });
  const permissionCatalogQuery = useQuery({
    queryKey: ["workflow-permission-catalog", tenantId],
    queryFn: () => listWorkflowPermissionCatalog(tenantId),
    enabled: Boolean(tenantId && canManageWorkflows),
  });
  const officesQuery = useQuery({
    queryKey: ["institution-offices", tenantId],
    queryFn: () => listInstitutionOffices(tenantId),
    enabled: Boolean(tenantId && canManageWorkflows),
  });

  const activeWorkflows = (workflowsQuery.data ?? []).filter((workflow) => workflow.is_active);

  useEffect(() => {
    if (!activeWorkflows.some((workflow) => workflow.workflow_id === requestWorkflowId)) {
      setRequestWorkflowId(activeWorkflows[0]?.workflow_id ?? "");
    }
  }, [activeWorkflows, requestWorkflowId]);

  const invalidateWorkflowData = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["institution-workflows", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] }),
      queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] }),
    ]);
  };

  const saveWorkflowMutation = useMutation({
    mutationFn: () =>
      saveInstitutionWorkflow({
        tenantId,
        workflowId: workflowId || null,
        code: workflowCode,
        name: workflowName,
        description: workflowDescription,
        requestPermissionCode,
        steps: workflowSteps.map((step, index): WorkflowStepDefinition => ({
          step_order: index + 1,
          step_name: step.step_name,
          permission_code: step.permission_code,
          office_id: step.office_id || null,
        })),
        isActive: workflowActive,
      }),
    onSuccess: async () => {
      setFeedback(workflowId ? "Workflow definition updated." : "Workflow definition created.");
      setWorkflowId("");
      setWorkflowCode("");
      setWorkflowName("");
      setWorkflowDescription("");
      setRequestPermissionCode("");
      setWorkflowSteps([{ step_name: "First approval", permission_code: "", office_id: "" }]);
      setWorkflowActive(true);
      await invalidateWorkflowData();
    },
  });

  const requestMutation = useMutation({
    mutationFn: () =>
      createInstitutionWorkflowRequest({
        tenantId,
        workflowId: requestWorkflowId,
        title: requestTitle,
        description: requestDescription,
      }),
    onSuccess: async () => {
      setFeedback("Approval request submitted.");
      setRequestTitle("");
      setRequestDescription("");
      await invalidateWorkflowData();
    },
  });

  const decisionMutation = useMutation({
    mutationFn: ({
      requestId,
      decision,
    }: {
      requestId: string;
      decision: "approved" | "rejected";
      entityType: string;
    }) =>
      decideInstitutionWorkflowRequest({
        tenantId,
        requestId,
        decision,
        comment: decisionComments[requestId] ?? "",
      }),
    onSuccess: async (_result, variables) => {
      setFeedback(`Request ${variables.decision}.`);
      setDecisionComments((current) => ({ ...current, [variables.requestId]: "" }));
      await invalidateWorkflowData();
      if (variables.entityType === "purchase_requisition") {
        await queryClient.invalidateQueries({ queryKey: ["requisitions", tenantId] });
      } else if (variables.entityType === "staff_leave") {
        await queryClient.invalidateQueries({ queryKey: ["leaves", tenantId] });
      } else if (variables.entityType === "admission_application") {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["admissions", tenantId] }),
          queryClient.invalidateQueries({ queryKey: ["students", tenantId] }),
        ]);
      } else if (variables.entityType === "attachment_placement") {
        await queryClient.invalidateQueries({ queryKey: ["attachment-placements", tenantId] });
      } else if (variables.entityType === "exam_result") {
        await queryClient.invalidateQueries({ queryKey: ["exam-results", tenantId] });
      } else if (variables.entityType === "cbet_assessment") {
        await queryClient.invalidateQueries({ queryKey: ["cbet-assessments", tenantId] });
      } else if (variables.entityType === "graduation_clearance") {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["clearances", tenantId] }),
          queryClient.invalidateQueries({ queryKey: ["alumni", tenantId] }),
          queryClient.invalidateQueries({ queryKey: ["students", tenantId] }),
        ]);
      } else if (variables.entityType === "payroll_run") {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["payroll-runs", tenantId] }),
          queryClient.invalidateQueries({ queryKey: ["payroll-payslips", tenantId] }),
        ]);
      } else if (variables.entityType === "inventory_stock_movement") {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["inventory", tenantId] }),
          queryClient.invalidateQueries({ queryKey: ["inventory-stock-movements", tenantId] }),
        ]);
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (requestId: string) =>
      cancelInstitutionWorkflowRequest({
        tenantId,
        requestId,
        reason: cancellationReason,
      }),
    onSuccess: async () => {
      setFeedback("Approval request cancelled.");
      setCancellationReason("");
      await Promise.all([
        invalidateWorkflowData(),
        queryClient.invalidateQueries({ queryKey: ["inventory-stock-movements", tenantId] }),
      ]);
    },
  });

  const editWorkflow = (workflow: InstitutionWorkflowDefinition) => {
    setWorkflowId(workflow.workflow_id);
    setWorkflowCode(workflow.code);
    setWorkflowName(workflow.name);
    setWorkflowDescription(workflow.description ?? "");
    setRequestPermissionCode(workflow.request_permission_code);
    setWorkflowSteps(workflow.steps.map((step) => ({
      step_name: step.step_name,
      permission_code: step.permission_code,
      office_id: step.office_id ?? "",
    })));
    setWorkflowActive(workflow.is_active);
    setFeedback(null);
  };

  const workflowColumns: ColumnDef<InstitutionWorkflowDefinition>[] = [
    { key: "code", header: "Code", render: (workflow) => <span className="font-mono">{workflow.code}</span> },
    { key: "name", header: "Workflow", render: (workflow) => workflow.name },
    { key: "steps", header: "Approval steps", render: (workflow) => workflow.steps.length },
    { key: "version", header: "Version", render: (workflow) => workflow.version },
    {
      key: "active",
      header: "Status",
      render: (workflow) => <Badge tone={workflow.is_active ? "success" : "neutral"}>{workflow.is_active ? "Active" : "Inactive"}</Badge>,
    },
    {
      key: "edit",
      header: "Action",
      render: (workflow) => (
        <Button type="button" size="sm" variant="outline" onClick={() => editWorkflow(workflow)}>
          Edit
        </Button>
      ),
    },
  ];

  const inboxColumns: ColumnDef<WorkflowInboxItem>[] = [
    { key: "title", header: "Request", render: (item) => <span className="font-medium">{item.title}</span> },
    { key: "workflow", header: "Workflow / requester", render: (item) => `${item.workflow_name} / ${item.submitter_name}` },
    {
      key: "description",
      header: "Request details",
      render: (item) => <span className="whitespace-pre-wrap break-words">{item.description}</span>,
    },
    { key: "step", header: "Current step", render: (item) => `${item.current_step_order}. ${item.current_step_name}` },
    {
      key: "decision",
      header: "Decision",
      render: (item) => (
        <div className="min-w-60 space-y-2">
          <Input
            aria-label={`Decision comment for ${item.title}`}
            value={decisionComments[item.request_id] ?? ""}
            onChange={(event) => setDecisionComments((current) => ({ ...current, [item.request_id]: event.target.value }))}
            placeholder="Decision note (required)"
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={(decisionComments[item.request_id] ?? "").trim().length < 3 || decisionMutation.isPending}
              onClick={() => decisionMutation.mutate({
                requestId: item.request_id,
                decision: "approved",
                entityType: item.entity_type,
              })}
            >
              Approve
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={(decisionComments[item.request_id] ?? "").trim().length < 3 || decisionMutation.isPending}
              onClick={() => decisionMutation.mutate({
                requestId: item.request_id,
                decision: "rejected",
                entityType: item.entity_type,
              })}
            >
              Reject
            </Button>
          </div>
        </div>
      ),
    },
  ];

  const myRequestColumns: ColumnDef<MyWorkflowRequest>[] = [
    { key: "title", header: "Request", render: (request) => request.title },
    { key: "workflow", header: "Workflow", render: (request) => request.workflow_name },
    {
      key: "status",
      header: "Status",
      render: (request) => (
        <Badge tone={request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}>
          {request.status}{request.current_step_name ? ` · ${request.current_step_name}` : ""}
        </Badge>
      ),
    },
    {
      key: "history",
      header: "Decision history",
      render: (request) => request.actions.map((action) =>
        `Step ${action.step_order}: ${action.decision} by ${action.actor_name} — ${action.comment}`
      ).join(" | ") || "No decisions yet",
    },
    {
      key: "cancel",
      header: "Action",
      render: (request) =>
        request.status === "pending" ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={cancellationReason.trim().length < 3 || cancelMutation.isPending}
            onClick={() => cancelMutation.mutate(request.request_id)}
          >
            Cancel request
          </Button>
        ) : null,
    },
  ];

  const errors = [
    workflowsQuery.error,
    inboxQuery.error,
    requestsQuery.error,
    permissionCatalogQuery.error,
    officesQuery.error,
    saveWorkflowMutation.error,
    requestMutation.error,
    decisionMutation.error,
    cancelMutation.error,
  ].filter((error): error is Error => error instanceof Error);

  if (!session?.activeMembership) {
    return <PermissionDeniedState moduleName="Approval Workflows" requiredPermission="active institution membership" />;
  }

  return (
    <ModuleGate moduleCode="institutions" moduleTitle="Approval Workflows">
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold"><GitBranch className="h-5 w-5" /> Approval Workflows</h1>
          <p className="mt-1 text-xs text-slate-500">
            Configure sequential approvals, submit requests, and act on steps assigned to your permissions and office.
          </p>
        </div>
        {feedback && <SuccessBanner message={feedback} />}
        {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}

        {canManageWorkflows && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Shield className="h-4 w-4" /> Workflow definitions</CardTitle>
              <CardDescription>
                Each sequential step requires a permission and can be restricted to an office. Updating a definition does not change requests already in progress.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              {(permissionCatalogQuery.isLoading || officesQuery.isLoading) ? (
                <LoadingState message="Loading workflow permissions and offices..." />
              ) : (
                <>
                  <form
                    className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setFeedback(null);
                      saveWorkflowMutation.mutate();
                    }}
                  >
                    <div className="space-y-1">
                      <Label htmlFor="workflow-code">Workflow code</Label>
                      <Input id="workflow-code" required minLength={2} maxLength={48} value={workflowCode} onChange={(event) => setWorkflowCode(event.target.value)} placeholder="purchase_approval" />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="workflow-name">Workflow name</Label>
                      <Input id="workflow-name" required minLength={3} maxLength={120} value={workflowName} onChange={(event) => setWorkflowName(event.target.value)} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="workflow-request-permission">Who may submit</Label>
                      <Select id="workflow-request-permission" required value={requestPermissionCode} onChange={(event) => setRequestPermissionCode(event.target.value)}>
                        <option value="">Select request permission</option>
                        {(permissionCatalogQuery.data ?? []).map((permission: WorkflowPermissionOption) => (
                          <option key={permission.code} value={permission.code}>{permission.code}</option>
                        ))}
                      </Select>
                    </div>
                    <div className="space-y-1 sm:col-span-2 lg:col-span-3">
                      <Label htmlFor="workflow-description">Description</Label>
                      <Input id="workflow-description" maxLength={500} value={workflowDescription} onChange={(event) => setWorkflowDescription(event.target.value)} />
                    </div>
                    <div className="flex items-center gap-2 sm:col-span-2 lg:col-span-3">
                      <input id="workflow-active" type="checkbox" checked={workflowActive} onChange={(event) => setWorkflowActive(event.target.checked)} />
                      <Label htmlFor="workflow-active">Workflow is active for new requests</Label>
                    </div>

                    <div className="space-y-3 sm:col-span-2 lg:col-span-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold">Sequential approval steps</h3>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={workflowSteps.length >= 10}
                          onClick={() => setWorkflowSteps((steps) => [
                            ...steps,
                            { step_name: `Approval step ${steps.length + 1}`, permission_code: "", office_id: "" },
                          ])}
                        >
                          <Plus className="h-3.5 w-3.5" /> Add step
                        </Button>
                      </div>
                      {workflowSteps.map((step, index) => (
                        <div key={index} className="grid gap-3 rounded-md border border-slate-200 p-3 sm:grid-cols-3 dark:border-slate-800">
                          <div className="space-y-1">
                            <Label htmlFor={`workflow-step-name-${index}`}>Step {index + 1} name</Label>
                            <Input
                              id={`workflow-step-name-${index}`}
                              required
                              minLength={2}
                              maxLength={120}
                              value={step.step_name}
                              onChange={(event) => setWorkflowSteps((steps) => steps.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, step_name: event.target.value } : item
                              ))}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`workflow-step-permission-${index}`}>Required permission</Label>
                            <Select
                              id={`workflow-step-permission-${index}`}
                              required
                              value={step.permission_code}
                              onChange={(event) => setWorkflowSteps((steps) => steps.map((item, itemIndex) =>
                                itemIndex === index ? { ...item, permission_code: event.target.value } : item
                              ))}
                            >
                              <option value="">Select approver permission</option>
                              {(permissionCatalogQuery.data ?? []).map((permission: WorkflowPermissionOption) => (
                                <option key={permission.code} value={permission.code}>{permission.code}</option>
                              ))}
                            </Select>
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`workflow-step-office-${index}`}>Office restriction (optional)</Label>
                            <div className="flex gap-2">
                              <Select
                                id={`workflow-step-office-${index}`}
                                value={step.office_id}
                                onChange={(event) => setWorkflowSteps((steps) => steps.map((item, itemIndex) =>
                                  itemIndex === index ? { ...item, office_id: event.target.value } : item
                                ))}
                              >
                                <option value="">Any office</option>
                                {(officesQuery.data ?? []).filter((office) => office.is_active).map((office) => (
                                  <option key={office.office_id} value={office.office_id}>{office.name}</option>
                                ))}
                              </Select>
                              {workflowSteps.length > 1 && (
                                <Button type="button" size="sm" variant="outline" onClick={() =>
                                  setWorkflowSteps((steps) => steps.filter((_item, itemIndex) => itemIndex !== index))
                                }>
                                  Remove
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 sm:col-span-2 lg:col-span-3">
                      <Button type="submit" disabled={saveWorkflowMutation.isPending || !requestPermissionCode || workflowSteps.some((step) => !step.permission_code.trim())}>
                        {saveWorkflowMutation.isPending ? "Saving..." : workflowId ? "Save Workflow Changes" : "Create Workflow"}
                      </Button>
                      {workflowId && (
                        <Button type="button" variant="outline" onClick={() => {
                          setWorkflowId("");
                          setWorkflowCode("");
                          setWorkflowName("");
                          setWorkflowDescription("");
                          setRequestPermissionCode("");
                          setWorkflowSteps([{ step_name: "First approval", permission_code: "", office_id: "" }]);
                          setWorkflowActive(true);
                        }}>
                          Cancel edit
                        </Button>
                      )}
                    </div>
                  </form>

                  <DataTable
                    data={workflowsQuery.data ?? []}
                    columns={workflowColumns}
                    searchPlaceholder="Search workflow definitions..."
                    emptyMessage="No workflows are configured yet."
                  />
                </>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Send className="h-4 w-4" /> Submit an approval request</CardTitle>
            <CardDescription>Requests move through their saved approval steps in order. Only users with the configured submit permission can submit.</CardDescription>
          </CardHeader>
          <CardContent>
            {workflowsQuery.isLoading ? (
              <LoadingState message="Loading available workflows..." />
            ) : activeWorkflows.length === 0 ? (
              <p className="text-sm text-slate-500">No active approval workflows are available to your account.</p>
            ) : (
              <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => {
                event.preventDefault();
                setFeedback(null);
                requestMutation.mutate();
              }}>
                <div className="space-y-1">
                  <Label htmlFor="request-workflow">Workflow</Label>
                  <Select id="request-workflow" required value={requestWorkflowId} onChange={(event) => setRequestWorkflowId(event.target.value)}>
                    {activeWorkflows.map((workflow) => <option key={workflow.workflow_id} value={workflow.workflow_id}>{workflow.name}</option>)}
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="request-title">Request title</Label>
                  <Input id="request-title" required minLength={3} maxLength={180} value={requestTitle} onChange={(event) => setRequestTitle(event.target.value)} />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="request-description">Request details</Label>
                  <textarea
                    id="request-description"
                    required
                    minLength={3}
                    maxLength={5000}
                    value={requestDescription}
                    onChange={(event) => setRequestDescription(event.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    rows={4}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={!requestWorkflowId || requestMutation.isPending}>
                    {requestMutation.isPending ? "Submitting..." : "Submit for Approval"}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>My requests</CardTitle>
            <CardDescription>Track request status and the comments recorded at each completed step.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1 sm:max-w-md">
              <Label htmlFor="workflow-cancel-reason">Cancellation reason</Label>
              <Input id="workflow-cancel-reason" minLength={3} maxLength={1000} value={cancellationReason} onChange={(event) => setCancellationReason(event.target.value)} />
            </div>
            {requestsQuery.isLoading ? (
              <LoadingState message="Loading your approval requests..." />
            ) : (
              <DataTable<MyWorkflowRequest>
                data={requestsQuery.data ?? []}
                columns={myRequestColumns}
                searchPlaceholder="Search your requests..."
                searchFilter={(request, query) => `${request.title} ${request.workflow_name} ${request.status}`.toLowerCase().includes(query)}
                emptyMessage="You have not submitted any approval requests."
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><CheckCircle className="h-4 w-4" /> Approval inbox</CardTitle>
            <CardDescription>Only requests at a step matching your active permissions and office assignment are shown. Requesters cannot approve their own submissions, and a person cannot approve multiple steps in the same request.</CardDescription>
          </CardHeader>
          <CardContent>
            {inboxQuery.isLoading ? (
              <LoadingState message="Loading approval tasks..." />
            ) : (
              <DataTable<WorkflowInboxItem>
                data={inboxQuery.data ?? []}
                columns={inboxColumns}
                searchPlaceholder="Search approval inbox..."
                searchFilter={(item, query) => `${item.title} ${item.workflow_name} ${item.submitter_name} ${item.current_step_name}`.toLowerCase().includes(query)}
                emptyMessage="No approval requests are currently assigned to you."
              />
            )}
          </CardContent>
        </Card>
      </div>
    </ModuleGate>
  );
}
