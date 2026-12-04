import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface ProcurementCategory {
  id: string;
  code: string;
  name: string;
  description: string | null;
}

export interface ProcurementDepartment {
  id: string;
  code: string;
  name: string;
}

export interface ProcurementStaffMember {
  user_id: string;
  staff_number: string;
  full_name: string;
  job_title: string;
}

export interface ProcurementFinancialYear {
  id: string;
  year_name: string;
  starts_on: string;
  ends_on: string;
  status: "open" | "closed";
}

export interface ProcurementPlanLine {
  id: string;
  department_id: string;
  department_name: string;
  category_id: string;
  category_name: string;
  description: string;
  quantity: number;
  estimated_unit_cost_kes: number;
  procurement_method: string;
  planned_start_date: string;
  planned_delivery_date: string;
  progress_status: string;
}

export interface ProcurementPlan {
  id: string;
  plan_number: string;
  plan_name: string;
  financial_year_id: string | null;
  starts_on: string;
  ends_on: string;
  status: string;
  lines: ProcurementPlanLine[];
}

export interface ProcurementRequisitionLine {
  id: string;
  description: string;
  specification: string | null;
  quantity: number;
  estimated_unit_cost_kes: number;
  justification: string;
}

export interface ProcurementRequisition {
  id: string;
  requisition_number: string;
  department_id: string;
  department_name: string;
  budget_line_id: string | null;
  required_delivery_date: string | null;
  justification: string;
  estimated_total_kes: number;
  status: string;
  created_at: string;
  lines: ProcurementRequisitionLine[];
}

export interface ProcurementSupplier {
  id: string;
  name: string;
  kra_pin: string | null;
  registration_number: string | null;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  category: string | null;
  tax_compliance_expires_on: string | null;
  supplier_status: string;
  contacts: Array<{
    id: string;
    contact_name: string;
    title: string | null;
    email: string | null;
    phone: string | null;
    is_primary: boolean;
  }>;
  performance: Array<{ on_time: boolean; delivery_score: number; recorded_at: string }>;
}

export interface ProcurementQuotation {
  id: string;
  supplier_id: string;
  supplier_name: string;
  quotation_reference: string;
  submitted_at: string;
  subtotal_kes: number;
  tax_kes: number;
  total_kes: number;
  delivery_days: number;
  payment_terms: string;
  status: string;
  lines: Array<{
    id: string;
    requisition_line_id: string;
    description: string;
    quantity: number;
    unit_price_kes: number;
    tax_rate: number;
    line_total_kes: number;
  }>;
}

export interface ProcurementRfq {
  id: string;
  rfq_number: string;
  requisition_id: string;
  title: string;
  procurement_method: string;
  instructions: string;
  delivery_terms: string;
  closing_at: string;
  status: string;
  suppliers: Array<{ supplier_id: string; supplier_name: string }>;
  quotations: ProcurementQuotation[];
}

export interface ProcurementCommittee {
  id: string;
  rfq_id: string;
  committee_name: string;
  meeting_date: string;
  minutes: string;
  members: Array<{
    user_id: string;
    role_name: string;
    has_declared: boolean;
    has_conflict: boolean | null;
  }>;
  evaluations: Array<{
    id: string;
    quotation_id: string;
    evaluator_id: string;
    technical_score: number;
    financial_score: number;
    total_score: number;
    recommendation: string;
  }>;
}

export interface ProcurementAward {
  id: string;
  rfq_id: string;
  quotation_id: string;
  committee_id: string;
  recommendation: string;
  status: string;
  recommended_by: string;
  decision_notes: string | null;
  supplier_name: string;
  total_kes: number;
}

export interface ProcurementOrderLine {
  id: string;
  description: string;
  quantity: number;
  quantity_received: number;
  unit_price_kes: number;
  tax_rate: number;
}

export interface ProcurementReceipt {
  id: string;
  receipt_number: string;
  delivery_note_number: string | null;
  received_on: string;
  inspection_committee: string;
  inspection_report: string;
  status: string;
  discrepancy_notes: string | null;
  lines: Array<{
    order_line_id: string;
    quantity_delivered: number;
    quantity_accepted: number;
    quantity_rejected: number;
    condition_notes: string;
  }>;
}

export interface ProcurementOrder {
  id: string;
  order_number: string;
  order_type: "PO" | "LPO";
  supplier_id: string;
  supplier_name: string;
  award_recommendation_id: string;
  order_date: string;
  delivery_date: string;
  delivery_terms: string;
  payment_terms: string;
  delivery_address: string;
  institution_signatory: string | null;
  supplier_signatory: string | null;
  dispatch_reference: string | null;
  subtotal_kes: number;
  tax_kes: number;
  total_kes: number;
  status: string;
  approved_by: string | null;
  lines: ProcurementOrderLine[];
  receipts: ProcurementReceipt[];
}

export interface ProcurementAttachment {
  id: string;
  entity_type: string;
  entity_id: string;
  storage_path: string;
  file_name: string;
  content_type: string;
  size_bytes: number;
  uploaded_at: string;
}

export interface ProcurementWorkspace {
  settings: {
    prefixes?: Record<string, string>;
    methods_and_thresholds?: Array<{ method: string; minimum_kes: number; maximum_kes: number | null }>;
  };
  categories: ProcurementCategory[];
  departments: ProcurementDepartment[];
  staff: ProcurementStaffMember[];
  financial_years: ProcurementFinancialYear[];
  budget_lines: Array<{ id: string; account_code: string; account_name: string; financial_year_name: string; allocated_kes: number }>;
  plans: ProcurementPlan[];
  requisitions: ProcurementRequisition[];
  suppliers: ProcurementSupplier[];
  rfqs: ProcurementRfq[];
  committees: ProcurementCommittee[];
  awards: ProcurementAward[];
  orders: ProcurementOrder[];
  attachments: ProcurementAttachment[];
  generated_documents: Array<{ id: string; document_type: string; reference_number: string; generated_at: string }>;
}

async function procurementRpc<T>(
  tenantId: string,
  functionName: string,
  parameters: Record<string, unknown>
): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, parameters);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function fetchProcurementWorkspace(tenantId: string): Promise<ProcurementWorkspace> {
  const workspace = await procurementRpc<Partial<ProcurementWorkspace>>(tenantId, "get_procurement_workspace", {
    p_tenant_id: tenantId,
  });
  if (
    !workspace ||
    !Array.isArray(workspace.categories) ||
    !Array.isArray(workspace.departments) ||
    !Array.isArray(workspace.staff) ||
    !Array.isArray(workspace.plans) ||
    !Array.isArray(workspace.requisitions) ||
    !Array.isArray(workspace.suppliers) ||
    !Array.isArray(workspace.rfqs) ||
    !Array.isArray(workspace.orders)
  ) {
    throw new Error("The procurement workspace response is incomplete. Apply the procurement lifecycle migration.");
  }
  return {
    settings: workspace.settings ?? {},
    categories: workspace.categories,
    departments: workspace.departments,
    staff: workspace.staff ?? [],
    financial_years: workspace.financial_years ?? [],
    budget_lines: workspace.budget_lines ?? [],
    plans: workspace.plans,
    requisitions: workspace.requisitions,
    suppliers: workspace.suppliers,
    rfqs: workspace.rfqs,
    committees: workspace.committees ?? [],
    awards: workspace.awards ?? [],
    orders: workspace.orders,
    attachments: workspace.attachments ?? [],
    generated_documents: workspace.generated_documents ?? [],
  };
}

export async function saveProcurementSettings(params: {
  tenantId: string;
  prefixes: Record<string, string>;
  methodsAndThresholds: Array<{ method: string; minimum_kes: number; maximum_kes: number | null }>;
}): Promise<void> {
  await procurementRpc<void>(params.tenantId, "save_procurement_settings", {
    p_tenant_id: params.tenantId,
    p_prefixes: params.prefixes,
    p_methods_and_thresholds: params.methodsAndThresholds,
  });
}

export async function createProcurementCategory(params: {
  tenantId: string;
  code: string;
  name: string;
  description: string;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "create_procurement_category", {
    p_tenant_id: params.tenantId,
    p_code: params.code,
    p_name: params.name,
    p_description: params.description || null,
  });
}

export async function createProcurementPlan(params: {
  tenantId: string;
  name: string;
  financialYearId: string | null;
  academicYearId: string | null;
  startsOn: string;
  endsOn: string;
  lines: Array<Record<string, unknown>>;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "create_procurement_plan", {
    p_tenant_id: params.tenantId,
    p_plan_name: params.name,
    p_financial_year_id: params.financialYearId,
    p_academic_year_id: params.academicYearId,
    p_starts_on: params.startsOn,
    p_ends_on: params.endsOn,
    p_lines: params.lines,
  });
}

export async function submitProcurementPlan(tenantId: string, planId: string): Promise<void> {
  await procurementRpc<void>(tenantId, "submit_procurement_plan", { p_tenant_id: tenantId, p_plan_id: planId });
}

export async function decideProcurementPlan(params: {
  tenantId: string;
  planId: string;
  approve: boolean;
  notes: string;
}): Promise<void> {
  await procurementRpc<void>(params.tenantId, "decide_procurement_plan", {
    p_tenant_id: params.tenantId,
    p_plan_id: params.planId,
    p_approve: params.approve,
    p_decision_notes: params.notes || null,
  });
}

export async function updateProcurementPlanProgress(params: {
  tenantId: string;
  lineId: string;
  status: string;
}): Promise<void> {
  await procurementRpc<void>(params.tenantId, "update_procurement_plan_progress", {
    p_tenant_id: params.tenantId,
    p_plan_line_id: params.lineId,
    p_progress_status: params.status,
  });
}

export async function createPurchaseRequisition(params: {
  tenantId: string;
  departmentId: string;
  budgetLineId: string | null;
  planLineId: string | null;
  deliveryDate: string;
  justification: string;
  lines: Array<Record<string, unknown>>;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "create_purchase_requisition", {
    p_tenant_id: params.tenantId,
    p_department_id: params.departmentId,
    p_budget_line_id: params.budgetLineId,
    p_plan_line_id: params.planLineId,
    p_required_delivery_date: params.deliveryDate,
    p_justification: params.justification,
    p_lines: params.lines,
  });
}

export async function registerProcurementSupplier(params: {
  tenantId: string;
  name: string;
  kraPin: string;
  registrationNumber: string;
  contactPerson: string;
  email: string;
  phone: string;
  category: string;
  taxComplianceExpiresOn: string | null;
  contacts: Array<Record<string, unknown>>;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "register_procurement_supplier", {
    p_tenant_id: params.tenantId,
    p_name: params.name,
    p_kra_pin: params.kraPin || null,
    p_registration_number: params.registrationNumber || null,
    p_contact_person: params.contactPerson || null,
    p_email: params.email || null,
    p_phone: params.phone || null,
    p_category: params.category || null,
    p_tax_compliance_expires_on: params.taxComplianceExpiresOn,
    p_contacts: params.contacts,
  });
}

export async function setProcurementSupplierStatus(params: {
  tenantId: string;
  supplierId: string;
  status: "active" | "suspended" | "blacklisted";
}): Promise<void> {
  await procurementRpc<void>(params.tenantId, "set_procurement_supplier_status", {
    p_tenant_id: params.tenantId,
    p_supplier_id: params.supplierId,
    p_status: params.status,
  });
}

export async function createProcurementRfq(params: {
  tenantId: string;
  requisitionId: string;
  title: string;
  method: string;
  instructions: string;
  deliveryTerms: string;
  closingAt: string;
  supplierIds: string[];
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "create_procurement_rfq", {
    p_tenant_id: params.tenantId,
    p_requisition_id: params.requisitionId,
    p_title: params.title,
    p_procurement_method: params.method,
    p_instructions: params.instructions,
    p_delivery_terms: params.deliveryTerms,
    p_closing_at: params.closingAt,
    p_supplier_ids: params.supplierIds,
  });
}

export async function closeProcurementRfq(tenantId: string, rfqId: string): Promise<void> {
  await procurementRpc<void>(tenantId, "close_procurement_rfq", { p_tenant_id: tenantId, p_rfq_id: rfqId });
}

export async function recordProcurementQuotation(params: {
  tenantId: string;
  rfqId: string;
  supplierId: string;
  reference: string;
  validityDays: number;
  subtotalKes: number;
  taxKes: number;
  deliveryDays: number;
  paymentTerms: string;
  lines: Array<Record<string, unknown>>;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "record_procurement_quotation", {
    p_tenant_id: params.tenantId,
    p_rfq_id: params.rfqId,
    p_supplier_id: params.supplierId,
    p_quotation_reference: params.reference,
    p_validity_days: params.validityDays,
    p_subtotal_kes: params.subtotalKes,
    p_tax_kes: params.taxKes,
    p_delivery_days: params.deliveryDays,
    p_payment_terms: params.paymentTerms,
    p_attachments: [],
    p_lines: params.lines,
  });
}

export async function createProcurementCommittee(params: {
  tenantId: string;
  rfqId: string;
  name: string;
  meetingDate: string;
  minutes: string;
  members: Array<Record<string, unknown>>;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "create_procurement_evaluation_committee", {
    p_tenant_id: params.tenantId,
    p_rfq_id: params.rfqId,
    p_committee_name: params.name,
    p_meeting_date: params.meetingDate,
    p_minutes: params.minutes,
    p_members: params.members,
  });
}

export async function declareProcurementConflict(params: {
  tenantId: string;
  committeeId: string;
  hasConflict: boolean;
  declaration: string;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "declare_procurement_conflict", {
    p_tenant_id: params.tenantId,
    p_committee_id: params.committeeId,
    p_has_conflict: params.hasConflict,
    p_declaration: params.declaration,
  });
}

export async function evaluateProcurementQuotation(params: {
  tenantId: string;
  quotationId: string;
  committeeId: string;
  technicalScore: number;
  financialScore: number;
  recommendation: string;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "evaluate_procurement_quotation", {
    p_tenant_id: params.tenantId,
    p_quotation_id: params.quotationId,
    p_committee_id: params.committeeId,
    p_technical_score: params.technicalScore,
    p_financial_score: params.financialScore,
    p_recommendation: params.recommendation,
  });
}

export async function recommendProcurementAward(params: {
  tenantId: string;
  rfqId: string;
  quotationId: string;
  committeeId: string;
  recommendation: string;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "recommend_procurement_award", {
    p_tenant_id: params.tenantId,
    p_rfq_id: params.rfqId,
    p_quotation_id: params.quotationId,
    p_committee_id: params.committeeId,
    p_recommendation: params.recommendation,
  });
}

export async function decideProcurementAward(params: {
  tenantId: string;
  awardId: string;
  approve: boolean;
  notes: string;
}): Promise<void> {
  await procurementRpc<void>(params.tenantId, "decide_procurement_award", {
    p_tenant_id: params.tenantId,
    p_award_id: params.awardId,
    p_approve: params.approve,
    p_decision_notes: params.notes || null,
  });
}

export async function createProcurementOrder(params: {
  tenantId: string;
  awardId: string;
  type: "PO" | "LPO";
  orderDate: string;
  deliveryDate: string;
  deliveryTerms: string;
  paymentTerms: string;
  deliveryAddress: string;
  institutionSignatory: string;
  supplierSignatory: string;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "create_procurement_order", {
    p_tenant_id: params.tenantId,
    p_award_id: params.awardId,
    p_order_type: params.type,
    p_order_date: params.orderDate,
    p_delivery_date: params.deliveryDate,
    p_delivery_terms: params.deliveryTerms,
    p_payment_terms: params.paymentTerms,
    p_delivery_address: params.deliveryAddress,
    p_institution_signatory: params.institutionSignatory || null,
    p_supplier_signatory: params.supplierSignatory || null,
  });
}

export async function decideProcurementOrder(params: {
  tenantId: string;
  orderId: string;
  approve: boolean;
  notes: string;
}): Promise<void> {
  await procurementRpc<void>(params.tenantId, "decide_procurement_order", {
    p_tenant_id: params.tenantId,
    p_order_id: params.orderId,
    p_approve: params.approve,
    p_decision_notes: params.notes || null,
  });
}

export async function dispatchProcurementOrder(params: {
  tenantId: string;
  orderId: string;
  reference: string;
}): Promise<void> {
  await procurementRpc<void>(params.tenantId, "dispatch_procurement_order", {
    p_tenant_id: params.tenantId,
    p_order_id: params.orderId,
    p_dispatch_reference: params.reference,
  });
}

export async function recordProcurementReceipt(params: {
  tenantId: string;
  orderId: string;
  deliveryNoteNumber: string;
  receivedOn: string;
  inspectionCommittee: string;
  inspectionReport: string;
  status: "accepted" | "partially_accepted" | "rejected";
  discrepancyNotes: string;
  lines: Array<Record<string, unknown>>;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "record_procurement_goods_receipt", {
    p_tenant_id: params.tenantId,
    p_order_id: params.orderId,
    p_delivery_note_number: params.deliveryNoteNumber || null,
    p_received_on: params.receivedOn,
    p_inspection_committee: params.inspectionCommittee,
    p_inspection_report: params.inspectionReport,
    p_status: params.status,
    p_discrepancy_notes: params.discrepancyNotes || null,
    p_lines: params.lines,
    p_attachments: [],
  });
}

export async function completeProcurementOrder(tenantId: string, orderId: string): Promise<void> {
  await procurementRpc<void>(tenantId, "complete_procurement_order", { p_tenant_id: tenantId, p_order_id: orderId });
}

export async function recordProcurementDocument(params: {
  tenantId: string;
  documentType: string;
  referenceNumber: string;
  entityType: string;
  entityId: string;
  snapshot: Record<string, unknown>;
}): Promise<string> {
  return procurementRpc<string>(params.tenantId, "record_procurement_generated_document", {
    p_tenant_id: params.tenantId,
    p_document_type: params.documentType,
    p_reference_number: params.referenceNumber,
    p_entity_type: params.entityType,
    p_entity_id: params.entityId,
    p_snapshot: params.snapshot,
  });
}

const PROCUREMENT_FILE_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export async function uploadProcurementAttachment(params: {
  tenantId: string;
  entityType: string;
  entityId: string;
  file: File;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  if (!PROCUREMENT_FILE_TYPES.has(params.file.type) || params.file.size > 10 * 1024 * 1024 || params.file.size === 0) {
    throw new Error("Choose a non-empty PDF, image, text, Word, or Excel file under 10 MB.");
  }
  const safeFileName = params.file.name.replace(/[^\w.-]+/g, "_").slice(-180);
  const storagePath = `${params.tenantId}/${params.entityType}/${params.entityId}/${crypto.randomUUID()}_${safeFileName}`;
  const client = getSupabaseClient();
  const { error: uploadError } = await client.storage.from("procurement-documents").upload(storagePath, params.file, {
    contentType: params.file.type,
    upsert: false,
  });
  if (uploadError) throw new Error(uploadError.message);

  const { error: registerError } = await client.rpc("register_procurement_attachment", {
    p_tenant_id: params.tenantId,
    p_entity_type: params.entityType,
    p_entity_id: params.entityId,
    p_storage_path: storagePath,
    p_file_name: params.file.name,
    p_content_type: params.file.type,
    p_size_bytes: params.file.size,
  });
  if (registerError) {
    const { error: cleanupError } = await client.storage.from("procurement-documents").remove([storagePath]);
    if (cleanupError) {
      throw new Error(`${registerError.message} The uploaded file could not be removed: ${cleanupError.message}`);
    }
    throw new Error(registerError.message);
  }
}

export async function getProcurementAttachmentUrl(tenantId: string, storagePath: string): Promise<string> {
  assertTenantContext(tenantId);
  if (!storagePath.startsWith(`${tenantId}/`)) throw new Error("The attachment does not belong to the active institution.");
  const { data, error } = await getSupabaseClient()
    .storage.from("procurement-documents")
    .createSignedUrl(storagePath, 60);
  if (error) throw new Error(error.message);
  return data.signedUrl;
}
