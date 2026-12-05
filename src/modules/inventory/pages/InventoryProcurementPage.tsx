import { useEffect, useState } from "react";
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
  listInventoryStores,
  listInventoryStoreBalances,
  listInventoryStoreBatches,
  listInventoryStoreMovements,
  createInventoryStore,
  listPurchaseRequisitions,
  submitInventoryStoreMovement,
  updateInventoryItemTracking,
  updateInventoryStoreReorderLevel,
  submitPurchaseRequisitionForApproval,
  type InventoryStoreBalanceRow,
  type InventoryStoreMovementRow,
  type InventoryStoreRow,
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
  const [movementBatchNumber, setMovementBatchNumber] = useState("");
  const [movementExpiryDate, setMovementExpiryDate] = useState("");
  const [movementUnitCost, setMovementUnitCost] = useState("");
  const [selectedStoreId, setSelectedStoreId] = useState("");
  const [newStoreCode, setNewStoreCode] = useState("");
  const [newStoreName, setNewStoreName] = useState("");
  const [newStoreLocation, setNewStoreLocation] = useState("");
  const [newStoreType, setNewStoreType] = useState<InventoryStoreRow["store_type"]>("departmental");
  const [configItemId, setConfigItemId] = useState("");
  const [configRequiresBatch, setConfigRequiresBatch] = useState(false);
  const [configRequiresExpiry, setConfigRequiresExpiry] = useState(false);
  const [configReorderLevel, setConfigReorderLevel] = useState("");

  const itemsQuery = useQuery({ queryKey: ["inventory", tenantId], queryFn: () => listInventoryItems(tenantId), enabled: Boolean(tenantId) });
  const storesQuery = useQuery({
    queryKey: ["inventory-stores", tenantId],
    queryFn: () => listInventoryStores(tenantId),
    enabled: Boolean(tenantId),
  });
  useEffect(() => {
    setSelectedStoreId("");
    setMovementItemId("");
    setConfigItemId("");
  }, [tenantId]);
  useEffect(() => {
    if (!selectedStoreId && storesQuery.data?.length) {
      setSelectedStoreId(storesQuery.data.find((store) => store.is_primary)?.id ?? storesQuery.data[0].id);
    }
  }, [selectedStoreId, storesQuery.data]);
  const balancesQuery = useQuery({
    queryKey: ["inventory-store-balances", tenantId, selectedStoreId],
    queryFn: () => listInventoryStoreBalances(tenantId, selectedStoreId),
    enabled: Boolean(tenantId && selectedStoreId),
  });
  const batchesQuery = useQuery({
    queryKey: ["inventory-store-batches", tenantId, selectedStoreId],
    queryFn: () => listInventoryStoreBatches(tenantId, selectedStoreId),
    enabled: Boolean(tenantId && selectedStoreId),
  });
  const movementsQuery = useQuery({
    queryKey: ["inventory-store-movements", tenantId, selectedStoreId],
    queryFn: () => listInventoryStoreMovements(tenantId, selectedStoreId),
    enabled: Boolean(tenantId && selectedStoreId),
  });
  const reqsQuery = useQuery({ queryKey: ["requisitions", tenantId], queryFn: () => listPurchaseRequisitions(tenantId), enabled: Boolean(tenantId) });

  const movementMutation = useMutation({
    mutationFn: () => submitInventoryStoreMovement(tenantId, {
      storeId: selectedStoreId,
      inventoryItemId: movementItemId,
      movementType,
      quantity: Number(movementQuantity),
      reason: movementReason,
      referenceNumber: movementReference,
      batchNumber: movementBatchNumber,
      expiryDate: movementExpiryDate || null,
      unitCostKes: movementUnitCost ? Number(movementUnitCost) : null,
    }),
    onSuccess: async () => {
      setFeedback("Stock movement submitted for sequential approval. Store and batch balances update only after final approval.");
      setMovementQuantity("");
      setMovementReason("");
      setMovementReference("");
      setMovementBatchNumber("");
      setMovementExpiryDate("");
      setMovementUnitCost("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["inventory-store-movements", tenantId, selectedStoreId] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-store-balances", tenantId, selectedStoreId] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-store-batches", tenantId, selectedStoreId] }),
        queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] }),
      ]);
    },
  });
  const createStoreMutation = useMutation({
    mutationFn: () => createInventoryStore(tenantId, {
      storeCode: newStoreCode,
      name: newStoreName,
      storeType: newStoreType,
      location: newStoreLocation,
    }),
    onSuccess: async (storeId) => {
      setSelectedStoreId(storeId);
      setNewStoreCode("");
      setNewStoreName("");
      setNewStoreLocation("");
      setFeedback("Store created. Existing inventory items are available for stock movement.");
      await queryClient.invalidateQueries({ queryKey: ["inventory-stores", tenantId] });
    },
  });
  const trackingMutation = useMutation({
    mutationFn: () => updateInventoryItemTracking(tenantId, {
      inventoryItemId: configItemId,
      requiresBatch: configRequiresBatch,
      requiresExpiryDate: configRequiresExpiry,
    }),
    onSuccess: async () => {
      setFeedback("Item batch and expiry tracking settings updated.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["inventory-store-balances", tenantId, selectedStoreId] }),
        queryClient.invalidateQueries({ queryKey: ["inventory-store-batches", tenantId, selectedStoreId] }),
      ]);
    },
  });
  const reorderMutation = useMutation({
    mutationFn: () => updateInventoryStoreReorderLevel(tenantId, {
      storeId: selectedStoreId,
      inventoryItemId: configItemId,
      reorderLevel: Number(configReorderLevel),
    }),
    onSuccess: async () => {
      setFeedback("Store reorder level updated.");
      await queryClient.invalidateQueries({ queryKey: ["inventory-store-balances", tenantId, selectedStoreId] });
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
  const stores = storesQuery.data ?? [];
  const balances = balancesQuery.data ?? [];
  const batches = batchesQuery.data ?? [];
  const movements = movementsQuery.data ?? [];
  const lowStock = balances.filter((i) => Number(i.quantity_on_hand) <= Number(i.reorder_level));
  const selectedBalance = balances.find((item) => item.inventory_item_id === movementItemId);
  const selectedConfigBalance = balances.find((item) => item.inventory_item_id === configItemId);
  const pendingMovementCount = movements.filter((movement) => movement.status === "pending").length;
  const parsedQuantity = Number(movementQuantity);
  const movementQuantityValid = Number.isFinite(parsedQuantity) &&
    (movementType === "adjustment" ? parsedQuantity !== 0 : parsedQuantity > 0);
  const quantityToIssue = movementType === "issue" ? parsedQuantity : Math.max(0, -parsedQuantity);
  const movementBatchValid = !selectedBalance?.requires_batch ||
    (movementType === "receipt" || (movementType === "adjustment" && parsedQuantity > 0)
      ? movementBatchNumber.trim().length > 0
      : batches.some((batch) =>
        batch.inventory_item_id === movementItemId &&
        batch.batch_number === movementBatchNumber &&
        batch.quantity_on_hand >= quantityToIssue
      ));
  const errors = [
    itemsQuery.error, storesQuery.error, balancesQuery.error, batchesQuery.error,
    movementsQuery.error, reqsQuery.error, movementMutation.error, createStoreMutation.error,
    trackingMutation.error, reorderMutation.error, submitMutation.error,
  ]
    .filter((error): error is Error => error instanceof Error);

  const itemCols: ColumnDef<InventoryStoreBalanceRow>[] = [
    { key: "code", header: "Item Code", render: (i) => <span className="font-mono text-xs">{i.item_code}</span> },
    { key: "name", header: "Item / Asset", render: (i) => i.item_name },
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

  const movementCols: ColumnDef<InventoryStoreMovementRow>[] = [
    { key: "created", header: "Submitted", render: (movement) => new Date(movement.created_at).toLocaleString() },
    { key: "item", header: "Item", render: (movement) => `${movement.item_code} — ${movement.item_name}` },
    { key: "batch", header: "Batch", render: (movement) => movement.batch_number ?? "—" },
    { key: "type", header: "Movement", render: (movement) => movement.movement_type },
    {
      key: "quantity",
      header: "Quantity change",
      render: (movement) => {
        const quantity = Math.abs(Number(movement.quantity_delta)).toLocaleString(undefined, { maximumFractionDigits: 2 });
        const unit = balances.find((item) => item.inventory_item_id === movement.inventory_item_id)?.unit_of_measure ?? "";
        return `${movement.quantity_delta > 0 ? "+" : "-"}${quantity} ${unit}`;
      },
    },
    {
      key: "balance",
      header: "Balance after approval",
      render: (movement) => movement.quantity_before === null || movement.quantity_after === null
        ? "—"
        : `${movement.quantity_before} to ${movement.quantity_after} ${balances.find((item) => item.inventory_item_id === movement.inventory_item_id)?.unit_of_measure ?? ""}`,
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
            <CardTitle>Inventory Stores</CardTitle>
            <p className="text-sm text-slate-500">Each store maintains a separate balance and approval-backed movement ledger.</p>
          </CardHeader>
          <CardContent className="grid gap-4 lg:grid-cols-2">
            <label className="grid gap-1 text-sm">
              Active store
              <select
                aria-label="Active inventory store"
                className="rounded border px-3 py-2"
                value={selectedStoreId}
                onChange={(event) => {
                  setSelectedStoreId(event.target.value);
                  setConfigItemId("");
                  setConfigReorderLevel("");
                  setMovementBatchNumber("");
                }}
                disabled={!stores.length}
              >
                {stores.map((store) => (
                  <option key={store.id} value={store.id}>
                    {store.name}{store.is_primary ? " (Primary)" : ""} — {store.store_code}
                  </option>
                ))}
              </select>
            </label>
            <form
              className="grid gap-3 sm:grid-cols-2"
              onSubmit={(event) => {
                event.preventDefault();
                setFeedback(null);
                createStoreMutation.mutate();
              }}
            >
              <label className="grid gap-1 text-sm">
                Store code
                <input className="rounded border px-3 py-2" required minLength={2} maxLength={32} value={newStoreCode} onChange={(event) => setNewStoreCode(event.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                Store name
                <input className="rounded border px-3 py-2" required minLength={2} maxLength={120} value={newStoreName} onChange={(event) => setNewStoreName(event.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                Type
                <select className="rounded border px-3 py-2" value={newStoreType} onChange={(event) => setNewStoreType(event.target.value as InventoryStoreRow["store_type"])}>
                  <option value="departmental">Departmental</option>
                  <option value="kitchen">Kitchen</option>
                  <option value="workshop">Workshop</option>
                  <option value="ict">ICT</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="medical">Medical</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                Location
                <input className="rounded border px-3 py-2" maxLength={200} value={newStoreLocation} onChange={(event) => setNewStoreLocation(event.target.value)} />
              </label>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={createStoreMutation.isPending || newStoreCode.trim().length < 2 || newStoreName.trim().length < 2}>
                  Create store
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Record Stock Movement</CardTitle>
            <p className="text-sm text-slate-500">
              Receipts and issues take a positive quantity. Adjustments use a signed change (+ to add, - to remove).
              Store and batch balances update only when the final workflow approver approves.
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
                  onChange={(event) => {
                    setMovementItemId(event.target.value);
                    setMovementBatchNumber("");
                  }}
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
              {selectedBalance?.requires_batch && (
                movementType === "receipt" || (movementType === "adjustment" && parsedQuantity > 0) ? (
                  <label className="grid gap-1 text-sm">
                    New batch number
                    <input
                      aria-label="Batch number"
                      className="rounded border px-3 py-2"
                      maxLength={80}
                      required
                      value={movementBatchNumber}
                      onChange={(event) => setMovementBatchNumber(event.target.value)}
                    />
                  </label>
                ) : (
                  <label className="grid gap-1 text-sm">
                    Batch to issue
                    <select
                      aria-label="Batch to issue"
                      className="rounded border px-3 py-2"
                      required
                      value={movementBatchNumber}
                      onChange={(event) => setMovementBatchNumber(event.target.value)}
                    >
                      <option value="">Select a batch</option>
                      {batches.filter((batch) => batch.inventory_item_id === movementItemId && batch.quantity_on_hand > 0).map((batch) => (
                        <option key={batch.id} value={batch.batch_number}>
                          {batch.batch_number} — {batch.quantity_on_hand} available{batch.expiry_date ? ` — expires ${batch.expiry_date}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )
              )}
              {selectedBalance?.requires_expiry_date &&
                (movementType === "receipt" || (movementType === "adjustment" && parsedQuantity > 0)) && (
                  <label className="grid gap-1 text-sm">
                    Expiry date
                    <input
                      aria-label="Batch expiry date"
                      className="rounded border px-3 py-2"
                      type="date"
                      min={new Date().toISOString().slice(0, 10)}
                      required
                      value={movementExpiryDate}
                      onChange={(event) => setMovementExpiryDate(event.target.value)}
                    />
                  </label>
                )}
              {(movementType === "receipt" || (movementType === "adjustment" && parsedQuantity > 0)) && (
                <label className="grid gap-1 text-sm">
                  Unit cost KES (optional)
                  <input
                    aria-label="Unit cost KES"
                    className="rounded border px-3 py-2"
                    type="number"
                    min="0"
                    step="0.01"
                    value={movementUnitCost}
                    onChange={(event) => setMovementUnitCost(event.target.value)}
                  />
                </label>
              )}
              <div className="md:col-span-3">
                <Button
                  type="submit"
                  disabled={
                    !selectedStoreId ||
                    !movementItemId ||
                    !movementQuantityValid ||
                    !movementBatchValid ||
                    movementReason.trim().length < 3 ||
                    movementMutation.isPending
                  }
                >
                  Submit movement for approval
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

        <Card>
          <CardHeader>
            <CardTitle>Store Item Controls</CardTitle>
            <p className="text-sm text-slate-500">Configure batch/expiry tracking for an item and maintain this store's reorder threshold.</p>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4 lg:grid-cols-2">
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  setFeedback(null);
                  trackingMutation.mutate();
                }}
              >
                <label className="grid gap-1 text-sm">
                  Item tracking settings
                  <select
                    aria-label="Item tracking settings"
                    className="rounded border px-3 py-2"
                    required
                    value={configItemId}
                    onChange={(event) => {
                      const id = event.target.value;
                      const balance = balances.find((item) => item.inventory_item_id === id);
                      setConfigItemId(id);
                      setConfigRequiresBatch(balance?.requires_batch ?? false);
                      setConfigRequiresExpiry(balance?.requires_expiry_date ?? false);
                      setConfigReorderLevel(balance ? String(balance.reorder_level) : "");
                    }}
                  >
                    <option value="">Select an item</option>
                    {balances.map((item) => <option key={item.inventory_item_id} value={item.inventory_item_id}>{item.item_code} — {item.item_name}</option>)}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={configRequiresBatch} onChange={(event) => setConfigRequiresBatch(event.target.checked)} />
                  Track batches
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={configRequiresExpiry} onChange={(event) => setConfigRequiresExpiry(event.target.checked)} />
                  Require expiry date
                </label>
                <Button type="submit" disabled={!configItemId || (configRequiresExpiry && !configRequiresBatch) || trackingMutation.isPending}>
                  Save tracking settings
                </Button>
              </form>
              <form
                className="grid content-start gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  setFeedback(null);
                  reorderMutation.mutate();
                }}
              >
                <label className="grid gap-1 text-sm">
                  Store reorder level{selectedConfigBalance ? ` (${selectedConfigBalance.unit_of_measure})` : ""}
                  <input
                    aria-label="Store reorder level"
                    className="rounded border px-3 py-2"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={configReorderLevel}
                    onChange={(event) => setConfigReorderLevel(event.target.value)}
                  />
                </label>
                <Button type="submit" disabled={!selectedStoreId || !configItemId || !configReorderLevel || Number(configReorderLevel) < 0 || reorderMutation.isPending}>
                  Save reorder level
                </Button>
              </form>
            </div>
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>Stock in {stores.find((store) => store.id === selectedStoreId)?.name ?? "Selected Store"}</CardTitle></CardHeader>
            <CardContent>
              {itemsQuery.isLoading || balancesQuery.isLoading ? (
                <LoadingState />
              ) : (
                <DataTable data={balances} columns={itemCols} exportFilename="inventory.csv" />
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Purchase Requisitions</CardTitle></CardHeader>
            <CardContent>
              {reqsQuery.isLoading ? (
                <LoadingState />
              ) : (
                <DataTable data={reqsQuery.data ?? []} columns={reqCols} />
              )}
            </CardContent>
          </Card>
        </div>
        <Card>
          <CardHeader><CardTitle>Batch & Expiry Ledger</CardTitle></CardHeader>
          <CardContent>
            {batchesQuery.isLoading ? <LoadingState /> : (
              <DataTable
                data={batches}
                columns={[
                  { key: "code", header: "Item", render: (batch) => `${batch.item_code} — ${batch.item_name}` },
                  { key: "batch", header: "Batch", render: (batch) => batch.batch_number },
                  { key: "expiry", header: "Expiry", render: (batch) => batch.expiry_date ?? "Not tracked" },
                  { key: "cost", header: "Unit cost", render: (batch) => batch.unit_cost_kes === null ? "—" : formatKes(Number(batch.unit_cost_kes)) },
                  { key: "quantity", header: "Remaining", render: (batch) => batch.quantity_on_hand },
                ]}
                emptyMessage="No batch records in this store."
              />
            )}
          </CardContent>
        </Card>
        <DepartmentAssetApprovalCard />
        <ProcurementLifecycleWorkspace />
      </div>
    </ModuleGate>
  );
}
