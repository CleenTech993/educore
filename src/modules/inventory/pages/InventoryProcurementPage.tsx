import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Package } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import { ProcurementLifecycleWorkspace } from "./ProcurementLifecycleWorkspace";
import { DepartmentAssetApprovalCard } from "../../departments/components/DepartmentAssetApprovalCard";
import {
  listInventoryItems,
  listInventoryStockMovements,
  listPurchaseRequisitions,
  submitInventoryStockMovement,
  submitPurchaseRequisitionForApproval,
  type InventoryItemRow,
  type InventoryStockMovementRow,
  type PurchaseRequisitionRow,
} from "../services/inventoryService";

export function InventoryProcurementPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [movementType, setMovementType] = useState<InventoryStockMovementRow["movement_type"]>("receipt");
  const [movementItemId, setMovementItemId] = useState("");
  const [movementQuantity, setMovementQuantity] = useState("");
  const [movementReason, setMovementReason] = useState("");
  const [movementReference, setMovementReference] = useState("");

  const itemsQuery = useQuery({ queryKey: ["inventory", tenantId], queryFn: () => listInventoryItems(tenantId), enabled: Boolean(tenantId) });
  const movementsQuery = useQuery({
    queryKey: ["inventory-stock-movements", tenantId],
    queryFn: () => listInventoryStockMovements(tenantId),
    enabled: Boolean(tenantId),
  });
  const reqsQuery = useQuery({ queryKey: ["requisitions", tenantId], queryFn: () => listPurchaseRequisitions(tenantId), enabled: Boolean(tenantId) });

  const movementMutation = useMutation({
    mutationFn: () => submitInventoryStockMovement({
      tenantId,
      inventoryItemId: movementItemId,
      movementType,
      quantity: Number(movementQuantity),
      reason: movementReason,
      referenceNumber: movementReference,
    }),
    onSuccess: async () => {
      setFeedback("Stock movement submitted for sequential approval. On-hand stock changes only after final approval.");
      setMovementQuantity("");
      setMovementReason("");
      setMovementReference("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["inventory-stock-movements", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] }),
      ]);
    },
  });

  const submitMutation = useMutation({
    mutationFn: (id: string) => submitPurchaseRequisitionForApproval(tenantId, id),
    onSuccess: async () => {
      setFeedback("Purchase requisition submitted for approval.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["requisitions", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] }),
      ]);
    },
  });

  const items = itemsQuery.data ?? [];
  const movements = movementsQuery.data ?? [];
  const lowStock = items.filter((i) => Number(i.quantity_on_hand) <= Number(i.reorder_level));
  const pendingMovementCount = movements.filter((movement) => movement.status === "pending").length;
  const parsedQuantity = Number(movementQuantity);
  const movementQuantityValid = Number.isFinite(parsedQuantity) &&
    (movementType === "adjustment" ? parsedQuantity !== 0 : parsedQuantity > 0);
  const errors = [itemsQuery.error, movementsQuery.error, reqsQuery.error, movementMutation.error, submitMutation.error]
    .filter((error): error is Error => error instanceof Error);

  const itemCols: ColumnDef<InventoryItemRow>[] = [
    { key: "code", header: "Item Code", render: (i) => <span className="font-mono text-xs">{i.item_code}</span> },
    { key: "name", header: "Item / Asset", render: (i) => i.name },
    { key: "qty", header: "Stock", render: (i) => `${i.quantity_on_hand} ${i.unit_of_measure}` },
    {
      key: "alert",
      header: "Level",
      render: (i) =>
        Number(i.quantity_on_hand) <= Number(i.reorder_level) ? (
          <Badge tone="danger">Low Stock</Badge>
        ) : (
          <Badge tone="success">OK</Badge>
        ),
    },
  ];

  const reqCols: ColumnDef<PurchaseRequisitionRow>[] = [
    { key: "no", header: "Req No.", render: (r) => <span className="font-mono text-xs">{r.requisition_number}</span> },
    { key: "amt", header: "Est. Total", render: (r) => formatKes(Number(r.estimated_total_kes)) },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <Badge tone={r.status === "approved" ? "success" : r.status === "rejected" ? "danger" : "warning"}>
          {r.status}
        </Badge>
      ),
    },
    {
      key: "approval",
      header: "Approval",
      render: (r) =>
        r.workflow_request_status === "pending"
          ? `Awaiting ${r.current_step_name ?? "approval"}`
          : r.workflow_request_status === "cancelled"
          ? "Approval cancelled"
          : r.workflow_request_status === "rejected"
          ? "Workflow rejected"
          : r.workflow_request_status === "approved"
          ? "Approved"
          : "Not submitted",
    },
    {
      key: "action",
      header: "Action",
      render: (r) =>
        r.status === "pending" &&
        (r.workflow_request_status === null || r.workflow_request_status === "cancelled") ? (
          <Button
            size="sm"
            disabled={submitMutation.isPending}
            onClick={() => {
              setFeedback(null);
              submitMutation.mutate(r.id);
            }}
          >
            Submit for approval
          </Button>
        ) : null,
    },
  ];

  const movementCols: ColumnDef<InventoryStockMovementRow>[] = [
    { key: "created", header: "Submitted", render: (movement) => new Date(movement.created_at).toLocaleString() },
    { key: "item", header: "Item", render: (movement) => `${movement.item_code} — ${movement.item_name}` },
    { key: "type", header: "Movement", render: (movement) => movement.movement_type },
    {
      key: "quantity",
      header: "Quantity change",
      render: (movement) => {
        const quantity = Math.abs(Number(movement.quantity_delta)).toLocaleString(undefined, { maximumFractionDigits: 2 });
        return `${movement.quantity_delta > 0 ? "+" : "-"}${quantity} ${movement.unit_of_measure}`;
      },
    },
    {
      key: "balance",
      header: "Balance after approval",
      render: (movement) => movement.quantity_before === null || movement.quantity_after === null
        ? "—"
        : `${movement.quantity_before} to ${movement.quantity_after} ${movement.unit_of_measure}`,
    },
    {
      key: "status",
      header: "Status",
      render: (movement) => (
        <Badge tone={movement.status === "approved" ? "success" : movement.status === "rejected" ? "danger" : "warning"}>
          {movement.status}
        </Badge>
      ),
    },
    {
      key: "approval",
      header: "Approval",
      render: (movement) =>
        movement.workflow_request_status === "pending"
          ? `Awaiting ${movement.current_step_name ?? "approval"}`
          : movement.workflow_request_status === "cancelled"
          ? "Approval cancelled"
          : movement.workflow_request_status === "rejected"
          ? "Returned; submit a corrected movement"
          : movement.workflow_request_status === "approved"
          ? "Approved"
          : "Not submitted",
    },
    { key: "reason", header: "Reason", render: (movement) => movement.reason },
    { key: "reference", header: "Reference", render: (movement) => movement.reference_number ?? "—" },
  ];

  return (
    <ModuleGate moduleCode="inventory" requiredPermission="inventory.manage" moduleTitle="Procurement & Inventory">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Stores, Workshop Equipment & Procurement</h1>
          <p className="text-xs text-slate-500">
            Stock receipts, issues and signed adjustments apply only after sequential approval, alongside procurement and asset tracking.
            Configure active purchase_requisition and inventory_stock_movement_approval workflows before submitting requests.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Stock & Asset Items" value={items.length} icon={<Package className="h-4 w-4" />} />
          <KpiCard title="Low Stock Alerts" value={lowStock.length} icon={<AlertTriangle className="h-4 w-4" />} />
          <KpiCard title="Pending Requisitions" value={(reqsQuery.data ?? []).filter((r) => r.status === "pending").length} />
          <KpiCard title="Pending Stock Movements" value={pendingMovementCount} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Record Stock Movement</CardTitle>
            <p className="text-sm text-slate-500">
              Receipts and issues take a positive quantity. Adjustments use a signed change (+ to add, - to remove).
              On-hand stock is updated only when the final workflow approver approves.
            </p>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3 md:grid-cols-3"
              onSubmit={(event) => {
                event.preventDefault();
                setFeedback(null);
                movementMutation.mutate();
              }}
            >
              <label className="grid gap-1 text-sm">
                Item
                <select
                  aria-label="Inventory item"
                  className="rounded border px-3 py-2"
                  required
                  value={movementItemId}
                  onChange={(event) => setMovementItemId(event.target.value)}
                >
                  <option value="">Select an item</option>
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>{item.item_code} — {item.name}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Movement type
                <select
                  aria-label="Movement type"
                  className="rounded border px-3 py-2"
                  value={movementType}
                  onChange={(event) => setMovementType(event.target.value as InventoryStockMovementRow["movement_type"])}
                >
                  <option value="receipt">Receipt</option>
                  <option value="issue">Issue</option>
                  <option value="adjustment">Adjustment</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                {movementType === "adjustment" ? "Signed adjustment quantity" : "Quantity"}
                <input
                  aria-label={movementType === "adjustment" ? "Signed adjustment quantity" : "Quantity"}
                  className="rounded border px-3 py-2"
                  type="number"
                  step="0.01"
                  min={movementType === "adjustment" ? undefined : "0.01"}
                  required
                  value={movementQuantity}
                  onChange={(event) => setMovementQuantity(event.target.value)}
                />
              </label>
              <label className="grid gap-1 text-sm md:col-span-2">
                Reason
                <input
                  aria-label="Movement reason"
                  className="rounded border px-3 py-2"
                  minLength={3}
                  maxLength={2000}
                  required
                  value={movementReason}
                  onChange={(event) => setMovementReason(event.target.value)}
                />
              </label>
              <label className="grid gap-1 text-sm">
                Reference (optional)
                <input
                  aria-label="Movement reference"
                  className="rounded border px-3 py-2"
                  maxLength={100}
                  value={movementReference}
                  onChange={(event) => setMovementReference(event.target.value)}
                />
              </label>
              <div className="md:col-span-3">
                <Button
                  type="submit"
                  disabled={
                    !movementItemId ||
                    !movementQuantityValid ||
                    movementReason.trim().length < 3 ||
                    movementMutation.isPending
                  }
                >
                  Submit stock movement for approval
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Recent Stock Movements</CardTitle></CardHeader>
          <CardContent>
            {movementsQuery.isLoading ? (
              <LoadingState />
            ) : (
              <DataTable
                data={movements}
                columns={movementCols}
                emptyMessage="No stock movements have been submitted."
              />
            )}
          </CardContent>
        </Card>

        {itemsQuery.isLoading ? <LoadingState /> : (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Stores & Workshop Assets</CardTitle></CardHeader>
              <CardContent><DataTable data={items} columns={itemCols} exportFilename="inventory.csv" /></CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Purchase Requisitions</CardTitle></CardHeader>
              <CardContent><DataTable data={reqsQuery.data ?? []} columns={reqCols} /></CardContent>
            </Card>
          </div>
        )}
        <DepartmentAssetApprovalCard />
        <ProcurementLifecycleWorkspace />
      </div>
    </ModuleGate>
  );
}
