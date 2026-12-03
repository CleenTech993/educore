import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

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
  basic_salary_kes: number;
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

export const listStaffProfiles = (tenantId: string) =>
  fetchTenantRows<StaffProfileRow>(tenantId, "staff_profiles", "*", { column: "created_at", ascending: false });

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
