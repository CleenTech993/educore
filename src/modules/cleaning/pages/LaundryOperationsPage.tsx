import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  createLaundryBatch,
  createLaundryRequest,
  getLaundryDashboard,
  recordLaundryLinenMovement,
  setLaundryChargeRate,
  updateLaundryBatchStatus,
  updateLaundryRequestStatus,
  type LaundryRequest,
} from "../services/cleaningLaundryService";

interface LaundryOperationsPageProps {
  tenantId: string;
  canManage: boolean;
}

const fieldClass = "mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm";
const textClass = `${fieldClass} min-h-20 py-2`;
const labelClass = "block text-xs font-medium text-slate-700";

function message(error: unknown): string {
  return error instanceof Error ? error.message : "The laundry operation failed.";
}

export function LaundryOperationsPage({ tenantId, canManage }: LaundryOperationsPageProps) {
  const query = useQuery({
    queryKey: ["laundry-dashboard", tenantId],
    queryFn: () => getLaundryDashboard(tenantId),
    enabled: Boolean(tenantId),
    retry: false,
  });
  const data = query.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedRateId, setSelectedRateId] = useState("");
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [selectedBatchId, setSelectedBatchId] = useState("");
  const [movementRequestId, setMovementRequestId] = useState("");
  const [movementBatchId, setMovementBatchId] = useState("");
  const [movementItemId, setMovementItemId] = useState("");
  const [rateCode, setRateCode] = useState("");
  const [rateDescription, setRateDescription] = useState("");
  const [rateAmount, setRateAmount] = useState("");
  const [rateActive, setRateActive] = useState(true);

  const selectedRate = data?.charge_rates.find((rate) => rate.id === selectedRateId);
  useEffect(() => {
    if (selectedRate) {
      setRateCode(selectedRate.code);
      setRateDescription(selectedRate.description);
      setRateAmount(String(selectedRate.amount_kes));
      setRateActive(selectedRate.is_active);
    } else {
      setRateCode("");
      setRateDescription("");
      setRateAmount("");
      setRateActive(true);
    }
  }, [selectedRate]);

  const perform = async (action: () => Promise<unknown>, success: string) => {
    if (!canManage || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      await query.refetch();
      setNotice(success);
    } catch (actionError) {
      setError(message(actionError));
    } finally {
      setBusy(false);
    }
  };
  const requests = data?.requests ?? [];
  const batches = data?.batches ?? [];
  const openRequests = requests.filter((request) => ["received", "sorted"].includes(request.status));
  const requestStatusValues: LaundryRequest["status"][] = ["received", "sorted", "processing", "ready", "returned", "cancelled"];

  return (
    <main className="space-y-6 p-5">
      <header>
        <h1 className="text-xl font-bold">Laundry Operations</h1>
        <p className="mt-1 text-sm text-slate-600">Track laundry requests, batches, linen issues and returns, damage, missing items and configurable charges.</p>
        {!canManage && <p className="mt-1 text-xs text-slate-500">Read-only access.</p>}
      </header>
      {error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {query.isError && <p role="alert" className="text-sm text-red-700">{message(query.error)}</p>}
      {query.isLoading ? <p>Loading laundry records…</p> : (
        <>
          <section className="grid gap-4 lg:grid-cols-3">
            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault(); const form = new FormData(event.currentTarget);
              void perform(() => createLaundryRequest(tenantId, {
                requesterName: String(form.get("requesterName") || ""),
                requesterType: form.get("requesterType") as LaundryRequest["requester_type"],
                itemsSummary: String(form.get("itemsSummary") || ""),
                quantity: Number(form.get("quantity")),
                dueDate: String(form.get("dueDate") || "") || null,
                chargeRateId: String(form.get("chargeRateId") || "") || null,
              }), "Laundry request created.");
              event.currentTarget.reset();
            }}>
              <h2 className="font-semibold">New laundry request</h2>
              <label className={labelClass}>Requester name<input required name="requesterName" className={fieldClass} /></label>
              <label className={labelClass}>Requester type<select name="requesterType" className={fieldClass}>
                <option value="student">Student</option><option value="staff">Staff</option><option value="department">Department</option><option value="other">Other</option>
              </select></label>
              <label className={labelClass}>Items description<textarea required minLength={3} name="itemsSummary" className={textClass} placeholder="Linen/item description" /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className={labelClass}>Quantity<input required type="number" min="1" name="quantity" className={fieldClass} /></label>
                <label className={labelClass}>Due date<input type="date" name="dueDate" className={fieldClass} /></label>
              </div>
              <label className={labelClass}>Optional charge rate<select name="chargeRateId" className={fieldClass}>
                <option value="">No charge configured</option>{(data?.charge_rates ?? []).filter((rate) => rate.is_active).map((rate) => <option key={rate.id} value={rate.id}>{rate.code} · KES {rate.amount_kes}</option>)}
              </select></label>
              <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={!canManage || busy}>Record request</button>
            </form>

            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault(); const form = new FormData(event.currentTarget);
              const requestSelect = event.currentTarget.elements.namedItem("requestIds") as HTMLSelectElement;
              const requestIds = Array.from(requestSelect.selectedOptions).map((option) => option.value);
              void perform(() => createLaundryBatch(tenantId, {
                requestIds, batchDate: String(form.get("batchDate") || ""), note: String(form.get("batchNote") || ""),
              }), "Laundry batch created and requests moved to processing.");
            }}>
              <h2 className="font-semibold">Create batch</h2>
              <label className={labelClass}>Open requests (select multiple)
                <select required multiple name="requestIds" className={`${fieldClass} h-28`}>
                  {openRequests.map((request) => <option key={request.id} value={request.id}>{request.request_number} · {request.requester_name}</option>)}
                </select>
              </label>
              <label className={labelClass}>Batch date<input required type="date" name="batchDate" className={fieldClass} /></label>
              <label className={labelClass}>Batch note<input name="batchNote" className={fieldClass} /></label>
              <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={!canManage || busy || !openRequests.length}>Create batch</button>
            </form>

            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault(); const form = new FormData(event.currentTarget);
              void perform(() => recordLaundryLinenMovement(tenantId, {
                requestId: movementRequestId || null, batchId: movementBatchId || null, inventoryItemId: movementItemId || null,
                movementType: form.get("movementType") as "issue" | "return" | "damage" | "missing",
                quantity: Number(form.get("quantity")), chargeRateId: String(form.get("chargeRateId") || "") || null,
                note: String(form.get("movementNote") || ""),
              }), "Linen movement recorded.");
              event.currentTarget.reset();
              setMovementRequestId(""); setMovementBatchId(""); setMovementItemId("");
            }}>
              <h2 className="font-semibold">Linen movement</h2>
              <label className={labelClass}>Request (optional)<select className={fieldClass} value={movementRequestId} onChange={(event) => setMovementRequestId(event.target.value)}>
                <option value="">No request</option>{requests.map((request) => <option key={request.id} value={request.id}>{request.request_number} · {request.requester_name}</option>)}
              </select></label>
              <label className={labelClass}>Batch (optional)<select className={fieldClass} value={movementBatchId} onChange={(event) => setMovementBatchId(event.target.value)}>
                <option value="">No batch</option>{batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_number}</option>)}
              </select></label>
              <label className={labelClass}>Linen inventory item (optional)<select className={fieldClass} value={movementItemId} onChange={(event) => setMovementItemId(event.target.value)}>
                <option value="">No inventory link</option>{(data?.inventory_items ?? []).map((item) => <option key={item.id} value={item.id}>{item.item_code} · {item.name}</option>)}
              </select></label>
              <div className="grid grid-cols-2 gap-3">
                <label className={labelClass}>Movement<select name="movementType" className={fieldClass}>
                  <option value="issue">Issue</option><option value="return">Return</option><option value="damage">Damage</option><option value="missing">Missing</option>
                </select></label>
                <label className={labelClass}>Quantity<input required type="number" min="1" name="quantity" className={fieldClass} /></label>
              </div>
              <label className={labelClass}>Charge rate (optional)<select name="chargeRateId" className={fieldClass}>
                <option value="">No charge</option>{(data?.charge_rates ?? []).filter((rate) => rate.is_active).map((rate) => <option key={rate.id} value={rate.id}>{rate.code} · KES {rate.amount_kes}</option>)}
              </select></label>
              <label className={labelClass}>Note<input name="movementNote" className={fieldClass} /></label>
              <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={!canManage || busy || (!movementRequestId && !movementBatchId)}>Record movement</button>
            </form>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault();
              void perform(() => setLaundryChargeRate(tenantId, {
                rateId: selectedRateId || null, code: rateCode, description: rateDescription,
                amountKes: Number(rateAmount), isActive: rateActive,
              }), selectedRateId ? "Laundry charge rate updated." : "Laundry charge rate created.");
              if (!selectedRateId) {
                event.currentTarget.reset();
                setSelectedRateId(""); setRateCode(""); setRateDescription(""); setRateAmount(""); setRateActive(true);
              }
            }}>
              <h2 className="font-semibold">Configurable charge records</h2>
              <label className={labelClass}>Edit existing rate (optional)<select className={fieldClass} value={selectedRateId} onChange={(event) => setSelectedRateId(event.target.value)}>
                <option value="">Create new rate</option>{(data?.charge_rates ?? []).map((rate) => <option key={rate.id} value={rate.id}>{rate.code} · KES {rate.amount_kes}{rate.is_active ? "" : " (inactive)"}</option>)}
              </select></label>
              <label className={labelClass}>Code<input required minLength={2} maxLength={40} className={fieldClass} value={rateCode} onChange={(event) => setRateCode(event.target.value)} /></label>
              <label className={labelClass}>Description<input required minLength={2} maxLength={180} className={fieldClass} value={rateDescription} onChange={(event) => setRateDescription(event.target.value)} /></label>
              <label className={labelClass}>KES per unit<input required type="number" min="0" step="0.01" className={fieldClass} value={rateAmount} onChange={(event) => setRateAmount(event.target.value)} /></label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={rateActive} onChange={(event) => setRateActive(event.target.checked)} />Active</label>
              <button className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={!canManage || busy}>Save charge rate</button>
            </form>

            <section className="rounded-lg border p-4">
              <h2 className="font-semibold">Update request / batch status</h2>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <form className="space-y-2" onSubmit={(event) => {
                  event.preventDefault(); const form = new FormData(event.currentTarget);
                  void perform(() => updateLaundryRequestStatus(tenantId, selectedRequestId, form.get("requestStatus") as LaundryRequest["status"]), "Laundry request status updated.");
                }}>
                  <label className={labelClass}>Request<select className={fieldClass} value={selectedRequestId} onChange={(event) => setSelectedRequestId(event.target.value)}>
                    <option value="">Select request</option>{requests.filter((request) => !["returned", "cancelled"].includes(request.status)).map((request) => <option key={request.id} value={request.id}>{request.request_number} · {request.status}</option>)}
                  </select></label>
                  <label className={labelClass}>New status<select name="requestStatus" className={fieldClass}>{requestStatusValues.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
                  <button className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={!canManage || busy || !selectedRequestId}>Update request</button>
                </form>
                <form className="space-y-2" onSubmit={(event) => {
                  event.preventDefault(); const form = new FormData(event.currentTarget);
                  void perform(() => updateLaundryBatchStatus(tenantId, selectedBatchId, form.get("batchStatus") as "open" | "processing" | "complete" | "cancelled"), "Laundry batch status updated.");
                }}>
                  <label className={labelClass}>Batch<select className={fieldClass} value={selectedBatchId} onChange={(event) => setSelectedBatchId(event.target.value)}>
                    <option value="">Select batch</option>{batches.filter((batch) => !["complete", "cancelled"].includes(batch.status)).map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_number} · {batch.status}</option>)}
                  </select></label>
                  <label className={labelClass}>New status<select name="batchStatus" className={fieldClass}>
                    <option value="processing">Processing</option><option value="complete">Complete</option><option value="cancelled">Cancelled</option>
                  </select></label>
                  <button className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={!canManage || busy || !selectedBatchId}>Update batch</button>
                </form>
              </div>
            </section>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <RecordList title="Requests" items={requests.map((request) => `${request.request_number} · ${request.requester_name} · ${request.items_summary} · ${request.quantity} · ${request.status} · KES ${request.charge_amount_kes}`)} />
            <RecordList title="Batches" items={batches.map((batch) => `${batch.batch_number} · ${batch.batch_date} · ${batch.request_count} requests · ${batch.status}`)} />
            <RecordList title="Linen issue / return / damage / missing records" items={(data?.movements ?? []).map((movement) => `${String(movement.movement_type)} · ${String(movement.request_number || movement.batch_number)} · ${String(movement.item_name || "linen") } · ${String(movement.quantity)} · KES ${String(movement.charge_amount_kes)}`)} />
            <RecordList title="Charge rates" items={(data?.charge_rates ?? []).map((rate) => `${rate.code} · ${rate.description} · KES ${rate.amount_kes} · ${rate.is_active ? "active" : "inactive"}`)} />
          </section>
          <p className="text-xs text-slate-500">Laundry charges and linen transactions are operational records only; they do not create invoices, accounting postings or inventory stock movements.</p>
        </>
      )}
    </main>
  );
}

function RecordList({ title, items }: { title: string; items: string[] }) {
  return <section className="rounded-lg border p-4">
    <h2 className="font-semibold">{title}</h2>
    {items.length ? <ul className="mt-2 space-y-2 text-sm">{items.map((item, index) => <li key={`${title}-${index}`} className="border-t pt-2">{item}</li>)}</ul> : <p className="mt-2 text-sm text-slate-500">No records yet.</p>}
  </section>;
}
