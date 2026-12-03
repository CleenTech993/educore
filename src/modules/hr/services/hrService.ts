import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface StaffProfileRow {
  id: string;
  tenant_id: string;
  user_id: string | null;
  staff_number: string;
  department_id: string | null;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  job_title: string;
  employment_type: string;
  is_trainer: boolean;
  basic_salary_kes: number | null;
  status: string;
}

export interface LeaveRequestRow {
  id: string;
  tenant_id: string;
  staff_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  workflow_request_status: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name: string | null;
}

export interface PayrollRunRow {
  id: string;
  tenant_id: string;
  payroll_month: string;
  status: "draft" | "approved" | "paid";
  total_gross_kes: number;
  total_net_kes: number;
  approved_by: string | null;
  created_at: string;
  payslip_count: number;
  workflow_request_status: "pending" | "approved" | "rejected" | "cancelled" | null;
  current_step_name: string | null;
}

export interface PayrollPayslipRow {
  id: string;
  payroll_run_id: string;
  staff_id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  basic_salary_kes: number;
  allowances_kes: number;
  paye_tax_kes: number;
  nssf_kes: number;
  sha_kes: number;
  housing_levy_kes: number;
  other_deductions_kes: number;
  net_pay_kes: number;
}

export interface StaffPayoutAccountRow {
  staff_id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  staff_status: string;
  bank_name: string | null;
  branch_name: string | null;
  account_name: string | null;
  account_number_last4: string | null;
  updated_at: string | null;
}

export interface PayrollBankExportRow {
  payslip_id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  bank_name: string;
  branch_name: string;
  beneficiary_name: string;
  account_number: string;
  amount_kes: number;
  payment_reference: string;
}

export interface PayrollDisbursementRow {
  payslip_id: string;
  disbursement_id: string | null;
  staff_number: string;
  first_name: string;
  last_name: string;
  amount_kes: number;
  payout_status: "paid" | "reversed" | "not_required" | null;
  bank_batch_reference: string | null;
  bank_transfer_reference: string | null;
  paid_at: string | null;
}

export function calculateKenyaStatutoryPayroll(basicSalaryKes: number, allowancesKes = 0) {
  const gross = basicSalaryKes + allowancesKes;
  const nssf = Math.min(gross * 0.06, 2160);
  const sha = Math.round(gross * 0.0275 * 100) / 100;
  const housingLevy = Math.round(gross * 0.015 * 100) / 100;
  const taxable = Math.max(0, gross - nssf);

  let payeRaw = 0;
  if (taxable <= 24000) {
    payeRaw = taxable * 0.1;
  } else if (taxable <= 32333) {
    payeRaw = 24000 * 0.1 + (taxable - 24000) * 0.25;
  } else {
    payeRaw = 24000 * 0.1 + 8333 * 0.25 + (taxable - 32333) * 0.3;
  }
  const personalRelief = 2400;
  const paye = Math.max(0, Math.round((payeRaw - personalRelief) * 100) / 100);
  const netPay = Math.round((gross - paye - nssf - sha - housingLevy) * 100) / 100;

  return { gross, nssf, sha, housingLevy, paye, netPay };
}

export async function listStaffProfiles(tenantId: string): Promise<StaffProfileRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_hr_staff_profiles", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as StaffProfileRow[];
}

export async function listLeaveRequests(tenantId: string): Promise<LeaveRequestRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_leave_requests", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as LeaveRequestRow[];
}

export async function submitLeaveRequestForApproval(
  tenantId: string,
  leaveId: string,
): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_leave_request_for_approval", {
    p_tenant_id: tenantId,
    p_leave_request_id: leaveId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The leave approval request returned no request ID.");
  return data;
}

export async function listPayrollRuns(tenantId: string): Promise<PayrollRunRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_payroll_runs", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as PayrollRunRow[];
}

export async function listPayrollRunPayslips(tenantId: string, payrollRunId: string): Promise<PayrollPayslipRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_payroll_run_payslips", {
    p_tenant_id: tenantId,
    p_payroll_run_id: payrollRunId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as PayrollPayslipRow[];
}

export async function listStaffPayoutAccounts(tenantId: string): Promise<StaffPayoutAccountRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_staff_payout_accounts", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as StaffPayoutAccountRow[];
}

export async function upsertStaffPayoutAccount(params: {
  tenantId: string;
  staffId: string;
  bankName: string;
  branchName: string;
  accountName: string;
  accountNumber: string;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("upsert_staff_payout_account", {
    p_tenant_id: params.tenantId,
    p_staff_id: params.staffId,
    p_bank_name: params.bankName.trim(),
    p_branch_name: params.branchName.trim(),
    p_account_name: params.accountName.trim(),
    p_account_number: params.accountNumber.trim() || null,
    p_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function listPayrollBankExport(tenantId: string, payrollRunId: string): Promise<PayrollBankExportRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_payroll_bank_export", {
    p_tenant_id: tenantId,
    p_payroll_run_id: payrollRunId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as PayrollBankExportRow[];
}

export async function listPayrollDisbursements(
  tenantId: string,
  payrollRunId: string
): Promise<PayrollDisbursementRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("list_payroll_disbursements", {
    p_tenant_id: tenantId,
    p_payroll_run_id: payrollRunId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as PayrollDisbursementRow[];
}

export async function recordPayrollDisbursement(params: {
  tenantId: string;
  payslipId: string;
  bankBatchReference: string;
  bankTransferReference: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("record_payroll_disbursement", {
    p_tenant_id: params.tenantId,
    p_payslip_id: params.payslipId,
    p_bank_batch_reference: params.bankBatchReference.trim(),
    p_bank_transfer_reference: params.bankTransferReference.trim() || null,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The payroll disbursement operation returned no record ID.");
  return data;
}

export async function reversePayrollDisbursement(params: {
  tenantId: string;
  disbursementId: string;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("reverse_payroll_disbursement", {
    p_tenant_id: params.tenantId,
    p_disbursement_id: params.disbursementId,
    p_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function createPayrollRun(tenantId: string, payrollMonth: string): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_payroll_run", {
    p_tenant_id: tenantId,
    p_payroll_month: payrollMonth,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The payroll run operation returned no run ID.");
  return data;
}

export async function updatePayrollPayslipAdjustments(params: {
  tenantId: string;
  payslipId: string;
  allowancesKes: number;
  otherDeductionsKes: number;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("update_payroll_payslip_adjustments", {
    p_tenant_id: params.tenantId,
    p_payslip_id: params.payslipId,
    p_allowances_kes: params.allowancesKes,
    p_other_deductions_kes: params.otherDeductionsKes,
    p_reason: params.reason.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function submitPayrollRunForApproval(tenantId: string, payrollRunId: string): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_payroll_run_for_approval", {
    p_tenant_id: tenantId,
    p_payroll_run_id: payrollRunId,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The payroll approval request returned no request ID.");
  return data;
}
