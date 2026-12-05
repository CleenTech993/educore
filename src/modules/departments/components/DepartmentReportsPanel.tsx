import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "../../../shared/components/ui";
import { ErrorState, LoadingState } from "../../../shared/components/PageStates";
import { downloadCsv } from "../../../shared/utilities/cn";
import { getDepartmentReportWorkspace } from "../services/departmentResourceService";

interface DepartmentReportsPanelProps {
  tenantId: string;
  departmentId: string;
}

const startOfYear = () => `${new Date().getFullYear()}-01-01`;
const today = () => new Date().toISOString().slice(0, 10);

export function DepartmentReportsPanel({ tenantId, departmentId }: DepartmentReportsPanelProps) {
  const [fromDate, setFromDate] = useState(startOfYear);
  const [toDate, setToDate] = useState(today);
  const reportQuery = useQuery({
    queryKey: ["department-report", tenantId, departmentId, fromDate, toDate],
    queryFn: () => getDepartmentReportWorkspace({ tenantId, departmentId, fromDate, toDate }),
    enabled: Boolean(tenantId && departmentId && fromDate && toDate && fromDate <= toDate),
  });
  const report = reportQuery.data;

  const exportReport = () => {
    if (!report) return;
    const rows: Array<[string, string | number]> = [
      ["Department", `${report.department.code} - ${report.department.name}`],
      ["From date", report.from_date],
      ["To date", report.to_date],
      ["Meetings", report.operations.meetings_total],
      ["Meetings completed", report.operations.meetings_completed],
      ["Open meeting actions", report.operations.actions_open],
      ["Overdue meeting actions", report.operations.actions_overdue],
      ["Work plans", report.operations.work_plans_total],
      ["Active work plans", report.operations.work_plans_active],
      ["Work plan tasks", report.operations.tasks_total],
      ["Completed work plan tasks", report.operations.tasks_completed],
      ["Quality reviews", report.operations.quality_reviews],
      ["Open quality findings", report.operations.quality_findings_open],
      ["Overdue quality findings", report.operations.quality_findings_overdue],
      ["Current documents uploaded", report.operations.documents_uploaded],
    ];
    if (report.finance) {
      rows.push(
        ["Department budget allocation (KES)", report.finance.allocation_total_kes],
        ["Department financial-year-to-date actual spend (KES)", report.finance.actual_spend_kes],
        ["Department committed budget (KES)", report.finance.committed_total_kes],
        ["Department available budget as of report end date (KES)", report.finance.available_budget_kes],
        ["Budget requests", report.finance.budget_requests],
        ["Pending budget requests", report.finance.budget_requests_pending],
        ["Budget requests value (KES)", report.finance.budget_requests_amount_kes]
      );
    }
    if (report.procurement) {
      rows.push(
        ["Purchase requisitions", report.procurement.requisitions_total],
        ["Pending purchase requisitions", report.procurement.requisitions_pending],
        ["Requisition value (KES)", report.procurement.requisition_value_kes]
      );
    }
    if (report.assets) {
      rows.push(
        ["Assigned inventory items", report.assets.assigned_inventory_items],
        ["Asset requests", report.assets.asset_requests_total],
        ["Open asset requests", report.assets.asset_requests_open]
      );
    }
    downloadCsv("department-summary-report.csv", ["Metric", "Value"], rows);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Department reports</CardTitle>
        <CardDescription>Period-based operational and authorized resource summaries. The export contains aggregate metrics, not restricted document contents or personal records.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex flex-wrap items-end gap-3">
          <div><Label htmlFor="department-report-from">From</Label><Input id="department-report-from" type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} /></div>
          <div><Label htmlFor="department-report-to">To</Label><Input id="department-report-to" type="date" value={toDate} min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} /></div>
          <Button type="button" variant="outline" onClick={exportReport} disabled={!report}>Export CSV</Button>
        </div>
        {fromDate > toDate && <p className="text-sm text-red-600" role="alert">The report start date must be on or before its end date.</p>}
        {reportQuery.isLoading && <LoadingState message="Preparing department report..." />}
        {reportQuery.error instanceof Error && <ErrorState title="Department report failed" error={reportQuery.error.message} />}
        {report && (
          <>
            <p className="text-sm font-medium">{report.department.code} · {report.department.name} · {report.from_date} to {report.to_date}</p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <Metric title="Meetings" value={`${report.operations.meetings_completed} / ${report.operations.meetings_total} completed`} />
              <Metric title="Meeting actions" value={`${report.operations.actions_open} open · ${report.operations.actions_overdue} overdue`} />
              <Metric title="Work plans" value={`${report.operations.work_plans_active} active · ${report.operations.work_plans_total} created`} />
              <Metric title="Work plan tasks" value={`${report.operations.tasks_completed} / ${report.operations.tasks_total} completed`} />
              <Metric title="Quality reviews" value={report.operations.quality_reviews} />
              <Metric title="Quality findings" value={`${report.operations.quality_findings_open} open · ${report.operations.quality_findings_overdue} overdue`} />
              <Metric title="Current documents uploaded" value={report.operations.documents_uploaded} />
              {report.finance && <Metric title="Department budget allocation" value={`KES ${report.finance.allocation_total_kes.toLocaleString()}`} />}
              {report.finance && <Metric title="Budget utilization to date" value={`KES ${report.finance.actual_spend_kes.toLocaleString()} spent · KES ${report.finance.committed_total_kes.toLocaleString()} committed`} />}
              {report.finance && <Metric title="Available budget as of end date" value={`KES ${report.finance.available_budget_kes.toLocaleString()}`} />}
              {report.finance && <Metric title="Budget requests" value={`${report.finance.budget_requests_pending} pending · KES ${report.finance.budget_requests_amount_kes.toLocaleString()}`} />}
              {report.procurement && <Metric title="Purchase requisitions" value={`${report.procurement.requisitions_pending} pending · KES ${report.procurement.requisition_value_kes.toLocaleString()}`} />}
              {report.assets && <Metric title="Assets and requests" value={`${report.assets.assigned_inventory_items} items · ${report.assets.asset_requests_open} open requests`} />}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Metric({ title, value }: { title: string; value: string | number }) {
  return (
    <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
      <p className="text-xs text-slate-500">{title}</p>
      <p className="mt-1 text-lg font-semibold">{value}</p>
    </div>
  );
}
