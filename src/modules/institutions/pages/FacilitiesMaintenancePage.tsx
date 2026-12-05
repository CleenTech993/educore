import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, ClipboardList, HardHat, Wrench } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  KpiCard,
  Label,
  Select,
} from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe, formatKes } from "../../../shared/utilities/cn";
import {
  createFacilityServiceRequest,
  createFacilityWorkOrder,
  getFacilitiesMaintenanceDashboard,
  recordFacilityInspection,
  submitFacilityMaterialIssue,
  updateFacilityWorkOrder,
  type FacilityInspectionRow,
  type FacilityServiceRequestRow,
  type FacilityWorkOrderHistoryRow,
  type FacilityWorkOrderMaterialRow,
  type FacilityWorkOrderRow,
} from "../services/facilitiesMaintenanceService";

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "The facilities operation failed.";
}

export function FacilitiesMaintenancePage() {
  const { session, can, moduleActive } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const [activeWorkspace, setActiveWorkspace] = useState<
    "overview" | "requests" | "inspections" | "work-orders" | "materials" | "history"
  >("overview");
  const [pending, setPending] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [facilityId, setFacilityId] = useState("");
  const [requestType, setRequestType] = useState<FacilityServiceRequestRow["request_type"]>("repair");
  const [requestPriority, setRequestPriority] = useState<FacilityServiceRequestRow["priority"]>("normal");
  const [requestDescription, setRequestDescription] = useState("");

  const [inspectionRequestId, setInspectionRequestId] = useState("");
  const [inspectionStaffId, setInspectionStaffId] = useState("");
  const [riskLevel, setRiskLevel] = useState<FacilityInspectionRow["risk_level"]>("medium");
  const [conditionSummary, setConditionSummary] = useState("");
  const [inspectionFindings, setInspectionFindings] = useState("");
  const [recommendation, setRecommendation] = useState("");

  const [workOrderRequestId, setWorkOrderRequestId] = useState("");
  const [workOrderStaffId, setWorkOrderStaffId] = useState("");
  const [scheduledFor, setScheduledFor] = useState("");
  const [estimatedCost, setEstimatedCost] = useState("0");
  const [openingNote, setOpeningNote] = useState("");
  const [selectedWorkOrderId, setSelectedWorkOrderId] = useState("");
  const [workOrderStatus, setWorkOrderStatus] = useState<FacilityWorkOrderRow["status"]>("assigned");
  const [workOrderAssignedStaffId, setWorkOrderAssignedStaffId] = useState("");
  const [actualCost, setActualCost] = useState("");
  const [completionNote, setCompletionNote] = useState("");

  const [materialWorkOrderId, setMaterialWorkOrderId] = useState("");
  const [materialItemId, setMaterialItemId] = useState("");
  const [materialQuantity, setMaterialQuantity] = useState("1");
  const [materialUnitCost, setMaterialUnitCost] = useState("0");
  const [materialReason, setMaterialReason] = useState("");

  const dashboardQuery = useQuery({
    queryKey: ["facilities-maintenance-dashboard", tenantId],
    queryFn: () => getFacilitiesMaintenanceDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const dashboard = dashboardQuery.data;
  const requests = dashboard?.requests ?? [];
  const workOrders = dashboard?.work_orders ?? [];
  const openRequests = requests.filter((request) =>
    !["completed", "cancelled"].includes(request.status)
  ).length;
  const activeWorkOrders = workOrders.filter((order) =>
    ["open", "assigned", "in_progress"].includes(order.status)
  ).length;
  const inProgressWorkOrders = workOrders.filter((order) => order.status === "in_progress").length;
  const completedWorkOrders = workOrders.filter((order) => order.status === "completed").length;
  const canIssueMaterials = can("inventory.manage") && moduleActive("inventory");

  const runAction = async (action: () => Promise<unknown>, successMessage: string) => {
    if (pending) return;
    setPending(true);
    setOperationError(null);
    setFeedback(null);
    try {
      await action();
      await dashboardQuery.refetch();
      setFeedback(successMessage);
    } catch (actionError) {
      setOperationError(messageFromError(actionError));
    } finally {
      setPending(false);
    }
  };

  const requestColumns: ColumnDef<FacilityServiceRequestRow>[] = [
    { key: "facility", header: "Facility", render: (row) => <span>{row.facility_name}<span className="block text-xs text-slate-500">{row.campus_name} · {row.facility_code}</span></span> },
    { key: "type", header: "Request", render: (row) => <span className="capitalize">{row.request_type}<span className="block text-xs text-slate-500">{row.description}</span></span> },
    { key: "priority", header: "Priority", render: (row) => <Badge tone={row.priority === "urgent" || row.priority === "high" ? "danger" : "neutral"}>{row.priority}</Badge> },
    { key: "inspection", header: "Latest inspection", render: (row) => row.latest_inspection ? <span>{row.latest_inspection.risk_level}<span className="block text-xs text-slate-500">{row.latest_inspection.condition_summary}</span></span> : "Not inspected" },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "completed" ? "success" : row.status === "cancelled" ? "neutral" : "info"}>{row.status.replace(/_/g, " ")}</Badge> },
    { key: "reported", header: "Reported", render: (row) => formatDateKe(row.reported_at) },
  ];

  const workOrderColumns: ColumnDef<FacilityWorkOrderRow>[] = [
    { key: "number", header: "Work order", render: (row) => <span className="font-mono">{row.work_order_number}<span className="block text-xs text-slate-500">{row.facility_code} · {row.facility_name}</span></span> },
    { key: "task", header: "Request / Priority", render: (row) => <span className="capitalize">{row.request_type} · {row.priority}<span className="block text-xs text-slate-500">{row.request_description}</span></span> },
    { key: "technician", header: "Technician", render: (row) => row.assigned_staff_name || "Unassigned" },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "completed" ? "success" : row.status === "cancelled" ? "neutral" : row.status === "in_progress" ? "info" : "warning"}>{row.status.replace(/_/g, " ")}</Badge> },
    { key: "schedule", header: "Schedule", render: (row) => row.scheduled_for ? formatDateKe(row.scheduled_for) : "Unscheduled" },
    { key: "cost", header: "Estimate / Actual", render: (row) => `${formatKes(row.estimated_cost_kes)} / ${row.actual_cost_kes === null ? "—" : formatKes(row.actual_cost_kes)}` },
    { key: "complete", header: "Completed", render: (row) => row.completed_at ? formatDateKe(row.completed_at) : "—" },
  ];

  const historyColumns: ColumnDef<FacilityWorkOrderHistoryRow>[] = [
    { key: "order", header: "Work order", render: (row) => <span className="font-mono">{row.work_order_number}</span> },
    { key: "status", header: "Status", render: (row) => <Badge>{row.status.replace(/_/g, " ")}</Badge> },
    { key: "staff", header: "Technician", render: (row) => row.assigned_staff_name || "Unassigned" },
    { key: "note", header: "Service note", render: (row) => row.note },
    { key: "cost", header: "Recorded cost", render: (row) => row.cost_kes === null ? "—" : formatKes(row.cost_kes) },
    { key: "date", header: "Date", render: (row) => formatDateKe(row.created_at) },
  ];

  const materialColumns: ColumnDef<FacilityWorkOrderMaterialRow>[] = [
    { key: "order", header: "Work order", render: (row) => <span className="font-mono">{row.work_order_number}</span> },
    { key: "item", header: "Inventory item", render: (row) => `${row.item_code} · ${row.item_name}` },
    { key: "quantity", header: "Requested / Issued", render: (row) => `${row.quantity_requested} / ${row.quantity_issued ?? "—"} ${row.unit_of_measure}` },
    { key: "cost", header: "Unit cost", render: (row) => formatKes(row.unit_cost_kes) },
    { key: "total", header: "Material cost", render: (row) => formatKes(row.material_cost_kes) },
    { key: "status", header: "Issue approval", render: (row) => <Badge tone={row.status === "issued" ? "success" : row.status === "pending" ? "warning" : "neutral"}>{row.status}</Badge> },
    { key: "date", header: "Requested", render: (row) => formatDateKe(row.recorded_at) },
  ];

  return (
    <ModuleGate moduleCode="institutions" requiredPermission="institution.structure.manage" moduleTitle="Facilities & Maintenance">
      <div className="space-y-6">
        <header>
          <h1 className="text-xl font-bold">Facilities & Maintenance</h1>
          <p className="text-xs text-slate-500">Log service requests, perform inspections, assign technicians, control work orders, record approved materials, and report completion costs.</p>
        </header>

        {operationError && <ErrorState error={operationError} />}
        {feedback && <SuccessBanner message={feedback} />}
        {dashboardQuery.isError && <ErrorState error={messageFromError(dashboardQuery.error)} />}
        {dashboardQuery.isLoading ? <LoadingState message="Loading facilities maintenance records..." /> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard title="Facilities" value={dashboard?.facilities.length ?? 0} icon={<HardHat className="h-4 w-4" />} />
              <KpiCard title="Open Requests" value={openRequests} icon={<ClipboardList className="h-4 w-4" />} />
              <KpiCard title="Active Work Orders" value={activeWorkOrders} icon={<Wrench className="h-4 w-4" />} />
              <KpiCard title="Completed Work Orders" value={completedWorkOrders} icon={<ClipboardCheck className="h-4 w-4" />} />
            </div>

            <div className="sticky top-14 z-10 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex min-w-max gap-2" role="group" aria-label="Facilities workspaces">
                {([
                  ["overview", "Overview"],
                  ["requests", "Service requests"],
                  ["inspections", "Inspections"],
                  ["work-orders", "Work orders"],
                  ["materials", "Materials"],
                  ["history", "Service history"],
                ] as const).map(([workspace, label]) => (
                  <Button
                    key={workspace}
                    type="button"
                    size="sm"
                    variant={activeWorkspace === workspace ? "default" : "outline"}
                    aria-pressed={activeWorkspace === workspace}
                    onClick={() => setActiveWorkspace(workspace)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
            </div>

            <section hidden={activeWorkspace !== "overview"} className="space-y-6">
            <Card>
              <CardHeader><CardTitle>Facilities</CardTitle><CardDescription>Maintenance work is linked to an institution-registered facility.</CardDescription></CardHeader>
              <CardContent><DataTable data={dashboard?.facilities ?? []} columns={[
                { key: "code", header: "Code", render: (facility) => <span className="font-mono">{facility.code}</span> },
                { key: "name", header: "Facility", render: (facility) => facility.name },
                { key: "campus", header: "Campus", render: (facility) => facility.campus_name },
                { key: "type", header: "Type", render: (facility) => <Badge tone="info">{facility.facility_type.replace(/_/g, " ")}</Badge> },
                { key: "capacity", header: "Capacity", render: (facility) => facility.capacity },
                { key: "status", header: "Status", render: (facility) => facility.is_active ? "Active" : "Inactive" },
              ]} exportFilename="facilities.csv" /></CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "requests"}>
            <Card>
              <CardHeader><CardTitle>Service requests</CardTitle><CardDescription>Report repairs, inspections, preventive work, safety, cleaning, or other facility needs.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => createFacilityServiceRequest(tenantId, {
                    facilityId, requestType, priority: requestPriority, description: requestDescription,
                  }), "Facility service request recorded.");
                }}>
                  <div className="space-y-1"><Label htmlFor="facility-request-facility">Facility</Label><Select id="facility-request-facility" value={facilityId} onChange={(event) => setFacilityId(event.target.value)} required><option value="">Select facility</option>{(dashboard?.facilities ?? []).filter((facility) => facility.is_active).map((facility) => <option key={facility.id} value={facility.id}>{facility.code} · {facility.name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-request-type">Request type</Label><Select id="facility-request-type" value={requestType} onChange={(event) => setRequestType(event.target.value as FacilityServiceRequestRow["request_type"])}><option value="repair">Repair</option><option value="inspection">Inspection</option><option value="preventive">Preventive maintenance</option><option value="safety">Safety</option><option value="cleaning">Cleaning</option><option value="other">Other</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-request-priority">Priority</Label><Select id="facility-request-priority" value={requestPriority} onChange={(event) => setRequestPriority(event.target.value as FacilityServiceRequestRow["priority"])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-request-description">Request details</Label><Input id="facility-request-description" value={requestDescription} onChange={(event) => setRequestDescription(event.target.value)} required maxLength={2000} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !dashboard?.facilities.some((facility) => facility.is_active)}>Record request</Button>
                </form>
                <DataTable data={requests} columns={requestColumns} exportFilename="facility-service-requests.csv" />
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "inspections"}>
            <Card>
              <CardHeader><CardTitle>Inspection records</CardTitle><CardDescription>Record condition, risk, findings, and corrective recommendations before authorizing a work order.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => recordFacilityInspection(tenantId, {
                    serviceRequestId: inspectionRequestId,
                    riskLevel,
                    conditionSummary,
                    findings: inspectionFindings,
                    recommendation,
                    inspectedByStaffId: inspectionStaffId || null,
                  }), "Facility inspection recorded.");
                }}>
                  <div className="space-y-1"><Label htmlFor="facility-inspection-request">Open request</Label><Select id="facility-inspection-request" value={inspectionRequestId} onChange={(event) => setInspectionRequestId(event.target.value)} required><option value="">Select request</option>{requests.filter((request) => ["reported", "inspected"].includes(request.status)).map((request) => <option key={request.id} value={request.id}>{request.facility_code} · {request.description.slice(0, 60)}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-inspector">Inspector</Label><Select id="facility-inspector" value={inspectionStaffId} onChange={(event) => setInspectionStaffId(event.target.value)}><option value="">Signed-in user</option>{(dashboard?.staff ?? []).map((staff) => <option key={staff.id} value={staff.id}>{staff.staff_number} · {staff.first_name} {staff.last_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-risk">Risk level</Label><Select id="facility-risk" value={riskLevel} onChange={(event) => setRiskLevel(event.target.value as FacilityInspectionRow["risk_level"])}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="critical">Critical</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-condition">Condition summary</Label><Input id="facility-condition" value={conditionSummary} onChange={(event) => setConditionSummary(event.target.value)} required maxLength={2000} /></div>
                  <div className="space-y-1"><Label htmlFor="facility-findings">Inspection findings</Label><Input id="facility-findings" value={inspectionFindings} onChange={(event) => setInspectionFindings(event.target.value)} required maxLength={4000} /></div>
                  <div className="space-y-1"><Label htmlFor="facility-recommendation">Recommendation</Label><Input id="facility-recommendation" value={recommendation} onChange={(event) => setRecommendation(event.target.value)} required maxLength={2000} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !requests.some((request) => ["reported", "inspected"].includes(request.status))}>Save inspection</Button>
                </form>
                <DataTable data={dashboard?.inspections ?? []} columns={[
                  { key: "facility", header: "Facility", render: (row) => `${row.facility_code} · ${row.facility_name}` },
                  { key: "risk", header: "Risk", render: (row) => <Badge tone={row.risk_level === "critical" || row.risk_level === "high" ? "danger" : "neutral"}>{row.risk_level}</Badge> },
                  { key: "condition", header: "Condition", render: (row) => row.condition_summary },
                  { key: "findings", header: "Findings", render: (row) => row.findings },
                  { key: "recommendation", header: "Recommendation", render: (row) => row.recommendation },
                  { key: "date", header: "Inspected", render: (row) => formatDateKe(row.inspected_at) },
                ]} exportFilename="facility-inspections.csv" />
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "work-orders"}>
            <Card>
              <CardHeader><CardTitle>Work orders &amp; completion reports</CardTitle><CardDescription>Only inspected requests can become work orders. Work order status changes and completion notes are retained in service history.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-5" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => createFacilityWorkOrder(tenantId, {
                    serviceRequestId: workOrderRequestId,
                    assignedStaffId: workOrderStaffId || null,
                    scheduledFor: scheduledFor || null,
                    estimatedCostKes: Number(estimatedCost),
                    openingNote,
                  }), "Facility work order created.");
                }}>
                  <div className="space-y-1"><Label htmlFor="facility-work-order-request">Inspected request</Label><Select id="facility-work-order-request" value={workOrderRequestId} onChange={(event) => setWorkOrderRequestId(event.target.value)} required><option value="">Select inspected request</option>{requests.filter((request) => request.status === "inspected").map((request) => <option key={request.id} value={request.id}>{request.facility_code} · {request.description.slice(0, 60)}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-work-order-technician">Assign technician</Label><Select id="facility-work-order-technician" value={workOrderStaffId} onChange={(event) => setWorkOrderStaffId(event.target.value)}><option value="">Unassigned</option>{(dashboard?.staff ?? []).map((staff) => <option key={staff.id} value={staff.id}>{staff.staff_number} · {staff.first_name} {staff.last_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-scheduled-date">Scheduled date</Label><Input id="facility-scheduled-date" type="date" value={scheduledFor} onChange={(event) => setScheduledFor(event.target.value)} /></div>
                  <div className="space-y-1"><Label htmlFor="facility-estimated-cost">Estimated cost (KES)</Label><Input id="facility-estimated-cost" type="number" min="0" step="0.01" value={estimatedCost} onChange={(event) => setEstimatedCost(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="facility-opening-note">Work scope</Label><Input id="facility-opening-note" value={openingNote} onChange={(event) => setOpeningNote(event.target.value)} required maxLength={2000} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !requests.some((request) => request.status === "inspected")}>Create work order</Button>
                </form>

                <DataTable data={workOrders} columns={workOrderColumns} exportFilename="facility-work-orders.csv" />
                <div className="grid gap-3 md:grid-cols-5">
                  <div className="space-y-1"><Label htmlFor="facility-work-order-select">Work order</Label><Select id="facility-work-order-select" value={selectedWorkOrderId} onChange={(event) => {
                    const selectedId = event.target.value;
                    setSelectedWorkOrderId(selectedId);
                    const order = workOrders.find((candidate) => candidate.id === selectedId);
                    if (order) {
                      setWorkOrderStatus(order.status === "open" ? "assigned" : order.status);
                      setWorkOrderAssignedStaffId(order.assigned_staff_id ?? "");
                    }
                  }}><option value="">Select active work order</option>{workOrders.filter((order) => ["open", "assigned", "in_progress"].includes(order.status)).map((order) => <option key={order.id} value={order.id}>{order.work_order_number} · {order.status}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-next-status">Next status</Label><Select id="facility-next-status" value={workOrderStatus} onChange={(event) => setWorkOrderStatus(event.target.value as FacilityWorkOrderRow["status"])}><option value="assigned">Assigned</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-update-technician">Technician</Label><Select id="facility-update-technician" value={workOrderAssignedStaffId} onChange={(event) => setWorkOrderAssignedStaffId(event.target.value)}><option value="">Keep current / unassigned</option>{(dashboard?.staff ?? []).map((staff) => <option key={staff.id} value={staff.id}>{staff.staff_number} · {staff.first_name} {staff.last_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="facility-actual-cost">Actual cost (KES)</Label><Input id="facility-actual-cost" type="number" min="0" step="0.01" value={actualCost} onChange={(event) => setActualCost(event.target.value)} /></div>
                  <div className="space-y-1"><Label htmlFor="facility-completion-note">Update / completion report</Label><Input id="facility-completion-note" value={completionNote} onChange={(event) => setCompletionNote(event.target.value)} required maxLength={2000} /></div>
                  <Button className="self-end" disabled={pending || !selectedWorkOrderId} onClick={() => void runAction(
                    () => updateFacilityWorkOrder(tenantId, {
                      workOrderId: selectedWorkOrderId,
                      status: workOrderStatus,
                      assignedStaffId: workOrderAssignedStaffId || null,
                      actualCostKes: actualCost === "" ? null : Number(actualCost),
                      note: completionNote,
                    }),
                    "Work order status and service history updated."
                  )}>Save work order</Button>
                </div>
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "materials"}>
            <Card>
              <CardHeader><CardTitle>Materials used</CardTitle><CardDescription>Material issues go through the store's configured stock-movement approval workflow. Inventory decreases only after final approval, and issued quantities are attached to the work order history.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                {canIssueMaterials ? (
                  <form className="grid gap-3 md:grid-cols-5" onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(() => submitFacilityMaterialIssue(tenantId, {
                      workOrderId: materialWorkOrderId,
                      inventoryItemId: materialItemId,
                      quantity: Number(materialQuantity),
                      unitCostKes: Number(materialUnitCost),
                      reason: materialReason,
                    }), "Material issue requested; stock changes after workflow approval.");
                  }}>
                    <div className="space-y-1"><Label htmlFor="facility-material-order">Work order</Label><Select id="facility-material-order" value={materialWorkOrderId} onChange={(event) => setMaterialWorkOrderId(event.target.value)} required><option value="">Select assigned work order</option>{workOrders.filter((order) => ["assigned", "in_progress"].includes(order.status)).map((order) => <option key={order.id} value={order.id}>{order.work_order_number} · {order.facility_name}</option>)}</Select></div>
                    <div className="space-y-1"><Label htmlFor="facility-material-item">Store item</Label><Select id="facility-material-item" value={materialItemId} onChange={(event) => setMaterialItemId(event.target.value)} required><option value="">Select inventory item</option>{(dashboard?.inventory_items ?? []).map((item) => <option key={item.id} value={item.id}>{item.item_code} · {item.name} ({item.quantity_on_hand} {item.unit_of_measure})</option>)}</Select></div>
                    <div className="space-y-1"><Label htmlFor="facility-material-quantity">Quantity</Label><Input id="facility-material-quantity" type="number" min="0.01" step="0.01" value={materialQuantity} onChange={(event) => setMaterialQuantity(event.target.value)} required /></div>
                    <div className="space-y-1"><Label htmlFor="facility-material-unit-cost">Unit cost (KES)</Label><Input id="facility-material-unit-cost" type="number" min="0" step="0.01" value={materialUnitCost} onChange={(event) => setMaterialUnitCost(event.target.value)} required /></div>
                    <div className="space-y-1"><Label htmlFor="facility-material-reason">Use / reason</Label><Input id="facility-material-reason" value={materialReason} onChange={(event) => setMaterialReason(event.target.value)} required maxLength={1500} /></div>
                    <Button type="submit" className="self-end" disabled={pending || !dashboard?.inventory_items.length}>Request materials</Button>
                  </form>
                ) : <p className="text-xs text-slate-500">Material issues must be submitted by a team member with `inventory.manage` and an active Inventory entitlement.</p>}
                <DataTable data={dashboard?.materials ?? []} columns={materialColumns} exportFilename="facility-material-issues.csv" />
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "history"}>
            <Card>
              <CardHeader><CardTitle>Service history</CardTitle><CardDescription>Chronological technician assignments, work status, completion notes, and costs.</CardDescription></CardHeader>
              <CardContent>
                <DataTable data={dashboard?.work_order_history ?? []} columns={historyColumns} exportFilename="facility-service-history.csv" />
                {inProgressWorkOrders > 0 && <p className="mt-3 text-xs text-slate-500">{inProgressWorkOrders} work order(s) currently in progress.</p>}
              </CardContent>
            </Card>
            </section>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
