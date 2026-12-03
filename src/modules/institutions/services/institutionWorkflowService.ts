import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface WorkflowPermissionOption {
  code: string;
  module_code: string;
  description: string;
}

export interface WorkflowStepDefinition {
  step_order: number;
  step_name: string;
  permission_code: string;
  office_id: string | null;
}

export interface InstitutionWorkflowDefinition {
  workflow_id: string;
  code: string;
  name: string;
  description: string | null;
  request_permission_code: string;
  steps: WorkflowStepDefinition[];
  version: number;
  is_active: boolean;
}

export interface WorkflowInboxItem {
  request_id: string;
  workflow_name: string;
  title: string;
  description: string;
  submitted_by: string;
  submitter_name: string;
  submitted_at: string;
  current_step_order: number;
  current_step_name: string;
  entity_type: string;
  entity_id: string | null;
}

export interface WorkflowRequestAction {
  step_order: number;
  decision: "approved" | "rejected";
  comment: string;
  actor_name: string;
  acted_at: string;
}

export interface MyWorkflowRequest {
  request_id: string;
  workflow_name: string;
  title: string;
  description: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  current_step_name: string | null;
  submitted_at: string;
  completed_at: string | null;
  actions: WorkflowRequestAction[];
}

export async function listWorkflowPermissionCatalog(tenantId: string): Promise<WorkflowPermissionOption[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_workflow_permission_catalog", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as WorkflowPermissionOption[];
}

export async function listInstitutionWorkflows(tenantId: string): Promise<InstitutionWorkflowDefinition[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_institution_workflows", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as InstitutionWorkflowDefinition[];
}

export async function listInstitutionWorkflowInbox(tenantId: string): Promise<WorkflowInboxItem[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_institution_workflow_inbox", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as WorkflowInboxItem[];
}

export async function listMyInstitutionWorkflowRequests(tenantId: string): Promise<MyWorkflowRequest[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_my_institution_workflow_requests", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as MyWorkflowRequest[];
}

export async function saveInstitutionWorkflow(params: {
  tenantId: string;
  workflowId: string | null;
  code: string;
  name: string;
  description: string;
  requestPermissionCode: string;
  steps: WorkflowStepDefinition[];
  isActive: boolean;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("save_institution_workflow", {
    p_tenant_id: params.tenantId,
    p_workflow_id: params.workflowId,
    p_code: params.code.trim(),
    p_name: params.name.trim(),
    p_description: params.description.trim() || null,
    p_request_permission_code: params.requestPermissionCode,
    p_steps: params.steps,
    p_is_active: params.isActive,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The workflow save operation returned no workflow ID.");
  return data;
}

export async function createInstitutionWorkflowRequest(params: {
  tenantId: string;
  workflowId: string;
  title: string;
  description: string;
  entityType?: string;
  entityId?: string | null;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_institution_workflow_request", {
    p_tenant_id: params.tenantId,
    p_workflow_id: params.workflowId,
    p_title: params.title.trim(),
    p_description: params.description.trim(),
    p_entity_type: params.entityType ?? "general_request",
    p_entity_id: params.entityId ?? null,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The workflow request operation returned no request ID.");
  return data;
}

export async function decideInstitutionWorkflowRequest(params: {
  tenantId: string;
  requestId: string;
  decision: "approved" | "rejected";
  comment: string;
}): Promise<{ status: string }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("decide_institution_workflow_request", {
    p_tenant_id: params.tenantId,
    p_request_id: params.requestId,
    p_decision: params.decision,
    p_comment: params.comment.trim(),
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object" || typeof data.status !== "string") {
    throw new Error("The workflow decision operation returned no status.");
  }
  return { status: data.status };
}

export async function cancelInstitutionWorkflowRequest(params: {
  tenantId: string;
  requestId: string;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("cancel_institution_workflow_request", {
    p_tenant_id: params.tenantId,
    p_request_id: params.requestId,
    p_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
}
