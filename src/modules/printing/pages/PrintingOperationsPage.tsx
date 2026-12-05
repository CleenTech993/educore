import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Printer, ReceiptText, PackageCheck } from "lucide-react";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { DataTable } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes, formatDateKe } from "../../../shared/utilities/cn";
import {
  createPrintingJob,
  createPrintingServiceRate,
  getPrintingDashboard,
  linkPrintingStockIssue,
  updatePrintingServiceRate,
  updatePrintingJobStatus,
  type PrintingJobStatus,
  type PrintingServiceCode,
} from "../services/printingOperationsService";

export interface PrintingOperationsPageProps {
  tenantId: string;
  canManage: boolean;
}

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "The print room operation failed.";
}

export function PrintingOperationsPage({ tenantId, canManage }: PrintingOperationsPageProps) {
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [serviceCode, setServiceCode] = useState<PrintingServiceCode>("printing");
  const [rateDescription, setRateDescription] = useState("");
  const [rateUnit, setRateUnit] = useState("page");
  const [rateAmount, setRateAmount] = useState("");
  const [editingRateId, setEditingRateId] = useState("");
  const [editingRateAmount, setEditingRateAmount] = useState("");
  const [editingStockItemId, setEditingStockItemId] = useState("");
  const [editingStockPerUnit, setEditingStockPerUnit] = useState("0");
  const [editingRateActive, setEditingRateActive] = useState(true);
  const [inventoryItemId, setInventoryItemId] = useState("");
  const [stockPerUnit, setStockPerUnit] = useState("0");
  const [requester, setRequester] = useState("");
  const [requesterReference, setRequesterReference] = useState("");
  const [department, setDepartment] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [rateId, setRateId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [movementIds, setMovementIds] = useState<Record<string, string>>({});

  const dashboardQuery = useQuery({
    queryKey: ["printing-dashboard", tenantId],
    queryFn: () => getPrintingDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const dashboard = dashboardQuery.data;
  const runAction = async (action: () => Promise<unknown>, message: string) => {
    setPending(true);
    setErrorMessage(null);
    setFeedback(null);
    try {
      await action();
      await dashboardQuery.refetch();
      setFeedback(message);
    } catch (error) {
      setErrorMessage(messageFromError(error));
    } finally {
      setPending(false);
    }
  };
  const lineForJob = (jobId: string) => dashboard?.lines.filter((line) => line.job_id === jobId) ?? [];
  const allowedNextStatus = (status: PrintingJobStatus): PrintingJobStatus | null => ({
    submitted: "queued", queued: "in_progress", in_progress: "completed", completed: "collected",
    collected: null, cancelled: null,
  } as Record<PrintingJobStatus, PrintingJobStatus | null>)[status];

  return (
    <div className="space-y-6">
      <header><h1 className="text-xl font-bold">Printing, Photocopy & Reprographics</h1>
        <p className="text-sm text-slate-500">Job cards, configurable rates, status tracking, stationery stock requests and operational reports. Rates are not accounting revenue postings.</p></header>
      {errorMessage && <ErrorState error={errorMessage} />}
      {feedback && <SuccessBanner message={feedback} />}
      {dashboardQuery.isError && <ErrorState error={messageFromError(dashboardQuery.error)} />}
      {dashboardQuery.isLoading ? <LoadingState message="Loading print room records..." /> : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard title="Service Rates" value={dashboard?.rates.filter((rate) => rate.is_active).length ?? 0} icon={<ReceiptText className="h-4 w-4" />} />
            <KpiCard title="Open Jobs" value={dashboard?.jobs.filter((job) => ["submitted", "queued", "in_progress"].includes(job.status)).length ?? 0} icon={<ClipboardList className="h-4 w-4" />} />
            <KpiCard title="Jobs Completed" value={dashboard?.jobs.filter((job) => ["completed", "collected"].includes(job.status)).length ?? 0} icon={<Printer className="h-4 w-4" />} />
            <KpiCard title="Stock Requests" value={dashboard?.stock_requests.filter((request) => request.status === "requested").length ?? 0} icon={<PackageCheck className="h-4 w-4" />} />
          </div>
          {canManage && <Card><CardHeader><CardTitle>Configure service rate</CardTitle><CardDescription>Rates are snapshotted on each job. Optional stock mapping creates an issue request only after completion; inventory balances change only through approved stock movements.</CardDescription></CardHeader>
            <CardContent><form className="grid gap-3 md:grid-cols-6" onSubmit={(event) => {
              event.preventDefault();
              void runAction(() => createPrintingServiceRate(tenantId, {
                serviceCode, description: rateDescription, unit: rateUnit, rateKes: Number(rateAmount),
                inventoryItemId: inventoryItemId || null, stockQuantityPerUnit: inventoryItemId ? Number(stockPerUnit) : 0,
              }), "Service rate saved.");
              setRateDescription("");
            }}>
              <div className="space-y-1"><Label htmlFor="print-code">Service</Label><Select id="print-code" value={serviceCode} onChange={(e) => setServiceCode(e.target.value as PrintingServiceCode)}><option value="printing">Printing</option><option value="photocopy">Photocopy</option><option value="binding">Binding</option><option value="stationery">Stationery</option></Select></div>
              <div className="space-y-1"><Label htmlFor="print-description">Service description</Label><Input id="print-description" value={rateDescription} onChange={(e) => setRateDescription(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="print-unit">Unit</Label><Input id="print-unit" value={rateUnit} onChange={(e) => setRateUnit(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="print-rate">Rate (KES)</Label><Input id="print-rate" type="number" min="0" step="0.01" value={rateAmount} onChange={(e) => setRateAmount(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="print-stock-item">Inventory item</Label><Select id="print-stock-item" value={inventoryItemId} onChange={(e) => setInventoryItemId(e.target.value)}><option value="">No stock linkage</option>{(dashboard?.inventory_items ?? []).map((item) => <option key={item.id} value={item.id}>{item.item_code} · {item.name}</option>)}</Select></div>
              <div className="space-y-1"><Label htmlFor="print-stock-quantity">Stock per unit</Label><Input id="print-stock-quantity" type="number" min="0" step="0.0001" value={stockPerUnit} onChange={(e) => setStockPerUnit(e.target.value)} disabled={!inventoryItemId} /></div>
              <Button className="md:col-span-6" disabled={pending}>Save rate</Button>
            </form></CardContent>
          </Card>}
          {canManage && editingRateId && <Card><CardHeader><CardTitle>Update service rate</CardTitle><CardDescription>Existing jobs retain their recorded rate even when a service price changes.</CardDescription></CardHeader>
            <CardContent><form className="grid gap-3 md:grid-cols-5" onSubmit={(event) => {
              event.preventDefault();
              void runAction(() => updatePrintingServiceRate(tenantId, {
                rateId: editingRateId,
                rateKes: Number(editingRateAmount),
                inventoryItemId: editingStockItemId || null,
                stockQuantityPerUnit: editingStockItemId ? Number(editingStockPerUnit) : 0,
                isActive: editingRateActive,
              }), "Service rate updated.");
              setEditingRateId("");
            }}>
              <div className="space-y-1"><Label htmlFor="edit-rate-amount">Rate (KES)</Label><Input id="edit-rate-amount" type="number" min="0" step="0.01" value={editingRateAmount} onChange={(e) => setEditingRateAmount(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="edit-rate-stock-item">Inventory item</Label><Select id="edit-rate-stock-item" value={editingStockItemId} onChange={(e) => setEditingStockItemId(e.target.value)}><option value="">No stock linkage</option>{(dashboard?.inventory_items ?? []).map((item) => <option key={item.id} value={item.id}>{item.item_code} · {item.name}</option>)}</Select></div>
              <div className="space-y-1"><Label htmlFor="edit-rate-stock-quantity">Stock per unit</Label><Input id="edit-rate-stock-quantity" type="number" min="0" step="0.0001" value={editingStockPerUnit} onChange={(e) => setEditingStockPerUnit(e.target.value)} disabled={!editingStockItemId} /></div>
              <label className="flex items-center gap-2 self-end text-sm"><input type="checkbox" checked={editingRateActive} onChange={(e) => setEditingRateActive(e.target.checked)} /> Active</label>
              <Button disabled={pending}>Save rate changes</Button>
            </form></CardContent>
          </Card>}
          {canManage && <Card><CardHeader><CardTitle>Open job card</CardTitle><CardDescription>Each job may contain multiple service lines through the job API; this form creates a single line for quick counter service.</CardDescription></CardHeader>
            <CardContent><form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => {
              event.preventDefault();
              void runAction(() => createPrintingJob(tenantId, {
                requesterName: requester, requesterReference, departmentName: department, description: jobDescription,
                lines: [{ rate_id: rateId, quantity: Number(quantity) }],
              }), "Print job card opened.");
              setRequester("");
            }}>
              <div className="space-y-1"><Label htmlFor="print-requester">Requester</Label><Input id="print-requester" value={requester} onChange={(e) => setRequester(e.target.value)} required /></div>
              <div className="space-y-1"><Label htmlFor="print-reference">Reference</Label><Input id="print-reference" value={requesterReference} onChange={(e) => setRequesterReference(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="print-department">Department</Label><Input id="print-department" value={department} onChange={(e) => setDepartment(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="print-job-description">Job details</Label><Input id="print-job-description" value={jobDescription} onChange={(e) => setJobDescription(e.target.value)} /></div>
              <div className="space-y-1"><Label htmlFor="print-job-rate">Service rate</Label><Select id="print-job-rate" value={rateId} onChange={(e) => setRateId(e.target.value)} required><option value="">Select service</option>{(dashboard?.rates ?? []).filter((rate) => rate.is_active).map((rate) => <option key={rate.id} value={rate.id}>{rate.service_code} · {rate.description} ({formatKes(rate.rate_kes)}/{rate.unit})</option>)}</Select></div>
              <div className="space-y-1"><Label htmlFor="print-job-quantity">Quantity</Label><Input id="print-job-quantity" type="number" min="0.01" step="0.01" value={quantity} onChange={(e) => setQuantity(e.target.value)} required /></div>
              <Button className="md:col-span-3" disabled={pending || !dashboard?.rates.some((rate) => rate.is_active)}>Open job card</Button>
            </form></CardContent>
          </Card>}
          <Card><CardHeader><CardTitle>Service catalogue & job cards</CardTitle><CardDescription>Job totals use rate values captured when submitted.</CardDescription></CardHeader>
            <CardContent className="space-y-5">
              <DataTable data={dashboard?.rates ?? []} columns={[
                { key: "service", header: "Service", render: (rate) => <span className="capitalize">{rate.service_code}<span className="block text-xs text-slate-500">{rate.description}</span></span> },
                { key: "unit", header: "Unit", render: (rate) => rate.unit },
                { key: "rate", header: "Rate", render: (rate) => formatKes(rate.rate_kes) },
                { key: "stock", header: "Stock linkage", render: (rate) => rate.inventory_item_id ? `${rate.stock_quantity_per_unit} / ${rate.unit}` : "None" },
                { key: "active", header: "Status", render: (rate) => rate.is_active ? "Active" : "Inactive" },
                { key: "edit", header: "Configure", render: (rate) => canManage ? <Button size="sm" variant="outline" onClick={() => {
                  setEditingRateId(rate.id);
                  setEditingRateAmount(String(rate.rate_kes));
                  setEditingStockItemId(rate.inventory_item_id ?? "");
                  setEditingStockPerUnit(String(rate.stock_quantity_per_unit));
                  setEditingRateActive(rate.is_active);
                }}>Edit</Button> : "—" },
              ]} exportFilename="printing-service-rates.csv" />
              <DataTable data={dashboard?.jobs ?? []} columns={[
                { key: "number", header: "Job card", render: (job) => <span className="font-mono">{job.job_number}<span className="block text-xs text-slate-500">{job.requester_name} · {job.department_name ?? "General"}</span></span> },
                { key: "services", header: "Services", render: (job) => lineForJob(job.id).map((line) => `${line.description} × ${line.quantity}`).join(", ") || "—" },
                { key: "amount", header: "Operational total", render: (job) => formatKes(job.total_amount_kes) },
                { key: "status", header: "Status", render: (job) => <Badge tone={job.status === "completed" || job.status === "collected" ? "success" : "info"}>{job.status}</Badge> },
                { key: "date", header: "Submitted", render: (job) => formatDateKe(job.submitted_at) },
                { key: "action", header: "Next action", render: (job) => {
                  const next = allowedNextStatus(job.status);
                  return canManage && next ? <Button size="sm" disabled={pending} onClick={() => void runAction(() => updatePrintingJobStatus(tenantId, job.id, next), `Job ${next}.`)}>{next.replace("_", " ")}</Button> : "—";
                } },
              ]} exportFilename="printing-job-cards.csv" />
            </CardContent>
          </Card>
          <Card><CardHeader><CardTitle>Stock issue accountability</CardTitle><CardDescription>Finishing a job records a stock request. A stockkeeper links it to the separately approved inventory issue; no inventory balance is changed by the print job.</CardDescription></CardHeader>
            <CardContent><DataTable data={dashboard?.stock_requests ?? []} columns={[
              { key: "job", header: "Job", render: (request) => dashboard?.jobs.find((job) => job.id === request.job_id)?.job_number ?? "—" },
              { key: "item", header: "Item", render: (request) => dashboard?.inventory_items.find((item) => item.id === request.inventory_item_id)?.name ?? request.inventory_item_id },
              { key: "quantity", header: "Requested", render: (request) => request.quantity_requested },
              { key: "status", header: "Status", render: (request) => <Badge>{request.status}</Badge> },
              { key: "movement", header: "Approved movement ID", render: (request) => request.stock_movement_id ?? "Pending stockkeeper issue" },
            ]} exportFilename="printing-stock-requests.csv" />
              {canManage && (dashboard?.stock_requests ?? []).some((request) => request.status === "requested") && <div className="mt-4 grid gap-2 md:grid-cols-3">
                <Select aria-label="Pending printing stock request" id="printing-stock-request" defaultValue=""><option value="">Select request</option>{dashboard?.stock_requests.filter((request) => request.status === "requested").map((request) => <option key={request.id} value={request.id}>{dashboard.jobs.find((job) => job.id === request.job_id)?.job_number} · {request.quantity_requested}</option>)}</Select>
                <Input aria-label="Approved stock movement ID" placeholder="Approved stock movement UUID" onChange={(e) => setMovementIds((current) => ({ ...current, selected: e.target.value }))} />
                <Button disabled={pending} onClick={() => {
                  const requestElement = document.getElementById("printing-stock-request") as HTMLSelectElement | null;
                  if (requestElement?.value && movementIds.selected) {
                    void runAction(() => linkPrintingStockIssue(tenantId, requestElement.value, movementIds.selected), "Approved stock issue linked.");
                  }
                }}>Link approved stock issue</Button>
              </div>}
            </CardContent>
          </Card>
          <Card><CardHeader><CardTitle>Monthly operations report</CardTitle><CardDescription>Job counts and captured service value are operational reports, not general-ledger revenue.</CardDescription></CardHeader>
            <CardContent><DataTable data={dashboard?.monthly_jobs ?? []} columns={[
              { key: "month", header: "Month", render: (row) => row.month },
              { key: "count", header: "Jobs", render: (row) => row.job_count },
              { key: "value", header: "Operational value", render: (row) => formatKes(row.operational_value_kes) },
            ]} exportFilename="printing-monthly-operations.csv" /></CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
