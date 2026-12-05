import { KitchenOperationsPanel } from "../components/KitchenOperationsPanel";

export interface KitchenOperationsPageProps {
  tenantId: string;
  canManage: boolean;
}

export function KitchenOperationsPage({ tenantId, canManage }: KitchenOperationsPageProps) {
  return <KitchenOperationsPanel tenantId={tenantId} canManage={canManage} />;
}
