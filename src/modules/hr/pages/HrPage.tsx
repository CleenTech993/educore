import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Briefcase, Calendar, Users } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, KpiCard } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { downloadCsv, formatKes } from "../../../shared/utilities/cn";
import {
  calculateKenyaStatutoryPayroll,
  createPayrollRun,
  listLeaveRequests,
  listPayrollBankExport,
  listPayrollDisbursements,
  listPayrollRunPayslips,
  listPayrollRuns,
  listStaffPayoutAccounts,
  listStaffProfiles,
  recordPayrollDisbursement,
  reversePayrollDisbursement,
  submitPayrollRunForApproval,
  submitLeaveRequestForApproval,
  updatePayrollPayslipAdjustments,
  upsertStaffPayoutAccount,
  type LeaveRequestRow,
  type PayrollBankExportRow,
  type PayrollDisbursementRow,
  type PayrollPayslipRow,
  type PayrollRunRow,
  type StaffPayoutAccountRow,
  type StaffProfileRow,
} from "../services/hrService";

type PayoutAccountDraft = {
  bankName: string;
  branchName: string;
  accountName: string;
  accountNumber: string;
  reason: string;
};

export function HrPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [payrollMonth, setPayrollMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [selectedPayrollRunId, setSelectedPayrollRunId] = useState("");
  const [payrollAdjustments, setPayrollAdjustments] = useState<Record<string, {
    allowances: string;
    otherDeductions: string;
    reason: string;
  }>>({});
  const [payoutAccountDrafts, setPayoutAccountDrafts] = useState<Record<string, PayoutAccountDraft>>({});
  const [payoutBatchReference, setPayoutBatchReference] = useState("");
  const [payoutTransferReferences, setPayoutTransferReferences] = useState<Record<string, string>>({});
  const [payoutReversalReasons, setPayoutReversalReasons] = useState<Record<string, string>>({});
  const payrollEligible = can("hr.payroll.manage");

  const staffQuery = useQuery({ queryKey: ["staff", tenantId], queryFn: () => listStaffProfiles(tenantId), enabled: Boolean(tenantId) });
  const leaveQuery = useQuery({ queryKey: ["leaves", tenantId], queryFn: () => listLeaveRequests(tenantId), enabled: Boolean(tenantId) });
  const payrollRunsQuery = useQuery({
    queryKey: ["payroll-runs", tenantId],
    queryFn: () => listPayrollRuns(tenantId),
    enabled: Boolean(tenantId && payrollEligible),
  });
  const payoutAccountsQuery = useQuery({
    queryKey: ["staff-payout-accounts", tenantId],
    queryFn: () => listStaffPayoutAccounts(tenantId),
    enabled: Boolean(tenantId && payrollEligible),
  });
  const selectedPayrollRun = (payrollRunsQuery.data ?? []).find((run) => run.id === selectedPayrollRunId);
  const payrollPayslipsQuery = useQuery({
    queryKey: ["payroll-payslips", tenantId, selectedPayrollRunId],
    queryFn: () => listPayrollRunPayslips(tenantId, selectedPayrollRunId),
    enabled: Boolean(tenantId && payrollEligible && selectedPayrollRunId),
  });
  const payrollDisbursementsQuery = useQuery({
    queryKey: ["payroll-disbursements", tenantId, selectedPayrollRunId],
    queryFn: () => listPayrollDisbursements(tenantId, selectedPayrollRunId),
    enabled: Boolean(
      tenantId &&
      payrollEligible &&
      selectedPayrollRunId &&
      selectedPayrollRun &&
      (selectedPayrollRun.status === "approved" || selectedPayrollRun.status === "paid")
    ),
  });

  useEffect(() => {
    const runs = payrollRunsQuery.data ?? [];
    if (runs.length && !runs.some((run) => run.id === selectedPayrollRunId)) {
      setSelectedPayrollRunId(runs[0].id);
    } else if (!runs.length && selectedPayrollRunId) {
      setSelectedPayrollRunId("");
    }
  }, [payrollRunsQuery.data, selectedPayrollRunId]);

  useEffect(() => {
    const accounts = payoutAccountsQuery.data ?? [];
    if (!accounts.length) return;
    setPayoutAccountDrafts((current) => {
      const next = { ...current };
      for (const account of accounts) {
        if (!next[account.staff_id]) {
          next[account.staff_id] = {
            bankName: account.bank_name ?? "",
            branchName: account.branch_name ?? "",
            accountName: account.account_name ?? "",
            accountNumber: "",
            reason: "",
          };
        }
      }
      return next;
    });
  }, [payoutAccountsQuery.data]);

  useEffect(() => {
    setPayoutBatchReference("");
    setPayoutTransferReferences({});
    setPayoutReversalReasons({});
  }, [selectedPayrollRunId]);

  const leaveMutation = useMutation({
    mutationFn: (id: string) => submitLeaveRequestForApproval(tenantId, id),
    onSuccess: async () => {
      setFeedback("Leave request submitted for sequential approval.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["leaves", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] }),
      ]);
    },
  });

  const createPayrollRunMutation = useMutation({
    mutationFn: (month: string) => createPayrollRun(tenantId, `${month}-01`),
    onSuccess: async (runId) => {
      setFeedback("Draft payroll run created from active staff salary records.");
      setSelectedPayrollRunId(runId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["payroll-runs", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["payroll-payslips", tenantId] }),
      ]);
    },
  });

  const payrollApprovalMutation = useMutation({
    mutationFn: (runId: string) => submitPayrollRunForApproval(tenantId, runId),
    onSuccess: async () => {
      setFeedback("Payroll run submitted for sequential approval.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["payroll-runs", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] }),
      ]);
    },
  });

  const payrollAdjustmentMutation = useMutation({
    mutationFn: (params: {
      payslipId: string;
      allowancesKes: number;
      otherDeductionsKes: number;
      reason: string;
    }) => updatePayrollPayslipAdjustments({
      tenantId,
      ...params,
    }),
    onSuccess: async (_result, variables) => {
      setFeedback("Payslip adjustment saved and payroll totals recalculated.");
      setPayrollAdjustments((current) => {
        const next = { ...current };
        delete next[variables.payslipId];
        return next;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["payroll-runs", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["payroll-payslips", tenantId] }),
      ]);
    },
  });

  const payoutAccountMutation = useMutation({
    mutationFn: (params: PayoutAccountDraft & { staffId: string }) =>
      upsertStaffPayoutAccount({
        tenantId,
        staffId: params.staffId,
        bankName: params.bankName,
        branchName: params.branchName,
        accountName: params.accountName,
        accountNumber: params.accountNumber,
        reason: params.reason,
      }),
    onSuccess: async (_result, variables) => {
      setFeedback("Staff payout account saved. Only its last four digits are shown in this list.");
      setPayoutAccountDrafts((current) => {
        const next = { ...current };
        delete next[variables.staffId];
        return next;
      });
      await queryClient.invalidateQueries({ queryKey: ["staff-payout-accounts", tenantId] });
    },
  });

  const payrollBankExportMutation = useMutation({
    mutationFn: (run: PayrollRunRow) => listPayrollBankExport(tenantId, run.id),
    onSuccess: (rows: PayrollBankExportRow[], run) => {
      const safeCell = (value: string) => /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
      downloadCsv(
        `payroll-bank-batch-${run.payroll_month.slice(0, 7)}.csv`,
        ["Staff Number", "Beneficiary", "Bank", "Branch", "Account Number", "Net Pay (KES)", "Payment Reference"],
        rows.map((row) => [
          safeCell(row.staff_number),
          safeCell(row.beneficiary_name),
          safeCell(row.bank_name),
          safeCell(row.branch_name),
          safeCell(row.account_number),
          Number(row.amount_kes),
          safeCell(row.payment_reference),
        ])
      );
      setFeedback(`Exported ${rows.length} outstanding payslips. Transfer funds through your bank, then record confirmed payments here.`);
    },
  });

  const payrollDisbursementMutation = useMutation({
    mutationFn: (params: { payslipId: string; transferReference: string }) =>
      recordPayrollDisbursement({
        tenantId,
        payslipId: params.payslipId,
        bankBatchReference: payoutBatchReference,
        bankTransferReference: params.transferReference,
      }),
    onSuccess: async (_result, variables) => {
      setFeedback("Confirmed bank transfer recorded.");
      setPayoutTransferReferences((current) => ({ ...current, [variables.payslipId]: "" }));
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["payroll-runs", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["payroll-disbursements", tenantId, selectedPayrollRunId] }),
      ]);
    },
  });

  const payrollDisbursementReversalMutation = useMutation({
    mutationFn: (params: { disbursementId: string; reason: string }) =>
      reversePayrollDisbursement({
        tenantId,
        disbursementId: params.disbursementId,
        reason: params.reason,
      }),
    onSuccess: async (_result, variables) => {
      setFeedback("Disbursement reversal recorded. The payslip is available for a corrected transfer.");
      setPayoutReversalReasons((current) => {
        const next = { ...current };
        delete next[variables.disbursementId];
        return next;
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["payroll-runs", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["payroll-disbursements", tenantId, selectedPayrollRunId] }),
      ]);
    },
  });

  const staff = staffQuery.data ?? [];
  const payoutAccounts = payoutAccountsQuery.data ?? [];
  const payoutRows = payrollDisbursementsQuery.data ?? [];
  const errors = [
    staffQuery.error,
    leaveQuery.error,
    leaveMutation.error,
    payrollRunsQuery.error,
    payrollPayslipsQuery.error,
    createPayrollRunMutation.error,
    payrollApprovalMutation.error,
    payrollAdjustmentMutation.error,
    payoutAccountsQuery.error,
    payoutAccountMutation.error,
    payrollBankExportMutation.error,
    payrollDisbursementsQuery.error,
    payrollDisbursementMutation.error,
    payrollDisbursementReversalMutation.error,
  ]
    .filter((error): error is Error => error instanceof Error);

  const staffColumns: ColumnDef<StaffProfileRow>[] = [
    { key: "no", header: "Staff No.", render: (s) => <span className="font-mono text-xs">{s.staff_number}</span> },
    { key: "name", header: "Name", render: (s) => `${s.first_name} ${s.last_name}` },
    { key: "title", header: "Job Title", render: (s) => s.job_title },
    { key: "type", header: "Role Type", render: (s) => <Badge tone={s.is_trainer ? "info" : "neutral"}>{s.is_trainer ? "Trainer" : "Admin/Support"}</Badge> },
    {
      key: "net",
      header: "Est. Net Pay",
      render: (s) =>
        payrollEligible && s.basic_salary_kes !== null
          ? formatKes(calculateKenyaStatutoryPayroll(Number(s.basic_salary_kes)).netPay)
          : payrollEligible ? "Not set" : "Restricted",
    },
    { key: "status", header: "Status", render: (s) => <Badge tone={s.status === "active" ? "success" : "warning"}>{s.status}</Badge> },
  ];

  const leaveColumns: ColumnDef<LeaveRequestRow>[] = [
    { key: "reference", header: "Reference", render: (l) => `REF-${l.id.slice(0, 8).toUpperCase()}` },
    { key: "staff", header: "Staff", render: (l) => staff.find((s) => s.id === l.staff_id)?.staff_number ?? l.staff_id },
    { key: "type", header: "Type", render: (l) => l.leave_type },
    { key: "dates", header: "Dates", render: (l) => `${l.start_date} → ${l.end_date} (${l.days_count}d)` },
    { key: "reason", header: "Reason", render: (l) => l.reason },
    { key: "status", header: "Status", render: (l) => <Badge tone={l.status === "approved" ? "success" : "warning"}>{l.status}</Badge> },
    {
      key: "approval",
      header: "Approval",
      render: (l) =>
        l.workflow_request_status === "pending"
          ? `Awaiting ${l.current_step_name ?? "approval"}`
          : l.workflow_request_status === "cancelled"
          ? "Approval cancelled"
          : l.workflow_request_status === "rejected"
          ? "Workflow rejected"
          : l.workflow_request_status === "approved"
          ? "Approved"
          : "Not submitted",
    },
    {
      key: "action",
      header: "Action",
      render: (l) =>
        l.status === "pending" &&
        (l.workflow_request_status === null || l.workflow_request_status === "cancelled") ? (
          <Button
            size="sm"
            disabled={leaveMutation.isPending}
            onClick={() => {
              setFeedback(null);
              leaveMutation.mutate(l.id);
            }}
          >
            Submit for approval
          </Button>
        ) : null,
    },
  ];

  const payrollRunColumns: ColumnDef<PayrollRunRow>[] = [
    { key: "month", header: "Payroll month", render: (run) => run.payroll_month.slice(0, 7) },
    { key: "slips", header: "Payslips", render: (run) => run.payslip_count },
    { key: "gross", header: "Gross", render: (run) => formatKes(Number(run.total_gross_kes)) },
    { key: "net", header: "Net", render: (run) => formatKes(Number(run.total_net_kes)) },
    { key: "status", header: "Run status", render: (run) => <Badge tone={run.status === "approved" || run.status === "paid" ? "success" : "warning"}>{run.status}</Badge> },
    {
      key: "approval",
      header: "Sequential approval",
      render: (run) =>
        run.workflow_request_status === "pending"
          ? `Awaiting ${run.current_step_name ?? "approval"}`
          : run.workflow_request_status === "rejected"
          ? "Returned for correction"
          : run.workflow_request_status === "cancelled"
          ? "Approval cancelled"
          : run.workflow_request_status === "approved"
          ? "Approved"
          : "Not submitted",
    },
    {
      key: "actions",
      header: "Actions",
      render: (run) => (
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" onClick={() => setSelectedPayrollRunId(run.id)}>Payslips</Button>
          {run.status === "approved" && (
            <Button
              size="sm"
              variant="outline"
              disabled={payrollBankExportMutation.isPending}
              onClick={() => payrollBankExportMutation.mutate(run)}
            >
              Export bank batch
            </Button>
          )}
          {run.status === "draft" && run.workflow_request_status !== "pending" && (
            <Button
              size="sm"
              disabled={payrollApprovalMutation.isPending}
              onClick={() => payrollApprovalMutation.mutate(run.id)}
            >
              {run.workflow_request_status === "rejected" ? "Resubmit for approval" : "Submit for approval"}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const payoutDraftFor = (account: StaffPayoutAccountRow): PayoutAccountDraft =>
    payoutAccountDrafts[account.staff_id] ?? {
      bankName: account.bank_name ?? "",
      branchName: account.branch_name ?? "",
      accountName: account.account_name ?? "",
      accountNumber: "",
      reason: "",
    };
  const updatePayoutDraft = (
    account: StaffPayoutAccountRow,
    field: keyof PayoutAccountDraft,
    value: string
  ) => {
    const current = payoutDraftFor(account);
    setPayoutAccountDrafts((drafts) => ({
      ...drafts,
      [account.staff_id]: { ...current, [field]: value },
    }));
  };
  const payoutAccountColumns: ColumnDef<StaffPayoutAccountRow>[] = [
    { key: "staff", header: "Staff", render: (account) => `${account.staff_number} — ${account.first_name} ${account.last_name}` },
    {
      key: "bank",
      header: "Bank",
      render: (account) => (
        <input
          aria-label={`Bank for ${account.staff_number}`}
          className="w-36 rounded border px-2 py-1"
          maxLength={120}
          value={payoutDraftFor(account).bankName}
          onChange={(event) => updatePayoutDraft(account, "bankName", event.target.value)}
        />
      ),
    },
    {
      key: "branch",
      header: "Branch",
      render: (account) => (
        <input
          aria-label={`Branch for ${account.staff_number}`}
          className="w-32 rounded border px-2 py-1"
          maxLength={120}
          value={payoutDraftFor(account).branchName}
          onChange={(event) => updatePayoutDraft(account, "branchName", event.target.value)}
        />
      ),
    },
    {
      key: "beneficiary",
      header: "Account name",
      render: (account) => (
        <input
          aria-label={`Account name for ${account.staff_number}`}
          className="w-40 rounded border px-2 py-1"
          maxLength={150}
          value={payoutDraftFor(account).accountName}
          onChange={(event) => updatePayoutDraft(account, "accountName", event.target.value)}
        />
      ),
    },
    {
      key: "account",
      header: "Account number",
      render: (account) => (
        <div className="min-w-40 space-y-1">
          <p className="text-xs text-slate-500">
            {account.account_number_last4 ? `Existing account ends ${account.account_number_last4}` : "No account saved"}
          </p>
          <input
            aria-label={`New account number for ${account.staff_number}`}
            autoComplete="new-password"
            className="w-36 rounded border px-2 py-1"
            maxLength={64}
            placeholder={account.account_number_last4 ? "Leave blank to keep" : "Enter account"}
            type="password"
            value={payoutDraftFor(account).accountNumber}
            onChange={(event) => updatePayoutDraft(account, "accountNumber", event.target.value)}
          />
        </div>
      ),
    },
    {
      key: "reason",
      header: "Change reason",
      render: (account) => (
        <input
          aria-label={`Change reason for ${account.staff_number}`}
          className="w-40 rounded border px-2 py-1"
          maxLength={1000}
          value={payoutDraftFor(account).reason}
          onChange={(event) => updatePayoutDraft(account, "reason", event.target.value)}
        />
      ),
    },
    {
      key: "save",
      header: "Action",
      render: (account) => {
        const draft = payoutDraftFor(account);
        const canSave = draft.bankName.trim().length >= 2 &&
          draft.accountName.trim().length >= 2 &&
          draft.reason.trim().length >= 3 &&
          (Boolean(account.account_number_last4) || draft.accountNumber.trim().length >= 4);
        return (
          <Button
            size="sm"
            disabled={!canSave || payoutAccountMutation.isPending}
            onClick={() => payoutAccountMutation.mutate({ staffId: account.staff_id, ...draft })}
          >
            Save account
          </Button>
        );
      },
    },
  ];

  const payrollEditable = selectedPayrollRun?.status === "draft" &&
    selectedPayrollRun.workflow_request_status !== "pending";
  const payslipColumns: ColumnDef<PayrollPayslipRow>[] = [
    { key: "staff", header: "Staff", render: (slip) => `${slip.staff_number} — ${slip.first_name} ${slip.last_name}` },
    { key: "basic", header: "Basic", render: (slip) => formatKes(Number(slip.basic_salary_kes)) },
    {
      key: "allowances",
      header: "Allowances",
      render: (slip) => {
        const value = payrollAdjustments[slip.id]?.allowances ?? String(slip.allowances_kes);
        return payrollEditable ? (
          <input
            aria-label={`Allowances for ${slip.staff_number}`}
            className="w-28 rounded border px-2 py-1 text-right"
            type="number"
            min="0"
            step="0.01"
            value={value}
            onChange={(event) => setPayrollAdjustments((current) => ({
              ...current,
              [slip.id]: {
                allowances: event.target.value,
                otherDeductions: current[slip.id]?.otherDeductions ?? String(slip.other_deductions_kes),
                reason: current[slip.id]?.reason ?? "",
              },
            }))}
          />
        ) : formatKes(Number(slip.allowances_kes));
      },
    },
    { key: "paye", header: "PAYE", render: (slip) => formatKes(Number(slip.paye_tax_kes)) },
    { key: "nssf", header: "NSSF", render: (slip) => formatKes(Number(slip.nssf_kes)) },
    { key: "sha", header: "SHA", render: (slip) => formatKes(Number(slip.sha_kes)) },
    { key: "housing", header: "Housing levy", render: (slip) => formatKes(Number(slip.housing_levy_kes)) },
    {
      key: "deductions",
      header: "Other deductions",
      render: (slip) => {
        const value = payrollAdjustments[slip.id]?.otherDeductions ?? String(slip.other_deductions_kes);
        return payrollEditable ? (
          <input
            aria-label={`Other deductions for ${slip.staff_number}`}
            className="w-28 rounded border px-2 py-1 text-right"
            type="number"
            min="0"
            step="0.01"
            value={value}
            onChange={(event) => setPayrollAdjustments((current) => ({
              ...current,
              [slip.id]: {
                allowances: current[slip.id]?.allowances ?? String(slip.allowances_kes),
                otherDeductions: event.target.value,
                reason: current[slip.id]?.reason ?? "",
              },
            }))}
          />
        ) : formatKes(Number(slip.other_deductions_kes));
      },
    },
    { key: "net", header: "Net pay", render: (slip) => formatKes(Number(slip.net_pay_kes)) },
    {
      key: "adjustment",
      header: "Adjustment reason",
      render: (slip) => {
        const values = payrollAdjustments[slip.id] ?? {
          allowances: String(slip.allowances_kes),
          otherDeductions: String(slip.other_deductions_kes),
          reason: "",
        };
        return payrollEditable ? (
          <div className="flex min-w-56 gap-1">
            <input
              aria-label={`Adjustment reason for ${slip.staff_number}`}
              className="w-36 rounded border px-2 py-1"
              value={values.reason}
              onChange={(event) => setPayrollAdjustments((current) => ({
                ...current,
                [slip.id]: {
                  ...values,
                  reason: event.target.value,
                },
              }))}
            />
            <Button
              size="sm"
              disabled={payrollAdjustmentMutation.isPending || values.reason.trim().length < 3}
              onClick={() => payrollAdjustmentMutation.mutate({
                payslipId: slip.id,
                allowancesKes: Number(values.allowances),
                otherDeductionsKes: Number(values.otherDeductions),
                reason: values.reason,
              })}
            >
              Save
            </Button>
          </div>
        ) : "—";
      },
    },
  ];

  const payoutColumns: ColumnDef<PayrollDisbursementRow>[] = [
    { key: "staff", header: "Staff", render: (row) => `${row.staff_number} — ${row.first_name} ${row.last_name}` },
    { key: "amount", header: "Net pay", render: (row) => formatKes(Number(row.amount_kes)) },
    {
      key: "status",
      header: "Payment status",
      render: (row) => (
        <Badge
          tone={row.payout_status === "paid" ? "success" : row.payout_status === "reversed" ? "danger" : "warning"}
        >
          {row.payout_status === "not_required" ? "No payment due" : row.payout_status ?? "Unrecorded"}
        </Badge>
      ),
    },
    { key: "batch", header: "Bank batch", render: (row) => row.bank_batch_reference ?? "—" },
    { key: "transfer", header: "Transfer reference", render: (row) => row.bank_transfer_reference ?? "—" },
    {
      key: "action",
      header: "Reconciliation",
      render: (row) => {
        if (row.payout_status === "not_required") return "No transfer required";
        const disbursementId = row.disbursement_id;
        if (row.payout_status === "paid" && disbursementId) {
          const reason = payoutReversalReasons[disbursementId] ?? "";
          return (
            <div className="flex min-w-64 gap-1">
              <input
                aria-label={`Reversal reason for ${row.staff_number}`}
                className="w-40 rounded border px-2 py-1"
                maxLength={1000}
                value={reason}
                onChange={(event) => setPayoutReversalReasons((current) => ({
                  ...current,
                  [disbursementId]: event.target.value,
                }))}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={reason.trim().length < 3 || payrollDisbursementReversalMutation.isPending}
                onClick={() => payrollDisbursementReversalMutation.mutate({
                  disbursementId,
                  reason,
                })}
              >
                Reverse
              </Button>
            </div>
          );
        }

        const transferReference = payoutTransferReferences[row.payslip_id] ?? "";
        return selectedPayrollRun?.status === "approved" ? (
          <div className="flex min-w-64 gap-1">
            <input
              aria-label={`Transfer reference for ${row.staff_number}`}
              className="w-40 rounded border px-2 py-1"
              maxLength={120}
              value={transferReference}
              onChange={(event) => setPayoutTransferReferences((current) => ({
                ...current,
                [row.payslip_id]: event.target.value,
              }))}
            />
            <Button
              size="sm"
              disabled={
                payoutBatchReference.trim().length < 3 ||
                payrollDisbursementMutation.isPending ||
                row.payout_status === "paid"
              }
              onClick={() => payrollDisbursementMutation.mutate({
                payslipId: row.payslip_id,
                transferReference,
              })}
            >
              Record confirmed payment
            </Button>
          </div>
        ) : "—";
      },
    },
  ];

  return (
    <ModuleGate moduleCode="hr" requiredPermission="hr.staff.read" moduleTitle="HR & Payroll">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Human Resource & Payroll Management</h1>
          <p className="text-xs text-slate-500">
            Staff profiles, trainer qualifications, sequential leave approvals and statutory PAYE/NSSF/SHA payroll.
            Configure active approval workflows and staff payout accounts before approving payroll for bank disbursement.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Total Staff" value={staff.length} icon={<Users className="h-4 w-4" />} />
          <KpiCard title="Technical Trainers" value={staff.filter((s) => s.is_trainer).length} icon={<Briefcase className="h-4 w-4" />} />
          <KpiCard title="Pending Leaves" value={(leaveQuery.data ?? []).filter((l) => l.status === "pending").length} icon={<Calendar className="h-4 w-4" />} />
        </div>

        {payrollEligible && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Staff Payout Accounts</CardTitle>
                <CardDescription>
                  Account numbers are masked in this list, changes are audited, and approved payroll runs retain a protected bank-detail snapshot.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {payoutAccountsQuery.isLoading ? (
                  <LoadingState />
                ) : (
                  <DataTable
                    data={payoutAccounts}
                    columns={payoutAccountColumns}
                    emptyMessage="No active or on-leave staff are available."
                  />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Payroll Runs</CardTitle>
                <CardDescription>
                  Create a payroll snapshot, review adjustments, maintain payout accounts, then submit for sequential approval. EduCore exports the bank batch but does not initiate transfers.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    createPayrollRunMutation.mutate(payrollMonth);
                  }}
                >
                  <label className="grid gap-1 text-sm">
                    Payroll month
                    <input
                      aria-label="Payroll month"
                      className="rounded border px-3 py-2"
                      type="month"
                      required
                      value={payrollMonth}
                      onChange={(event) => setPayrollMonth(event.target.value)}
                    />
                  </label>
                  <Button type="submit" disabled={!payrollMonth || createPayrollRunMutation.isPending}>
                    Create draft payroll
                  </Button>
                </form>
                <DataTable
                  data={payrollRunsQuery.data ?? []}
                  columns={payrollRunColumns}
                  emptyMessage="No payroll runs have been created."
                />
              </CardContent>
            </Card>

            {selectedPayrollRun && (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>Payslips — {selectedPayrollRun.payroll_month.slice(0, 7)}</CardTitle>
                    <CardDescription>
                      Adjustments are available only while the payroll run is a draft and is not awaiting approval.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {payrollPayslipsQuery.isLoading ? (
                      <LoadingState />
                    ) : (
                      <DataTable
                        data={payrollPayslipsQuery.data ?? []}
                        columns={payslipColumns}
                        emptyMessage="No payslips exist for this payroll run."
                      />
                    )}
                  </CardContent>
                </Card>

                {(selectedPayrollRun.status === "approved" || selectedPayrollRun.status === "paid") && (
                  <Card>
                    <CardHeader>
                      <CardTitle>Bank Disbursement — {selectedPayrollRun.payroll_month.slice(0, 7)}</CardTitle>
                      <CardDescription>
                        Export the outstanding batch, pay through your bank, then record only transfers the bank confirms. The run is marked paid when all positive net amounts are reconciled.
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {selectedPayrollRun.status === "approved" && (
                        <label className="grid max-w-sm gap-1 text-sm">
                          Bank batch reference
                          <input
                            aria-label="Bank batch reference"
                            className="rounded border px-3 py-2"
                            maxLength={120}
                            value={payoutBatchReference}
                            onChange={(event) => setPayoutBatchReference(event.target.value)}
                          />
                        </label>
                      )}
                      {payrollDisbursementsQuery.isLoading ? (
                        <LoadingState />
                      ) : (
                        <DataTable
                          data={payoutRows}
                          columns={payoutColumns}
                          emptyMessage="No payslips are available for this payroll run."
                        />
                      )}
                    </CardContent>
                  </Card>
                )}
              </>
            )}
          </div>
        )}

        {staffQuery.isLoading ? (
          <LoadingState />
        ) : (
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Staff Directory</CardTitle>
                <CardDescription>Payroll figures are restricted to authorized HR & Finance officers.</CardDescription>
              </CardHeader>
              <CardContent><DataTable data={staff} columns={staffColumns} exportFilename="staff-directory.csv" /></CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Leave Approvals</CardTitle></CardHeader>
              <CardContent><DataTable data={leaveQuery.data ?? []} columns={leaveColumns} pageSize={5} /></CardContent>
            </Card>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
