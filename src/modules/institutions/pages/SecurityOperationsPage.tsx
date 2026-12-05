import { useEffect, useState } from "react";
import {
  closeSecurityAccessRecord,
  createSecurityAccessRecord,
  createSecurityEmergencyRecord,
  createSecurityIncident,
  createSecurityKeyRecord,
  createSecurityLostProperty,
  createSecurityPatrolRecord,
  createSecurityPost,
  createSecurityRosterEntry,
  getSecurityOperationsDashboard,
  returnSecurityKey,
  type SecurityOperationsDashboard,
} from "../services/securityOperationsService";
import {
  readServiceForm,
  SupportServiceField,
  SupportServiceForm,
  SupportServicesNotice,
  SupportServiceRecords,
} from "../components/SupportServicesPrimitives";

export interface SecurityOperationsPageProps {
  tenantId: string;
  canManage: boolean;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Security operations request failed.";
}

export function SecurityOperationsPage({ tenantId, canManage }: SecurityOperationsPageProps) {
  const [dashboard, setDashboard] = useState<SecurityOperationsDashboard | null>(null);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const refresh = async () => {
    if (!tenantId || !canManage) return;
    setLoading(true);
    setError(null);
    try {
      setDashboard(await getSecurityOperationsDashboard(tenantId));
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
    return <section role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 text-sm text-red-800">Security operations are restricted. The security.operations.manage permission is required.</section>;
  }
  if (!tenantId) return <p role="alert" className="text-sm text-red-700">An active institution is required.</p>;

  const posts = dashboard?.posts ?? [];
  const staffOptions = (dashboard?.available_staff ?? []).map((staff) => ({
    value: staff.id, label: `${staff.staff_number} · ${staff.name} — ${staff.job_title}`,
  }));
  const postOptions = [{ value: "", label: "No assigned post" }, ...posts.map((post) => ({ value: post.id, label: `${post.post_code} · ${post.name}` }))];
  const submit = (action: (data: FormData) => Promise<unknown>, message: string) =>
    async (data: FormData) => run(() => action(data), message);

  return (
    <main className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold text-slate-900">Security Operations</h1>
        <p className="mt-1 text-sm text-slate-600">Manage security staffing and posts, visitor and vehicle movement, incidents, lost property, keys, patrols and emergency logs. Records are institution-scoped.</p>
      </header>
      <SupportServicesNotice error={error} feedback={feedback} />
      {loading && <p role="status" className="text-sm text-slate-500">Loading security records…</p>}
      {dashboard && (
        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ["On roster", dashboard.staff.filter((row) => row.is_active).length],
            ["Currently on site", dashboard.access_register.filter((row) => !row.exited_at).length],
            ["Open incidents", dashboard.incidents.filter((row) => row.status === "open" || row.status === "investigating").length],
          ].map(([label, count]) => <div key={String(label)} className="rounded-lg border bg-white p-4"><p className="text-xs uppercase text-slate-500">{label}</p><p className="mt-1 text-2xl font-semibold">{count}</p></div>)}
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <SupportServiceForm title="Security posts" submitLabel="Add post" disabled={pending} onSubmit={submit((data) => createSecurityPost(tenantId, {
          postCode: readServiceForm(data, "postCode"), name: readServiceForm(data, "name"), location: readServiceForm(data, "location"),
        }), "Security post created.")}>
          <SupportServiceField label="Post code" name="postCode" required />
          <SupportServiceField label="Post name" name="name" required />
          <SupportServiceField label="Location" name="location" required full />
        </SupportServiceForm>
        <SupportServiceForm title="Security staff roster" submitLabel="Add roster entry" disabled={pending || !staffOptions.length} onSubmit={submit((data) => createSecurityRosterEntry(tenantId, {
          staffProfileId: readServiceForm(data, "staffProfileId"), dutyRole: readServiceForm(data, "dutyRole"), postId: readServiceForm(data, "postId") || null,
        }), "Security staff roster entry added.")}>
          <SupportServiceField label="Staff member (HR profile)" name="staffProfileId" options={[{ value: "", label: "Select staff" }, ...staffOptions]} required />
          <SupportServiceField label="Duty role" name="dutyRole" required />
          <SupportServiceField label="Assigned post" name="postId" options={postOptions} />
        </SupportServiceForm>
        <SupportServiceForm title="Visitor / vehicle entry" description="Record one arrival and close the record at exit." submitLabel="Record arrival" disabled={pending} onSubmit={submit((data) => createSecurityAccessRecord(tenantId, {
          personName: readServiceForm(data, "personName"), personType: readServiceForm(data, "personType"),
          purpose: readServiceForm(data, "purpose"), vehicleRegistration: readServiceForm(data, "vehicleRegistration"),
        }), "Entry recorded.")}>
          <SupportServiceField label="Person" name="personName" required />
          <SupportServiceField label="Visitor category" name="personType" options={["visitor", "contractor", "delivery", "other"].map((x) => ({ value: x, label: x }))} />
          <SupportServiceField label="Purpose" name="purpose" required />
          <SupportServiceField label="Vehicle registration (optional)" name="vehicleRegistration" />
        </SupportServiceForm>
        <SupportServiceForm title="Security incident" submitLabel="Record incident" disabled={pending} onSubmit={submit((data) => createSecurityIncident(tenantId, {
          incidentType: readServiceForm(data, "incidentType"), severity: readServiceForm(data, "severity"),
          location: readServiceForm(data, "location"), occurredAt: readServiceForm(data, "occurredAt"),
          summary: readServiceForm(data, "summary"), restrictedDetail: readServiceForm(data, "restrictedDetail"),
        }), "Incident recorded.")}>
          <SupportServiceField label="Incident type" name="incidentType" required />
          <SupportServiceField label="Severity" name="severity" options={["low", "medium", "high", "critical"].map((x) => ({ value: x, label: x }))} />
          <SupportServiceField label="Location" name="location" required />
          <SupportServiceField label="Occurred at" name="occurredAt" type="datetime-local" required />
          <SupportServiceField label="Summary" name="summary" type="textarea" required full />
          <SupportServiceField label="Restricted follow-up notes (optional)" name="restrictedDetail" type="textarea" full />
        </SupportServiceForm>
        <SupportServiceForm title="Lost property" submitLabel="Register property" disabled={pending} onSubmit={submit((data) => createSecurityLostProperty(tenantId, {
          itemDescription: readServiceForm(data, "itemDescription"), foundLocation: readServiceForm(data, "foundLocation"), ownerName: readServiceForm(data, "ownerName"),
        }), "Lost property registered.")}>
          <SupportServiceField label="Item description" name="itemDescription" required />
          <SupportServiceField label="Found at" name="foundLocation" required />
          <SupportServiceField label="Possible owner (optional)" name="ownerName" />
        </SupportServiceForm>
        <SupportServiceForm title="Key issue register" submitLabel="Record key issue" disabled={pending} onSubmit={submit((data) => createSecurityKeyRecord(tenantId, {
          keyReference: readServiceForm(data, "keyReference"), securedLocation: readServiceForm(data, "securedLocation"),
          issuedTo: readServiceForm(data, "issuedTo"), dueBackAt: readServiceForm(data, "dueBackAt"),
        }), "Key issue recorded.")}>
          <SupportServiceField label="Key reference" name="keyReference" required />
          <SupportServiceField label="Secured location" name="securedLocation" required />
          <SupportServiceField label="Issued to" name="issuedTo" required />
          <SupportServiceField label="Due back" name="dueBackAt" type="datetime-local" />
        </SupportServiceForm>
        <SupportServiceForm title="Patrol record" submitLabel="Save patrol" disabled={pending} onSubmit={submit((data) => createSecurityPatrolRecord(tenantId, {
          patrolRoute: readServiceForm(data, "patrolRoute"), startedAt: readServiceForm(data, "startedAt"),
          completedAt: readServiceForm(data, "completedAt"), observations: readServiceForm(data, "observations"), exceptions: readServiceForm(data, "exceptions"),
        }), "Patrol recorded.")}>
          <SupportServiceField label="Route" name="patrolRoute" required />
          <SupportServiceField label="Started at" name="startedAt" type="datetime-local" required />
          <SupportServiceField label="Completed at (optional)" name="completedAt" type="datetime-local" />
          <SupportServiceField label="Observations" name="observations" type="textarea" required />
          <SupportServiceField label="Exceptions (optional)" name="exceptions" type="textarea" />
        </SupportServiceForm>
        <SupportServiceForm title="Emergency record" submitLabel="Record emergency" disabled={pending} onSubmit={submit((data) => createSecurityEmergencyRecord(tenantId, {
          emergencyType: readServiceForm(data, "emergencyType"), location: readServiceForm(data, "location"),
          occurredAt: readServiceForm(data, "occurredAt"), responseSummary: readServiceForm(data, "responseSummary"),
        }), "Security emergency recorded.")}>
          <SupportServiceField label="Emergency type" name="emergencyType" required />
          <SupportServiceField label="Location" name="location" required />
          <SupportServiceField label="Occurred at" name="occurredAt" type="datetime-local" required />
          <SupportServiceField label="Response summary" name="responseSummary" type="textarea" required full />
        </SupportServiceForm>
      </div>

      {dashboard && <>
        <SupportServiceRecords title="Security roster" rows={dashboard.staff} fields={[
          { key: "staff_number", label: "Staff no." }, { key: "staff_name", label: "Staff member" },
          { key: "duty_role", label: "Duty" }, { key: "post_name", label: "Post" }, { key: "is_active", label: "Active" },
        ]} />
        <SupportServiceRecords title="Visitor and vehicle register" rows={dashboard.access_register} fields={[
          { key: "person_name", label: "Person" }, { key: "person_type", label: "Type" }, { key: "purpose", label: "Purpose" },
          { key: "vehicle_registration", label: "Vehicle" }, { key: "entered_at", label: "Entry" }, { key: "exited_at", label: "Exit" },
          { key: "id", label: "Record ID" },
        ]} />
        {dashboard.access_register.filter((row) => !row.exited_at).map((row) => <button key={row.id} disabled={pending} onClick={() => void run(() => closeSecurityAccessRecord(tenantId, row.id), "Visitor exit recorded.")} className="mr-2 rounded border px-3 py-1 text-xs">Record exit · {row.person_name}</button>)}
        <SupportServiceRecords title="Incidents" rows={dashboard.incidents} fields={[
          { key: "incident_type", label: "Type" }, { key: "severity", label: "Severity" }, { key: "location", label: "Location" },
          { key: "occurred_at", label: "Occurred" }, { key: "summary", label: "Summary" }, { key: "restricted_detail", label: "Restricted notes" }, { key: "status", label: "Status" },
        ]} />
        <SupportServiceRecords title="Lost property" rows={dashboard.lost_property} fields={[
          { key: "item_description", label: "Item" }, { key: "found_location", label: "Location" }, { key: "found_at", label: "Found" }, { key: "owner_name", label: "Possible owner" }, { key: "status", label: "Status" },
        ]} />
        <SupportServiceRecords title="Key register" rows={dashboard.keys} fields={[
          { key: "key_reference", label: "Key" }, { key: "secured_location", label: "Location" }, { key: "issued_to", label: "Issued to" },
          { key: "issued_at", label: "Issued" }, { key: "due_back_at", label: "Due back" }, { key: "returned_at", label: "Returned" },
        ]} />
        {dashboard.keys.filter((row) => !row.returned_at).map((row) => <button key={row.id} disabled={pending} onClick={() => void run(() => returnSecurityKey(tenantId, row.id), "Key return recorded.")} className="mr-2 rounded border px-3 py-1 text-xs">Return key · {row.key_reference}</button>)}
        <SupportServiceRecords title="Patrols" rows={dashboard.patrols} fields={[
          { key: "patrol_route", label: "Route" }, { key: "started_at", label: "Started" }, { key: "completed_at", label: "Completed" },
          { key: "observations", label: "Observations" }, { key: "exceptions", label: "Exceptions" },
        ]} />
        <SupportServiceRecords title="Emergency records" rows={dashboard.emergencies} fields={[
          { key: "emergency_type", label: "Type" }, { key: "location", label: "Location" }, { key: "occurred_at", label: "Occurred" },
          { key: "response_summary", label: "Response" }, { key: "status", label: "Status" },
        ]} />
        <SupportServiceRecords title="Security posts" rows={dashboard.posts} fields={[
          { key: "post_code", label: "Code" }, { key: "name", label: "Post" }, { key: "location", label: "Location" }, { key: "is_active", label: "Active" },
        ]} />
      </>}
    </main>
  );
}
