import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../core/auth/AuthContext";
import { openPdfDocumentInNewTab } from "../../../core/integrations/documentPdfService";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import {
  closeProcurementRfq,
  completeProcurementOrder,
  createProcurementCategory,
  createProcurementCommittee,
  createProcurementOrder,
  createProcurementPlan,
  createProcurementRfq,
  createPurchaseRequisition,
  decideProcurementAward,
  decideProcurementOrder,
  decideProcurementPlan,
  declareProcurementConflict,
  dispatchProcurementOrder,
  evaluateProcurementQuotation,
  fetchProcurementWorkspace,
  getProcurementAttachmentUrl,
  recordProcurementDocument,
  recordProcurementQuotation,
  recordProcurementReceipt,
  recommendProcurementAward,
  registerProcurementSupplier,
  saveProcurementSettings,
  setProcurementSupplierStatus,
  submitProcurementPlan,
  updateProcurementPlanProgress,
  uploadProcurementAttachment,
  type ProcurementOrder,
} from "../services/procurementLifecycleService";
import { buildProcurementPdf } from "../services/procurementDocumentService";

type DraftLine = {
  description: string;
  specification: string;
  quantity: string;
  unitCost: string;
  justification: string;
};

const DEFAULT_PROCUREMENT_METHODS = [
  { method: "request_for_quotations", minimum_kes: 0, maximum_kes: 5000000 },
  { method: "open_tender", minimum_kes: 5000000, maximum_kes: null },
  { method: "direct_procurement", minimum_kes: 0, maximum_kes: 100000 },
];

const blankLine = (): DraftLine => ({
  description: "",
  specification: "",
  quantity: "1",
  unitCost: "",
  justification: "",
});

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return <label className="grid gap-1 text-sm">{label}{children}</label>;
}

function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`rounded border px-3 py-2 ${props.className ?? ""}`} />;
}

function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`min-h-20 rounded border px-3 py-2 ${props.className ?? ""}`} />;
}

function SelectInput(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`rounded border px-3 py-2 ${props.className ?? ""}`} />;
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <p className="text-sm text-slate-500">{description}</p>}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

export function ProcurementLifecycleWorkspace() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const workspaceQuery = useQuery({
    queryKey: ["procurement-workspace", tenantId],
    queryFn: () => fetchProcurementWorkspace(tenantId),
    enabled: Boolean(tenantId),
  });
  const workspace = workspaceQuery.data;
  const [feedback, setFeedback] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [prefixJson, setPrefixJson] = useState("");
  const [thresholdJson, setThresholdJson] = useState("");

  const actionMutation = useMutation({
    mutationFn: (command: { action: () => Promise<unknown>; success: string }) => command.action(),
    onSuccess: async (_result, command) => {
      setFeedback(command.success);
      setFormError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["procurement-workspace", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["requisitions", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] }),
      ]);
    },
  });

  useEffect(() => {
    if (!workspace) return;
    setPrefixJson(JSON.stringify(workspace.settings.prefixes ?? {
      plan: "PP", requisition: "PR", rfq: "RFQ", order: "PO", lpo: "LPO", receipt: "GRN",
    }, null, 2));
    setThresholdJson(JSON.stringify(workspace.settings.methods_and_thresholds ?? DEFAULT_PROCUREMENT_METHODS, null, 2));
  }, [workspace]);

  const [categoryCode, setCategoryCode] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [categoryDescription, setCategoryDescription] = useState("");
  const [planName, setPlanName] = useState("");
  const [planYearId, setPlanYearId] = useState("");
  const [planStartsOn, setPlanStartsOn] = useState("");
  const [planEndsOn, setPlanEndsOn] = useState("");
  const [planLines, setPlanLines] = useState<Array<DraftLine & {
    departmentId: string; categoryId: string; budgetLineId: string; method: string; startsOn: string; deliveryOn: string;
  }>>([{ ...blankLine(), departmentId: "", categoryId: "", budgetLineId: "", method: "request_for_quotations", startsOn: "", deliveryOn: "" }]);

  const [reqDepartmentId, setReqDepartmentId] = useState("");
  const [reqBudgetLineId, setReqBudgetLineId] = useState("");
  const [reqPlanLineId, setReqPlanLineId] = useState("");
  const [reqDeliveryDate, setReqDeliveryDate] = useState("");
  const [reqJustification, setReqJustification] = useState("");
  const [reqLines, setReqLines] = useState<DraftLine[]>([blankLine()]);

  const [supplierName, setSupplierName] = useState("");
  const [supplierPin, setSupplierPin] = useState("");
  const [supplierRegistration, setSupplierRegistration] = useState("");
  const [supplierContact, setSupplierContact] = useState("");
  const [supplierEmail, setSupplierEmail] = useState("");
  const [supplierPhone, setSupplierPhone] = useState("");
  const [supplierCategory, setSupplierCategory] = useState("");
  const [supplierCompliance, setSupplierCompliance] = useState("");
  const [additionalSupplierContacts, setAdditionalSupplierContacts] = useState<Array<{
    name: string; title: string; email: string; phone: string;
  }>>([]);

  const [rfqRequisitionId, setRfqRequisitionId] = useState("");
  const [rfqTitle, setRfqTitle] = useState("");
  const [rfqMethod, setRfqMethod] = useState("");
  const [rfqInstructions, setRfqInstructions] = useState("");
  const [rfqDeliveryTerms, setRfqDeliveryTerms] = useState("");
  const [rfqClosingAt, setRfqClosingAt] = useState("");
  const [rfqSupplierIds, setRfqSupplierIds] = useState<string[]>([]);

  const [selectedRfqId, setSelectedRfqId] = useState("");
  const [quoteSupplierId, setQuoteSupplierId] = useState("");
  const [quoteReference, setQuoteReference] = useState("");
  const [quoteValidityDays, setQuoteValidityDays] = useState("30");
  const [quoteDeliveryDays, setQuoteDeliveryDays] = useState("14");
  const [quotePaymentTerms, setQuotePaymentTerms] = useState("");
  const [quotePrices, setQuotePrices] = useState<Record<string, { unitPrice: string; taxRate: string }>>({});

  const [committeeRfqId, setCommitteeRfqId] = useState("");
  const [committeeName, setCommitteeName] = useState("");
  const [committeeMeetingDate, setCommitteeMeetingDate] = useState("");
  const [committeeMinutes, setCommitteeMinutes] = useState("");
  const [committeeMembers, setCommitteeMembers] = useState<Array<{ userId: string; roleName: string }>>([{ userId: "", roleName: "Chair" }]);
  const [conflictValue, setConflictValue] = useState(false);
  const [conflictDeclaration, setConflictDeclaration] = useState("");
  const [evaluationQuotationId, setEvaluationQuotationId] = useState("");
  const [technicalScore, setTechnicalScore] = useState("");
  const [financialScore, setFinancialScore] = useState("");
  const [evaluationRecommendation, setEvaluationRecommendation] = useState("");
  const [awardRfqId, setAwardRfqId] = useState("");
  const [awardQuotationId, setAwardQuotationId] = useState("");
  const [awardCommitteeId, setAwardCommitteeId] = useState("");
  const [awardRecommendation, setAwardRecommendation] = useState("");

  const [orderAwardId, setOrderAwardId] = useState("");
  const [orderType, setOrderType] = useState<"PO" | "LPO">("PO");
  const [orderDate, setOrderDate] = useState("");
  const [orderDeliveryDate, setOrderDeliveryDate] = useState("");
  const [orderDeliveryTerms, setOrderDeliveryTerms] = useState("");
  const [orderPaymentTerms, setOrderPaymentTerms] = useState("");
  const [orderDeliveryAddress, setOrderDeliveryAddress] = useState("");
  const [institutionSignatory, setInstitutionSignatory] = useState("");
  const [supplierSignatory, setSupplierSignatory] = useState("");
  const [orderDecisionNotes, setOrderDecisionNotes] = useState("");
  const [dispatchReference, setDispatchReference] = useState("");
  const [receiptOrderId, setReceiptOrderId] = useState("");
  const [receiptDeliveryNote, setReceiptDeliveryNote] = useState("");
  const [receiptDate, setReceiptDate] = useState("");
  const [inspectionCommittee, setInspectionCommittee] = useState("");
  const [inspectionReport, setInspectionReport] = useState("");
  const [receiptStatus, setReceiptStatus] = useState<"accepted" | "partially_accepted" | "rejected">("accepted");
  const [receiptDiscrepancy, setReceiptDiscrepancy] = useState("");
  const [receiptQuantities, setReceiptQuantities] = useState<Record<string, {
    delivered: string; accepted: string; rejected: string; condition: string;
  }>>({});
  const [attachmentEntity, setAttachmentEntity] = useState("");
  const [correspondenceSupplierId, setCorrespondenceSupplierId] = useState("");
  const [correspondenceReference, setCorrespondenceReference] = useState("");
  const [correspondenceBody, setCorrespondenceBody] = useState("");

  const rfqs = workspace?.rfqs ?? [];
  const suppliers = workspace?.suppliers ?? [];
  const requisitions = workspace?.requisitions ?? [];
  const orders = workspace?.orders ?? [];
  const selectedQuoteRfq = rfqs.find((rfq) => rfq.id === selectedRfqId);
  const selectedQuoteRequisition = requisitions.find((requisition) => requisition.id === selectedQuoteRfq?.requisition_id);
  const selectedReceiptOrder = orders.find((order) => order.id === receiptOrderId);
  const selectedAwardRfq = rfqs.find((rfq) => rfq.id === awardRfqId);
  const availableAwardQuotes = selectedAwardRfq?.quotations.filter((quote) => quote.status === "evaluated") ?? [];
  const methods = workspace?.settings.methods_and_thresholds ?? DEFAULT_PROCUREMENT_METHODS;

  useEffect(() => {
    if (!selectedReceiptOrder) return;
    setReceiptQuantities(Object.fromEntries(selectedReceiptOrder.lines
      .filter((line) => Number(line.quantity) > Number(line.quantity_received))
      .map((line) => {
        const remaining = Number(line.quantity) - Number(line.quantity_received);
        return [line.id, { delivered: String(remaining), accepted: String(remaining), rejected: "0", condition: "" }];
      })));
  }, [receiptOrderId, selectedReceiptOrder]);

  const updatePlanLine = (index: number, patch: Partial<(typeof planLines)[number]>) => {
    setPlanLines((lines) => lines.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
  };
  const updateReqLine = (index: number, patch: Partial<DraftLine>) => {
    setReqLines((lines) => lines.map((line, lineIndex) => lineIndex === index ? { ...line, ...patch } : line));
  };
  const run = (action: () => Promise<unknown>, success: string) => {
    setFeedback(null);
    setFormError(null);
    actionMutation.mutate({ action, success });
  };

  const handleSettingsSave = () => {
    try {
      const prefixes = JSON.parse(prefixJson) as Record<string, string>;
      const methodsAndThresholds = JSON.parse(thresholdJson) as Array<{
        method: string; minimum_kes: number; maximum_kes: number | null;
      }>;
      run(() => saveProcurementSettings({ tenantId, prefixes, methodsAndThresholds }), "Procurement settings saved.");
    } catch (error) {
      setFormError(error instanceof Error ? `Invalid settings JSON: ${error.message}` : "Invalid settings JSON.");
    }
  };

  const registerFile = (file: File | undefined) => {
    if (!file || !attachmentEntity) return;
    const [entityType, entityId] = attachmentEntity.split(":");
    run(() => uploadProcurementAttachment({ tenantId, entityType, entityId, file }), "Private procurement attachment uploaded.");
  };

  const generateDocument = (
    documentType: string,
    title: string,
    referenceNumber: string,
    entityType: string,
    entityId: string,
    snapshot: Record<string, unknown>
  ) => {
    const institution = session?.activeMembership?.institution;
    if (!institution) {
      setFileError("The active institution details are unavailable; the PDF cannot be generated.");
      return;
    }
    openPdfDocumentInNewTab(async () => {
      const blob = await buildProcurementPdf({ institution, title, referenceNumber, snapshot });
      await recordProcurementDocument({ tenantId, documentType, referenceNumber, entityType, entityId, snapshot });
      await queryClient.invalidateQueries({ queryKey: ["procurement-workspace", tenantId] });
      return { blob };
    }, setFileError);
  };

  const receiptLinePayload = selectedReceiptOrder?.lines.flatMap((line) => {
    const quantity = receiptQuantities[line.id];
    if (!quantity || Number(quantity.delivered) <= 0) return [];
    return [{
      order_line_id: line.id,
      quantity_delivered: Number(quantity.delivered),
      quantity_accepted: Number(quantity.accepted),
      quantity_rejected: Number(quantity.rejected),
      condition_notes: quantity.condition,
    }];
  }) ?? [];
  const errors = [workspaceQuery.error, actionMutation.error]
    .filter((error): error is Error => error instanceof Error);

  const documentStyle = "text-xs text-blue-700 underline hover:text-blue-900";
  const inputStyle = "w-full";

  if (workspaceQuery.isLoading) return <LoadingState />;

  return (
    <div className="space-y-6">
      {feedback && <SuccessBanner message={feedback} />}
      {formError && <ErrorState error={formError} />}
      {fileError && <ErrorState error={fileError} />}
      {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}

      <Section title="Institution procurement configuration" description="Configure institution-controlled document prefixes and method/threshold rules. Methods and thresholds are enforced when an RFQ is created.">
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Document prefixes (JSON)">
            <TextArea aria-label="Document prefixes" rows={8} value={prefixJson} onChange={(event) => setPrefixJson(event.target.value)} />
          </Field>
          <Field label="Procurement methods and thresholds (JSON)">
            <TextArea aria-label="Procurement thresholds" rows={8} value={thresholdJson} onChange={(event) => setThresholdJson(event.target.value)} />
          </Field>
        </div>
        <Button type="button" disabled={actionMutation.isPending || !prefixJson || !thresholdJson} onClick={handleSettingsSave}>Save procurement settings</Button>
        <div className="grid gap-3 border-t pt-4 md:grid-cols-3">
          <Field label="Category code"><TextInput className={inputStyle} value={categoryCode} onChange={(event) => setCategoryCode(event.target.value)} required /></Field>
          <Field label="Category name"><TextInput className={inputStyle} value={categoryName} onChange={(event) => setCategoryName(event.target.value)} required /></Field>
          <Field label="Description"><TextInput className={inputStyle} value={categoryDescription} onChange={(event) => setCategoryDescription(event.target.value)} /></Field>
        </div>
        <Button type="button" disabled={actionMutation.isPending || categoryName.trim().length < 2} onClick={() => run(
          () => createProcurementCategory({ tenantId, code: categoryCode, name: categoryName, description: categoryDescription }),
          "Procurement category created."
        )}>Add category</Button>
        <div className="flex flex-wrap gap-2">
          {(workspace?.categories ?? []).map((category) => <Badge key={category.id} tone="info">{category.code} — {category.name}</Badge>)}
        </div>
      </Section>

      <Section title="Annual procurement planning" description="Create an annual plan with departmental requirements, budgets, methods, procurement schedules, and progress tracking.">
        <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
          event.preventDefault();
          run(() => createProcurementPlan({
            tenantId, name: planName, financialYearId: planYearId || null, academicYearId: null,
            startsOn: planStartsOn, endsOn: planEndsOn,
            lines: planLines.map((line) => ({
              department_id: line.departmentId, category_id: line.categoryId, budget_line_id: line.budgetLineId || null,
              description: line.description, quantity: Number(line.quantity),
              estimated_unit_cost_kes: Number(line.unitCost), procurement_method: line.method,
              planned_start_date: line.startsOn, planned_delivery_date: line.deliveryOn,
            })),
          }), "Annual procurement plan created.");
        }}>
          <Field label="Plan name"><TextInput className={inputStyle} value={planName} onChange={(event) => setPlanName(event.target.value)} required minLength={3} /></Field>
          <Field label="Financial year"><SelectInput className={inputStyle} value={planYearId} onChange={(event) => setPlanYearId(event.target.value)}><option value="">Optional</option>{workspace?.financial_years.filter((year) => year.status === "open").map((year) => <option key={year.id} value={year.id}>{year.year_name}</option>)}</SelectInput></Field>
          <Field label="Plan starts"><TextInput className={inputStyle} type="date" value={planStartsOn} onChange={(event) => setPlanStartsOn(event.target.value)} required /></Field>
          <Field label="Plan ends"><TextInput className={inputStyle} type="date" value={planEndsOn} onChange={(event) => setPlanEndsOn(event.target.value)} required /></Field>
          {planLines.map((line, index) => (
            <div key={index} className="grid gap-3 rounded border p-3 md:col-span-4 md:grid-cols-4">
              <Field label="Department"><SelectInput className={inputStyle} value={line.departmentId} onChange={(event) => updatePlanLine(index, { departmentId: event.target.value })} required><option value="">Choose</option>{workspace?.departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}</SelectInput></Field>
              <Field label="Category"><SelectInput className={inputStyle} value={line.categoryId} onChange={(event) => updatePlanLine(index, { categoryId: event.target.value })} required><option value="">Choose</option>{workspace?.categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</SelectInput></Field>
              <Field label="Budget allocation"><SelectInput className={inputStyle} value={line.budgetLineId} onChange={(event) => updatePlanLine(index, { budgetLineId: event.target.value })}><option value="">Unassigned</option>{workspace?.budget_lines.map((budget) => <option key={budget.id} value={budget.id}>{budget.account_code} · {budget.account_name} ({formatKes(budget.allocated_kes)} allocated)</option>)}</SelectInput></Field>
              <Field label="Method"><SelectInput className={inputStyle} value={line.method} onChange={(event) => updatePlanLine(index, { method: event.target.value })}>{methods.map((method) => <option key={method.method} value={method.method}>{method.method}</option>)}</SelectInput></Field>
              <Field label="Requirement"><TextInput className={inputStyle} value={line.description} onChange={(event) => updatePlanLine(index, { description: event.target.value })} required minLength={3} /></Field>
              <Field label="Planned quantity"><TextInput className={inputStyle} type="number" step="0.01" min="0.01" value={line.quantity} onChange={(event) => updatePlanLine(index, { quantity: event.target.value })} required /></Field>
              <Field label="Estimated unit cost (KES)"><TextInput className={inputStyle} type="number" step="0.01" min="0" value={line.unitCost} onChange={(event) => updatePlanLine(index, { unitCost: event.target.value })} required /></Field>
              <div className="flex items-end gap-2">
                <Field label="Start"><TextInput className={inputStyle} type="date" value={line.startsOn} onChange={(event) => updatePlanLine(index, { startsOn: event.target.value })} required /></Field>
                <Field label="Delivery"><TextInput className={inputStyle} type="date" value={line.deliveryOn} onChange={(event) => updatePlanLine(index, { deliveryOn: event.target.value })} required /></Field>
              </div>
              {planLines.length > 1 && <Button type="button" variant="outline" onClick={() => setPlanLines((lines) => lines.filter((_item, itemIndex) => itemIndex !== index))}>Remove line</Button>}
            </div>
          ))}
          <div className="flex gap-2 md:col-span-4">
            <Button type="button" variant="outline" onClick={() => setPlanLines((lines) => [...lines, { ...blankLine(), departmentId: "", categoryId: "", budgetLineId: "", method: methods[0]?.method ?? "", startsOn: "", deliveryOn: "" }])}>Add requirement</Button>
            <Button type="submit" disabled={actionMutation.isPending || !workspace?.categories.length || !workspace?.departments.length}>Create plan</Button>
          </div>
        </form>
        <div className="space-y-3">
          {(workspace?.plans ?? []).map((plan) => (
            <div key={plan.id} className="rounded border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><strong>{plan.plan_number} — {plan.plan_name}</strong> <Badge tone={plan.status === "approved" || plan.status === "active" ? "success" : "warning"}>{plan.status}</Badge></div>
                <div className="flex gap-2">
                  {plan.status === "draft" && <Button size="sm" onClick={() => run(() => submitProcurementPlan(tenantId, plan.id), "Plan submitted for independent approval.")}>Submit plan</Button>}
                  {plan.status === "submitted" && <><Button size="sm" onClick={() => run(() => decideProcurementPlan({ tenantId, planId: plan.id, approve: true, notes: "" }), "Plan approved.")}>Approve</Button><Button size="sm" variant="outline" onClick={() => {
                    const notes = window.prompt("Reason for rejecting the plan:");
                    if (notes !== null) run(() => decideProcurementPlan({ tenantId, planId: plan.id, approve: false, notes }), "Plan rejected.");
                  }}>Reject</Button></>}
                  <button className={documentStyle} onClick={() => generateDocument("procurement_plan", "Annual Procurement Plan", plan.plan_number, "plan", plan.id, { ...plan, lines: plan.lines })}>PDF / print</button>
                </div>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {plan.lines.map((line) => <div key={line.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 p-2 text-sm">
                  <span>{line.department_name} · {line.category_name} · {line.description} · {line.quantity} × {formatKes(Number(line.estimated_unit_cost_kes))}</span>
                  {plan.status === "approved" || plan.status === "active" ? <SelectInput aria-label={`Progress status ${line.description}`} value={line.progress_status} onChange={(event) => run(() => updateProcurementPlanProgress({ tenantId, lineId: line.id, status: event.target.value }), "Plan progress updated.")}>
                    {["planned","requisitioned","tendering","ordered","partially_received","completed","cancelled"].map((status) => <option key={status}>{status}</option>)}
                  </SelectInput> : <Badge tone="info">{line.progress_status}</Badge>}
                </div>)}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Purchase requisitions" description="Create departmental requisitions with multiple items, budget lines, specifications, justification, delivery dates, and approval tracking.">
        <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => {
          event.preventDefault();
          run(() => createPurchaseRequisition({
            tenantId, departmentId: reqDepartmentId, budgetLineId: reqBudgetLineId || null,
            planLineId: reqPlanLineId || null, deliveryDate: reqDeliveryDate, justification: reqJustification,
            lines: reqLines.map((line) => ({
              description: line.description, specification: line.specification, quantity: Number(line.quantity),
              estimated_unit_cost_kes: Number(line.unitCost), justification: line.justification || reqJustification,
            })),
          }), "Purchase requisition created; submit it through the configured approval workflow.");
        }}>
          <Field label="Department"><SelectInput className={inputStyle} value={reqDepartmentId} onChange={(event) => setReqDepartmentId(event.target.value)} required><option value="">Choose</option>{workspace?.departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}</SelectInput></Field>
          <Field label="Budget line"><SelectInput className={inputStyle} value={reqBudgetLineId} onChange={(event) => setReqBudgetLineId(event.target.value)}><option value="">Unassigned</option>{workspace?.budget_lines.map((budget) => <option key={budget.id} value={budget.id}>{budget.account_code} · {budget.account_name} ({formatKes(budget.allocated_kes)} allocated)</option>)}</SelectInput></Field>
          <Field label="Required delivery date"><TextInput className={inputStyle} type="date" value={reqDeliveryDate} onChange={(event) => setReqDeliveryDate(event.target.value)} required /></Field>
          <Field label="Plan requirement (optional)"><SelectInput className={inputStyle} value={reqPlanLineId} onChange={(event) => setReqPlanLineId(event.target.value)}><option value="">None</option>{workspace?.plans.filter((plan) => ["approved","active"].includes(plan.status)).flatMap((plan) => plan.lines.map((line) => <option key={line.id} value={line.id}>{plan.plan_number} · {line.description}</option>))}</SelectInput></Field>
          <Field label="Justification"><TextInput className={inputStyle} value={reqJustification} onChange={(event) => setReqJustification(event.target.value)} required minLength={3} /></Field>
          <div className="md:col-span-3 space-y-3">
            {reqLines.map((line, index) => <div key={index} className="grid gap-2 rounded border p-3 md:grid-cols-5">
              <Field label="Item description"><TextInput className={inputStyle} value={line.description} onChange={(event) => updateReqLine(index, { description: event.target.value })} required minLength={3} /></Field>
              <Field label="Specifications"><TextInput className={inputStyle} value={line.specification} onChange={(event) => updateReqLine(index, { specification: event.target.value })} /></Field>
              <Field label="Requested item quantity"><TextInput className={inputStyle} type="number" min="0.01" step="0.01" value={line.quantity} onChange={(event) => updateReqLine(index, { quantity: event.target.value })} required /></Field>
              <Field label="Estimated unit cost (KES)"><TextInput className={inputStyle} type="number" min="0" step="0.01" value={line.unitCost} onChange={(event) => updateReqLine(index, { unitCost: event.target.value })} required /></Field>
              <div className="flex items-end gap-2"><Field label="Line justification"><TextInput className={inputStyle} value={line.justification} onChange={(event) => updateReqLine(index, { justification: event.target.value })} /></Field>{reqLines.length > 1 && <Button type="button" variant="outline" onClick={() => setReqLines((lines) => lines.filter((_item, itemIndex) => itemIndex !== index))}>Remove</Button>}</div>
            </div>)}
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setReqLines((lines) => [...lines, blankLine()])}>Add item</Button>
              <Button type="submit" disabled={actionMutation.isPending}>Create requisition</Button>
            </div>
          </div>
        </form>
        <div className="space-y-2">
          {requisitions.map((req) => <div key={req.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
            <span><strong>{req.requisition_number}</strong> · {req.department_name} · {req.lines.length} items · {formatKes(Number(req.estimated_total_kes))} · {req.required_delivery_date}</span>
            <span className="flex items-center gap-2"><Badge tone={req.status === "approved" ? "success" : req.status === "rejected" ? "danger" : "warning"}>{req.status}</Badge><button className={documentStyle} onClick={() => generateDocument("purchase_requisition", "Purchase Requisition", req.requisition_number, "requisition", req.id, { ...req, lines: req.lines })}>PDF / print</button></span>
          </div>)}
        </div>
      </Section>

      <Section title="Supplier registration and performance" description="Maintain supplier registration, tax compliance, primary contacts, suspension status, supporting documents, and delivery performance.">
        <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
          event.preventDefault();
          run(() => registerProcurementSupplier({
            tenantId, name: supplierName, kraPin: supplierPin, registrationNumber: supplierRegistration,
            contactPerson: supplierContact, email: supplierEmail, phone: supplierPhone, category: supplierCategory,
            taxComplianceExpiresOn: supplierCompliance || null,
            contacts: [
              ...(supplierContact.trim() ? [{ contact_name: supplierContact, email: supplierEmail, phone: supplierPhone, is_primary: true }] : []),
              ...additionalSupplierContacts.filter((contact) => contact.name.trim()).map((contact) => ({
                contact_name: contact.name, title: contact.title, email: contact.email, phone: contact.phone, is_primary: false,
              })),
            ],
          }), "Supplier registered.");
        }}>
          <Field label="Supplier / business name"><TextInput className={inputStyle} value={supplierName} onChange={(event) => setSupplierName(event.target.value)} required minLength={2} /></Field>
          <Field label="KRA PIN"><TextInput className={inputStyle} value={supplierPin} onChange={(event) => setSupplierPin(event.target.value)} /></Field>
          <Field label="Registration number"><TextInput className={inputStyle} value={supplierRegistration} onChange={(event) => setSupplierRegistration(event.target.value)} /></Field>
          <Field label="Supplier category"><TextInput className={inputStyle} value={supplierCategory} onChange={(event) => setSupplierCategory(event.target.value)} /></Field>
          <Field label="Primary contact"><TextInput className={inputStyle} value={supplierContact} onChange={(event) => setSupplierContact(event.target.value)} /></Field>
          <Field label="Email"><TextInput className={inputStyle} type="email" value={supplierEmail} onChange={(event) => setSupplierEmail(event.target.value)} /></Field>
          <Field label="Phone"><TextInput className={inputStyle} value={supplierPhone} onChange={(event) => setSupplierPhone(event.target.value)} /></Field>
          <Field label="Tax compliance expires"><TextInput className={inputStyle} type="date" value={supplierCompliance} onChange={(event) => setSupplierCompliance(event.target.value)} /></Field>
          <div className="space-y-2 md:col-span-4">
            {additionalSupplierContacts.map((contact, index) => <div key={index} className="grid gap-2 rounded border p-2 md:grid-cols-4">
              <TextInput aria-label={`Additional contact ${index + 1} name`} placeholder="Contact name" value={contact.name} onChange={(event) => setAdditionalSupplierContacts((contacts) => contacts.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item))} />
              <TextInput aria-label={`Additional contact ${index + 1} title`} placeholder="Title" value={contact.title} onChange={(event) => setAdditionalSupplierContacts((contacts) => contacts.map((item, itemIndex) => itemIndex === index ? { ...item, title: event.target.value } : item))} />
              <TextInput aria-label={`Additional contact ${index + 1} email`} type="email" placeholder="Email" value={contact.email} onChange={(event) => setAdditionalSupplierContacts((contacts) => contacts.map((item, itemIndex) => itemIndex === index ? { ...item, email: event.target.value } : item))} />
              <div className="flex gap-2"><TextInput aria-label={`Additional contact ${index + 1} phone`} placeholder="Phone" value={contact.phone} onChange={(event) => setAdditionalSupplierContacts((contacts) => contacts.map((item, itemIndex) => itemIndex === index ? { ...item, phone: event.target.value } : item))} /><Button type="button" variant="outline" onClick={() => setAdditionalSupplierContacts((contacts) => contacts.filter((_item, itemIndex) => itemIndex !== index))}>Remove</Button></div>
            </div>)}
            <Button type="button" variant="outline" onClick={() => setAdditionalSupplierContacts((contacts) => [...contacts, { name: "", title: "", email: "", phone: "" }])}>Add supplier contact</Button>
          </div>
          <Button type="submit" className="md:col-span-4" disabled={actionMutation.isPending}>Register supplier</Button>
        </form>
        <div className="space-y-2">
          {suppliers.map((supplier) => <div key={supplier.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
            <span><strong>{supplier.name}</strong> · {supplier.category ?? "Uncategorised"} · KRA {supplier.kra_pin ?? "—"} · compliance to {supplier.tax_compliance_expires_on ?? "not recorded"} · {supplier.performance.length ? `score ${Math.round(supplier.performance.reduce((sum, item) => sum + Number(item.delivery_score), 0) / supplier.performance.length)}% (${supplier.performance.length} receipts)` : "no delivery history"}<span className="block text-xs text-slate-500">{supplier.contacts.map((contact) => `${contact.contact_name}${contact.email ? ` · ${contact.email}` : ""}${contact.phone ? ` · ${contact.phone}` : ""}`).join(" | ")}</span></span>
            <div className="flex items-center gap-2">
              <Badge tone={supplier.supplier_status === "active" ? "success" : "danger"}>{supplier.supplier_status}</Badge>
              <SelectInput aria-label={`Supplier status ${supplier.name}`} value={supplier.supplier_status} onChange={(event) => run(() => setProcurementSupplierStatus({ tenantId, supplierId: supplier.id, status: event.target.value as "active" | "suspended" | "blacklisted" }), `Supplier status updated for ${supplier.name}.`)}>
                {["active","suspended","blacklisted"].map((status) => <option key={status}>{status}</option>)}
              </SelectInput>
              <button className={documentStyle} onClick={() => generateDocument("supplier_correspondence", "Supplier Correspondence Record", supplier.name, "supplier", supplier.id, { supplier: supplier.name, contact: supplier.contact_person, email: supplier.email, compliance_expires: supplier.tax_compliance_expires_on, performance: supplier.performance })}>Correspondence record</button>
            </div>
          </div>)}
        </div>
      </Section>

      <Section title="Requisitions, RFQs, and quotations" description="Issue RFQs to eligible suppliers using method thresholds, record quotations against requisition lines, and compare offers.">
        <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => {
          event.preventDefault();
          run(() => createProcurementRfq({
            tenantId, requisitionId: rfqRequisitionId, title: rfqTitle, method: rfqMethod,
            instructions: rfqInstructions, deliveryTerms: rfqDeliveryTerms, closingAt: rfqClosingAt,
            supplierIds: rfqSupplierIds,
          }), "RFQ issued to selected suppliers.");
        }}>
          <Field label="Approved requisition"><SelectInput className={inputStyle} value={rfqRequisitionId} onChange={(event) => setRfqRequisitionId(event.target.value)} required><option value="">Choose</option>{requisitions.filter((req) => req.status === "approved").map((req) => <option key={req.id} value={req.id}>{req.requisition_number} · {formatKes(Number(req.estimated_total_kes))}</option>)}</SelectInput></Field>
          <Field label="Procurement method"><SelectInput className={inputStyle} value={rfqMethod} onChange={(event) => setRfqMethod(event.target.value)} required><option value="">Choose</option>{methods.map((method) => <option key={method.method} value={method.method}>{method.method} · {formatKes(Number(method.minimum_kes))}–{method.maximum_kes === null ? "no limit" : formatKes(Number(method.maximum_kes))}</option>)}</SelectInput></Field>
          <Field label="RFQ title"><TextInput className={inputStyle} value={rfqTitle} onChange={(event) => setRfqTitle(event.target.value)} required minLength={3} /></Field>
          <Field label="Closing date/time"><TextInput className={inputStyle} type="datetime-local" value={rfqClosingAt} onChange={(event) => setRfqClosingAt(event.target.value)} required /></Field>
          <Field label="Delivery terms"><TextInput className={inputStyle} value={rfqDeliveryTerms} onChange={(event) => setRfqDeliveryTerms(event.target.value)} required /></Field>
          <Field label="Instructions"><TextInput className={inputStyle} value={rfqInstructions} onChange={(event) => setRfqInstructions(event.target.value)} required /></Field>
          <Field label="Invite suppliers"><div className="max-h-28 overflow-auto rounded border p-2">{suppliers.filter((supplier) => supplier.supplier_status === "active").map((supplier) => <label key={supplier.id} className="flex gap-2 py-1"><input type="checkbox" checked={rfqSupplierIds.includes(supplier.id)} onChange={(event) => setRfqSupplierIds((ids) => event.target.checked ? [...ids, supplier.id] : ids.filter((id) => id !== supplier.id))} />{supplier.name}</label>)}</div></Field>
          <div className="flex items-end"><Button type="submit" disabled={actionMutation.isPending}>Issue RFQ</Button></div>
        </form>
        <div className="space-y-3">
          {rfqs.map((rfq) => <div key={rfq.id} className="rounded border p-3">
            <div className="flex flex-wrap justify-between gap-2"><span><strong>{rfq.rfq_number} — {rfq.title}</strong> · {rfq.procurement_method} · closes {new Date(rfq.closing_at).toLocaleString()} <Badge tone={rfq.status === "awarded" ? "success" : "warning"}>{rfq.status}</Badge></span><div className="flex gap-3">
              {rfq.status === "issued" && <button className={documentStyle} onClick={() => run(() => closeProcurementRfq(tenantId, rfq.id), "RFQ closed.")}>Close RFQ</button>}
              <button className={documentStyle} onClick={() => generateDocument("rfq", "Request for Quotations", rfq.rfq_number, "rfq", rfq.id, { ...rfq, suppliers: rfq.suppliers })}>RFQ PDF / print</button>
              <button className={documentStyle} onClick={() => generateDocument("quotation_comparison", "Quotation Comparison Sheet", rfq.rfq_number, "rfq", rfq.id, { title: rfq.title, method: rfq.procurement_method, quotations: rfq.quotations })}>Comparison sheet</button>
            </div></div>
            <p className="mt-1 text-xs text-slate-500">Invited: {rfq.suppliers.map((supplier) => supplier.supplier_name).join(", ") || "none"}</p>
            <div className="mt-2 grid gap-2 md:grid-cols-2">
              {rfq.quotations.map((quote) => <div key={quote.id} className="rounded bg-slate-50 p-2 text-sm">{quote.supplier_name} · {quote.quotation_reference} · {formatKes(Number(quote.total_kes))} · {quote.delivery_days} days <Badge tone="info">{quote.status}</Badge></div>)}
            </div>
          </div>)}
        </div>
        <div className="grid gap-3 border-t pt-4 md:grid-cols-3">
          <Field label="RFQ for quotation"><SelectInput className={inputStyle} value={selectedRfqId} onChange={(event) => { setSelectedRfqId(event.target.value); setQuotePrices({}); }}><option value="">Choose an open RFQ</option>{rfqs.filter((rfq) => rfq.status === "issued" && new Date(rfq.closing_at).getTime() > Date.now()).map((rfq) => <option key={rfq.id} value={rfq.id}>{rfq.rfq_number} · {rfq.title}</option>)}</SelectInput></Field>
          <Field label="Invited supplier"><SelectInput className={inputStyle} value={quoteSupplierId} onChange={(event) => setQuoteSupplierId(event.target.value)}><option value="">Choose</option>{selectedQuoteRfq?.suppliers.map((supplier) => <option key={supplier.supplier_id} value={supplier.supplier_id}>{supplier.supplier_name}</option>)}</SelectInput></Field>
          <Field label="Quotation reference"><TextInput className={inputStyle} value={quoteReference} onChange={(event) => setQuoteReference(event.target.value)} /></Field>
          <Field label="Validity (days)"><TextInput className={inputStyle} type="number" min="1" value={quoteValidityDays} onChange={(event) => setQuoteValidityDays(event.target.value)} /></Field>
          <Field label="Delivery lead time (days)"><TextInput className={inputStyle} type="number" min="0" value={quoteDeliveryDays} onChange={(event) => setQuoteDeliveryDays(event.target.value)} /></Field>
          <Field label="Payment terms"><TextInput className={inputStyle} value={quotePaymentTerms} onChange={(event) => setQuotePaymentTerms(event.target.value)} /></Field>
          <div className="space-y-2 md:col-span-3">
            {selectedQuoteRequisition?.lines.map((line) => <div key={line.id} className="grid gap-2 rounded border p-2 text-sm md:grid-cols-3">
              <div>{line.description} · Qty {line.quantity}</div>
              <Field label="Unit price (KES)"><TextInput className={inputStyle} type="number" min="0" step="0.01" value={quotePrices[line.id]?.unitPrice ?? ""} onChange={(event) => setQuotePrices((prices) => ({ ...prices, [line.id]: { unitPrice: event.target.value, taxRate: prices[line.id]?.taxRate ?? "0" } }))} /></Field>
              <Field label="Tax rate (%)"><TextInput className={inputStyle} type="number" min="0" max="100" step="0.001" value={quotePrices[line.id]?.taxRate ?? "0"} onChange={(event) => setQuotePrices((prices) => ({ ...prices, [line.id]: { unitPrice: prices[line.id]?.unitPrice ?? "", taxRate: event.target.value } }))} /></Field>
            </div>)}
            {selectedQuoteRequisition && <Button type="button" disabled={actionMutation.isPending || !quoteSupplierId || !quoteReference || !quotePaymentTerms || selectedQuoteRequisition.lines.some((line) => !quotePrices[line.id]?.unitPrice)} onClick={() => {
              const lines = selectedQuoteRequisition.lines.map((line) => ({
                requisition_line_id: line.id, description: line.description, quantity: Number(line.quantity),
                unit_price_kes: Number(quotePrices[line.id]?.unitPrice),
                tax_rate: Number(quotePrices[line.id]?.taxRate ?? 0),
              }));
              const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unit_price_kes, 0);
              const tax = lines.reduce((sum, line) => sum + Math.round(line.quantity * line.unit_price_kes * line.tax_rate) / 100, 0);
              run(() => recordProcurementQuotation({
                tenantId, rfqId: selectedRfqId, supplierId: quoteSupplierId, reference: quoteReference,
                validityDays: Number(quoteValidityDays), subtotalKes: Math.round(subtotal * 100) / 100,
                taxKes: Math.round(tax * 100) / 100, deliveryDays: Number(quoteDeliveryDays),
                paymentTerms: quotePaymentTerms, lines,
              }), "Supplier quotation recorded against RFQ line items.");
            }}>Record quotation</Button>}
          </div>
        </div>
      </Section>

      <Section title="Evaluation committee, conflict declarations, and awards" description="Record committee membership and minutes, require conflict declarations before scoring, and route award recommendations for independent approval.">
        <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => {
          event.preventDefault();
          run(() => createProcurementCommittee({
            tenantId, rfqId: committeeRfqId, name: committeeName, meetingDate: committeeMeetingDate,
            minutes: committeeMinutes,
            members: committeeMembers.map((member) => ({ user_id: member.userId, role_name: member.roleName })),
          }), "Evaluation committee and minutes recorded.");
        }}>
          <Field label="RFQ"><SelectInput className={inputStyle} value={committeeRfqId} onChange={(event) => setCommitteeRfqId(event.target.value)} required><option value="">Choose</option>{rfqs.map((rfq) => <option key={rfq.id} value={rfq.id}>{rfq.rfq_number} · {rfq.title}</option>)}</SelectInput></Field>
          <Field label="Committee name"><TextInput className={inputStyle} value={committeeName} onChange={(event) => setCommitteeName(event.target.value)} required /></Field>
          <Field label="Meeting date"><TextInput className={inputStyle} type="date" value={committeeMeetingDate} onChange={(event) => setCommitteeMeetingDate(event.target.value)} required /></Field>
          <Field label="Minutes"><TextArea className={inputStyle} value={committeeMinutes} onChange={(event) => setCommitteeMinutes(event.target.value)} required /></Field>
          <div className="space-y-2 md:col-span-2">
            <p className="text-sm">Committee members (minimum 3 active staff)</p>
            {committeeMembers.map((member, index) => <div key={index} className="flex gap-2">
              <SelectInput aria-label={`Committee member ${index + 1}`} className={inputStyle} value={member.userId} onChange={(event) => setCommitteeMembers((members) => members.map((item, memberIndex) => memberIndex === index ? { ...item, userId: event.target.value } : item))} required>
                <option value="">Choose staff</option>{workspace?.staff.map((staff) => <option key={staff.user_id} value={staff.user_id} disabled={committeeMembers.some((selected, selectedIndex) => selectedIndex !== index && selected.userId === staff.user_id)}>{staff.full_name} · {staff.staff_number} · {staff.job_title}</option>)}
              </SelectInput>
              <TextInput aria-label={`Committee role ${index + 1}`} placeholder="Committee role" value={member.roleName} onChange={(event) => setCommitteeMembers((members) => members.map((item, memberIndex) => memberIndex === index ? { ...item, roleName: event.target.value } : item))} required />
              {committeeMembers.length > 1 && <Button type="button" variant="outline" onClick={() => setCommitteeMembers((members) => members.filter((_item, memberIndex) => memberIndex !== index))}>Remove</Button>}
            </div>)}
            <Button type="button" variant="outline" onClick={() => setCommitteeMembers((members) => [...members, { userId: "", roleName: "" }])}>Add committee member</Button>
          </div>
          <div className="flex items-end"><Button type="submit" disabled={actionMutation.isPending || committeeMembers.length < 3 || committeeMembers.some((member) => !member.userId || !member.roleName.trim())}>Record committee</Button></div>
        </form>
        {workspace?.committees.map((committee) => <div key={committee.id} className="rounded border p-3">
          <div className="flex flex-wrap justify-between gap-2"><span><strong>{committee.committee_name}</strong> · {committee.meeting_date} · {committee.members.length} members</span><span className="flex gap-3"><button className={documentStyle} onClick={() => generateDocument("committee_minutes", "Procurement Committee Minutes", committee.committee_name, "rfq", committee.rfq_id, { ...committee, members: committee.members })}>Minutes PDF / print</button><button className={documentStyle} onClick={() => generateDocument("evaluation_report", "Procurement Evaluation Report", committee.committee_name, "rfq", committee.rfq_id, { ...committee, members: committee.members, evaluations: committee.evaluations })}>Evaluation report PDF</button></span></div>
          <p className="my-1 text-xs text-slate-500">Members: {committee.members.map((member) => `${member.user_id} (${member.role_name})`).join(", ")}</p>
          <div className="grid gap-3 pt-2 md:grid-cols-4">
            <Field label="Conflict declaration for signed-in member"><SelectInput className={inputStyle} value={String(conflictValue)} onChange={(event) => setConflictValue(event.target.value === "true")}><option value="false">No conflict</option><option value="true">Conflict exists</option></SelectInput></Field>
            <Field label="Declaration text"><TextInput className={inputStyle} value={conflictDeclaration} onChange={(event) => setConflictDeclaration(event.target.value)} /></Field>
            <div className="flex items-end"><Button type="button" disabled={actionMutation.isPending || !session?.userId || !committee.members.some((member) => member.user_id === session.userId)} onClick={() => run(
              () => declareProcurementConflict({ tenantId, committeeId: committee.id, hasConflict: conflictValue, declaration: conflictDeclaration }),
              "Conflict-of-interest declaration recorded."
            )}>Submit my declaration</Button></div>
          </div>
          <form className="mt-3 grid gap-3 border-t pt-3 md:grid-cols-5" onSubmit={(event) => {
            event.preventDefault();
            run(() => evaluateProcurementQuotation({
              tenantId, quotationId: evaluationQuotationId, committeeId: committee.id,
              technicalScore: Number(technicalScore), financialScore: Number(financialScore),
              recommendation: evaluationRecommendation,
            }), "Quotation evaluation recorded.");
          }}>
            <Field label="Quotation"><SelectInput className={inputStyle} value={evaluationQuotationId} onChange={(event) => setEvaluationQuotationId(event.target.value)} required><option value="">Choose</option>{(rfqs.find((rfq) => rfq.id === committee.rfq_id)?.quotations ?? []).map((quote) => <option key={quote.id} value={quote.id}>{quote.supplier_name} · {quote.quotation_reference}</option>)}</SelectInput></Field>
            <Field label="Technical score (0-100)"><TextInput className={inputStyle} type="number" min="0" max="100" value={technicalScore} onChange={(event) => setTechnicalScore(event.target.value)} required /></Field>
            <Field label="Financial score (0-100)"><TextInput className={inputStyle} type="number" min="0" max="100" value={financialScore} onChange={(event) => setFinancialScore(event.target.value)} required /></Field>
            <Field label="Evaluation recommendation"><TextInput className={inputStyle} value={evaluationRecommendation} onChange={(event) => setEvaluationRecommendation(event.target.value)} required /></Field>
            <div className="flex items-end"><Button type="submit" disabled={actionMutation.isPending || !committee.members.some((member) => member.user_id === session?.userId && member.has_declared && !member.has_conflict) || !((rfqs.find((rfq) => rfq.id === committee.rfq_id)?.quotations ?? []).some((quote) => quote.id === evaluationQuotationId))}>Score quote</Button></div>
          </form>
          {committee.evaluations.map((evaluation) => <p key={evaluation.id} className="mt-2 text-xs">{evaluation.evaluator_id}: technical {evaluation.technical_score}, financial {evaluation.financial_score}, overall {evaluation.total_score} — {evaluation.recommendation}</p>)}
        </div>)}
        <form className="grid gap-3 border-t pt-4 md:grid-cols-4" onSubmit={(event) => {
          event.preventDefault();
          run(() => recommendProcurementAward({
            tenantId, rfqId: awardRfqId, quotationId: awardQuotationId,
            committeeId: awardCommitteeId, recommendation: awardRecommendation,
          }), "Award recommendation submitted for independent approval.");
        }}>
          <Field label="RFQ"><SelectInput className={inputStyle} value={awardRfqId} onChange={(event) => { setAwardRfqId(event.target.value); setAwardQuotationId(""); }} required><option value="">Choose</option>{rfqs.map((rfq) => <option key={rfq.id} value={rfq.id}>{rfq.rfq_number}</option>)}</SelectInput></Field>
          <Field label="Evaluated quotation"><SelectInput className={inputStyle} value={awardQuotationId} onChange={(event) => setAwardQuotationId(event.target.value)} required><option value="">Choose</option>{availableAwardQuotes.map((quote) => <option key={quote.id} value={quote.id}>{quote.supplier_name} · {formatKes(Number(quote.total_kes))} · {quote.status}</option>)}</SelectInput></Field>
          <Field label="Committee"><SelectInput className={inputStyle} value={awardCommitteeId} onChange={(event) => setAwardCommitteeId(event.target.value)} required><option value="">Choose</option>{workspace?.committees.filter((committee) => committee.rfq_id === awardRfqId).map((committee) => <option key={committee.id} value={committee.id}>{committee.committee_name}</option>)}</SelectInput></Field>
          <Field label="Award justification"><TextInput className={inputStyle} value={awardRecommendation} onChange={(event) => setAwardRecommendation(event.target.value)} required /></Field>
          <Button type="submit" disabled={actionMutation.isPending}>Recommend award</Button>
        </form>
        {workspace?.awards.map((award) => <div key={award.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-3 text-sm">
          <span>{award.supplier_name} · {formatKes(Number(award.total_kes))} · {award.recommendation} <Badge tone={award.status === "approved" ? "success" : award.status === "rejected" ? "danger" : "warning"}>{award.status}</Badge></span>
          {award.status === "pending" && <div className="flex gap-2">
            <Button size="sm" onClick={() => run(() => decideProcurementAward({ tenantId, awardId: award.id, approve: true, notes: "" }), "Award recommendation approved.")}>Approve award</Button>
            <Button size="sm" variant="outline" onClick={() => {
              const notes = window.prompt("Reason for rejecting the award:");
              if (notes !== null) run(() => decideProcurementAward({ tenantId, awardId: award.id, approve: false, notes }), "Award recommendation rejected.");
            }}>Reject award</Button>
          </div>}
        </div>)}
      </Section>

      <Section title="Purchase orders / LPOs, dispatch, and receiving" description="Generate numbered orders from approved awards, apply maker-checker approval, track dispatch, and receive partial deliveries with inspection and discrepancy records.">
        <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
          event.preventDefault();
          run(() => createProcurementOrder({
            tenantId, awardId: orderAwardId, type: orderType, orderDate, deliveryDate: orderDeliveryDate,
            deliveryTerms: orderDeliveryTerms, paymentTerms: orderPaymentTerms, deliveryAddress: orderDeliveryAddress,
            institutionSignatory, supplierSignatory,
          }), `${orderType} created and sent for independent approval.`);
        }}>
          <Field label="Approved award"><SelectInput className={inputStyle} value={orderAwardId} onChange={(event) => setOrderAwardId(event.target.value)} required><option value="">Choose</option>{workspace?.awards.filter((award) => award.status === "approved").map((award) => <option key={award.id} value={award.id}>{award.supplier_name} · {formatKes(Number(award.total_kes))}</option>)}</SelectInput></Field>
          <Field label="Order type"><SelectInput className={inputStyle} value={orderType} onChange={(event) => setOrderType(event.target.value as "PO" | "LPO")}><option value="PO">Purchase Order</option><option value="LPO">LPO</option></SelectInput></Field>
          <Field label="Order date"><TextInput className={inputStyle} type="date" value={orderDate} onChange={(event) => setOrderDate(event.target.value)} required /></Field>
          <Field label="Delivery date"><TextInput className={inputStyle} type="date" value={orderDeliveryDate} onChange={(event) => setOrderDeliveryDate(event.target.value)} required /></Field>
          <Field label="Delivery terms"><TextInput className={inputStyle} value={orderDeliveryTerms} onChange={(event) => setOrderDeliveryTerms(event.target.value)} required /></Field>
          <Field label="Payment terms"><TextInput className={inputStyle} value={orderPaymentTerms} onChange={(event) => setOrderPaymentTerms(event.target.value)} required /></Field>
          <Field label="Delivery address"><TextInput className={inputStyle} value={orderDeliveryAddress} onChange={(event) => setOrderDeliveryAddress(event.target.value)} required /></Field>
          <Field label="Institution authorization signatory"><TextInput className={inputStyle} value={institutionSignatory} onChange={(event) => setInstitutionSignatory(event.target.value)} /></Field>
          <Field label="Supplier signatory"><TextInput className={inputStyle} value={supplierSignatory} onChange={(event) => setSupplierSignatory(event.target.value)} /></Field>
          <Button type="submit" disabled={actionMutation.isPending}>Create {orderType}</Button>
        </form>
        {orders.map((order) => <OrderCard
          key={order.id}
          order={order}
          tenantId={tenantId}
          actionPending={actionMutation.isPending}
          onRun={run}
          onGenerate={generateDocument}
          decisionNotes={orderDecisionNotes}
          setDecisionNotes={setOrderDecisionNotes}
          dispatchReference={dispatchReference}
          setDispatchReference={setDispatchReference}
          onReceive={() => setReceiptOrderId(order.id)}
          onComplete={() => run(() => completeProcurementOrder(tenantId, order.id), "Procurement order marked complete.")}
        />)}
        <div className="border-t pt-4">
          <h3 className="mb-3 font-semibold">Record goods receipt and inspection</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <Field label="Order"><SelectInput className={inputStyle} value={receiptOrderId} onChange={(event) => setReceiptOrderId(event.target.value)}><option value="">Choose an approved/dispatched order</option>{orders.filter((order) => ["approved","dispatched","partially_received"].includes(order.status)).map((order) => <option key={order.id} value={order.id}>{order.order_number} · {order.supplier_name}</option>)}</SelectInput></Field>
            <Field label="Supplier delivery note"><TextInput className={inputStyle} value={receiptDeliveryNote} onChange={(event) => setReceiptDeliveryNote(event.target.value)} /></Field>
            <Field label="Received date"><TextInput className={inputStyle} type="date" value={receiptDate} onChange={(event) => setReceiptDate(event.target.value)} /></Field>
            <Field label="Inspection committee"><TextInput className={inputStyle} value={inspectionCommittee} onChange={(event) => setInspectionCommittee(event.target.value)} /></Field>
            <Field label="Inspection report"><TextInput className={inputStyle} value={inspectionReport} onChange={(event) => setInspectionReport(event.target.value)} /></Field>
            <Field label="Receipt outcome"><SelectInput className={inputStyle} value={receiptStatus} onChange={(event) => setReceiptStatus(event.target.value as "accepted" | "partially_accepted" | "rejected")}><option value="accepted">Accepted</option><option value="partially_accepted">Partially accepted</option><option value="rejected">Rejected</option></SelectInput></Field>
            <Field label="Delivery discrepancies"><TextInput className={inputStyle} value={receiptDiscrepancy} onChange={(event) => setReceiptDiscrepancy(event.target.value)} /></Field>
          </div>
          {selectedReceiptOrder?.lines.filter((line) => Number(line.quantity) > Number(line.quantity_received)).map((line) => <div key={line.id} className="mt-3 grid gap-2 rounded border p-3 md:grid-cols-5">
            <span className="self-center text-sm">{line.description} · outstanding {Number(line.quantity) - Number(line.quantity_received)}</span>
            {(["delivered","accepted","rejected"] as const).map((key) => <Field key={key} label={`${key} quantity`}><TextInput className={inputStyle} type="number" min="0" step="0.01" value={receiptQuantities[line.id]?.[key] ?? "0"} onChange={(event) => setReceiptQuantities((values) => ({ ...values, [line.id]: { ...values[line.id], [key]: event.target.value } }))} /></Field>)}
            <Field label="Condition / damage notes"><TextInput className={inputStyle} value={receiptQuantities[line.id]?.condition ?? ""} onChange={(event) => setReceiptQuantities((values) => ({ ...values, [line.id]: { ...values[line.id], condition: event.target.value } }))} /></Field>
          </div>)}
          <Button type="button" className="mt-3" disabled={actionMutation.isPending || !receiptOrderId || receiptLinePayload.length === 0 || !receiptDate || !inspectionCommittee || !inspectionReport} onClick={() => run(() => recordProcurementReceipt({
            tenantId, orderId: receiptOrderId, deliveryNoteNumber: receiptDeliveryNote, receivedOn: receiptDate,
            inspectionCommittee, inspectionReport, status: receiptStatus, discrepancyNotes: receiptDiscrepancy,
            lines: receiptLinePayload,
          }), "Goods receipt and inspection report recorded.")}>Record receipt</Button>
        </div>
      </Section>

      <Section title="Private procurement documents and supporting files" description="Upload tenant-private evidence, supporting documents, supplier correspondence records, and generate institution-branded PDFs for printing.">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Attachment record"><SelectInput className={inputStyle} value={attachmentEntity} onChange={(event) => setAttachmentEntity(event.target.value)}><option value="">Choose record</option>
            {workspace?.plans.map((item) => <option key={`plan-${item.id}`} value={`plan:${item.id}`}>Plan · {item.plan_number}</option>)}
            {requisitions.map((item) => <option key={`req-${item.id}`} value={`requisition:${item.id}`}>Requisition · {item.requisition_number}</option>)}
            {rfqs.map((item) => <option key={`rfq-${item.id}`} value={`rfq:${item.id}`}>RFQ · {item.rfq_number}</option>)}
            {rfqs.flatMap((rfq) => rfq.quotations.map((item) => <option key={`quote-${item.id}`} value={`quotation:${item.id}`}>Quotation · {item.quotation_reference}</option>))}
            {orders.map((item) => <option key={`order-${item.id}`} value={`purchase_order:${item.id}`}>Order · {item.order_number}</option>)}
            {orders.flatMap((order) => order.receipts.map((receipt) => <option key={`receipt-${receipt.id}`} value={`goods_receipt:${receipt.id}`}>Goods receipt · {receipt.receipt_number}</option>))}
            {suppliers.map((item) => <option key={`supplier-${item.id}`} value={`supplier:${item.id}`}>Supplier · {item.name}</option>)}
          </SelectInput></Field>
          <Field label="Upload file"><TextInput className={inputStyle} type="file" disabled={!attachmentEntity} accept=".pdf,.jpg,.jpeg,.png,.webp,.txt,.docx,.xlsx" onChange={(event) => {
            registerFile(event.target.files?.[0]);
            event.currentTarget.value = "";
          }} /></Field>
        </div>
        <div className="space-y-2">
          {workspace?.attachments.map((attachment) => <div key={attachment.id} className="flex flex-wrap justify-between gap-2 rounded border p-2 text-sm">
            <span>{attachment.file_name} · {attachment.entity_type} · {(Number(attachment.size_bytes) / 1024).toFixed(1)} KB</span>
            <button className={documentStyle} onClick={async () => {
              setFileError(null);
              const popup = window.open("about:blank", "_blank");
              if (!popup) {
                setFileError("Allow pop-ups to open the private procurement file.");
                return;
              }
              try {
                const url = await getProcurementAttachmentUrl(tenantId, attachment.storage_path);
                popup.location.replace(url);
              } catch (error) {
                popup.close();
                setFileError(error instanceof Error ? error.message : "The private file could not be opened.");
              }
            }}>Open private link</button>
          </div>)}
        </div>
        <div className="grid gap-3 border-t pt-4 md:grid-cols-3">
          <Field label="Supplier correspondence"><SelectInput className={inputStyle} value={correspondenceSupplierId} onChange={(event) => setCorrespondenceSupplierId(event.target.value)}><option value="">Choose supplier</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</SelectInput></Field>
          <Field label="Correspondence reference"><TextInput className={inputStyle} value={correspondenceReference} onChange={(event) => setCorrespondenceReference(event.target.value)} /></Field>
          <Field label="Message / correspondence"><TextInput className={inputStyle} value={correspondenceBody} onChange={(event) => setCorrespondenceBody(event.target.value)} /></Field>
        </div>
        <Button type="button" disabled={!correspondenceSupplierId || correspondenceBody.trim().length < 3} onClick={() => {
          const supplier = suppliers.find((item) => item.id === correspondenceSupplierId);
          if (!supplier) return;
          generateDocument("supplier_correspondence", "Supplier Correspondence", correspondenceReference || supplier.name, "supplier", supplier.id, {
            supplier: supplier.name, contact: supplier.contact_person, email: supplier.email,
            reference: correspondenceReference, message: correspondenceBody,
          });
        }}>Save and generate correspondence PDF</Button>
        <p className="text-xs text-slate-500">PDF and print actions are available on plans, requisitions, RFQs, quotation comparisons, committee minutes, purchase orders/LPOs, and goods receipts. Generated document snapshots remain in the audit workspace.</p>
        {workspace?.generated_documents.length ? <p className="text-xs text-slate-500">{workspace.generated_documents.length} procurement document snapshots recorded.</p> : null}
      </Section>
    </div>
  );
}

function OrderCard({
  order,
  tenantId,
  actionPending,
  onRun,
  onGenerate,
  decisionNotes,
  setDecisionNotes,
  dispatchReference,
  setDispatchReference,
  onReceive,
  onComplete,
}: {
  order: ProcurementOrder;
  tenantId: string;
  actionPending: boolean;
  onRun: (action: () => Promise<unknown>, success: string) => void;
  onGenerate: (documentType: string, title: string, reference: string, entityType: string, entityId: string, snapshot: Record<string, unknown>) => void;
  decisionNotes: string;
  setDecisionNotes: (value: string) => void;
  dispatchReference: string;
  setDispatchReference: (value: string) => void;
  onReceive: () => void;
  onComplete: () => void;
}) {
  const isComplete = order.lines.every((line) => Number(line.quantity_received) >= Number(line.quantity));
  return (
    <div className="rounded border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span><strong>{order.order_number} ({order.order_type})</strong> · {order.supplier_name} · {formatKes(Number(order.total_kes))} · delivery {order.delivery_date} <Badge tone={order.status === "approved" || order.status === "received" || order.status === "completed" ? "success" : order.status === "rejected" ? "danger" : "warning"}>{order.status}</Badge></span>
        <button className="text-xs text-blue-700 underline" onClick={() => onGenerate(order.order_type === "LPO" ? "lpo" : "purchase_order", order.order_type === "LPO" ? "Local Purchase Order" : "Purchase Order", order.order_number, "purchase_order", order.id, { ...order, lines: order.lines })}>PDF / print</button>
      </div>
      <p className="mt-1 text-xs text-slate-500">{order.delivery_address} · {order.delivery_terms} · {order.payment_terms}{order.dispatch_reference ? ` · Dispatch ${order.dispatch_reference}` : ""}</p>
      {order.status === "pending_approval" && <div className="mt-2 flex flex-wrap gap-2">
        <TextInput aria-label="Order decision notes" placeholder="Rejection reason" value={decisionNotes} onChange={(event) => setDecisionNotes(event.target.value)} />
        <Button size="sm" disabled={actionPending} onClick={() => onRun(() => decideProcurementOrder({ tenantId, orderId: order.id, approve: true, notes: "" }), "Order approved.")}>Approve order</Button>
        <Button size="sm" variant="outline" disabled={actionPending || decisionNotes.trim().length < 3} onClick={() => onRun(() => decideProcurementOrder({ tenantId, orderId: order.id, approve: false, notes: decisionNotes }), "Order rejected.")}>Reject</Button>
      </div>}
      {order.status === "approved" && <div className="mt-2 flex gap-2">
        <TextInput aria-label="Dispatch reference" placeholder="Dispatch reference" value={dispatchReference} onChange={(event) => setDispatchReference(event.target.value)} />
        <Button size="sm" disabled={actionPending || dispatchReference.trim().length < 2} onClick={() => onRun(() => dispatchProcurementOrder({ tenantId, orderId: order.id, reference: dispatchReference }), "Order dispatch recorded.")}>Record dispatch</Button>
      </div>}
      {["approved","dispatched","partially_received"].includes(order.status) && <Button size="sm" variant="outline" className="mt-2" onClick={onReceive}>Receive / inspect</Button>}
      {order.status === "received" && isComplete && <Button size="sm" className="mt-2" onClick={onComplete}>Mark procurement complete</Button>}
      {order.status === "completed" && <button className="ml-3 text-xs text-blue-700 underline" onClick={() => onGenerate("procurement_completion", "Procurement Completion Report", order.order_number, "purchase_order", order.id, { ...order, lines: order.lines, receipts: order.receipts })}>Completion report PDF / print</button>}
      {order.receipts.map((receipt) => <div key={receipt.id} className="mt-2 rounded bg-slate-50 p-2 text-xs">
        {receipt.receipt_number} · delivery note {receipt.delivery_note_number ?? "—"} · {receipt.received_on} · {receipt.status} · {receipt.inspection_report}
        <button className="ml-3 text-blue-700 underline" onClick={() => onGenerate("goods_received_note", "Goods Received Note", receipt.receipt_number, "goods_receipt", receipt.id, { ...receipt })}>GRN PDF / print</button>
        <button className="ml-3 text-blue-700 underline" onClick={() => onGenerate("inspection_report", "Inspection and Acceptance Report", receipt.receipt_number, "goods_receipt", receipt.id, { ...receipt })}>Inspection PDF</button>
      </div>)}
    </div>
  );
}
