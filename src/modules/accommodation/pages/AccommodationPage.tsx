import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  BedDouble,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Home,
  Wrench,
} from "lucide-react";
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
  checkInHostelAllocation,
  checkOutHostelAllocation,
  createHostelBed,
  createHostelBlock,
  createHostelMaintenanceRequest,
  createHostelRoom,
  decideHostelApplication,
  decideHostelTransfer,
  getAccommodationDashboard,
  requestHostelTransfer,
  submitHostelApplication,
  updateHostelClearance,
  updateHostelMaintenanceRequest,
  updateHostelRoom,
  type HostelAllocationRow,
  type HostelApplicationRow,
  type HostelClearanceRow,
  type HostelMaintenanceRow,
  type HostelTransferRow,
} from "../services/accommodationService";

function asErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The accommodation operation failed.";
}

export function AccommodationPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [campusId, setCampusId] = useState("");
  const [blockCode, setBlockCode] = useState("");
  const [blockName, setBlockName] = useState("");
  const [genderRestriction, setGenderRestriction] = useState<"male" | "female" | "mixed">("mixed");
  const [roomBlockId, setRoomBlockId] = useState("");
  const [roomNumber, setRoomNumber] = useState("");
  const [floorNumber, setFloorNumber] = useState("1");
  const [bedCapacity, setBedCapacity] = useState("1");
  const [termFee, setTermFee] = useState("0");
  const [bedRoomId, setBedRoomId] = useState("");
  const [bedCode, setBedCode] = useState("");
  const [managedRoomId, setManagedRoomId] = useState("");
  const [managedRoomStatus, setManagedRoomStatus] = useState<"available" | "maintenance" | "closed">("available");
  const [managedRoomFee, setManagedRoomFee] = useState("0");

  const [applicationStudentId, setApplicationStudentId] = useState("");
  const [applicationTermId, setApplicationTermId] = useState("");
  const [preferredBlockId, setPreferredBlockId] = useState("");
  const [applicationNotes, setApplicationNotes] = useState("");
  const [approvalBedId, setApprovalBedId] = useState("");
  const [decisionNote, setDecisionNote] = useState("");

  const [transferAllocationId, setTransferAllocationId] = useState("");
  const [transferBedId, setTransferBedId] = useState("");
  const [transferReason, setTransferReason] = useState("");
  const [transferNote, setTransferNote] = useState("");

  const [maintenanceRoomId, setMaintenanceRoomId] = useState("");
  const [maintenanceBedId, setMaintenanceBedId] = useState("");
  const [maintenanceCategory, setMaintenanceCategory] = useState("");
  const [maintenanceDescription, setMaintenanceDescription] = useState("");
  const [maintenancePriority, setMaintenancePriority] = useState<HostelMaintenanceRow["priority"]>("normal");
  const [maintenanceEstimate, setMaintenanceEstimate] = useState("0");
  const [selectedMaintenance, setSelectedMaintenance] = useState("");
  const [maintenanceStatus, setMaintenanceStatus] = useState<"assigned" | "in_progress" | "completed" | "cancelled">("assigned");
  const [maintenanceAssignedStaffId, setMaintenanceAssignedStaffId] = useState("");
  const [maintenanceActualCost, setMaintenanceActualCost] = useState("");
  const [maintenanceResolution, setMaintenanceResolution] = useState("");

  const [clearanceAllocationId, setClearanceAllocationId] = useState("");
  const [roomInspected, setRoomInspected] = useState(false);
  const [keyReturned, setKeyReturned] = useState(false);
  const [feesCleared, setFeesCleared] = useState(false);
  const [clearanceStatus, setClearanceStatus] = useState<HostelClearanceRow["status"]>("pending");
  const [clearanceNotes, setClearanceNotes] = useState("");

  const dashboardQuery = useQuery({
    queryKey: ["accommodation-dashboard", tenantId],
    queryFn: () => getAccommodationDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const data = dashboardQuery.data;
  const beds = data?.beds ?? [];
  const allocations = data?.allocations ?? [];
  const activeAllocations = allocations.filter((allocation) =>
    allocation.status === "approved" || allocation.status === "checked_in"
  );
  const occupiedBeds = beds.filter((bed) => !bed.is_available).length;
  const pendingApplications = (data?.applications ?? []).filter((item) => item.status === "submitted").length;
  const openMaintenance = (data?.maintenance ?? []).filter((item) =>
    item.status !== "completed" && item.status !== "cancelled"
  ).length;

  const runAction = async (action: () => Promise<unknown>, successMessage: string) => {
    if (pending) return;
    setPending(true);
    setError(null);
    setFeedback(null);
    try {
      await action();
      await dashboardQuery.refetch();
      setFeedback(successMessage);
    } catch (actionError) {
      setError(asErrorMessage(actionError));
    } finally {
      setPending(false);
    }
  };

  const applicationColumns: ColumnDef<HostelApplicationRow>[] = [
    { key: "student", header: "Student", render: (row) => <span>{row.student_name}<span className="block text-xs text-slate-500">{row.admission_number}</span></span> },
    { key: "term", header: "Term", render: (row) => row.term_name },
    { key: "preference", header: "Preference", render: (row) => row.preferred_block_name ?? "Any block" },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "submitted" ? "warning" : row.status === "approved" ? "success" : "neutral"}>{row.status}</Badge> },
    { key: "date", header: "Applied", render: (row) => formatDateKe(row.submitted_at) },
    {
      key: "actions",
      header: "Decision",
      render: (row) => row.status === "submitted" ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending || !approvalBedId} onClick={() => void runAction(
            () => decideHostelApplication(tenantId, {
              applicationId: row.id, decision: "approved", bedId: approvalBedId, note: decisionNote,
            }),
            "Application approved, bed reserved, and accommodation invoice issued where a room fee applies."
          )}>Approve & assign</Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => void runAction(
            () => decideHostelApplication(tenantId, {
              applicationId: row.id, decision: "rejected", bedId: null, note: decisionNote,
            }),
            "Application rejected."
          )}>Reject</Button>
        </div>
      ) : row.decision_note ?? "—",
    },
  ];

  const allocationColumns: ColumnDef<HostelAllocationRow>[] = [
    { key: "student", header: "Student", render: (row) => <span>{row.student_name}<span className="block text-xs text-slate-500">{row.admission_number}</span></span> },
    { key: "room", header: "Placement", render: (row) => `${row.block_name} / ${row.room_number} / ${row.bed_code}` },
    { key: "term", header: "Term", render: (row) => row.term_name },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "checked_in" ? "success" : row.status === "approved" ? "info" : "neutral"}>{row.status}</Badge> },
    {
      key: "charge",
      header: "Accommodation charge",
      render: (row) => row.invoice_number
        ? <span>{formatKes(row.invoice_amount_kes ?? 0)}<span className="block text-xs text-slate-500">{row.invoice_number} · {row.invoice_status}, balance {formatKes(row.invoice_balance_kes ?? 0)}</span></span>
        : "No room fee",
    },
    {
      key: "actions",
      header: "Occupancy",
      render: (row) => row.status === "approved" ? (
        <Button size="sm" disabled={pending} onClick={() => void runAction(
          () => checkInHostelAllocation(tenantId, row.id), "Student checked in."
        )}>Check in</Button>
      ) : row.status === "checked_in" ? (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => void runAction(
          () => checkOutHostelAllocation(tenantId, row.id), "Student checked out; accommodation clearance opened."
        )}>Check out</Button>
      ) : row.checked_out_at ? formatDateKe(row.checked_out_at) : "—",
    },
  ];

  const transferColumns: ColumnDef<HostelTransferRow>[] = [
    { key: "student", header: "Student", render: (row) => <span>{row.student_name}<span className="block text-xs text-slate-500">{row.admission_number}</span></span> },
    { key: "from", header: "From", render: (row) => `${row.from_room_number} · ${row.from_bed_code}` },
    { key: "to", header: "Requested bed", render: (row) => `${row.to_block_name} / ${row.to_room_number} / ${row.to_bed_code}` },
    { key: "reason", header: "Reason", render: (row) => row.reason },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "requested" ? "warning" : row.status === "completed" ? "success" : "neutral"}>{row.status}</Badge> },
    {
      key: "actions",
      header: "Decision",
      render: (row) => row.status === "requested" ? (
        <div className="flex gap-2">
          <Button size="sm" disabled={pending} onClick={() => void runAction(
            () => decideHostelTransfer(tenantId, { transferId: row.id, approve: true, note: transferNote }),
            "Transfer approved; occupancy moved to the new bed."
          )}>Approve</Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => void runAction(
            () => decideHostelTransfer(tenantId, { transferId: row.id, approve: false, note: transferNote }),
            "Transfer rejected."
          )}>Reject</Button>
        </div>
      ) : row.decision_note ?? "—",
    },
  ];

  const maintenanceColumns: ColumnDef<HostelMaintenanceRow>[] = [
    { key: "location", header: "Location", render: (row) => `${row.block_name ?? "—"} / ${row.room_number ?? "—"}${row.bed_code ? ` / ${row.bed_code}` : ""}` },
    { key: "work", header: "Issue", render: (row) => <span>{row.category}<span className="block text-xs text-slate-500">{row.description}</span></span> },
    { key: "priority", header: "Priority", render: (row) => <Badge tone={row.priority === "urgent" || row.priority === "high" ? "danger" : "neutral"}>{row.priority}</Badge> },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "completed" ? "success" : row.status === "open" ? "warning" : "info"}>{row.status}</Badge> },
    { key: "cost", header: "Cost", render: (row) => row.actual_cost_kes === null ? `Estimate ${formatKes(row.estimated_cost_kes)}` : formatKes(row.actual_cost_kes) },
  ];

  const clearanceColumns: ColumnDef<HostelClearanceRow>[] = [
    { key: "student", header: "Student", render: (row) => <span>{row.student_name}<span className="block text-xs text-slate-500">{row.admission_number}</span></span> },
    { key: "room", header: "Room / Bed", render: (row) => `${row.block_name} / ${row.room_number} / ${row.bed_code}` },
    { key: "checks", header: "Checklist", render: (row) => `Room ${row.room_inspected ? "✓" : "—"} · Key ${row.key_returned ? "✓" : "—"} · Fees ${row.fees_cleared ? "✓" : "—"}` },
    { key: "status", header: "Status", render: (row) => <Badge tone={row.status === "cleared" ? "success" : row.status === "hold" ? "danger" : "warning"}>{row.status}</Badge> },
    { key: "updated", header: "Updated", render: (row) => formatDateKe(row.updated_at) },
  ];

  return (
    <ModuleGate moduleCode="hostel" requiredPermission="hostel.manage" moduleTitle="Accommodation & Hostels">
      <div className="space-y-6">
        <header>
          <h1 className="text-xl font-bold">Accommodation & Hostels</h1>
          <p className="text-xs text-slate-500">Applications, room and bed inventory, occupancy, charges, transfers, maintenance, and student clearance.</p>
        </header>

        {error && <ErrorState error={error} />}
        {feedback && <SuccessBanner message={feedback} />}
        {dashboardQuery.isError && <ErrorState error={asErrorMessage(dashboardQuery.error)} />}
        {dashboardQuery.isLoading ? <LoadingState message="Loading accommodation records..." /> : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard title="Hostel Blocks" value={data?.blocks.length ?? 0} icon={<Home className="h-4 w-4" />} />
              <KpiCard title="Bed Occupancy" value={`${occupiedBeds} / ${beds.length}`} icon={<BedDouble className="h-4 w-4" />} />
              <KpiCard title="Applications Awaiting Review" value={pendingApplications} icon={<ClipboardList className="h-4 w-4" />} />
              <KpiCard title="Open Maintenance" value={openMaintenance} icon={<Wrench className="h-4 w-4" />} />
            </div>

            <Card>
              <CardHeader><CardTitle>Hostel inventory</CardTitle><CardDescription>Set up blocks, room capacity and term charges, then register individual beds.</CardDescription></CardHeader>
              <CardContent className="space-y-5">
                <form className="grid gap-3 md:grid-cols-5" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => createHostelBlock(tenantId, {
                    campusId, code: blockCode, name: blockName, genderRestriction,
                  }), "Hostel block created.");
                }}>
                  <div className="space-y-1"><Label htmlFor="hostel-campus">Campus</Label><Select id="hostel-campus" value={campusId} onChange={(event) => setCampusId(event.target.value)} required><option value="">Select campus</option>{(data?.campuses ?? []).map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-block-code">Block code</Label><Input id="hostel-block-code" value={blockCode} onChange={(event) => setBlockCode(event.target.value)} required maxLength={24} /></div>
                  <div className="space-y-1"><Label htmlFor="hostel-block-name">Block name</Label><Input id="hostel-block-name" value={blockName} onChange={(event) => setBlockName(event.target.value)} required maxLength={120} /></div>
                  <div className="space-y-1"><Label htmlFor="hostel-gender">Gender restriction</Label><Select id="hostel-gender" value={genderRestriction} onChange={(event) => setGenderRestriction(event.target.value as typeof genderRestriction)}><option value="mixed">Mixed</option><option value="male">Male</option><option value="female">Female</option></Select></div>
                  <Button type="submit" className="self-end" disabled={pending || !data?.campuses.length}><Building2 className="h-4 w-4" />Add block</Button>
                </form>

                <form className="grid gap-3 md:grid-cols-6" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => createHostelRoom(tenantId, {
                    blockId: roomBlockId, roomNumber, floorNumber: Number(floorNumber),
                    bedCapacity: Number(bedCapacity), termFeeKes: Number(termFee),
                  }), "Room created. Accommodation charges are set from this room's term fee.");
                }}>
                  <div className="space-y-1"><Label htmlFor="hostel-room-block">Block</Label><Select id="hostel-room-block" value={roomBlockId} onChange={(event) => setRoomBlockId(event.target.value)} required><option value="">Select block</option>{(data?.blocks ?? []).map((block) => <option key={block.id} value={block.id}>{block.name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-room-number">Room</Label><Input id="hostel-room-number" value={roomNumber} onChange={(event) => setRoomNumber(event.target.value)} required maxLength={24} /></div>
                  <div className="space-y-1"><Label htmlFor="hostel-floor">Floor</Label><Input id="hostel-floor" type="number" min="0" value={floorNumber} onChange={(event) => setFloorNumber(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="hostel-capacity">Bed capacity</Label><Input id="hostel-capacity" type="number" min="1" max="100" value={bedCapacity} onChange={(event) => setBedCapacity(event.target.value)} required /></div>
                  <div className="space-y-1"><Label htmlFor="hostel-fee">Term fee (KES)</Label><Input id="hostel-fee" type="number" min="0" step="0.01" value={termFee} onChange={(event) => setTermFee(event.target.value)} required /></div>
                  <Button type="submit" className="self-end" disabled={pending || !data?.blocks.length}>Add room</Button>
                </form>

                <form className="grid gap-3 md:grid-cols-3" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => createHostelBed(tenantId, bedRoomId, bedCode), "Bed added to room inventory.");
                }}>
                  <div className="space-y-1"><Label htmlFor="hostel-bed-room">Room</Label><Select id="hostel-bed-room" value={bedRoomId} onChange={(event) => setBedRoomId(event.target.value)} required><option value="">Select room</option>{(data?.rooms ?? []).map((room) => <option key={room.id} value={room.id}>{room.block_name} / {room.room_number}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-bed-code">Bed code</Label><Input id="hostel-bed-code" value={bedCode} onChange={(event) => setBedCode(event.target.value)} required maxLength={24} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !data?.rooms.length}>Add bed</Button>
                </form>
                <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => updateHostelRoom(tenantId, {
                    roomId: managedRoomId, status: managedRoomStatus, termFeeKes: Number(managedRoomFee),
                  }), "Room status and accommodation fee updated.");
                }}>
                  <div className="space-y-1"><Label htmlFor="hostel-manage-room">Update room</Label><Select id="hostel-manage-room" value={managedRoomId} onChange={(event) => {
                    setManagedRoomId(event.target.value);
                    const room = data?.rooms.find((candidate) => candidate.id === event.target.value);
                    if (room) {
                      setManagedRoomStatus(room.status);
                      setManagedRoomFee(String(room.term_fee_kes));
                    }
                  }} required><option value="">Select room</option>{(data?.rooms ?? []).map((room) => <option key={room.id} value={room.id}>{room.block_name} / {room.room_number}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-room-status">Room status</Label><Select id="hostel-room-status" value={managedRoomStatus} onChange={(event) => setManagedRoomStatus(event.target.value as typeof managedRoomStatus)}><option value="available">Available</option><option value="maintenance">Maintenance</option><option value="closed">Closed</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-room-fee-update">Term fee (KES)</Label><Input id="hostel-room-fee-update" type="number" min="0" step="0.01" value={managedRoomFee} onChange={(event) => setManagedRoomFee(event.target.value)} required /></div>
                  <Button type="submit" className="self-end" disabled={pending || !managedRoomId}>Update room</Button>
                </form>
                <DataTable data={data?.beds ?? []} columns={[
                  { key: "block", header: "Block", render: (bed) => bed.block_name },
                  { key: "room", header: "Room", render: (bed) => bed.room_number },
                  { key: "bed", header: "Bed", render: (bed) => bed.bed_code },
                  { key: "availability", header: "Availability", render: (bed) => <Badge tone={bed.is_available ? "success" : "warning"}>{bed.is_available ? "Available" : "Occupied / unavailable"}</Badge> },
                ]} exportFilename="hostel-bed-inventory.csv" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Accommodation applications</CardTitle><CardDescription>Record a student's term application and assign a compatible bed when approving. Approval creates a Finance invoice when the room has a term fee.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-5" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => submitHostelApplication(tenantId, {
                    studentId: applicationStudentId, termId: applicationTermId,
                    preferredBlockId: preferredBlockId || null, notes: applicationNotes,
                  }), "Accommodation application submitted.");
                }}>
                  <div className="space-y-1"><Label htmlFor="hostel-student">Student</Label><Select id="hostel-student" value={applicationStudentId} onChange={(event) => setApplicationStudentId(event.target.value)} required><option value="">Select student</option>{(data?.students ?? []).map((student) => <option key={student.id} value={student.id}>{student.admission_number} · {student.first_name} {student.last_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-term">Academic term</Label><Select id="hostel-term" value={applicationTermId} onChange={(event) => setApplicationTermId(event.target.value)} required><option value="">Select term</option>{(data?.terms ?? []).map((term) => <option key={term.id} value={term.id}>{term.name} ({term.code})</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-preference">Preferred block</Label><Select id="hostel-preference" value={preferredBlockId} onChange={(event) => setPreferredBlockId(event.target.value)}><option value="">No preference</option>{(data?.blocks ?? []).map((block) => <option key={block.id} value={block.id}>{block.name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-application-notes">Notes</Label><Input id="hostel-application-notes" value={applicationNotes} onChange={(event) => setApplicationNotes(event.target.value)} maxLength={1000} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !data?.students.length || !data?.terms.length}>Submit application</Button>
                </form>
                <div className="grid gap-3 md:grid-cols-3">
                  <div className="space-y-1"><Label htmlFor="hostel-approval-bed">Bed for application decision</Label><Select id="hostel-approval-bed" value={approvalBedId} onChange={(event) => setApprovalBedId(event.target.value)}><option value="">Select available bed</option>{beds.filter((bed) => bed.is_available).map((bed) => <option key={bed.id} value={bed.id}>{bed.block_name} / {bed.room_number} / {bed.bed_code}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-decision-note">Decision note</Label><Input id="hostel-decision-note" value={decisionNote} onChange={(event) => setDecisionNote(event.target.value)} maxLength={1000} /></div>
                </div>
                <DataTable data={data?.applications ?? []} columns={applicationColumns} exportFilename="hostel-applications.csv" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Allocations, occupancy & charges</CardTitle><CardDescription>Approved allocations reserve beds; check in and out students to track actual occupancy. Charges are issued as student invoices and payments remain in Finance.</CardDescription></CardHeader>
              <CardContent><DataTable data={allocations} columns={allocationColumns} exportFilename="hostel-allocations.csv" /></CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Bed transfer requests</CardTitle><CardDescription>Transfers are approved atomically; the old bed is released and the new bed occupied in one operation.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => requestHostelTransfer(tenantId, {
                    allocationId: transferAllocationId, targetBedId: transferBedId, reason: transferReason,
                  }), "Transfer request submitted.");
                }}>
                  <div className="space-y-1"><Label htmlFor="hostel-transfer-student">Checked-in student</Label><Select id="hostel-transfer-student" value={transferAllocationId} onChange={(event) => setTransferAllocationId(event.target.value)} required><option value="">Select student</option>{activeAllocations.filter((allocation) => allocation.status === "checked_in").map((allocation) => <option key={allocation.id} value={allocation.id}>{allocation.admission_number} · {allocation.student_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-transfer-bed">Requested bed</Label><Select id="hostel-transfer-bed" value={transferBedId} onChange={(event) => setTransferBedId(event.target.value)} required><option value="">Select bed</option>{beds.filter((bed) => bed.is_available).map((bed) => <option key={bed.id} value={bed.id}>{bed.block_name} / {bed.room_number} / {bed.bed_code}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-transfer-reason">Reason</Label><Input id="hostel-transfer-reason" value={transferReason} onChange={(event) => setTransferReason(event.target.value)} required maxLength={1000} /></div>
                  <Button type="submit" className="self-end" disabled={pending || !activeAllocations.length || !beds.some((bed) => bed.is_available)}><ArrowLeftRight className="h-4 w-4" />Request transfer</Button>
                </form>
                <div className="max-w-md space-y-1"><Label htmlFor="hostel-transfer-note">Decision note</Label><Input id="hostel-transfer-note" value={transferNote} onChange={(event) => setTransferNote(event.target.value)} maxLength={1000} /></div>
                <DataTable data={data?.transfers ?? []} columns={transferColumns} exportFilename="hostel-transfers.csv" />
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Maintenance & facilities</CardTitle><CardDescription>Track repair requests, urgency, assigned staff, estimated and actual costs, and resolution history.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <form className="grid gap-3 md:grid-cols-4" onSubmit={(event) => {
                  event.preventDefault();
                  void runAction(() => createHostelMaintenanceRequest(tenantId, {
                    roomId: maintenanceRoomId || null, bedId: maintenanceBedId || null,
                    category: maintenanceCategory, description: maintenanceDescription,
                    priority: maintenancePriority, estimatedCostKes: Number(maintenanceEstimate),
                  }), "Maintenance request recorded.");
                }}>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-room">Room</Label><Select id="hostel-maintenance-room" value={maintenanceRoomId} onChange={(event) => setMaintenanceRoomId(event.target.value)}><option value="">Whole facility / choose bed</option>{(data?.rooms ?? []).map((room) => <option key={room.id} value={room.id}>{room.block_name} / {room.room_number}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-bed">Bed (optional)</Label><Select id="hostel-maintenance-bed" value={maintenanceBedId} onChange={(event) => setMaintenanceBedId(event.target.value)}><option value="">No specific bed</option>{beds.map((bed) => <option key={bed.id} value={bed.id}>{bed.block_name} / {bed.room_number} / {bed.bed_code}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-category">Category</Label><Input id="hostel-maintenance-category" value={maintenanceCategory} onChange={(event) => setMaintenanceCategory(event.target.value)} required maxLength={80} /></div>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-priority">Priority</Label><Select id="hostel-maintenance-priority" value={maintenancePriority} onChange={(event) => setMaintenancePriority(event.target.value as HostelMaintenanceRow["priority"])}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></Select></div>
                  <div className="space-y-1 md:col-span-2"><Label htmlFor="hostel-maintenance-description">Description</Label><Input id="hostel-maintenance-description" value={maintenanceDescription} onChange={(event) => setMaintenanceDescription(event.target.value)} required maxLength={2000} /></div>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-estimate">Estimated cost (KES)</Label><Input id="hostel-maintenance-estimate" type="number" min="0" step="0.01" value={maintenanceEstimate} onChange={(event) => setMaintenanceEstimate(event.target.value)} required /></div>
                  <Button type="submit" className="self-end" disabled={pending || (!maintenanceRoomId && !maintenanceBedId)}><Wrench className="h-4 w-4" />Report issue</Button>
                </form>
                <DataTable data={data?.maintenance ?? []} columns={maintenanceColumns} exportFilename="hostel-maintenance.csv" />
                <div className="grid gap-3 md:grid-cols-5">
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-select">Work order</Label><Select id="hostel-maintenance-select" value={selectedMaintenance} onChange={(event) => setSelectedMaintenance(event.target.value)}><option value="">Select open request</option>{(data?.maintenance ?? []).filter((request) => request.status !== "completed" && request.status !== "cancelled").map((request) => <option key={request.id} value={request.id}>{request.category} · {request.status}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-next">Next status</Label><Select id="hostel-maintenance-next" value={maintenanceStatus} onChange={(event) => setMaintenanceStatus(event.target.value as typeof maintenanceStatus)}><option value="assigned">Assigned</option><option value="in_progress">In progress</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option></Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-assignee">Assigned technician</Label><Select id="hostel-maintenance-assignee" value={maintenanceAssignedStaffId} onChange={(event) => setMaintenanceAssignedStaffId(event.target.value)}><option value="">Unassigned</option>{(data?.staff ?? []).map((staff) => <option key={staff.id} value={staff.id}>{staff.staff_number} · {staff.first_name} {staff.last_name}</option>)}</Select></div>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-cost">Actual cost (KES)</Label><Input id="hostel-maintenance-cost" type="number" min="0" step="0.01" value={maintenanceActualCost} onChange={(event) => setMaintenanceActualCost(event.target.value)} /></div>
                  <div className="space-y-1"><Label htmlFor="hostel-maintenance-resolution">Completion / work note</Label><Input id="hostel-maintenance-resolution" value={maintenanceResolution} onChange={(event) => setMaintenanceResolution(event.target.value)} maxLength={1000} /></div>
                  <Button className="self-end" disabled={pending || !selectedMaintenance} onClick={() => void runAction(
                    () => updateHostelMaintenanceRequest(tenantId, {
                      requestId: selectedMaintenance, status: maintenanceStatus,
                      assignedStaffId: maintenanceAssignedStaffId || null,
                      actualCostKes: maintenanceActualCost === "" ? null : Number(maintenanceActualCost),
                      resolutionNote: maintenanceResolution,
                    }),
                    "Maintenance work order updated."
                  )}>Save work order</Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle>Student accommodation clearance</CardTitle><CardDescription>Checking out opens a clearance record. All checklist items are required before marking it cleared.</CardDescription></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 md:grid-cols-5">
                  <div className="space-y-1"><Label htmlFor="hostel-clearance-allocation">Checked-out allocation</Label><Select id="hostel-clearance-allocation" value={clearanceAllocationId} onChange={(event) => setClearanceAllocationId(event.target.value)}><option value="">Select allocation</option>{allocations.filter((allocation) => allocation.status === "checked_out").map((allocation) => <option key={allocation.id} value={allocation.id}>{allocation.admission_number} · {allocation.student_name} · {allocation.room_number}</option>)}</Select></div>
                  <label className="flex items-center gap-2 self-end text-xs"><input type="checkbox" checked={roomInspected} onChange={(event) => setRoomInspected(event.target.checked)} />Room inspected</label>
                  <label className="flex items-center gap-2 self-end text-xs"><input type="checkbox" checked={keyReturned} onChange={(event) => setKeyReturned(event.target.checked)} />Key returned</label>
                  <label className="flex items-center gap-2 self-end text-xs"><input type="checkbox" checked={feesCleared} onChange={(event) => setFeesCleared(event.target.checked)} />Fees confirmed clear</label>
                  <div className="space-y-1"><Label htmlFor="hostel-clearance-status">Clearance status</Label><Select id="hostel-clearance-status" value={clearanceStatus} onChange={(event) => setClearanceStatus(event.target.value as HostelClearanceRow["status"])}><option value="pending">Pending</option><option value="hold">On hold</option><option value="cleared">Cleared</option></Select></div>
                  <div className="space-y-1 md:col-span-3"><Label htmlFor="hostel-clearance-notes">Notes</Label><Input id="hostel-clearance-notes" value={clearanceNotes} onChange={(event) => setClearanceNotes(event.target.value)} maxLength={1000} /></div>
                  <Button className="self-end" disabled={pending || !clearanceAllocationId} onClick={() => void runAction(
                    () => updateHostelClearance(tenantId, {
                      allocationId: clearanceAllocationId, roomInspected, keyReturned, feesCleared,
                      status: clearanceStatus, notes: clearanceNotes,
                    }),
                    "Accommodation clearance updated."
                  )}><ClipboardCheck className="h-4 w-4" />Save clearance</Button>
                </div>
                <DataTable data={data?.clearances ?? []} columns={clearanceColumns} exportFilename="hostel-clearance.csv" />
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
