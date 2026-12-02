import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Package } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import {
  approvePurchaseRequisition,
  listInventoryItems,
  listPurchaseRequisitions,
  type InventoryItemRow,
  type PurchaseRequisitionRow,
} from "../services/inventoryService";

export function InventoryProcurementPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);

  const itemsQuery = useQuery({ queryKey: ["inventory", tenantId], queryFn: () => listInventoryItems(tenantId), enabled: Boolean(tenantId) });
  const reqsQuery = useQuery({ queryKey: ["requisitions", tenantId], queryFn: () => listPurchaseRequisitions(tenantId), enabled: Boolean(tenantId) });

  const approveMutation = useMutation({
    mutationFn: (id: string) => approvePurchaseRequisition(tenantId, id, session!.userId),
    onSuccess: () => {
      setFeedback("Purchase requisition approved.");
      void queryClient.invalidateQueries({ queryKey: ["requisitions", tenantId] });
    },
  });

  const items = itemsQuery.data ?? [];
  const lowStock = items.filter((i) => Number(i.quantity_on_hand) <= Number(i.reorder_level));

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
    { key: "status", header: "Status", render: (r) => <Badge tone={r.status === "approved" ? "success" : "warning"}>{r.status}</Badge> },
    {
      key: "action",
      header: "Approve",
      render: (r) =>
        r.status === "pending" ? (
          <Button size="sm" onClick={() => approveMutation.mutate(r.id)}>Approve</Button>
        ) : null,
    },
  ];

  return (
    <ModuleGate moduleCode="inventory" requiredPermission="inventory.manage" moduleTitle="Procurement & Inventory">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Stores, Workshop Equipment & Procurement</h1>
          <p className="text-xs text-slate-500">Consumable stock control, fixed asset registers, supplier requisitions & approval workflow.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Stock & Asset Items" value={items.length} icon={<Package className="h-4 w-4" />} />
          <KpiCard title="Low Stock Alerts" value={lowStock.length} icon={<AlertTriangle className="h-4 w-4" />} />
          <KpiCard title="Pending Requisitions" value={(reqsQuery.data ?? []).filter((r) => r.status === "pending").length} />
        </div>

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
      </div>
    </ModuleGate>
  );
}
