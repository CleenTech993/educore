import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "../../../shared/components/ui";
import { ErrorState, LoadingState, PermissionDeniedState } from "../../../shared/components/PageStates";
import {
  downloadInstitutionAuditCsv,
  exportInstitutionAuditLogs,
  listInstitutionAuditLogs,
  type InstitutionAuditRow,
} from "../services/staffManagementService";

function auditDateBoundary(value: string, endOfDay = false): string | undefined {
  if (!value) return undefined;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}`);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function InstitutionAuditLogsPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeMembership?.tenantId ?? "";
  const canReadAudit = can("audit.read");
  const canExportAudit = can("audit.export");
  const [search, setSearch] = useState("");
  const [moduleCode, setModuleCode] = useState("");
  const [action, setAction] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [exportError, setExportError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ["institution-audit", tenantId, search, moduleCode, action, from, to],
    queryFn: () =>
      listInstitutionAuditLogs({
        tenantId,
        search,
        moduleCode,
        action,
        from: auditDateBoundary(from),
        to: auditDateBoundary(to, true),
        limit: 200,
      }),
    enabled: Boolean(tenantId && canReadAudit),
  });

  const columns: ColumnDef<InstitutionAuditRow>[] = [
    {
      key: "timestamp",
      header: "Date & time",
      render: (row) => new Date(row.created_at).toLocaleString(),
      exportValue: (row) => row.created_at,
    },
    {
      key: "actor",
      header: "Actor",
      render: (row) => (
        <div>
          <div>{row.actor_name ?? "System / unavailable"}</div>
          <div className="text-xs text-slate-500">{row.actor_email ?? row.actor_role ?? ""}</div>
        </div>
      ),
      exportValue: (row) => row.actor_email ?? row.actor_name ?? row.actor_role ?? "",
    },
    { key: "action", header: "Action", render: (row) => row.action, exportValue: (row) => row.action },
    { key: "module", header: "Module", render: (row) => row.module_code, exportValue: (row) => row.module_code },
    {
      key: "entity",
      header: "Affected record",
      render: (row) => (
        <div>
          <div>{row.entity_type}</div>
          {row.entity_id && <div className="font-mono text-[10px] text-slate-500">{row.entity_id}</div>}
        </div>
      ),
      exportValue: (row) => `${row.entity_type}${row.entity_id ? ` (${row.entity_id})` : ""}`,
    },
    {
      key: "details",
      header: "Change summary / reason",
      render: (row) => (
        <div className="max-w-sm text-xs">
          {row.reason && <p>{row.reason}</p>}
          {row.is_sensitive_access && <span className="font-semibold text-amber-700">Sensitive action</span>}
          {(row.old_values || row.new_values) && (
            <details className="mt-1">
              <summary className="cursor-pointer">View recorded changes</summary>
              <pre className="mt-1 max-w-sm overflow-auto whitespace-pre-wrap break-words">
                {JSON.stringify({ old: row.old_values, new: row.new_values }, null, 2)}
              </pre>
            </details>
          )}
        </div>
      ),
      exportValue: (row) =>
        JSON.stringify({ reason: row.reason, old: row.old_values, new: row.new_values }),
    },
  ];

  if (!canReadAudit) {
    return <PermissionDeniedState moduleName="Institution audit log" requiredPermission="audit.read" />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold">Institution Audit Log</h1>
        <p className="mt-1 text-xs text-slate-500">
          Immutable institutional activity records. Results are tenant-scoped and filtered on the server.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Find audit events</CardTitle>
          <CardDescription>Filter by actor, action, affected record, module, or date range.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1.5">
              <Label htmlFor="audit-search">Search</Label>
              <Input id="audit-search" value={search} onChange={(event) => setSearch(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-module">Module code</Label>
              <Input id="audit-module" value={moduleCode} onChange={(event) => setModuleCode(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-action">Action code</Label>
              <Input id="audit-action" value={action} onChange={(event) => setAction(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-from">From</Label>
              <Input id="audit-from" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="audit-to">To</Label>
              <Input id="audit-to" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      {query.error instanceof Error && <ErrorState error={query.error.message} />}
      {exportError && <ErrorState title="Audit export failed" error={exportError} />}
      {query.isLoading ? (
        <LoadingState message="Loading institutional audit events..." />
      ) : (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>Audit events</CardTitle>
                <CardDescription>
                  Showing the most recent 200 matching events. Audit records cannot be modified or deleted here.
                </CardDescription>
              </div>
              {canExportAudit && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={!query.data?.length}
                  onClick={async () => {
                    setExportError(null);
                    try {
                      const rows = await exportInstitutionAuditLogs({
                        tenantId,
                        search,
                        moduleCode,
                        action,
                        from: auditDateBoundary(from),
                        to: auditDateBoundary(to, true),
                      });
                      downloadInstitutionAuditCsv(rows);
                    } catch (error) {
                      setExportError(error instanceof Error ? error.message : "The audit export failed.");
                    }
                  }}
                >
                  <Download className="h-4 w-4" />
                  Export authorized audit records
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <DataTable
              data={query.data ?? []}
              columns={columns}
              pageSize={20}
              searchPlaceholder="Search loaded audit events..."
              searchFilter={(row, term) =>
                [row.actor_name, row.actor_email, row.actor_role, row.action, row.module_code, row.entity_type, row.reason]
                  .some((value) => value?.toLowerCase().includes(term))
              }
              emptyMessage="No audit events match the current filters."
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
