import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { normalizeKenyanPhone, type PaymentInitiationResponse } from "../../../core/integrations/providerAdapters";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";
import type { MpesaPaymentMethod } from "../../institutions/services/mpesaConfigService";
import type { BankStatementLineInput } from "./bankStatementCsv";

export interface StudentInvoiceRow {
  id: string;
  tenant_id: string;
  student_id: string;
  academic_term_id: string | null;
  invoice_number: string;
  total_amount_kes: number;
  paid_amount_kes: number;
  balance_kes: number;
  status: "unpaid" | "partial" | "paid" | "void";
  due_date: string;
}

export interface StudentPaymentRow {
  id: string;
  tenant_id: string;
  student_id: string;
  receipt_number: string;
  amount_kes: number;
  funding_source: "self" | "mpesa" | "helb" | "cdf_bursary" | "scholarship" | "sponsor" | "bank";
  sponsor_name: string | null;
  is_reversed: boolean;
  paid_at: string;
}

export interface JournalLineInput {
  accountId: string;
  departmentId?: string | null;
  debitKes: number;
  creditKes: number;
  memo?: string;
}

export interface AccountingWorkspace {
  accounts: Array<{
    id: string;
    code: string;
    name: string;
    type: string;
    active: boolean;
    cash_flow_category?: "operating" | "investing" | "financing";
  }>;
  periods: Array<{
    id: string;
    name: string;
    starts_on: string;
    ends_on: string;
    status: "open" | "closed";
    year_name: string;
  }>;
  bank_accounts: Array<{
    id: string;
    bank_name: string;
    branch_name: string | null;
    account_number: string;
    account_name: string;
    gl_account_id: string;
    current_balance_kes: number;
    is_active: boolean;
  }>;
  reconciliations: Array<{
    id: string;
    bank_account_id: string;
    statement_date: string;
    statement_opening_kes: number;
    statement_closing_kes: number;
    gl_closing_kes: number;
    difference_kes: number;
    status: "draft" | "completed";
  }>;
}

export interface BankReconciliationDetails {
  session_id: string;
  status: "draft" | "completed";
  statement_date: string;
  statement_opening_kes: number;
  statement_closing_kes: number;
  gl_closing_kes: number;
  difference_kes: number;
  items: Array<{
    id: string;
    description: string;
    transaction_date: string;
    reference: string | null;
    amount_kes: number;
    item_type: "deposit" | "withdrawal";
    matched_journal_line_id: string | null;
    matched_journal_id: string | null;
    candidates: Array<{
      line_id: string;
      journal_id: string;
      entry_number: string;
      entry_date: string;
      description: string;
      memo: string | null;
      debit_kes: number;
      credit_kes: number;
    }>;
  }>;
}

export interface FixedAssetWorkspace {
  assets: Array<{
    id: string;
    asset_tag: string;
    asset_name: string;
    category: string | null;
    description: string | null;
    source_bill_id: string;
    source_journal_entry_id: string;
    acquisition_cost_kes: number;
    salvage_value_kes: number;
    useful_life_months: number;
    placed_in_service_date: string;
    accumulated_depreciation_kes: number;
    book_value_kes: number;
    status: "active" | "fully_depreciated" | "retired" | "disposed";
  }>;
  depreciations: Array<{
    id: string;
    asset_id: string;
    asset_tag: string;
    asset_name: string;
    period_id: string;
    period_name: string;
    amount_kes: number;
    journal_entry_id: string;
    posted_at: string;
  }>;
  disposals: Array<{
    id: string;
    asset_id: string;
    asset_tag: string;
    asset_name: string;
    disposal_date: string;
    proceeds_kes: number;
    gain_kes: number;
    loss_kes: number;
    journal_entry_id: string;
    reason: string;
    disposed_at: string;
  }>;
}

export interface FinanceCashbookWorkspace {
  account_id: string;
  account_code: string;
  account_name: string;
  period_id: string | null;
  opening_balance_kes: number;
  closing_balance_kes: number;
  rows: Array<{
    journal_id: string;
    entry_number: string;
    entry_date: string;
    description: string;
    counter_accounts: string | null;
    memo: string | null;
    debit_kes: number;
    credit_kes: number;
    running_balance_kes: number;
  }>;
}

export interface FinanceDepartment {
  id: string;
  code: string;
  name: string;
}

export interface FinanceDepartmentExpenditureRow {
  department_id: string | null;
  department_name: string;
  account_id: string;
  account_code: string;
  account_name: string;
  actual_kes: number;
}

export interface FinanceDepartmentExpenditureReport {
  financial_year_id: string;
  financial_year_name: string;
  starts_on: string;
  ends_on: string;
  rows: FinanceDepartmentExpenditureRow[];
}

export interface JournalReversalWorkspace {
  requests: Array<{
    id: string;
    original_journal_entry_id: string;
    original_entry_number: string;
    original_entry_date: string;
    original_description: string;
    reversal_journal_entry_id: string | null;
    reason: string;
    status: "pending" | "approved" | "rejected";
    requested_by: string | null;
    decided_by: string | null;
    decision_notes: string | null;
    created_at: string;
  }>;
}

export interface PettyCashImprestWorkspace {
  imprest_receivable_account_id: string | null;
  funds: Array<{
    id: string;
    fund_name: string;
    cash_account_id: string;
    account_code: string;
    account_name: string;
    maximum_float_kes: number;
    is_active: boolean;
    balance_kes: number;
  }>;
  expense_requests: Array<{
    id: string;
    fund_id: string;
    fund_name: string;
    expense_account_id: string;
    expense_account_name: string;
    description: string;
    receipt_reference: string | null;
    amount_kes: number;
    status: "pending" | "posted" | "rejected";
    requested_by: string | null;
    decided_by: string | null;
    decision_notes: string | null;
    journal_entry_id: string | null;
    created_at: string;
  }>;
  replenishments: Array<{
    id: string;
    fund_id: string;
    fund_name: string;
    bank_name: string;
    amount_kes: number;
    replenishment_date: string;
    reference: string;
    journal_entry_id: string;
    created_at: string;
  }>;
  imprest_requests: Array<{
    id: string;
    purpose: string;
    amount_kes: number;
    status: "pending" | "issued" | "rejected" | "retired";
    requested_by: string | null;
    decided_by: string | null;
    disbursement_account_id: string | null;
    issue_period_id: string | null;
    disbursement_account_name: string | null;
    issue_journal_entry_id: string | null;
    decision_notes: string | null;
    created_at: string;
    retired_at: string | null;
  }>;
  imprest_retirements: Array<{
    id: string;
    imprest_request_id: string;
    purpose: string;
    amount_kes: number;
    expense_breakdown: Array<{ account_id: string; amount_kes: number; memo?: string }>;
    expenses_total_kes: number;
    cash_returned_kes: number;
    status: "pending" | "approved" | "rejected";
    submitted_by: string | null;
    decided_by: string | null;
    decision_notes: string | null;
    journal_entry_id: string | null;
    created_at: string;
  }>;
}

export interface FinanceBudgetWorkspace {
  financial_years: Array<{
    id: string;
    name: string;
    starts_on: string;
    ends_on: string;
    status: "open" | "closed";
  }>;
  budget_lines: Array<{
    id: string;
    financial_year_id: string;
    financial_year_name: string;
    account_id: string;
    account_code: string;
    account_name: string;
    account_type: "asset" | "expense";
    allocated_amount_kes: number;
    actual_kes: number;
    committed_kes: number;
    available_kes: number;
  }>;
  revisions: Array<{
    id: string;
    budget_line_id: string;
    financial_year_id: string;
    account_name: string;
    previous_amount_kes: number;
    proposed_amount_kes: number;
    reason: string;
    status: "pending" | "approved" | "rejected";
    requested_by: string | null;
    decided_by: string | null;
    decision_notes: string | null;
    created_at: string;
  }>;
  commitments: Array<{
    id: string;
    budget_line_id: string;
    financial_year_id: string;
    account_id: string;
    account_name: string;
    description: string;
    amount_kes: number;
    status: "pending" | "approved" | "rejected" | "released" | "spent";
    requested_by: string | null;
    decided_by: string | null;
    decision_notes: string | null;
    fulfillment_journal_entry_id: string | null;
    created_at: string;
  }>;
}

export interface TrialBalanceRow {
  account_id: string;
  account_code: string;
  account_name: string;
  account_type: string;
  debit_kes: number;
  credit_kes: number;
}

export interface GeneralLedgerRow {
  journal_id: string;
  entry_number: string;
  entry_date: string;
  description: string;
  source_module: string;
  account_id: string;
  account_code: string;
  account_name: string;
  debit_kes: number;
  credit_kes: number;
  memo: string | null;
}

export interface FinancialStatementRow {
  account_id: string;
  account_code: string;
  account_name: string;
  amount_kes: number;
}

export interface IncomeAndExpenditureStatement {
  income: FinancialStatementRow[];
  expenditure: FinancialStatementRow[];
  total_income_kes: number;
  total_expenditure_kes: number;
  surplus_or_deficit_kes: number;
}

export interface BalanceSheet {
  total_assets_kes: number;
  total_liabilities_kes: number;
  total_equity_kes: number;
  liabilities_and_equity_kes: number;
}

export interface StudentFinanceWorkspace {
  categories: Array<{ id: string; code: string; name: string; description: string | null; is_active: boolean }>;
  fee_structures: Array<{ id: string; name: string; programme_id: string; academic_year_id: string; academic_term_id: string | null; intake_id: string | null; student_category_id: string | null; stage_number: number; total_amount_kes: number; is_active: boolean }>;
  holds: Array<{ id: string; student_id: string; hold_type: string; reason: string; status: string; created_at: string }>;
  plans: Array<{ id: string; student_id: string; invoice_id: string | null; total_amount_kes: number; status: string; reason: string | null; created_at: string }>;
}

export interface StudentFeeStatement {
  total_invoiced_kes: number;
  total_paid_kes: number;
  outstanding_kes: number;
  overdue_kes: number;
  active_hold_count: number;
}

export interface StudentArrearsRow {
  student_id: string;
  admission_number: string;
  student_name: string;
  programme_id: string;
  intake_id: string;
  overdue_kes: number;
  outstanding_kes: number;
  overdue_days: number;
  active_hold_count: number;
}

export interface CashFlowStatement {
  operating_cash_kes: number;
  investing_cash_kes: number;
  financing_cash_kes: number;
  net_cash_change_kes: number;
}

export function validateDoubleEntryJournal(lines: JournalLineInput[]): { balanced: boolean; totalDebits: number; totalCredits: number } {
  const totalDebits = Math.round(lines.reduce((s, l) => s + l.debitKes, 0) * 100) / 100;
  const totalCredits = Math.round(lines.reduce((s, l) => s + l.creditKes, 0) * 100) / 100;
  return {
    balanced:
      lines.length >= 2 &&
      lines.every((line) =>
        Number.isFinite(line.debitKes) &&
        Number.isFinite(line.creditKes) &&
        line.debitKes >= 0 &&
        line.creditKes >= 0 &&
        !((line.debitKes > 0 && line.creditKes > 0) || (line.debitKes === 0 && line.creditKes === 0))
      ) &&
      totalDebits > 0 &&
      totalDebits === totalCredits,
    totalDebits,
    totalCredits,
  };
}

export async function fetchAccountingWorkspace(tenantId: string): Promise<AccountingWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_accounting_workspace", { p_tenant_id: tenantId });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object") throw new Error("The accounting workspace response was invalid.");
  const workspace = data as Partial<AccountingWorkspace>;
  if (!Array.isArray(workspace.accounts) || !Array.isArray(workspace.periods)) {
    throw new Error("The accounting workspace response was incomplete.");
  }

  return workspace as AccountingWorkspace;
}

export async function fetchFinanceDepartments(tenantId: string): Promise<FinanceDepartment[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("departments")
    .select("id, code, name")
    .eq("tenant_id", tenantId)
    .eq("is_active", true)
    .order("name");
  if (error) throw new Error(error.message);
  return (data ?? []).map((department) => ({
    id: String(department.id),
    code: String(department.code),
    name: String(department.name),
  }));
}

export async function fetchFinanceDepartmentExpenditure(
  tenantId: string,
  financialYearId: string
): Promise<FinanceDepartmentExpenditureReport> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_finance_department_expenditure_report", {
    p_tenant_id: tenantId,
    p_financial_year_id: financialYearId,
  });
  if (error) throw new Error(error.message);
  if (!data || !Array.isArray(data.rows)) throw new Error("The department expenditure report response was invalid.");
  return data as FinanceDepartmentExpenditureReport;
}

export async function createFinancialYear(params: {
  tenantId: string;
  name: string;
  startsOn: string;
  endsOn: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("create_financial_year", {
    p_tenant_id: params.tenantId,
    p_year_name: params.name,
    p_starts_on: params.startsOn,
    p_ends_on: params.endsOn,
  });
  if (error) throw new Error(error.message);
}

export async function closeAccountingPeriod(tenantId: string, periodId: string): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("close_accounting_period", {
    p_tenant_id: tenantId,
    p_period_id: periodId,
  });
  if (error) throw new Error(error.message);
}

export async function createChartAccount(params: {
  tenantId: string;
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "income" | "expense";
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("create_chart_account", {
    p_tenant_id: params.tenantId,
    p_account_code: params.code,
    p_account_name: params.name,
    p_account_type: params.type,
  });
  if (error) throw new Error(error.message);
}

export async function postJournalVoucher(params: {
  tenantId: string;
  periodId: string;
  entryDate: string;
  description: string;
  lines: JournalLineInput[];
}): Promise<{ id: string; entry_number: string; total_debits_kes: number; total_credits_kes: number }> {
  assertTenantContext(params.tenantId);
  const totals = validateDoubleEntryJournal(params.lines);
  if (!totals.balanced) throw new Error("Journal debits and credits must balance, with one positive side per line.");
  const { data, error } = await getSupabaseClient().rpc("post_journal_voucher", {
    p_tenant_id: params.tenantId,
    p_period_id: params.periodId,
    p_entry_date: params.entryDate,
    p_description: params.description,
    p_lines: params.lines.map((line) => ({
      account_id: line.accountId,
      department_id: line.departmentId ?? null,
      debit_kes: line.debitKes,
      credit_kes: line.creditKes,
      memo: line.memo ?? null,
    })),
  });
  if (error) throw new Error(error.message);
  if (!data?.id || !data?.entry_number) throw new Error("The journal voucher was not posted.");
  return data;
}

export async function fetchTrialBalance(tenantId: string, periodId: string | null): Promise<TrialBalanceRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_trial_balance", {
    p_tenant_id: tenantId,
    p_period_id: periodId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as TrialBalanceRow[];
}

export async function fetchGeneralLedger(
  tenantId: string,
  periodId: string | null,
  accountId: string | null
): Promise<GeneralLedgerRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_general_ledger", {
    p_tenant_id: tenantId,
    p_period_id: periodId,
    p_account_id: accountId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as GeneralLedgerRow[];
}

export async function fetchIncomeAndExpenditure(
  tenantId: string,
  periodId: string | null
): Promise<IncomeAndExpenditureStatement> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_income_and_expenditure", {
    p_tenant_id: tenantId,
    p_period_id: periodId,
  });
  if (error) throw new Error(error.message);
  if (!data || !Array.isArray(data.income) || !Array.isArray(data.expenditure)) {
    throw new Error("The income and expenditure statement response was invalid.");
  }
  return data as IncomeAndExpenditureStatement;
}

export async function fetchBalanceSheet(tenantId: string, periodId: string | null): Promise<BalanceSheet> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_balance_sheet", {
    p_tenant_id: tenantId,
    p_period_id: periodId,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("The balance sheet response was invalid.");
  return data as BalanceSheet;
}

export async function fetchCashFlowStatement(
  tenantId: string,
  periodId: string | null
): Promise<CashFlowStatement> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_cash_flow_statement", {
    p_tenant_id: tenantId,
    p_period_id: periodId,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("The cash flow statement response was invalid.");
  return data as CashFlowStatement;
}

export async function createBankAccount(params: {
  tenantId: string;
  glAccountId: string;
  bankName: string;
  branchName: string;
  accountNumber: string;
  accountName: string;
  openingBalanceKes: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("create_bank_account", {
    p_tenant_id: params.tenantId,
    p_gl_account_id: params.glAccountId,
    p_bank_name: params.bankName,
    p_branch_name: params.branchName,
    p_account_number: params.accountNumber,
    p_account_name: params.accountName,
    p_opening_balance_kes: params.openingBalanceKes,
  });
  if (error) throw new Error(error.message);
}

export async function createBankReconciliation(params: {
  tenantId: string;
  bankAccountId: string;
  periodId: string | null;
  statementDate: string;
  statementOpeningKes: number;
  statementClosingKes: number;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_bank_reconciliation", {
    p_tenant_id: params.tenantId,
    p_bank_account_id: params.bankAccountId,
    p_period_id: params.periodId,
    p_statement_date: params.statementDate,
    p_statement_opening_kes: params.statementOpeningKes,
    p_statement_closing_kes: params.statementClosingKes,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The bank reconciliation was not created.");
  return data;
}

export async function fetchBankReconciliationDetails(
  tenantId: string,
  sessionId: string
): Promise<BankReconciliationDetails> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_bank_reconciliation_details", {
    p_tenant_id: tenantId,
    p_session_id: sessionId,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object" || !Array.isArray(data.items)) {
    throw new Error("The bank reconciliation details response was invalid.");
  }
  return data as BankReconciliationDetails;
}

export async function importBankStatementLines(params: {
  tenantId: string;
  sessionId: string;
  lines: BankStatementLineInput[];
}): Promise<{ linesImported: number; linesAutoMatched: number }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("import_bank_statement_lines", {
    p_tenant_id: params.tenantId,
    p_session_id: params.sessionId,
    p_lines: params.lines,
  });
  if (error) throw new Error(error.message);
  return {
    linesImported: Number(data?.lines_imported ?? 0),
    linesAutoMatched: Number(data?.lines_auto_matched ?? 0),
  };
}

export async function matchBankReconciliationItem(
  tenantId: string,
  itemId: string,
  journalLineId: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("match_bank_reconciliation_item", {
    p_tenant_id: tenantId,
    p_item_id: itemId,
    p_journal_line_id: journalLineId,
  });
  if (error) throw new Error(error.message);
}

export async function unmatchBankReconciliationItem(
  tenantId: string,
  itemId: string,
  reason: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("unmatch_bank_reconciliation_item", {
    p_tenant_id: tenantId,
    p_item_id: itemId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
}

export async function fetchFixedAssetWorkspace(tenantId: string): Promise<FixedAssetWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_fixed_asset_workspace", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (!data || !Array.isArray(data.assets) || !Array.isArray(data.depreciations) || !Array.isArray(data.disposals)) {
    throw new Error("The fixed asset workspace response was invalid.");
  }
  return data as FixedAssetWorkspace;
}

export async function disposeFixedAsset(params: {
  tenantId: string;
  assetId: string;
  periodId: string;
  disposalDate: string;
  proceedsKes: number;
  proceedsAccountId: string | null;
  gainAccountId: string | null;
  lossAccountId: string | null;
  reason: string;
}): Promise<{ disposalId: string; journalEntryId: string; proceedsKes: number; gainKes: number; lossKes: number }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("dispose_fixed_asset", {
    p_tenant_id: params.tenantId,
    p_asset_id: params.assetId,
    p_period_id: params.periodId,
    p_disposal_date: params.disposalDate,
    p_proceeds_kes: params.proceedsKes,
    p_proceeds_account_id: params.proceedsAccountId,
    p_gain_account_id: params.gainAccountId,
    p_loss_account_id: params.lossAccountId,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
  if (!data?.disposal_id || !data?.journal_entry_id) throw new Error("The fixed asset disposal was not posted.");
  return {
    disposalId: String(data.disposal_id),
    journalEntryId: String(data.journal_entry_id),
    proceedsKes: Number(data.proceeds_kes),
    gainKes: Number(data.gain_kes),
    lossKes: Number(data.loss_kes),
  };
}

export async function closeFinancialYear(tenantId: string, financialYearId: string): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("close_financial_year", {
    p_tenant_id: tenantId,
    p_financial_year_id: financialYearId,
  });
  if (error) throw new Error(error.message);
}

export async function setChartAccountCashFlowCategory(params: {
  tenantId: string;
  accountId: string;
  category: "operating" | "investing" | "financing";
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("set_chart_account_cash_flow_category", {
    p_tenant_id: params.tenantId,
    p_account_id: params.accountId,
    p_category: params.category,
  });
  if (error) throw new Error(error.message);
}

export async function fetchFinanceCashbook(params: {
  tenantId: string;
  accountId: string;
  periodId: string | null;
}): Promise<FinanceCashbookWorkspace> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_finance_cashbook", {
    p_tenant_id: params.tenantId,
    p_account_id: params.accountId,
    p_period_id: params.periodId,
  });
  if (error) throw new Error(error.message);
  if (!data || !Array.isArray(data.rows)) throw new Error("The cashbook response was invalid.");
  return data as FinanceCashbookWorkspace;
}

export async function fetchJournalReversalWorkspace(tenantId: string): Promise<JournalReversalWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_journal_reversal_workspace", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (!data || !Array.isArray(data.requests)) throw new Error("The journal reversal workspace response was invalid.");
  return data as JournalReversalWorkspace;
}

export async function requestJournalReversal(params: {
  tenantId: string;
  journalEntryId: string;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("request_journal_reversal", {
    p_tenant_id: params.tenantId,
    p_journal_entry_id: params.journalEntryId,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
}

export async function decideJournalReversal(params: {
  tenantId: string;
  requestId: string;
  approve: boolean;
  periodId: string | null;
  entryDate: string | null;
  decisionNotes?: string;
}): Promise<{ status: "approved" | "rejected"; reversalJournalEntryId: string | null }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("decide_journal_reversal", {
    p_tenant_id: params.tenantId,
    p_request_id: params.requestId,
    p_approve: params.approve,
    p_period_id: params.periodId,
    p_entry_date: params.entryDate,
    p_decision_notes: params.decisionNotes ?? null,
  });
  if (error) throw new Error(error.message);
  if (!data?.status || !["approved", "rejected"].includes(data.status)) {
    throw new Error("The journal reversal decision was not recorded.");
  }
  return {
    status: data.status,
    reversalJournalEntryId: data.reversal_journal_entry_id ? String(data.reversal_journal_entry_id) : null,
  };
}

export async function fetchPettyCashImprestWorkspace(tenantId: string): Promise<PettyCashImprestWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_petty_cash_imprest_workspace", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (
    !data ||
    !Array.isArray(data.funds) ||
    !Array.isArray(data.expense_requests) ||
    !Array.isArray(data.replenishments) ||
    !Array.isArray(data.imprest_requests) ||
    !Array.isArray(data.imprest_retirements)
  ) {
    throw new Error("The petty-cash and imprest workspace response was invalid.");
  }
  return data as PettyCashImprestWorkspace;
}

export async function createPettyCashFund(params: {
  tenantId: string;
  name: string;
  cashAccountId: string;
  maximumFloatKes: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("create_petty_cash_fund", {
    p_tenant_id: params.tenantId,
    p_fund_name: params.name,
    p_cash_account_id: params.cashAccountId,
    p_maximum_float_kes: params.maximumFloatKes,
  });
  if (error) throw new Error(error.message);
}

export async function requestPettyCashExpense(params: {
  tenantId: string;
  fundId: string;
  expenseAccountId: string;
  description: string;
  amountKes: number;
  receiptReference?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("request_petty_cash_expense", {
    p_tenant_id: params.tenantId,
    p_fund_id: params.fundId,
    p_expense_account_id: params.expenseAccountId,
    p_description: params.description,
    p_amount_kes: params.amountKes,
    p_receipt_reference: params.receiptReference ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function decidePettyCashExpense(params: {
  tenantId: string;
  requestId: string;
  approve: boolean;
  periodId: string | null;
  entryDate: string | null;
  decisionNotes?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("decide_petty_cash_expense", {
    p_tenant_id: params.tenantId,
    p_request_id: params.requestId,
    p_approve: params.approve,
    p_period_id: params.periodId,
    p_entry_date: params.entryDate,
    p_decision_notes: params.decisionNotes ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function replenishPettyCash(params: {
  tenantId: string;
  fundId: string;
  bankAccountId: string;
  periodId: string;
  replenishmentDate: string;
  amountKes: number;
  reference: string;
  idempotencyKey: string;
}): Promise<{ journalEntryId: string; amountKes: number; idempotentReplay: boolean }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("replenish_petty_cash", {
    p_tenant_id: params.tenantId,
    p_fund_id: params.fundId,
    p_bank_account_id: params.bankAccountId,
    p_period_id: params.periodId,
    p_replenishment_date: params.replenishmentDate,
    p_amount_kes: params.amountKes,
    p_reference: params.reference,
    p_idempotency_key: params.idempotencyKey,
  });
  if (error) throw new Error(error.message);
  if (!data?.journal_entry_id) throw new Error("The petty-cash replenishment was not posted.");
  return {
    journalEntryId: String(data.journal_entry_id),
    amountKes: Number(data.amount_kes),
    idempotentReplay: Boolean(data.idempotent_replay),
  };
}

export async function configureImprestAccount(tenantId: string, receivableAccountId: string): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("configure_imprest_account", {
    p_tenant_id: tenantId,
    p_receivable_account_id: receivableAccountId,
  });
  if (error) throw new Error(error.message);
}

export async function requestImprest(params: {
  tenantId: string;
  purpose: string;
  amountKes: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("request_imprest", {
    p_tenant_id: params.tenantId,
    p_purpose: params.purpose,
    p_amount_kes: params.amountKes,
  });
  if (error) throw new Error(error.message);
}

export async function decideImprestRequest(params: {
  tenantId: string;
  requestId: string;
  approve: boolean;
  periodId: string | null;
  entryDate: string | null;
  disbursementAccountId: string | null;
  decisionNotes?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("decide_imprest_request", {
    p_tenant_id: params.tenantId,
    p_request_id: params.requestId,
    p_approve: params.approve,
    p_period_id: params.periodId,
    p_entry_date: params.entryDate,
    p_disbursement_account_id: params.disbursementAccountId,
    p_decision_notes: params.decisionNotes ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function submitImprestRetirement(params: {
  tenantId: string;
  imprestRequestId: string;
  expenseBreakdown: Array<{ account_id: string; amount_kes: number; memo?: string }>;
  cashReturnedKes: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("submit_imprest_retirement", {
    p_tenant_id: params.tenantId,
    p_imprest_request_id: params.imprestRequestId,
    p_expense_breakdown: params.expenseBreakdown,
    p_cash_returned_kes: params.cashReturnedKes,
  });
  if (error) throw new Error(error.message);
}

export async function decideImprestRetirement(params: {
  tenantId: string;
  retirementId: string;
  approve: boolean;
  periodId: string | null;
  entryDate: string | null;
  decisionNotes?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("decide_imprest_retirement", {
    p_tenant_id: params.tenantId,
    p_retirement_id: params.retirementId,
    p_approve: params.approve,
    p_period_id: params.periodId,
    p_entry_date: params.entryDate,
    p_decision_notes: params.decisionNotes ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function createFixedAssetFromApBill(params: {
  tenantId: string;
  billId: string;
  assetTag: string;
  assetName: string;
  category: string;
  description: string;
  acquisitionCostKes: number;
  salvageValueKes: number;
  usefulLifeMonths: number;
  accumulatedDepreciationAccountId: string;
  depreciationExpenseAccountId: string;
  placedInServiceDate: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_fixed_asset_from_ap_bill", {
    p_tenant_id: params.tenantId,
    p_bill_id: params.billId,
    p_asset_tag: params.assetTag,
    p_asset_name: params.assetName,
    p_category: params.category || null,
    p_description: params.description || null,
    p_acquisition_cost_kes: params.acquisitionCostKes,
    p_salvage_value_kes: params.salvageValueKes,
    p_useful_life_months: params.usefulLifeMonths,
    p_accumulated_depreciation_account_id: params.accumulatedDepreciationAccountId,
    p_depreciation_expense_account_id: params.depreciationExpenseAccountId,
    p_placed_in_service_date: params.placedInServiceDate,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("The fixed asset was not registered.");
  return data;
}

export async function postFixedAssetDepreciation(params: {
  tenantId: string;
  assetId: string;
  periodId: string;
}): Promise<{ depreciationId: string; journalEntryId: string; amountKes: number }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("post_fixed_asset_depreciation", {
    p_tenant_id: params.tenantId,
    p_asset_id: params.assetId,
    p_period_id: params.periodId,
  });
  if (error) throw new Error(error.message);
  if (!data?.depreciation_id || !data?.journal_entry_id) {
    throw new Error("Fixed asset depreciation was not posted.");
  }
  return {
    depreciationId: String(data.depreciation_id),
    journalEntryId: String(data.journal_entry_id),
    amountKes: Number(data.amount_kes),
  };
}

export async function fetchFinanceBudgetWorkspace(tenantId: string): Promise<FinanceBudgetWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_finance_budget_workspace", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (
    !data ||
    !Array.isArray(data.financial_years) ||
    !Array.isArray(data.budget_lines) ||
    !Array.isArray(data.revisions) ||
    !Array.isArray(data.commitments)
  ) {
    throw new Error("The budget workspace response was invalid.");
  }
  return data as FinanceBudgetWorkspace;
}

export async function createFinanceBudgetLine(params: {
  tenantId: string;
  financialYearId: string;
  accountId: string;
  allocatedAmountKes: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("create_finance_budget_line", {
    p_tenant_id: params.tenantId,
    p_financial_year_id: params.financialYearId,
    p_account_id: params.accountId,
    p_allocated_amount_kes: params.allocatedAmountKes,
  });
  if (error) throw new Error(error.message);
}

export async function requestFinanceBudgetRevision(params: {
  tenantId: string;
  budgetLineId: string;
  proposedAmountKes: number;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("request_finance_budget_revision", {
    p_tenant_id: params.tenantId,
    p_budget_line_id: params.budgetLineId,
    p_proposed_amount_kes: params.proposedAmountKes,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
}

export async function decideFinanceBudgetRevision(params: {
  tenantId: string;
  revisionId: string;
  approve: boolean;
  decisionNotes?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("decide_finance_budget_revision", {
    p_tenant_id: params.tenantId,
    p_revision_id: params.revisionId,
    p_approve: params.approve,
    p_decision_notes: params.decisionNotes ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function requestFinanceBudgetCommitment(params: {
  tenantId: string;
  budgetLineId: string;
  description: string;
  amountKes: number;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("request_finance_budget_commitment", {
    p_tenant_id: params.tenantId,
    p_budget_line_id: params.budgetLineId,
    p_description: params.description,
    p_amount_kes: params.amountKes,
  });
  if (error) throw new Error(error.message);
}

export async function decideFinanceBudgetCommitment(params: {
  tenantId: string;
  commitmentId: string;
  approve: boolean;
  decisionNotes?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("decide_finance_budget_commitment", {
    p_tenant_id: params.tenantId,
    p_commitment_id: params.commitmentId,
    p_approve: params.approve,
    p_decision_notes: params.decisionNotes ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function releaseFinanceBudgetCommitment(params: {
  tenantId: string;
  commitmentId: string;
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("release_finance_budget_commitment", {
    p_tenant_id: params.tenantId,
    p_commitment_id: params.commitmentId,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
}

export async function fulfillFinanceBudgetCommitment(params: {
  tenantId: string;
  commitmentId: string;
  periodId: string;
  entryDate: string;
  creditAccountId: string;
}): Promise<{ commitmentId: string; journalEntryId: string; amountKes: number }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("fulfill_finance_budget_commitment", {
    p_tenant_id: params.tenantId,
    p_commitment_id: params.commitmentId,
    p_period_id: params.periodId,
    p_entry_date: params.entryDate,
    p_credit_account_id: params.creditAccountId,
  });
  if (error) throw new Error(error.message);
  if (!data?.commitment_id || !data?.journal_entry_id) {
    throw new Error("The budget commitment was not posted.");
  }
  return {
    commitmentId: String(data.commitment_id),
    journalEntryId: String(data.journal_entry_id),
    amountKes: Number(data.amount_kes),
  };
}

export async function completeBankReconciliation(
  tenantId: string,
  sessionId: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("complete_bank_reconciliation", {
    p_tenant_id: tenantId,
    p_session_id: sessionId,
  });
  if (error) throw new Error(error.message);
}

export async function fetchStudentFinanceWorkspace(
  tenantId: string
): Promise<StudentFinanceWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_student_finance_workspace", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object") {
    throw new Error("The student finance workspace response was invalid.");
  }
  return data as StudentFinanceWorkspace;
}

export async function createStudentFinanceCategory(params: {
  tenantId: string;
  code: string;
  name: string;
  description?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("create_student_finance_category", {
    p_tenant_id: params.tenantId,
    p_code: params.code,
    p_name: params.name,
    p_description: params.description ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function placeStudentFinancialHold(params: {
  tenantId: string;
  studentId: string;
  holdType: "registration" | "exam" | "graduation" | "certificate" | "accommodation" | "general";
  reason: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("place_student_financial_hold", {
    p_tenant_id: params.tenantId,
    p_student_id: params.studentId,
    p_hold_type: params.holdType,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
}

export async function releaseStudentFinancialHold(
  tenantId: string,
  holdId: string,
  releaseReason: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("release_student_financial_hold", {
    p_tenant_id: tenantId,
    p_hold_id: holdId,
    p_release_reason: releaseReason,
  });
  if (error) throw new Error(error.message);
}

export async function fetchStudentFeeStatement(
  tenantId: string,
  studentId: string
): Promise<StudentFeeStatement> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_student_fee_statement", {
    p_tenant_id: tenantId,
    p_student_id: studentId,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("The student fee statement response was invalid.");
  return data as StudentFeeStatement;
}

export async function fetchStudentArrearsReport(
  tenantId: string
): Promise<StudentArrearsRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_student_arrears_report", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudentArrearsRow[];
}

export interface CashierWorkspace {
  sessions: Array<{
    id: string;
    cashier_user_id: string;
    status: "open" | "submitted" | "closed" | "cancelled";
    opening_float_kes: number;
    declared_cash_kes: number | null;
    system_cash_kes: number | null;
    variance_kes: number | null;
    opened_at: string;
    closed_at: string | null;
    bank_submission_reference: string | null;
  }>;
  receipts: Array<{
    id: string;
    session_id: string | null;
    student_id: string | null;
    receipt_number: string;
    amount_kes: number;
    channel: string;
    external_reference: string | null;
    status: "issued" | "cancelled" | "reversed";
    issued_at: string;
    cancellation_reason: string | null;
  }>;
  exceptions: Array<{
    id: string;
    provider: string;
    exception_type: string;
    external_reference: string | null;
    amount_kes: number | null;
    payer_phone: string | null;
    status: "open" | "resolved" | "ignored";
    resolution_notes: string | null;
    created_at: string;
  }>;
}

export async function fetchCashierWorkspace(tenantId: string): Promise<CashierWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_cashier_workspace", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (!data) throw new Error("The cashier workspace response was invalid.");
  return data as CashierWorkspace;
}

export async function openCashCollectionSession(
  tenantId: string,
  openingFloatKes: number
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("open_cash_collection_session", {
    p_tenant_id: tenantId,
    p_opening_float_kes: openingFloatKes,
  });
  if (error) throw new Error(error.message);
}

export async function issueCashReceipt(params: {
  tenantId: string;
  sessionId: string;
  studentId: string;
  amountKes: number;
  externalReference?: string;
}): Promise<{ receiptNumber: string; amountKes: number }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("issue_cash_receipt", {
    p_tenant_id: params.tenantId,
    p_session_id: params.sessionId,
    p_student_id: params.studentId,
    p_amount_kes: params.amountKes,
    p_external_reference: params.externalReference ?? null,
  });
  if (error) throw new Error(error.message);
  return {
    receiptNumber: String(data.receipt_number),
    amountKes: Number(data.amount_kes),
  };
}

export async function submitCashUp(params: {
  tenantId: string;
  sessionId: string;
  declaredCashKes: number;
  notes?: string;
}): Promise<{ systemCashKes: number; declaredCashKes: number; varianceKes: number }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("submit_cash_up", {
    p_tenant_id: params.tenantId,
    p_session_id: params.sessionId,
    p_declared_cash_kes: params.declaredCashKes,
    p_notes: params.notes ?? null,
  });
  if (error) throw new Error(error.message);
  return {
    systemCashKes: Number(data.system_cash_kes),
    declaredCashKes: Number(data.declared_cash_kes),
    varianceKes: Number(data.variance_kes),
  };
}

export async function approveCashSubmission(
  tenantId: string,
  sessionId: string,
  bankReference: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("approve_cash_submission", {
    p_tenant_id: tenantId,
    p_session_id: sessionId,
    p_bank_reference: bankReference,
  });
  if (error) throw new Error(error.message);
}

export async function cancelOfficialReceipt(
  tenantId: string,
  receiptId: string,
  reason: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("cancel_official_receipt", {
    p_tenant_id: tenantId,
    p_receipt_id: receiptId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
}

export async function resolvePaymentException(params: {
  tenantId: string;
  exceptionId: string;
  status: "resolved" | "ignored";
  resolutionNotes: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("resolve_payment_exception", {
    p_tenant_id: params.tenantId,
    p_exception_id: params.exceptionId,
    p_status: params.status,
    p_resolution_notes: params.resolutionNotes,
  });
  if (error) throw new Error(error.message);
}

export interface AccountsPayableWorkspace {
  payable_account_id: string | null;
  suppliers: Array<{
    id: string;
    name: string;
    kra_pin: string | null;
    email: string | null;
    phone: string | null;
    category: string | null;
    is_active: boolean;
    outstanding_balance_kes: number;
    overdue_balance_kes: number;
  }>;
  bills: Array<{
    id: string;
    supplier_id: string;
    supplier_name: string;
    bill_number: string;
    invoice_date: string;
    due_date: string;
    description: string;
    amount_kes: number;
    paid_amount_kes: number;
    outstanding_kes: number;
    expense_account_id: string;
    status: "pending" | "approved" | "partial" | "paid" | "cancelled";
    approval_journal_entry_id: string | null;
  }>;
  payments: Array<{
    id: string;
    bill_id: string;
    bill_number: string;
    supplier_name: string;
    bank_account_id: string;
    amount_kes: number;
    payment_reference: string;
    payment_date: string;
    journal_entry_id: string;
  }>;
}

export async function fetchAccountsPayableWorkspace(
  tenantId: string
): Promise<AccountsPayableWorkspace> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_accounts_payable_workspace", {
    p_tenant_id: tenantId,
  });
  if (error) throw new Error(error.message);
  if (
    !data ||
    typeof data !== "object" ||
    !Array.isArray(data.suppliers) ||
    !Array.isArray(data.bills) ||
    !Array.isArray(data.payments)
  ) {
    throw new Error("The accounts-payable workspace response was invalid.");
  }
  return data as AccountsPayableWorkspace;
}

export async function createAccountsPayableSupplier(params: {
  tenantId: string;
  name: string;
  kraPin?: string;
  email?: string;
  phone?: string;
  category?: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("create_accounts_payable_supplier", {
    p_tenant_id: params.tenantId,
    p_name: params.name,
    p_kra_pin: params.kraPin ?? null,
    p_email: params.email ?? null,
    p_phone: params.phone ?? null,
    p_category: params.category ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function configureAccountsPayable(
  tenantId: string,
  payableAccountId: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("configure_accounts_payable", {
    p_tenant_id: tenantId,
    p_payable_account_id: payableAccountId,
  });
  if (error) throw new Error(error.message);
}

export async function createAccountsPayableBill(params: {
  tenantId: string;
  supplierId: string;
  billNumber: string;
  invoiceDate: string;
  dueDate: string;
  description: string;
  amountKes: number;
  expenseAccountId: string;
  departmentId?: string | null;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("create_accounts_payable_bill_with_department", {
    p_tenant_id: params.tenantId,
    p_supplier_id: params.supplierId,
    p_bill_number: params.billNumber,
    p_invoice_date: params.invoiceDate,
    p_due_date: params.dueDate,
    p_description: params.description,
    p_amount_kes: params.amountKes,
    p_expense_account_id: params.expenseAccountId,
    p_department_id: params.departmentId ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function approveAccountsPayableBill(params: {
  tenantId: string;
  billId: string;
  periodId: string;
}): Promise<void> {
  assertTenantContext(params.tenantId);
  const { error } = await getSupabaseClient().rpc("approve_accounts_payable_bill", {
    p_tenant_id: params.tenantId,
    p_bill_id: params.billId,
    p_period_id: params.periodId,
  });
  if (error) throw new Error(error.message);
}

export async function payAccountsPayableBill(params: {
  tenantId: string;
  billId: string;
  bankAccountId: string;
  amountKes: number;
  paymentReference: string;
  idempotencyKey: string;
  periodId: string;
  paymentDate: string;
}): Promise<{ paymentId: string; journalEntryId: string; amountKes: number; idempotentReplay: boolean }> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("pay_accounts_payable_bill", {
    p_tenant_id: params.tenantId,
    p_bill_id: params.billId,
    p_bank_account_id: params.bankAccountId,
    p_amount_kes: params.amountKes,
    p_payment_reference: params.paymentReference,
    p_idempotency_key: params.idempotencyKey,
    p_period_id: params.periodId,
    p_payment_date: params.paymentDate,
  });
  if (error) throw new Error(error.message);
  if (!data?.payment_id || !data?.journal_entry_id) {
    throw new Error("The supplier payment was not posted.");
  }
  return {
    paymentId: String(data.payment_id),
    journalEntryId: String(data.journal_entry_id),
    amountKes: Number(data.amount_kes),
    idempotentReplay: Boolean(data.idempotent_replay),
  };
}

export async function cancelAccountsPayableBill(
  tenantId: string,
  billId: string,
  reason: string
): Promise<void> {
  assertTenantContext(tenantId);
  const { error } = await getSupabaseClient().rpc("cancel_accounts_payable_bill", {
    p_tenant_id: tenantId,
    p_bill_id: billId,
    p_reason: reason,
  });
  if (error) throw new Error(error.message);
}

export function calculateStudentBalanceSummary(
  invoices: Array<{ total_amount_kes: number; status: string }>,
  payments: Array<{ amount_kes: number; is_reversed: boolean }>
) {
  const totalInvoiced = invoices
    .filter((i) => i.status !== "void")
    .reduce((sum, i) => sum + Number(i.total_amount_kes), 0);
  const totalPaid = payments
    .filter((p) => !p.is_reversed)
    .reduce((sum, p) => sum + Number(p.amount_kes), 0);
  return {
    totalInvoiced,
    totalPaid,
    balance: Math.round((totalInvoiced - totalPaid) * 100) / 100,
  };
}

export const listInvoices = (tenantId: string) =>
  fetchTenantRows<StudentInvoiceRow>(tenantId, "student_invoices", "*", { column: "issued_at", ascending: false });

export const listPayments = (tenantId: string) =>
  fetchTenantRows<StudentPaymentRow>(tenantId, "student_payments", "*", { column: "paid_at", ascending: false });

export async function initiateMpesaStkPush(params: {
  tenantId: string;
  studentId?: string;
  applicationId?: string;
  phoneNumber: string;
  amountKes: number;
  accountReference: string;
  paymentMethod?: MpesaPaymentMethod;
}): Promise<PaymentInitiationResponse> {
  assertTenantContext(params.tenantId);
  if (Boolean(params.studentId) === Boolean(params.applicationId)) {
    throw new Error("Provide either a student or an admission application for the STK request.");
  }
  const normalizedPhone = normalizeKenyanPhone(params.phoneNumber);
  if (params.amountKes <= 0) throw new Error("Payment amount must be greater than KES 0.");

  const client = getSupabaseClient();
  const subjectId = params.studentId ?? params.applicationId;
  if (!subjectId) throw new Error("The STK request has no payment subject.");
  const idempotencyKey = `STK-${params.tenantId.slice(0, 8)}-${subjectId.slice(0, 8)}-${Date.now()}`;

  const { data, error } = await client.functions.invoke("mpesa-stk-push", {
    body: {
      tenant_id: params.tenantId,
      student_id: params.studentId,
      admission_application_id: params.applicationId,
      phone_number: normalizedPhone,
      amount_kes: params.amountKes,
      account_reference: params.accountReference,
      idempotency_key: idempotencyKey,
      payment_method: params.paymentMethod ?? "paybill",
    },
  });

  if (error) throw new Error(error.message);
  return {
    initiated: Boolean(data.initiated),
    checkoutRequestId: data.checkout_request_id,
    transactionId: data.transaction_id,
    message: data.message ?? "STK Push request submitted. Balance will update upon verified M-Pesa callback.",
    configurationRequired: data.configuration_required,
  };
}

export async function recordVerifiedNonMpesaPayment(params: {
  tenantId: string;
  studentId: string;
  channel: "bank_deposit" | "helb" | "bursary" | "sponsor" | "cash_office";
  externalReceipt: string;
  amountKes: number;
}): Promise<{ receiptNumber: string }> {
  assertTenantContext(params.tenantId);
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("settle_verified_student_payment", {
    p_tenant_id: params.tenantId,
    p_student_id: params.studentId,
    p_provider: params.channel === "bank_deposit" ? "bank_kcb" : params.channel,
    p_channel: params.channel,
    p_external_receipt: params.externalReceipt,
    p_idempotency_key: `MAN-${params.channel}-${params.externalReceipt}`,
    p_amount_kes: params.amountKes,
  });

  if (error) throw new Error(error.message);
  return { receiptNumber: String(data.receipt_number) };
}
