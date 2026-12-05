import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardCheck, Computer, KeyRound, LifeBuoy, Network, Wrench } from "lucide-react";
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
  createIctAsset,
  createIctIncidentCategory,
  createIctSoftwareLicense,
  createIctSupportTicket,
  getIctHelpdeskDashboard,
  recordIctAssetService,
  updateIctAsset,
  updateIctSoftwareLicense,
  updateIctSupportTicket,
  type IctAssetHistoryRow,
  type IctAssetRow,
  type IctAssetServiceRow,
  type IctIncidentCategoryRow,
  type IctSoftwareLicenseRow,
  type IctSupportTicketRow,
  type IctTicketHistoryRow,
} from "../services/ictHelpdeskService";

function messageFromError(error: unknown): string {
  return error instanceof Error ? error.message : "The ICT & Helpdesk operation failed.";
}

function formatDuration(minutes: number | null): string {
  if (minutes === null) return "Not yet recorded";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = Math.round(minutes % 60);
  return `${hours}h ${remainingMinutes}m`;
}

const TICKET_NEXT_STATUS: Record<IctSupportTicketRow["status"], IctSupportTicketRow["status"][]> = {
  open: ["assigned", "in_progress", "cancelled"],
  assigned: ["assigned", "in_progress", "waiting_user", "resolved", "cancelled"],
  in_progress: ["assigned", "in_progress", "waiting_user", "resolved", "cancelled"],
  waiting_user: ["assigned", "in_progress", "resolved", "cancelled"],
  resolved: ["closed"],
  closed: [],
  cancelled: [],
};

export function IctHelpdeskPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const canManage = can("institution.structure.manage");
  const [activeWorkspace, setActiveWorkspace] = useState<
    "submit" | "tickets" | "categories" | "assets" | "asset-service" | "licenses"
  >(() => (canManage ? "tickets" : "submit"));
  const [pending, setPending] = useState(false);
  const [operationError, setOperationError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [categoryCode, setCategoryCode] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [categoryDescription, setCategoryDescription] = useState("");

  const [assetTag, setAssetTag] = useState("");
  const [assetType, setAssetType] = useState<IctAssetRow["asset_type"]>("computer");
  const [assetName, setAssetName] = useState("");
  const [manufacturer, setManufacturer] = useState("");
  const [model, setModel] = useState("");
  const [serialNumber, setSerialNumber] = useState("");
  const [hostname, setHostname] = useState("");
  const [ipAddress, setIpAddress] = useState("");
  const [macAddress, setMacAddress] = useState("");
  const [networkSegment, setNetworkSegment] = useState("");
  const [physicalLocation, setPhysicalLocation] = useState("");
  const [assignedStaffId, setAssignedStaffId] = useState("");
  const [assetCondition, setAssetCondition] = useState<IctAssetRow["condition"]>("good");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [purchaseCost, setPurchaseCost] = useState("");
  const [assetNotes, setAssetNotes] = useState("");

  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [assetStatus, setAssetStatus] = useState<IctAssetRow["status"]>("in_service");
  const [assetAssignedStaffId, setAssetAssignedStaffId] = useState("");
  const [assetUpdatedCondition, setAssetUpdatedCondition] = useState<IctAssetRow["condition"]>("good");
  const [assetUpdateNote, setAssetUpdateNote] = useState("");
  const [serviceAssetId, setServiceAssetId] = useState("");
  const [serviceTechnicianId, setServiceTechnicianId] = useState("");
  const [serviceType, setServiceType] = useState("");
  const [serviceNote, setServiceNote] = useState("");
  const [serviceVendor, setServiceVendor] = useState("");
  const [serviceCost, setServiceCost] = useState("0");
  const [servicedAt, setServicedAt] = useState(new Date().toISOString().slice(0, 16));

  const [productName, setProductName] = useState("");
  const [licenseVendor, setLicenseVendor] = useState("");
  const [licenseType, setLicenseType] = useState<IctSoftwareLicenseRow["license_type"]>("subscription");
  const [totalSeats, setTotalSeats] = useState("1");
  const [assignedSeats, setAssignedSeats] = useState("0");
  const [licenseStartsOn, setLicenseStartsOn] = useState(new Date().toISOString().slice(0, 10));
  const [licenseExpiresOn, setLicenseExpiresOn] = useState("");
  const [renewalCost, setRenewalCost] = useState("");
  const [contractReference, setContractReference] = useState("");
  const [licenseNotes, setLicenseNotes] = useState("");
  const [selectedLicenseId, setSelectedLicenseId] = useState("");
  const [editLicenseTotalSeats, setEditLicenseTotalSeats] = useState("");
  const [editLicenseAssignedSeats, setEditLicenseAssignedSeats] = useState("");
  const [editLicenseStartsOn, setEditLicenseStartsOn] = useState("");
  const [editLicenseExpiresOn, setEditLicenseExpiresOn] = useState("");
  const [editLicenseRenewalCost, setEditLicenseRenewalCost] = useState("");
  const [editLicenseStatus, setEditLicenseStatus] = useState<IctSoftwareLicenseRow["status"]>("active");
  const [editLicenseNotes, setEditLicenseNotes] = useState("");
  const [licenseUpdateReason, setLicenseUpdateReason] = useState("");

  const [ticketCategoryId, setTicketCategoryId] = useState("");
  const [requesterStaffId, setRequesterStaffId] = useState("");
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketDescription, setTicketDescription] = useState("");
  const [ticketPriority, setTicketPriority] = useState<IctSupportTicketRow["priority"]>("normal");
  const [selectedTicketId, setSelectedTicketId] = useState("");
  const [ticketNextStatus, setTicketNextStatus] = useState<IctSupportTicketRow["status"]>("assigned");
  const [ticketTechnicianId, setTicketTechnicianId] = useState("");
  const [ticketUpdateNote, setTicketUpdateNote] = useState("");

  const dashboardQuery = useQuery({
    queryKey: ["ict-helpdesk-dashboard", tenantId],
    queryFn: () => getIctHelpdeskDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const dashboard = dashboardQuery.data;
  const categories = dashboard?.categories ?? [];
  const assets = dashboard?.assets ?? [];
  const tickets = dashboard?.tickets ?? [];
  const staff = dashboard?.staff ?? [];
  const selectedAsset = assets.find((asset) => asset.id === selectedAssetId);
  const selectedTicket = tickets.find((ticket) => ticket.id === selectedTicketId);
  const selectedLicense = dashboard?.licenses.find((license) => license.id === selectedLicenseId);
  const effectiveRequesterStaffId = requesterStaffId || (!canManage && staff.length > 0 ? staff[0].id : "");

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

  const ticketColumns: ColumnDef<IctSupportTicketRow>[] = [
    { key: "number", header: "Ticket", render: (row) => <span className="font-mono">{row.ticket_number}</span> },
    { key: "subject", header: "Issue", render: (row) => <span>{row.subject}<span className="block text-xs text-slate-500">{row.category_name} · {row.description}</span></span> },
    { key: "requester", header: "Requester", render: (row) => row.requester_name },
    { key: "priority", header: "Priority", render: (row) => <Badge tone={row.priority === "urgent" || row.priority === "high" ? "danger" : "neutral"}>{row.priority}</Badge> },
    { key: "technician", header: "Technician", render: (row) => row.technician_name ?? "Unassigned" },
    { key: "response", header: "First response", render: (row) => formatDuration(row.response_minutes) },
    { key: "resolution", header: "Resolution time", render: (row) => formatDuration(row.resolution_minutes) },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "resolved" || row.status === "closed" ? "success" : row.status === "cancelled" ? "neutral" : "warning"}>{row.status.replace(/_/g, " ")}</Badge> },
  ];

  const assetColumns: ColumnDef<IctAssetRow>[] = [
    { key: "tag", header: "Asset tag", render: (row) => <span className="font-mono">{row.asset_tag}</span> },
    { key: "asset", header: "Asset", render: (row) => <span>{row.asset_name}<span className="block text-xs text-slate-500">{row.manufacturer} {row.model} · {row.serial_number || "No serial"}</span></span> },
    { key: "type", header: "Type", render: (row) => <Badge tone={row.asset_type === "network_equipment" ? "info" : "neutral"}>{row.asset_type.replace(/_/g, " ")}</Badge> },
    { key: "network", header: "Network identity", render: (row) => row.ip_address || row.mac_address || row.device_hostname ? <span>{row.device_hostname || "—"}<span className="block text-xs text-slate-500">{row.ip_address ?? "No IP"} · {row.mac_address ?? "No MAC"}</span></span> : "—" },
    { key: "location", header: "Location / Assigned", render: (row) => <span>{row.physical_location}<span className="block text-xs text-slate-500">{row.assigned_staff_name ?? "Unassigned"}</span></span> },
    { key: "condition", header: "Condition / Status", render: (row) => <span className="capitalize">{row.condition}<span className="block text-xs text-slate-500">{row.status.replace(/_/g, " ")}</span></span> },
    { key: "purchase", header: "Purchase cost", render: (row) => row.purchase_cost_kes === null ? "—" : formatKes(row.purchase_cost_kes) },
  ];

  const licenseColumns: ColumnDef<IctSoftwareLicenseRow>[] = [
    { key: "product", header: "Software", render: (row) => <span>{row.product_name}<span className="block text-xs text-slate-500">{row.vendor} · {row.license_type.replace(/_/g, " ")}</span></span> },
    { key: "seats", header: "Seats", render: (row) => `${row.assigned_seats} / ${row.total_seats}` },
    { key: "expiry", header: "Expiry", render: (row) => <span>{row.expires_on ? formatDateKe(row.expires_on) : "No expiry"}<span className="block text-xs text-slate-500">{row.expiry_state}</span></span> },
    { key: "renewal", header: "Renewal cost", render: (row) => row.renewal_cost_kes === null ? "—" : formatKes(row.renewal_cost_kes) },
    { key: "reference", header: "Contract reference", render: (row) => row.contract_reference || "—" },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.expiry_state === "expired" || row.status === "cancelled" ? "danger" : row.expiry_state === "expiring" ? "warning" : "success"}>{row.expiry_state}</Badge> },
  ];

  const ticketHistoryColumns: ColumnDef<IctTicketHistoryRow>[] = [
    { key: "ticket", header: "Ticket", render: (row) => <span className="font-mono">{row.ticket_number}</span> },
    { key: "status", header: "Change", render: (row) => `${row.old_status ?? "new"} → ${row.new_status}` },
    { key: "technician", header: "Technician", render: (row) => row.technician_name ?? "Unassigned" },
    { key: "note", header: "Update", render: (row) => row.note },
    { key: "date", header: "Recorded", render: (row) => formatDateKe(row.created_at) },
  ];

  const assetHistoryColumns: ColumnDef<IctAssetHistoryRow>[] = [
    { key: "tag", header: "Asset", render: (row) => <span className="font-mono">{row.asset_tag}</span> },
    { key: "status", header: "Status change", render: (row) => `${row.old_status ?? "new"} → ${row.new_status.replace(/_/g, " ")}` },
    { key: "assignment", header: "Assignment", render: (row) => `${row.old_assigned_staff_id ?? "—"} → ${row.new_assigned_staff_id ?? "—"}` },
    { key: "note", header: "Change note", render: (row) => row.note },
    { key: "date", header: "Recorded", render: (row) => formatDateKe(row.created_at) },
  ];

  const assetServiceColumns: ColumnDef<IctAssetServiceRow>[] = [
    { key: "tag", header: "Asset", render: (row) => <span className="font-mono">{row.asset_tag}</span> },
    { key: "service", header: "Service", render: (row) => <span>{row.service_type}<span className="block text-xs text-slate-500">{row.service_note}</span></span> },
    { key: "technician", header: "Technician / Vendor", render: (row) => `${row.technician_name ?? "—"} · ${row.vendor || "—"}` },
    { key: "cost", header: "Cost", render: (row) => formatKes(row.cost_kes) },
    { key: "date", header: "Serviced", render: (row) => formatDateKe(row.serviced_at) },
  ];

  return (
    <ModuleGate moduleCode="institutions" moduleTitle="ICT & Helpdesk">
      <div className="space-y-6">
        <header>
          <h1 className="text-xl font-bold">ICT &amp; Helpdesk</h1>
          <p className="text-xs text-slate-500">Submit and resolve IT incidents, manage ICT and network assets, track software licenses, and review response times and service history.</p>
        </header>

        {operationError && <ErrorState error={operationError} />}
        {feedback && <SuccessBanner message={feedback} />}
        {dashboardQuery.isError && <ErrorState error={messageFromError(dashboardQuery.error)} />}
        {dashboardQuery.isLoading ? <LoadingState message="Loading ICT and helpdesk records..." /> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard title="Open Tickets" value={dashboard?.ticket_metrics.open_tickets ?? 0} icon={<LifeBuoy className="h-4 w-4" />} />
              <KpiCard title="Urgent Tickets" value={dashboard?.ticket_metrics.urgent_tickets ?? 0} icon={<ClipboardCheck className="h-4 w-4" />} />
              <KpiCard title="Avg First Response" value={formatDuration(dashboard?.ticket_metrics.avg_response_minutes ?? null)} icon={<Wrench className="h-4 w-4" />} />
              <KpiCard title={canManage ? "Assets in Service" : "Resolved (30 Days)"} value={canManage ? dashboard?.metrics.assets_in_service ?? 0 : dashboard?.ticket_metrics.resolved_last_30d ?? 0} icon={<Computer className="h-4 w-4" />} />
            </div>

            <div className="sticky top-14 z-10 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex min-w-max gap-2" role="group" aria-label="ICT and helpdesk workspaces">
                {([
                  ["submit", "Report an issue"],
                  ["tickets", canManage ? "Helpdesk queue" : "My tickets"],
                  ...(canManage
                    ? [["categories", "Incident categories"], ["assets", "ICT assets"], ["asset-service", "Asset servicing"], ["licenses", "Software licenses"]] as const
                    : []),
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

            <section hidden={activeWorkspace !== "submit"}>
            <Card>
              <CardHeader><CardTitle>Report an ICT issue</CardTitle><CardDescription>Submit a support ticket under an incident category. Your ticket and its response history will be available here.</CardDescription></CardHeader>
              <CardContent>
                {categories.filter((category) => category.is_active).length === 0 ? (
                  <p className="text-sm text-slate-500">An ICT manager must configure at least one incident category before tickets can be submitted.</p>
                ) : (
                  <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => {
                    event.preventDefault();
                    void runAction(() => createIctSupportTicket(tenantId, {
                      categoryId: ticketCategoryId,
                      requesterStaffId: effectiveRequesterStaffId,
                      subject: ticketSubject,
                      description: ticketDescription,
                      priority: ticketPriority,
                    }), "ICT support ticket submitted.");
                  }}>
                    <div className="space-y-1"><Label htmlFor="ict-ticket-category">Incident category</Label><Select id="ict-ticket-category" value={ticketCategoryId} onChange={(event) => setTicketCategoryId(event.target.value)} required><option value="">Select category</option>{categories.filter((category) => category.is_active).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</Select></div>
                    <div className="space-y-1"><Label htmlFor="ict-ticket-requester">Requester</Label><Select id="ict-ticket-requester" value={effectiveRequesterStaffId} onChange={(event) => setRequesterStaffId(event.target.value)} required disabled={!canManage && staff.length <= 1}><option value="">Select staff member</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.staff_number} · {person.first_name} {person.last_name}</option>)}</Select></div>
                    <div className="space-y-1"><Label htmlFor="ict-ticket-subject">Issue summary</Label><Input id="ict-ticket-subject" value={ticketSubject} onChange={(event) => setTicketSubject(event.target.value)} required minLength={3} maxLength={200} /></div>
                    <div className="space-y-1"><Label htmlFor="ict-ticket-priority">Priority</Label><Select id="ict-ticket-priority" value={ticketPriority} onChange={(event) => setTicketPriority(event.target.value as IctSupportTicketRow["priority"])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></div>
                    <div className="space-y-1 md:col-span-2"><Label htmlFor="ict-ticket-description">Issue details</Label><textarea id="ict-ticket-description" value={ticketDescription} onChange={(event) => setTicketDescription(event.target.value)} required minLength={3} maxLength={5000} rows={4} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" /></div>
                    <Button type="submit" className="self-end" disabled={pending || !ticketCategoryId || !effectiveRequesterStaffId}>Submit ticket</Button>
                  </form>
                )}
              </CardContent>
            </Card>
            </section>

            <section hidden={activeWorkspace !== "tickets"}>
            <Card>
              <CardHeader><CardTitle>{canManage ? "Helpdesk queue" : "My tickets"}</CardTitle><CardDescription>{canManage ? "Assign technicians, track response and resolution times, and preserve the ticket's full service history." : "Track technician assignment, status, first response, and resolution for your reported tickets."}</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <DataTable data={tickets} columns={ticketColumns} exportFilename="ict-support-tickets.csv" />
                {canManage && (
                  <div className="grid gap-3 md:grid-cols-5">
                    <div className="space-y-1"><Label htmlFor="ict-update-ticket">Ticket</Label><Select id="ict-update-ticket" value={selectedTicketId} onChange={(event) => {
                      const ticketId = event.target.value;
                      setSelectedTicketId(ticketId);
                      const ticket = tickets.find((row) => row.id === ticketId);
                      if (ticket) {
                        setTicketNextStatus(TICKET_NEXT_STATUS[ticket.status][0] ?? ticket.status);
                        setTicketTechnicianId(ticket.assigned_technician_staff_id ?? "");
                      }
                    }}><option value="">Select actionable ticket</option>{tickets.filter((ticket) => TICKET_NEXT_STATUS[ticket.status].length > 0).map((ticket) => <option key={ticket.id} value={ticket.id}>{ticket.ticket_number} · {ticket.status}</option>)}</Select></div>
                    <div className="space-y-1"><Label htmlFor="ict-next-status">Next status</Label><Select id="ict-next-status" value={ticketNextStatus} onChange={(event) => setTicketNextStatus(event.target.value as IctSupportTicketRow["status"])} disabled={!selectedTicket}>{(selectedTicket ? TICKET_NEXT_STATUS[selectedTicket.status] : []).map((status) => <option key={status} value={status}>{status.replace(/_/g, " ")}</option>)}</Select></div>
                    <div className="space-y-1"><Label htmlFor="ict-assigned-technician">Assigned technician</Label><Select id="ict-assigned-technician" value={ticketTechnicianId} onChange={(event) => setTicketTechnicianId(event.target.value)} disabled={!selectedTicket}><option value="">Select active technician</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.staff_number} · {person.first_name} {person.last_name}</option>)}</Select></div>
                    <div className="space-y-1"><Label htmlFor="ict-ticket-update-note">Update / resolution note</Label><Input id="ict-ticket-update-note" value={ticketUpdateNote} onChange={(event) => setTicketUpdateNote(event.target.value)} required minLength={3} maxLength={3000} /></div>
                    <Button className="self-end" disabled={pending || !selectedTicketId || ticketUpdateNote.trim().length < 3 || (["assigned", "in_progress", "waiting_user", "resolved"].includes(ticketNextStatus) && !ticketTechnicianId)} onClick={() => void runAction(
                      () => updateIctSupportTicket(tenantId, {
                        ticketId: selectedTicketId,
                        status: ticketNextStatus,
                        assignedTechnicianStaffId: ticketTechnicianId || null,
                        note: ticketUpdateNote,
                      }),
                      "Ticket status and service history updated."
                    )}>Save ticket update</Button>
                  </div>
                )}
                <DataTable data={dashboard?.ticket_history ?? []} columns={ticketHistoryColumns} exportFilename="ict-ticket-service-history.csv" />
              </CardContent>
            </Card>
            </section>

            {canManage && (
              <>
                <section hidden={activeWorkspace !== "categories"}>
                <Card>
                  <CardHeader><CardTitle>Incident categories</CardTitle><CardDescription>Configure the categories available to staff when they report an ICT incident.</CardDescription></CardHeader>
                  <CardContent className="space-y-4">
                    <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
                      event.preventDefault();
                      void runAction(() => createIctIncidentCategory(tenantId, {
                        categoryCode, name: categoryName, description: categoryDescription,
                      }), "ICT incident category created.");
                    }}>
                      <div className="space-y-1"><Label htmlFor="ict-category-code">Category code</Label><Input id="ict-category-code" value={categoryCode} onChange={(event) => setCategoryCode(event.target.value)} required minLength={2} maxLength={40} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-category-name">Category name</Label><Input id="ict-category-name" value={categoryName} onChange={(event) => setCategoryName(event.target.value)} required minLength={2} maxLength={120} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-category-description">Description</Label><Input id="ict-category-description" value={categoryDescription} onChange={(event) => setCategoryDescription(event.target.value)} maxLength={1000} /></div>
                      <Button type="submit" className="self-end" disabled={pending}>Add category</Button>
                    </form>
                    <DataTable data={categories} columns={[
                      { key: "code", header: "Code", render: (row: IctIncidentCategoryRow) => <span className="font-mono">{row.category_code}</span> },
                      { key: "name", header: "Category", render: (row: IctIncidentCategoryRow) => row.name },
                      { key: "description", header: "Description", render: (row: IctIncidentCategoryRow) => row.description || "—" },
                      { key: "status", header: "Status", render: (row: IctIncidentCategoryRow) => row.is_active ? "Active" : "Inactive" },
                    ]} exportFilename="ict-incident-categories.csv" />
                  </CardContent>
                </Card>
                </section>

                <section hidden={activeWorkspace !== "assets"}>
                <Card>
                  <CardHeader><CardTitle>ICT and network asset register</CardTitle><CardDescription>Register endpoints, servers, printers, and network equipment. Network identifiers are restricted to ICT managers.</CardDescription></CardHeader>
                  <CardContent className="space-y-4">
                    <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-5" onSubmit={(event) => {
                      event.preventDefault();
                      void runAction(() => createIctAsset(tenantId, {
                        assetTag, assetType, assetName, manufacturer, model, serialNumber,
                        deviceHostname: hostname, ipAddress, macAddress, networkSegment,
                        physicalLocation, assignedStaffId: assignedStaffId || null,
                        condition: assetCondition, purchaseDate: purchaseDate || null,
                        purchaseCostKes: purchaseCost === "" ? null : Number(purchaseCost),
                        notes: assetNotes,
                      }), "ICT asset registered.");
                    }}>
                      <div className="space-y-1"><Label htmlFor="ict-asset-tag">Asset tag</Label><Input id="ict-asset-tag" value={assetTag} onChange={(event) => setAssetTag(event.target.value)} required maxLength={50} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-type">Asset type</Label><Select id="ict-asset-type" value={assetType} onChange={(event) => setAssetType(event.target.value as IctAssetRow["asset_type"])}><option value="computer">Computer</option><option value="printer">Printer</option><option value="network_equipment">Network equipment</option><option value="mobile_device">Mobile device</option><option value="server">Server</option><option value="other">Other</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-name">Asset name</Label><Input id="ict-asset-name" value={assetName} onChange={(event) => setAssetName(event.target.value)} required maxLength={160} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-manufacturer">Manufacturer</Label><Input id="ict-manufacturer" value={manufacturer} onChange={(event) => setManufacturer(event.target.value)} maxLength={100} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-model">Model</Label><Input id="ict-model" value={model} onChange={(event) => setModel(event.target.value)} maxLength={100} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-serial-number">Serial number</Label><Input id="ict-serial-number" value={serialNumber} onChange={(event) => setSerialNumber(event.target.value)} maxLength={120} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-hostname">Hostname</Label><Input id="ict-hostname" value={hostname} onChange={(event) => setHostname(event.target.value)} maxLength={120} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-ip-address">IP address</Label><Input id="ict-ip-address" value={ipAddress} onChange={(event) => setIpAddress(event.target.value)} placeholder="192.0.2.10 or IPv6" /></div>
                      <div className="space-y-1"><Label htmlFor="ict-mac-address">MAC address</Label><Input id="ict-mac-address" value={macAddress} onChange={(event) => setMacAddress(event.target.value)} maxLength={17} placeholder="00:11:22:33:44:55" /></div>
                      <div className="space-y-1"><Label htmlFor="ict-network-segment">Network / VLAN</Label><Input id="ict-network-segment" value={networkSegment} onChange={(event) => setNetworkSegment(event.target.value)} maxLength={120} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-location">Physical location</Label><Input id="ict-location" value={physicalLocation} onChange={(event) => setPhysicalLocation(event.target.value)} required maxLength={200} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-assigned-staff">Assigned staff</Label><Select id="ict-asset-assigned-staff" value={assignedStaffId} onChange={(event) => setAssignedStaffId(event.target.value)}><option value="">Unassigned</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.staff_number} · {person.first_name} {person.last_name}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-condition">Condition</Label><Select id="ict-asset-condition" value={assetCondition} onChange={(event) => setAssetCondition(event.target.value as IctAssetRow["condition"])}><option value="new">New</option><option value="good">Good</option><option value="fair">Fair</option><option value="poor">Poor</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-purchase-date">Purchase date</Label><Input id="ict-purchase-date" type="date" value={purchaseDate} onChange={(event) => setPurchaseDate(event.target.value)} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-purchase-cost">Purchase cost (KES)</Label><Input id="ict-purchase-cost" type="number" min="0" step="0.01" value={purchaseCost} onChange={(event) => setPurchaseCost(event.target.value)} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-notes">Notes</Label><Input id="ict-asset-notes" value={assetNotes} onChange={(event) => setAssetNotes(event.target.value)} maxLength={2000} /></div>
                      <Button type="submit" className="self-end" disabled={pending}>Register ICT asset</Button>
                    </form>
                    <DataTable data={assets} columns={assetColumns} exportFilename="ict-asset-register.csv" />
                    <div className="grid gap-3 md:grid-cols-5">
                      <div className="space-y-1"><Label htmlFor="ict-update-asset">Asset</Label><Select id="ict-update-asset" value={selectedAssetId} onChange={(event) => {
                        const assetId = event.target.value;
                        setSelectedAssetId(assetId);
                        const asset = assets.find((row) => row.id === assetId);
                        if (asset) {
                          setAssetStatus(asset.status);
                          setAssetAssignedStaffId(asset.assigned_staff_id ?? "");
                          setAssetUpdatedCondition(asset.condition);
                        }
                      }}><option value="">Select asset</option>{assets.filter((asset) => asset.status !== "disposed").map((asset) => <option key={asset.id} value={asset.id}>{asset.asset_tag} · {asset.asset_name}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-status">Status</Label><Select id="ict-asset-status" value={assetStatus} onChange={(event) => setAssetStatus(event.target.value as IctAssetRow["status"])} disabled={!selectedAsset}><option value="in_service">In service</option><option value="under_repair">Under repair</option><option value="retired">Retired</option><option value="disposed">Disposed</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-new-assignee">Assigned staff</Label><Select id="ict-asset-new-assignee" value={assetAssignedStaffId} onChange={(event) => setAssetAssignedStaffId(event.target.value)} disabled={!selectedAsset}><option value="">Unassigned</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.first_name} {person.last_name}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-new-condition">Condition</Label><Select id="ict-asset-new-condition" value={assetUpdatedCondition} onChange={(event) => setAssetUpdatedCondition(event.target.value as IctAssetRow["condition"])} disabled={!selectedAsset}><option value="new">New</option><option value="good">Good</option><option value="fair">Fair</option><option value="poor">Poor</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-asset-change-note">Change reason</Label><Input id="ict-asset-change-note" value={assetUpdateNote} onChange={(event) => setAssetUpdateNote(event.target.value)} required minLength={3} maxLength={2000} /></div>
                      <Button className="self-end" disabled={pending || !selectedAssetId || assetUpdateNote.trim().length < 3 || (["retired", "disposed"].includes(assetStatus) && Boolean(assetAssignedStaffId))} onClick={() => void runAction(
                        () => updateIctAsset(tenantId, {
                          assetId: selectedAssetId, status: assetStatus,
                          assignedStaffId: assetAssignedStaffId || null,
                          condition: assetUpdatedCondition, note: assetUpdateNote,
                        }),
                        "ICT asset status, assignment, and history updated."
                      )}>Save asset update</Button>
                    </div>
                  </CardContent>
                </Card>
                </section>

                <section hidden={activeWorkspace !== "asset-service"}>
                <Card>
                  <CardHeader><CardTitle>Asset servicing &amp; history</CardTitle><CardDescription>Record service work and review asset service and change history.</CardDescription></CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 md:grid-cols-4">
                      <div className="space-y-1"><Label htmlFor="ict-service-asset">Asset</Label><Select id="ict-service-asset" value={serviceAssetId} onChange={(event) => setServiceAssetId(event.target.value)} required><option value="">Select asset</option>{assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.asset_tag} · {asset.asset_name}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-service-technician">Technician</Label><Select id="ict-service-technician" value={serviceTechnicianId} onChange={(event) => setServiceTechnicianId(event.target.value)}><option value="">Not recorded</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.first_name} {person.last_name}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-service-type">Service type</Label><Input id="ict-service-type" value={serviceType} onChange={(event) => setServiceType(event.target.value)} required maxLength={100} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-service-date">Service date and time</Label><Input id="ict-service-date" type="datetime-local" value={servicedAt} onChange={(event) => setServicedAt(event.target.value)} required /></div>
                      <div className="space-y-1"><Label htmlFor="ict-service-vendor">Service provider</Label><Input id="ict-service-vendor" value={serviceVendor} onChange={(event) => setServiceVendor(event.target.value)} maxLength={160} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-service-cost">Service cost (KES)</Label><Input id="ict-service-cost" type="number" min="0" step="0.01" value={serviceCost} onChange={(event) => setServiceCost(event.target.value)} required /></div>
                      <div className="space-y-1 md:col-span-2"><Label htmlFor="ict-service-note">Service details</Label><Input id="ict-service-note" value={serviceNote} onChange={(event) => setServiceNote(event.target.value)} required minLength={3} maxLength={2000} /></div>
                      <Button className="self-end" disabled={pending || !serviceAssetId} onClick={() => void runAction(
                        () => recordIctAssetService(tenantId, {
                          assetId: serviceAssetId,
                          technicianStaffId: serviceTechnicianId || null,
                          serviceType,
                          serviceNote,
                          vendor: serviceVendor,
                          costKes: Number(serviceCost),
                          servicedAt: new Date(servicedAt).toISOString(),
                        }),
                        "ICT asset service record added."
                      )}>Record service</Button>
                    </div>
                    <DataTable data={dashboard?.asset_services ?? []} columns={assetServiceColumns} exportFilename="ict-asset-service-history.csv" />
                    <DataTable data={dashboard?.asset_history ?? []} columns={assetHistoryColumns} exportFilename="ict-asset-change-history.csv" />
                    <div className="flex items-center gap-2 text-xs text-slate-500"><Network className="h-4 w-4" />Network identifiers are visible only to authorized ICT managers.</div>
                  </CardContent>
                </Card>
                </section>

                <section hidden={activeWorkspace !== "licenses"}>
                <Card>
                  <CardHeader><CardTitle>Software licenses</CardTitle><CardDescription>Track products, vendors, seats, expiry, renewal costs, and contract references. Do not store license keys here.</CardDescription></CardHeader>
                  <CardContent className="space-y-4">
                    <form className="grid gap-3 md:grid-cols-3 xl:grid-cols-5" onSubmit={(event) => {
                      event.preventDefault();
                      void runAction(() => createIctSoftwareLicense(tenantId, {
                        productName, vendor: licenseVendor, licenseType,
                        totalSeats: Number(totalSeats), assignedSeats: Number(assignedSeats),
                        startsOn: licenseStartsOn, expiresOn: licenseExpiresOn || null,
                        renewalCostKes: renewalCost === "" ? null : Number(renewalCost),
                        contractReference, notes: licenseNotes,
                      }), "Software license recorded.");
                    }}>
                      <div className="space-y-1"><Label htmlFor="ict-license-product">Product</Label><Input id="ict-license-product" value={productName} onChange={(event) => setProductName(event.target.value)} required maxLength={160} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-vendor">Vendor</Label><Input id="ict-license-vendor" value={licenseVendor} onChange={(event) => setLicenseVendor(event.target.value)} required maxLength={160} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-type">License type</Label><Select id="ict-license-type" value={licenseType} onChange={(event) => setLicenseType(event.target.value as IctSoftwareLicenseRow["license_type"])}><option value="subscription">Subscription</option><option value="perpetual">Perpetual</option><option value="site">Site</option><option value="open_source">Open source</option><option value="other">Other</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-total-seats">Total seats</Label><Input id="ict-license-total-seats" type="number" min="1" step="1" value={totalSeats} onChange={(event) => setTotalSeats(event.target.value)} required /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-assigned-seats">Assigned seats</Label><Input id="ict-license-assigned-seats" type="number" min="0" step="1" value={assignedSeats} onChange={(event) => setAssignedSeats(event.target.value)} required /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-start">Starts on</Label><Input id="ict-license-start" type="date" value={licenseStartsOn} onChange={(event) => setLicenseStartsOn(event.target.value)} required /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-expiry">Expires on</Label><Input id="ict-license-expiry" type="date" value={licenseExpiresOn} onChange={(event) => setLicenseExpiresOn(event.target.value)} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-renewal-cost">Renewal cost (KES)</Label><Input id="ict-license-renewal-cost" type="number" min="0" step="0.01" value={renewalCost} onChange={(event) => setRenewalCost(event.target.value)} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-contract">Contract reference</Label><Input id="ict-license-contract" value={contractReference} onChange={(event) => setContractReference(event.target.value)} maxLength={120} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-notes">Notes</Label><Input id="ict-license-notes" value={licenseNotes} onChange={(event) => setLicenseNotes(event.target.value)} maxLength={2000} /></div>
                      <Button type="submit" className="self-end" disabled={pending}>Add software license</Button>
                    </form>
                    <DataTable data={dashboard?.licenses ?? []} columns={licenseColumns} exportFilename="ict-software-licenses.csv" />
                    <div className="grid gap-3 md:grid-cols-5">
                      <div className="space-y-1"><Label htmlFor="ict-license-to-update">License</Label><Select id="ict-license-to-update" value={selectedLicenseId} onChange={(event) => {
                        const id = event.target.value;
                        setSelectedLicenseId(id);
                        const license = dashboard?.licenses.find((row) => row.id === id);
                        if (license) {
                          setEditLicenseTotalSeats(String(license.total_seats));
                          setEditLicenseAssignedSeats(String(license.assigned_seats));
                          setEditLicenseStartsOn(license.starts_on);
                          setEditLicenseExpiresOn(license.expires_on ?? "");
                          setEditLicenseRenewalCost(license.renewal_cost_kes === null ? "" : String(license.renewal_cost_kes));
                          setEditLicenseStatus(license.status);
                          setEditLicenseNotes(license.notes);
                        }
                      }}><option value="">Select license to renew/update</option>{(dashboard?.licenses ?? []).map((license) => <option key={license.id} value={license.id}>{license.product_name}</option>)}</Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-edit-total">Total seats</Label><Input id="ict-license-edit-total" type="number" min="1" value={editLicenseTotalSeats} onChange={(event) => setEditLicenseTotalSeats(event.target.value)} disabled={!selectedLicense} required /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-edit-assigned">Assigned seats</Label><Input id="ict-license-edit-assigned" type="number" min="0" value={editLicenseAssignedSeats} onChange={(event) => setEditLicenseAssignedSeats(event.target.value)} disabled={!selectedLicense} required /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-edit-expiry">New expiry date</Label><Input id="ict-license-edit-expiry" type="date" value={editLicenseExpiresOn} onChange={(event) => setEditLicenseExpiresOn(event.target.value)} disabled={!selectedLicense} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-edit-status">License status</Label><Select id="ict-license-edit-status" value={editLicenseStatus} onChange={(event) => setEditLicenseStatus(event.target.value as IctSoftwareLicenseRow["status"])} disabled={!selectedLicense}><option value="active">Active</option><option value="suspended">Suspended</option><option value="cancelled">Cancelled</option></Select></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-edit-start">Starts on</Label><Input id="ict-license-edit-start" type="date" value={editLicenseStartsOn} onChange={(event) => setEditLicenseStartsOn(event.target.value)} disabled={!selectedLicense} required /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-edit-cost">Renewal cost (KES)</Label><Input id="ict-license-edit-cost" type="number" min="0" step="0.01" value={editLicenseRenewalCost} onChange={(event) => setEditLicenseRenewalCost(event.target.value)} disabled={!selectedLicense} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-edit-notes">Notes</Label><Input id="ict-license-edit-notes" value={editLicenseNotes} onChange={(event) => setEditLicenseNotes(event.target.value)} disabled={!selectedLicense} maxLength={2000} /></div>
                      <div className="space-y-1"><Label htmlFor="ict-license-reason">Update / renewal reason</Label><Input id="ict-license-reason" value={licenseUpdateReason} onChange={(event) => setLicenseUpdateReason(event.target.value)} required minLength={3} maxLength={1000} /></div>
                      <Button className="self-end" disabled={pending || !selectedLicenseId || !licenseUpdateReason.trim()} onClick={() => void runAction(
                        () => updateIctSoftwareLicense(tenantId, {
                          licenseId: selectedLicenseId,
                          totalSeats: Number(editLicenseTotalSeats),
                          assignedSeats: Number(editLicenseAssignedSeats),
                          startsOn: editLicenseStartsOn,
                          expiresOn: editLicenseExpiresOn || null,
                          renewalCostKes: editLicenseRenewalCost === "" ? null : Number(editLicenseRenewalCost),
                          status: editLicenseStatus,
                          notes: editLicenseNotes,
                          reason: licenseUpdateReason,
                        }),
                        "Software license updated."
                      )}>Save license update</Button>
                    </div>
                  </CardContent>
                </Card>
                <div className="flex items-center gap-2 text-xs text-slate-500"><KeyRound className="h-4 w-4" />License keys and credentials are intentionally not stored in EduCore.</div>
                </section>
              </>
            )}
          </>
        )}
      </div>
    </ModuleGate>
  );
}
