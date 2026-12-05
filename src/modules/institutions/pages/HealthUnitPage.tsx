import { useEffect, useState } from "react";
import {
  getHealthUnitDashboard,
  recordHealthEmergency,
  recordHealthFirstAidStock,
  recordHealthReferral,
  recordHealthUnitVisit,
  type HealthUnitDashboard,
} from "../services/healthUnitService";
import {
  readServiceForm,
  SupportServiceField,
  SupportServiceForm,
  SupportServicesNotice,
  SupportServiceRecords,
} from "../components/SupportServicesPrimitives";

export interface HealthUnitPageProps {
  tenantId: string;
  canManage: boolean;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Health unit request failed.";
}

export function HealthUnitPage({ tenantId, canManage }: HealthUnitPageProps) {
  const [dashboard, setDashboard] = useState<HealthUnitDashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const refresh = async () => {
    if (!tenantId || !canManage) return;
    setLoading(true);
    setError(null);
    try {
      setDashboard(await getHealthUnitDashboard(tenantId));
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setDashboard(null);
    if (canManage && tenantId) void refresh();
  // refresh reads only the explicit tenant and permission props.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, canManage]);

  const run = async (action: () => Promise<unknown>, message: string) => {
    if (!canManage || !tenantId || pending) return false;
    setPending(true);
    setError(null);
    setFeedback(null);
    try {
      await action();
      await refresh();
      setFeedback(message);
      return true;
    } catch (actionError) {
      setError(errorText(actionError));
      return false;
    } finally {
      setPending(false);
    }
  };

  if (!canManage) {
    return <section role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800">Health unit access is restricted. The explicit health.records.manage permission is required; institution administration permissions do not grant access.</section>;
  }
  if (!tenantId) return <p role="alert" className="text-sm text-red-700">An active institution is required.</p>;

  const submit = (action: (data: FormData) => Promise<unknown>, message: string) =>
    async (data: FormData) => run(() => action(data), message);
  const inventoryOptions = [
    { value: "", label: "Not linked to an inventory item" },
    ...(dashboard?.inventory_items ?? []).map((item) => ({
      value: item.id, label: `${item.item_code} · ${item.name} (${item.unit_of_measure})`,
    })),
  ];

  return (
    <main className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Private Health Unit</h1>
        <p className="mt-1 text-sm text-slate-600">Basic first-aid service register, stock lots and expiry, referrals and emergency response. This is not an electronic medical record; do not record diagnoses, clinical histories or treatment plans.</p>
      </header>
      <SupportServicesNotice error={error} feedback={feedback} />
      {loading && <p role="status" className="text-sm text-slate-500">Loading private health unit records…</p>}
      {dashboard && (
        <section aria-label="Privacy-safe health unit summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {[
            ["Visits today", dashboard.metrics.visits_today],
            ["Open referrals", dashboard.metrics.open_referrals],
            ["Emergencies · 30 days", dashboard.metrics.emergencies_30d],
            ["Stock expiring · 30 days", dashboard.metrics.stock_expiring_30d],
            ["Expired stock lots", dashboard.metrics.stock_expired],
          ].map(([label, count]) => <div key={String(label)} className="rounded-lg border bg-white p-4">
            <p className="text-xs uppercase text-slate-500">{label}</p><p className="mt-1 text-2xl font-semibold">{count}</p>
          </div>)}
          <p className="sm:col-span-2 xl:col-span-5 text-xs text-slate-500">Summary contains counts only—no names, service details or clinical information.</p>
        </section>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <SupportServiceForm title="Basic service visit" description="Keep the service note brief and non-diagnostic. No diagnosis or clinical history." submitLabel="Record visit" disabled={pending} onSubmit={submit((data) => recordHealthUnitVisit(tenantId, {
          visitorType: readServiceForm(data, "visitorType"), visitorLabel: readServiceForm(data, "visitorLabel"),
          serviceType: readServiceForm(data, "serviceType"), basicServiceNote: readServiceForm(data, "basicServiceNote"),
          referred: readServiceForm(data, "referred") === "yes",
        }), "Basic health unit visit recorded.")}>
          <SupportServiceField label="Person category" name="visitorType" options={["student", "staff", "visitor"].map((x) => ({ value: x, label: x }))} />
          <SupportServiceField label="Person identifier/name" name="visitorLabel" required />
          <SupportServiceField label="Service type" name="serviceType" required />
          <SupportServiceField label="Referral made?" name="referred" options={[{ value: "no", label: "No" }, { value: "yes", label: "Yes" }]} />
          <SupportServiceField label="Brief first-aid / administrative note" name="basicServiceNote" required full />
        </SupportServiceForm>
        <SupportServiceForm title="First-aid stock lot" description="Optionally link stock to the institution inventory catalogue; quantities and expiry are kept per lot." submitLabel="Record stock lot" disabled={pending} onSubmit={submit((data) => recordHealthFirstAidStock(tenantId, {
          inventoryItemId: readServiceForm(data, "inventoryItemId") || null,
          itemName: readServiceForm(data, "itemName"), lotReference: readServiceForm(data, "lotReference"),
          quantity: Number(readServiceForm(data, "quantity")), unitOfMeasure: readServiceForm(data, "unitOfMeasure"),
          expiresOn: readServiceForm(data, "expiresOn"),
        }), "First-aid stock lot recorded.")}>
          <SupportServiceField label="Inventory item (optional)" name="inventoryItemId" options={inventoryOptions} />
          <SupportServiceField label="Item name" name="itemName" required />
          <SupportServiceField label="Lot reference" name="lotReference" required />
          <SupportServiceField label="Quantity" name="quantity" type="number" required />
          <SupportServiceField label="Unit" name="unitOfMeasure" required />
          <SupportServiceField label="Expiry date" name="expiresOn" type="date" required />
        </SupportServiceForm>
        <SupportServiceForm title="Referral" description="Record destination and a concise administrative reason only." submitLabel="Record referral" disabled={pending} onSubmit={submit((data) => recordHealthReferral(tenantId, {
          personLabel: readServiceForm(data, "personLabel"), destination: readServiceForm(data, "destination"),
          referralReason: readServiceForm(data, "referralReason"),
        }), "Referral recorded.")}>
          <SupportServiceField label="Person identifier/name" name="personLabel" required />
          <SupportServiceField label="Referral destination" name="destination" required />
          <SupportServiceField label="Brief non-diagnostic reason" name="referralReason" required full />
        </SupportServiceForm>
        <SupportServiceForm title="Health emergency" description="A brief response log only; use appropriate emergency services where required." submitLabel="Record emergency" disabled={pending} onSubmit={submit((data) => recordHealthEmergency(tenantId, {
          personLabel: readServiceForm(data, "personLabel"), emergencyType: readServiceForm(data, "emergencyType"),
          occurredAt: readServiceForm(data, "occurredAt"), responseSummary: readServiceForm(data, "responseSummary"),
          referred: readServiceForm(data, "referred") === "yes",
        }), "Health emergency response recorded.")}>
          <SupportServiceField label="Person identifier/name" name="personLabel" required />
          <SupportServiceField label="Emergency category" name="emergencyType" required />
          <SupportServiceField label="Occurred at" name="occurredAt" type="datetime-local" required />
          <SupportServiceField label="Referral made?" name="referred" options={[{ value: "no", label: "No" }, { value: "yes", label: "Yes" }]} />
          <SupportServiceField label="Brief response summary (non-clinical)" name="responseSummary" required full />
        </SupportServiceForm>
      </div>

      {dashboard && <>
        <SupportServiceRecords title="Recent basic service records (private)" rows={dashboard.visits} fields={[
          { key: "visited_at", label: "Visit" }, { key: "visitor_type", label: "Category" }, { key: "visitor_label", label: "Person" },
          { key: "service_type", label: "Service" }, { key: "basic_service_note", label: "Basic note" }, { key: "referred", label: "Referred" },
        ]} />
        <SupportServiceRecords title="First-aid stock / expiry (private)" rows={dashboard.stock} fields={[
          { key: "item_name", label: "Item" }, { key: "lot_reference", label: "Lot" }, { key: "quantity", label: "Quantity" },
          { key: "unit_of_measure", label: "Unit" }, { key: "expires_on", label: "Expires" },
        ]} />
        <SupportServiceRecords title="Referrals (private)" rows={dashboard.referrals} fields={[
          { key: "referred_at", label: "Referred" }, { key: "person_label", label: "Person" }, { key: "destination", label: "Destination" },
          { key: "referral_reason", label: "Brief reason" }, { key: "status", label: "Status" },
        ]} />
        <SupportServiceRecords title="Health emergency response records (private)" rows={dashboard.emergencies} fields={[
          { key: "occurred_at", label: "Occurred" }, { key: "person_label", label: "Person" }, { key: "emergency_type", label: "Category" },
          { key: "response_summary", label: "Response" }, { key: "referred", label: "Referred" },
        ]} />
      </>}
    </main>
  );
}
