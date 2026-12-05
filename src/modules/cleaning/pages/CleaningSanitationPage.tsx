import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  assignCleaningSchedule,
  completeCleaningAssignment,
  createCleaningSchedule,
  createCleaningZone,
  getCleaningDashboard,
  recordCleaningInspection,
  recordCleaningSupplyUsage,
  recordCleaningWaste,
  setCleaningAssignmentCheck,
  verifyCleaningAssignment,
} from "../services/cleaningLaundryService";

interface CleaningSanitationPageProps {
  tenantId: string;
  canManage: boolean;
}

const fieldClass = "mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm";
const textClass = `${fieldClass} min-h-20 py-2`;

function message(error: unknown): string {
  return error instanceof Error ? error.message : "The cleaning operation failed.";
}

export function CleaningSanitationPage({ tenantId, canManage }: CleaningSanitationPageProps) {
  const query = useQuery({
    queryKey: ["cleaning-dashboard", tenantId],
    queryFn: () => getCleaningDashboard(tenantId),
    enabled: Boolean(tenantId),
    retry: false,
  });
  const data = query.data;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [campusId, setCampusId] = useState("");
  const [facilityId, setFacilityId] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [scheduleId, setScheduleId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [supplyAssignmentId, setSupplyAssignmentId] = useState("");
  const [supplyItemId, setSupplyItemId] = useState("");
  const [wasteZoneId, setWasteZoneId] = useState("");
  const [inspectionZoneId, setInspectionZoneId] = useState("");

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
  const selectedAssignment = data?.assignments.find((assignment) => assignment.id === assignmentId);
  const campuses = data?.campuses ?? [];
  const zones = data?.zones ?? [];
  const schedules = data?.schedules ?? [];
  const assignments = data?.assignments ?? [];
  const activeAssignments = assignments.filter((item) => ["assigned", "in_progress"].includes(item.status));
  const completeAssignments = assignments.filter((item) => item.status === "completed");
  const facilities = (data?.facilities ?? []).filter((item) => !campusId || item.campus_id === campusId);
  const fieldLabel = "block text-xs font-medium text-slate-700";

  return (
    <main className="space-y-6 p-5">
      <header>
        <h1 className="text-xl font-bold">Cleaning &amp; Sanitation</h1>
        <p className="mt-1 text-sm text-slate-600">Manage zones, schedules, checklists, assignments, supplies, waste and quality inspections.</p>
        {!canManage && <p className="mt-1 text-xs text-slate-500">Read-only access.</p>}
      </header>
      {error && <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      {query.isError && <p role="alert" className="text-sm text-red-700">{message(query.error)}</p>}
      {query.isLoading ? <p>Loading cleaning records…</p> : (
        <>
          <section className="grid gap-4 lg:grid-cols-3">
            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void perform(() => createCleaningZone(tenantId, {
                campusId, facilityId: facilityId || null, name: String(form.get("zoneName") || ""),
                locationDetails: String(form.get("location") || ""),
              }), "Cleaning zone saved.");
              event.currentTarget.reset();
            }}>
              <h2 className="font-semibold">Add zone</h2>
              <label className={fieldLabel}>Campus
                <select required className={fieldClass} value={campusId} onChange={(event) => { setCampusId(event.target.value); setFacilityId(""); }}>
                  <option value="">Select campus</option>{campuses.map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}
                </select>
              </label>
              <label className={fieldLabel}>Facility (optional)
                <select className={fieldClass} value={facilityId} onChange={(event) => setFacilityId(event.target.value)}>
                  <option value="">Campus-wide zone</option>{facilities.map((facility) => <option key={facility.id} value={facility.id}>{facility.name}</option>)}
                </select>
              </label>
              <label className={fieldLabel}>Zone name<InputLike name="zoneName" placeholder="e.g. Science block washrooms" /></label>
              <label className={fieldLabel}>Location details<InputLike name="location" placeholder="Optional directions" /></label>
              <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={!canManage || busy || !campuses.length}>Save zone</button>
            </form>

            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const items = String(form.get("checklist") || "").split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
              void perform(() => createCleaningSchedule(tenantId, {
                zoneId, title: String(form.get("scheduleTitle") || ""),
                frequency: form.get("frequency") as "daily" | "weekly" | "fortnightly" | "monthly" | "one_off",
                startsOn: String(form.get("startsOn") || ""), dueTime: String(form.get("dueTime") || "") || null,
                checklistItems: items,
              }), "Cleaning schedule and checklist saved.");
              event.currentTarget.reset();
            }}>
              <h2 className="font-semibold">Create schedule</h2>
              <label className={fieldLabel}>Zone
                <select required className={fieldClass} value={zoneId} onChange={(event) => setZoneId(event.target.value)}>
                  <option value="">Select zone</option>{zones.filter((zone) => zone.is_active).map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}
                </select>
              </label>
              <label className={fieldLabel}>Schedule title<InputLike name="scheduleTitle" placeholder="Daily classroom sanitation" required /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className={fieldLabel}>Frequency
                  <select name="frequency" className={fieldClass}><option value="daily">Daily</option><option value="weekly">Weekly</option><option value="fortnightly">Fortnightly</option><option value="monthly">Monthly</option><option value="one_off">One-off</option></select>
                </label>
                <label className={fieldLabel}>Start date<input name="startsOn" type="date" required className={fieldClass} /></label>
              </div>
              <label className={fieldLabel}>Due time<input name="dueTime" type="time" className={fieldClass} /></label>
              <label className={fieldLabel}>Checklist items (one per line)<textarea name="checklist" required minLength={2} className={textClass} placeholder={"Sweep and mop floor\nDisinfect touch points"} /></label>
              <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={!canManage || busy || !zones.length}>Save schedule</button>
            </form>

            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void perform(() => assignCleaningSchedule(tenantId, {
                scheduleId, staffId: String(form.get("staffId") || ""), scheduledFor: String(form.get("scheduledFor") || ""),
              }), "Cleaning assignment created.");
            }}>
              <h2 className="font-semibold">Assign cleaning work</h2>
              <label className={fieldLabel}>Schedule
                <select required className={fieldClass} value={scheduleId} onChange={(event) => setScheduleId(event.target.value)}>
                  <option value="">Select schedule</option>{schedules.filter((schedule) => schedule.is_active).map((schedule) => <option key={schedule.id} value={schedule.id}>{schedule.title} — {schedule.zone_name}</option>)}
                </select>
              </label>
              <label className={fieldLabel}>Assigned staff
                <select required name="staffId" className={fieldClass}><option value="">Select staff member</option>{(data?.staff ?? []).map((staff) => <option key={staff.id} value={staff.id}>{staff.first_name} {staff.last_name} · {staff.staff_number}</option>)}</select>
              </label>
              <label className={fieldLabel}>Service date<input name="scheduledFor" type="date" required className={fieldClass} /></label>
              <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={!canManage || busy || !schedules.length}>Assign</button>
            </form>
          </section>

          <section className="rounded-lg border p-4">
            <h2 className="font-semibold">Checklist completion &amp; verification</h2>
            <div className="mt-3 grid gap-3 md:grid-cols-[minmax(12rem,1fr)_2fr]">
              <label className={fieldLabel}>Open assignment
                <select className={fieldClass} value={assignmentId} onChange={(event) => setAssignmentId(event.target.value)}>
                  <option value="">Select assignment</option>{activeAssignments.map((item) => <option key={item.id} value={item.id}>{item.scheduled_for} · {item.zone_name} · {item.staff_name}</option>)}
                </select>
              </label>
              {selectedAssignment && <div className="space-y-2">
                {selectedAssignment.checklist_items.map((item) => (
                  <label key={item.id} className="flex items-start gap-2 text-sm">
                    <input type="checkbox" checked={item.is_done} disabled={!canManage || busy}
                      onChange={(event) => void perform(() => setCleaningAssignmentCheck(tenantId, {
                        assignmentId: selectedAssignment.id, checklistItemId: item.id, isDone: event.target.checked, note: "",
                      }), "Checklist updated.")} />
                    {item.item_text}
                  </label>
                ))}
                <button className="rounded bg-blue-800 px-3 py-2 text-sm text-white disabled:opacity-50" disabled={!canManage || busy}
                  onClick={() => void perform(() => completeCleaningAssignment(tenantId, selectedAssignment.id, "Checklist completed."), "Assignment submitted for verification.")}>
                  Submit completion
                </button>
              </div>}
            </div>
            {completeAssignments.length > 0 && <div className="mt-4">
              <h3 className="text-sm font-medium">Awaiting verification</h3>
              <ul className="mt-2 space-y-2">{completeAssignments.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{item.scheduled_for} · {item.zone_name} · {item.staff_name}</span>
                <button className="rounded border px-3 py-1.5 disabled:opacity-50" disabled={!canManage || busy}
                  onClick={() => void perform(() => verifyCleaningAssignment(tenantId, item.id, "Verified by supervisor."), "Cleaning completion verified.")}>Verify completion</button>
              </li>)}</ul>
            </div>}
          </section>

          <section className="grid gap-4 lg:grid-cols-3">
            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault(); const form = new FormData(event.currentTarget);
              void perform(() => recordCleaningSupplyUsage(tenantId, {
                assignmentId: supplyAssignmentId, inventoryItemId: supplyItemId,
                quantity: Number(form.get("quantity")), note: String(form.get("note") || ""),
              }), "Inventory-linked supply usage recorded.");
              event.currentTarget.reset();
            }}>
              <h2 className="font-semibold">Record supplies</h2>
              <label className={fieldLabel}>Assignment<select required className={fieldClass} value={supplyAssignmentId} onChange={(event) => setSupplyAssignmentId(event.target.value)}>
                <option value="">Select assignment</option>{assignments.filter((item) => item.status !== "missed").map((item) => <option key={item.id} value={item.id}>{item.scheduled_for} · {item.zone_name}</option>)}</select></label>
              <label className={fieldLabel}>Inventory item<select required className={fieldClass} value={supplyItemId} onChange={(event) => setSupplyItemId(event.target.value)}>
                <option value="">Select item</option>{(data?.inventory_items ?? []).map((item) => <option key={item.id} value={item.id}>{item.item_code} · {item.name} ({item.unit_of_measure})</option>)}</select></label>
              <label className={fieldLabel}>Quantity used<input name="quantity" type="number" step="0.01" min="0.01" required className={fieldClass} /></label>
              <label className={fieldLabel}>Note<InputLike name="note" /></label>
              <button className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={!canManage || busy || !(data?.inventory_items.length)}>Record usage</button>
            </form>

            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault(); const form = new FormData(event.currentTarget);
              void perform(() => recordCleaningWaste(tenantId, {
                zoneId: wasteZoneId, assignmentId: String(form.get("assignmentId") || "") || null,
                wasteType: String(form.get("wasteType") || ""), quantity: Number(form.get("quantity")),
                unit: String(form.get("unit") || ""), disposalMethod: String(form.get("disposalMethod") || ""),
                note: String(form.get("note") || ""),
              }), "Waste record saved.");
              event.currentTarget.reset();
            }}>
              <h2 className="font-semibold">Waste &amp; disposal record</h2>
              <label className={fieldLabel}>Zone<select required className={fieldClass} value={wasteZoneId} onChange={(event) => setWasteZoneId(event.target.value)}>
                <option value="">Select zone</option>{zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label>
              <label className={fieldLabel}>Related assignment (optional)<select name="assignmentId" className={fieldClass}>
                <option value="">No assignment</option>{assignments.map((item) => <option key={item.id} value={item.id}>{item.scheduled_for} · {item.zone_name}</option>)}</select></label>
              <div className="grid grid-cols-2 gap-3"><label className={fieldLabel}>Waste type<select name="wasteType" className={fieldClass}>
                {["general", "recyclable", "organic", "hazardous", "clinical", "other"].map((type) => <option key={type}>{type}</option>)}</select></label>
                <label className={fieldLabel}>Quantity<input name="quantity" type="number" step="0.01" min="0.01" required className={fieldClass} /></label></div>
              <div className="grid grid-cols-2 gap-3"><label className={fieldLabel}>Unit<InputLike name="unit" placeholder="kg, bags" required /></label>
                <label className={fieldLabel}>Disposal method<InputLike name="disposalMethod" required /></label></div>
              <button className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={!canManage || busy || !zones.length}>Save waste record</button>
            </form>

            <form className="space-y-3 rounded-lg border p-4" onSubmit={(event) => {
              event.preventDefault(); const form = new FormData(event.currentTarget);
              void perform(() => recordCleaningInspection(tenantId, {
                zoneId: inspectionZoneId, assignmentId: String(form.get("assignmentId") || "") || null,
                inspectorStaffId: String(form.get("staffId") || "") || null, score: Number(form.get("score")),
                findings: String(form.get("findings") || ""), correctiveAction: String(form.get("correctiveAction") || ""),
                followUpDate: String(form.get("followUpDate") || "") || null,
              }), "Sanitation inspection recorded.");
              event.currentTarget.reset();
            }}>
              <h2 className="font-semibold">Sanitation inspection</h2>
              <label className={fieldLabel}>Zone<select required className={fieldClass} value={inspectionZoneId} onChange={(event) => setInspectionZoneId(event.target.value)}>
                <option value="">Select zone</option>{zones.map((zone) => <option key={zone.id} value={zone.id}>{zone.name}</option>)}</select></label>
              <div className="grid grid-cols-2 gap-3"><label className={fieldLabel}>Score (0–100)<input name="score" type="number" min="0" max="100" required className={fieldClass} /></label>
                <label className={fieldLabel}>Inspector (optional)<select name="staffId" className={fieldClass}><option value="">Select staff</option>
                  {(data?.staff ?? []).map((staff) => <option key={staff.id} value={staff.id}>{staff.first_name} {staff.last_name}</option>)}</select></label></div>
              <label className={fieldLabel}>Findings<textarea name="findings" required minLength={3} className={textClass} /></label>
              <label className={fieldLabel}>Corrective action<textarea name="correctiveAction" className={textClass} /></label>
              <label className={fieldLabel}>Follow-up date<input name="followUpDate" type="date" className={fieldClass} /></label>
              <button className="rounded border px-3 py-2 text-sm disabled:opacity-50" disabled={!canManage || busy || !zones.length}>Save inspection</button>
            </form>
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <RecordList title="Cleaning assignments" items={assignments.map((item) => `${item.scheduled_for} · ${item.zone_name} · ${item.staff_name} · ${item.status}`)} />
            <RecordList title="Supply use" items={(data?.supplies ?? []).map((item) => `${item.item_code} · ${item.item_name} · ${item.quantity_used} · ${String(item.recorded_at)}`)} />
            <RecordList title="Waste records" items={(data?.waste_records ?? []).map((item) => `${String(item.zone_name)} · ${String(item.waste_type)} · ${String(item.quantity)} ${String(item.unit)} · ${String(item.disposal_method)}`)} />
            <RecordList title="Sanitation inspections" items={(data?.inspections ?? []).map((item) => `${String(item.zone_name)} · ${String(item.score)}/100 · ${String(item.findings)}`)} />
          </section>
          <p className="text-xs text-slate-500">Supply use is linked to inventory items for traceability; it does not post stock movements or accounting entries.</p>
        </>
      )}
    </main>
  );
}

function InputLike(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={fieldClass} />;
}

function RecordList({ title, items }: { title: string; items: string[] }) {
  return <section className="rounded-lg border p-4">
    <h2 className="font-semibold">{title}</h2>
    {items.length ? <ul className="mt-2 space-y-2 text-sm">{items.map((item, index) => <li key={`${title}-${index}`} className="border-t pt-2">{item}</li>)}</ul> : <p className="mt-2 text-sm text-slate-500">No records yet.</p>}
  </section>;
}
