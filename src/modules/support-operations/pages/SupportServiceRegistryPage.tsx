import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  createSupportService,
  createSupportServiceRecord,
  getSupportServicesDashboard,
  updateSupportServiceRecord,
  type SupportServiceDefinition,
  type SupportServiceRecord,
} from "../services/supportOperationsService";

export interface SupportServiceRegistryPageProps {
  tenantId: string;
  canManage: boolean;
}

function parseJsonObject(value: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error("Enter valid JSON configuration.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Configuration must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export function SupportServiceRegistryPage({ tenantId, canManage }: SupportServiceRegistryPageProps) {
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [serviceCode, setServiceCode] = useState("");
  const [serviceName, setServiceName] = useState("");
  const [serviceDescription, setServiceDescription] = useState("");
  const [serviceConfiguration, setServiceConfiguration] = useState("{}");
  const [recordServiceId, setRecordServiceId] = useState("");
  const [recordType, setRecordType] = useState("");
  const [recordTitle, setRecordTitle] = useState("");
  const [recordDescription, setRecordDescription] = useState("");
  const [recordPriority, setRecordPriority] = useState<SupportServiceRecord["priority"]>("normal");
  const [recordDueDate, setRecordDueDate] = useState("");
  const [recordDetails, setRecordDetails] = useState("{}");
  const query = useQuery({
    queryKey: ["institution-support-services", tenantId],
    queryFn: () => getSupportServicesDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const refresh = async () => queryClient.invalidateQueries({ queryKey: ["institution-support-services", tenantId] });
  const serviceMutation = useMutation({
    mutationFn: () => createSupportService(tenantId, {
      code: serviceCode,
      name: serviceName,
      description: serviceDescription,
      configuration: parseJsonObject(serviceConfiguration),
    }),
    onSuccess: async () => {
      setFeedback("Configurable support service registered.");
      setServiceCode("");
      setServiceName("");
      setServiceDescription("");
      setServiceConfiguration("{}");
      await refresh();
    },
  });
  const recordMutation = useMutation({
    mutationFn: () => createSupportServiceRecord(tenantId, {
      serviceId: recordServiceId,
      recordType,
      title: recordTitle,
      description: recordDescription,
      priority: recordPriority,
      dueDate: recordDueDate || null,
      assignedStaffId: null,
      details: parseJsonObject(recordDetails),
    }),
    onSuccess: async () => {
      setFeedback("Support service record created.");
      setRecordType("");
      setRecordTitle("");
      setRecordDescription("");
      setRecordDetails("{}");
      await refresh();
    },
  });
  const updateMutation = useMutation({
    mutationFn: (record: SupportServiceRecord) => updateSupportServiceRecord(tenantId, record),
    onSuccess: async () => {
      setFeedback("Support service record updated.");
      await refresh();
    },
  });
  const dashboard = query.data;
  const errors = [query.error, serviceMutation.error, recordMutation.error, updateMutation.error]
    .filter((error): error is Error => error instanceof Error);
  const serviceNames = new Map((dashboard?.services ?? []).map((service) => [service.id, service.name]));
  const serviceColumns: ColumnDef<SupportServiceDefinition>[] = [
    { key: "code", header: "Code", render: (service) => <span className="font-mono text-xs">{service.service_code}</span> },
    { key: "name", header: "Service", render: (service) => service.name },
    { key: "description", header: "Description", render: (service) => service.description || "—" },
    { key: "enabled", header: "Status", render: (service) => <Badge tone={service.is_enabled ? "success" : "neutral"}>{service.is_enabled ? "Enabled" : "Disabled"}</Badge> },
  ];
  const recordColumns: ColumnDef<SupportServiceRecord>[] = [
    { key: "service", header: "Service", render: (record) => serviceNames.get(record.service_id) ?? "Service" },
    { key: "title", header: "Record", render: (record) => <div>{record.title}<p className="text-xs text-slate-500">{record.record_type} · {record.description}</p></div> },
    { key: "priority", header: "Priority", render: (record) => record.priority },
    { key: "due", header: "Due", render: (record) => record.due_date ?? "—" },
    { key: "status", header: "Status", render: (record) => <Badge tone={record.status === "completed" ? "success" : record.status === "cancelled" ? "danger" : "warning"}>{record.status}</Badge> },
    {
      key: "action",
      header: "Update",
      render: (record) => canManage && record.status !== "completed" && record.status !== "cancelled" ? (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" disabled={updateMutation.isPending} onClick={() => updateMutation.mutate({ ...record, status: "in_progress" })}>Start</Button>
          <Button size="sm" disabled={updateMutation.isPending} onClick={() => updateMutation.mutate({ ...record, status: "completed" })}>Complete</Button>
        </div>
      ) : "—",
    },
  ];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold">Configurable Support Services</h1>
        <p className="text-sm text-slate-600">Add institution-specific service registers and track their operational records without inventing accounting entries.</p>
      </header>
      {feedback && <SuccessBanner message={feedback} />}
      {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}
      {query.isLoading ? <LoadingState /> : (
        <>
          {canManage && (
            <div className="grid gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader><CardTitle>Register a service</CardTitle><CardDescription>Service codes are institution-specific and use lowercase letters, numbers, underscores or hyphens.</CardDescription></CardHeader>
                <CardContent>
                  <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); serviceMutation.mutate(); }}>
                    <label className="grid gap-1 text-sm">Service code<Input required maxLength={40} pattern="[a-z][a-z0-9_-]{1,39}" value={serviceCode} onChange={(event) => setServiceCode(event.target.value.toLowerCase())} /></label>
                    <label className="grid gap-1 text-sm">Name<Input required maxLength={120} value={serviceName} onChange={(event) => setServiceName(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Description<textarea className="min-h-20 rounded border px-3 py-2" maxLength={4000} value={serviceDescription} onChange={(event) => setServiceDescription(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Configuration JSON<textarea className="min-h-20 rounded border px-3 py-2 font-mono text-xs" required value={serviceConfiguration} onChange={(event) => setServiceConfiguration(event.target.value)} /></label>
                    <Button type="submit" disabled={serviceMutation.isPending}>Create service</Button>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Create a service record</CardTitle></CardHeader>
                <CardContent>
                  <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); recordMutation.mutate(); }}>
                    <label className="grid gap-1 text-sm">Service<select className="rounded border px-3 py-2" required value={recordServiceId} onChange={(event) => setRecordServiceId(event.target.value)}><option value="">Select a service</option>{dashboard?.services.filter((service) => service.is_enabled).map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}</select></label>
                    <label className="grid gap-1 text-sm">Record type<Input required maxLength={40} value={recordType} onChange={(event) => setRecordType(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Title<Input required maxLength={180} value={recordTitle} onChange={(event) => setRecordTitle(event.target.value)} /></label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="grid gap-1 text-sm">Priority<select className="rounded border px-3 py-2" value={recordPriority} onChange={(event) => setRecordPriority(event.target.value as SupportServiceRecord["priority"])}>{["low", "normal", "high", "urgent"].map((priority) => <option key={priority} value={priority}>{priority}</option>)}</select></label>
                      <label className="grid gap-1 text-sm">Due date<Input type="date" value={recordDueDate} onChange={(event) => setRecordDueDate(event.target.value)} /></label>
                    </div>
                    <label className="grid gap-1 text-sm">Description<textarea className="min-h-16 rounded border px-3 py-2" maxLength={8000} value={recordDescription} onChange={(event) => setRecordDescription(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Record details JSON<textarea className="min-h-20 rounded border px-3 py-2 font-mono text-xs" required value={recordDetails} onChange={(event) => setRecordDetails(event.target.value)} /></label>
                    <Button type="submit" disabled={recordMutation.isPending || !recordServiceId}>Create record</Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          )}
          <Card><CardHeader><CardTitle>Institution service register</CardTitle></CardHeader><CardContent><DataTable data={dashboard?.services ?? []} columns={serviceColumns} emptyMessage="No institution-specific support services have been registered." /></CardContent></Card>
          <Card><CardHeader><CardTitle>Operational records</CardTitle></CardHeader><CardContent><DataTable data={dashboard?.records ?? []} columns={recordColumns} emptyMessage="No support service records have been created." /></CardContent></Card>
        </>
      )}
    </div>
  );
}
