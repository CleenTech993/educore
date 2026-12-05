import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { BookOpen, FileDown, Plus, Receipt, Smartphone, Trash2, Wallet } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { generateFeeReceiptPdf, openPdfDocumentInNewTab } from "../../../core/integrations/documentPdfService";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  KpiCard,
  Label,
  Select,
} from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatDateKe, formatKes } from "../../../shared/utilities/cn";
import { listStudents } from "../../students/services/studentsService";
import { DepartmentBudgetApprovalCard } from "../../departments/components/DepartmentBudgetApprovalCard";
import { parseBankStatementCsv, type BankStatementLineInput } from "../services/bankStatementCsv";
import {
  calculateStudentBalanceSummary,
  closeAccountingPeriod,
  completeBankReconciliation,
  approveCashSubmission,
  cancelOfficialReceipt,
  cancelAccountsPayableBill,
  createBankAccount,
  createBankReconciliation,
  createPettyCashFund,
  fetchBankReconciliationDetails,
  fetchFinanceCashbook,
  fetchFinanceDepartments,
  fetchFinanceDepartmentExpenditure,
  fetchJournalReversalWorkspace,
  fetchPettyCashImprestWorkspace,
  importBankStatementLines,
  matchBankReconciliationItem,
  unmatchBankReconciliationItem,
  createAccountsPayableBill,
  createAccountsPayableSupplier,
  createChartAccount,
  createFinancialYear,
  createStudentFinanceCategory,
  configureAccountsPayable,
  fetchAccountingWorkspace,
  fetchAccountsPayableWorkspace,
  fetchBalanceSheet,
  fetchCashierWorkspace,
  fetchCashFlowStatement,
  fetchGeneralLedger,
  fetchIncomeAndExpenditure,
  fetchTrialBalance,
  fetchStudentFinanceWorkspace,
  fetchStudentArrearsReport,
  initiateMpesaStkPush,
  openCashCollectionSession,
  issueCashReceipt,
  approveAccountsPayableBill,
  payAccountsPayableBill,
  createFixedAssetFromApBill,
  closeFinancialYear,
  configureImprestAccount,
  decideImprestRequest,
  decideImprestRetirement,
  decideJournalReversal,
  decidePettyCashExpense,
  disposeFixedAsset,
  createFinanceBudgetLine,
  decideFinanceBudgetCommitment,
  decideFinanceBudgetRevision,
  fetchFixedAssetWorkspace,
  fetchFinanceBudgetWorkspace,
  fulfillFinanceBudgetCommitment,
  replenishPettyCash,
  requestImprest,
  requestJournalReversal,
  requestPettyCashExpense,
  setChartAccountCashFlowCategory,
  submitImprestRetirement,
  postFixedAssetDepreciation,
  listInvoices,
  listPayments,
  postJournalVoucher,
  recordVerifiedNonMpesaPayment,
  releaseFinanceBudgetCommitment,
  requestFinanceBudgetCommitment,
  requestFinanceBudgetRevision,
  placeStudentFinancialHold,
  releaseStudentFinancialHold,
  resolvePaymentException,
  submitCashUp,
  type JournalLineInput,
  type GeneralLedgerRow,
  type FinanceCashbookWorkspace,
  type FinanceDepartmentExpenditureRow,
  type StudentInvoiceRow,
  type StudentPaymentRow,
  type StudentArrearsRow,
  type TrialBalanceRow,
} from "../services/financeService";

const mpesaSchema = z.object({
  student_id: z.string().uuid(),
  phone_number: z.string().min(9),
  amount_kes: z.coerce.number().positive(),
  payment_method: z.enum(["paybill", "buygoods"]),
});

const manualSchema = z.object({
  student_id: z.string().uuid(),
  channel: z.enum(["bank_deposit", "helb", "bursary", "sponsor", "cash_office"]),
  external_receipt: z.string().min(3),
  amount_kes: z.coerce.number().positive(),
});

function isChartAccountType(value: string): value is "asset" | "liability" | "equity" | "income" | "expense" {
  return ["asset", "liability", "equity", "income", "expense"].includes(value);
}

export function FinancePage() {
  const { session, can } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const queryClient = useQueryClient();
  const [activeWorkspace, setActiveWorkspace] = useState<
    "overview" | "student-fees" | "accounting" | "banking" | "budgets" | "payables" | "petty-cash" | "controls"
  >("overview");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMessage, setErrMessage] = useState<string | null>(null);
  const [selectedPeriodId, setSelectedPeriodId] = useState("");
  const [selectedOperationsPeriodId, setSelectedOperationsPeriodId] = useState("");
  const [selectedCashbookAccountId, setSelectedCashbookAccountId] = useState("");
  const [selectedImprestDisbursementAccountId, setSelectedImprestDisbursementAccountId] = useState("");
  const [pettyCashReplenishmentKey, setPettyCashReplenishmentKey] = useState("");
  const [selectedBudgetYearId, setSelectedBudgetYearId] = useState("");
  const [selectedBudgetPeriodId, setSelectedBudgetPeriodId] = useState("");
  const [selectedDepreciationPeriodId, setSelectedDepreciationPeriodId] = useState("");
  const [selectedAssetSourceBillId, setSelectedAssetSourceBillId] = useState("");
  const [selectedDisposalAssetId, setSelectedDisposalAssetId] = useState("");
  const [imprestExpenseLines, setImprestExpenseLines] = useState<Array<{ accountId: string; amountKes: string; memo: string }>>([
    { accountId: "", amountKes: "", memo: "" },
  ]);
  const [selectedLedgerAccountId, setSelectedLedgerAccountId] = useState("");
  const [selectedBankAccountId, setSelectedBankAccountId] = useState("");
  const [selectedReconciliationId, setSelectedReconciliationId] = useState("");
  const [pendingStatementLines, setPendingStatementLines] = useState<BankStatementLineInput[]>([]);
  const [selectedMatchLineIds, setSelectedMatchLineIds] = useState<Record<string, string>>({});
  const [accountsPayablePaymentKeys, setAccountsPayablePaymentKeys] = useState<
    Record<string, { signature: string; key: string }>
  >({});
  const apSupplierFormRef = useRef<HTMLFormElement>(null);
  const apBillFormRef = useRef<HTMLFormElement>(null);
  const fixedAssetFormRef = useRef<HTMLFormElement>(null);
  const [voucherLines, setVoucherLines] = useState<JournalLineInput[]>([
    { accountId: "", debitKes: 0, creditKes: 0, memo: "" },
    { accountId: "", debitKes: 0, creditKes: 0, memo: "" },
  ]);

  const invoicesQuery = useQuery({ queryKey: ["invoices", tenantId], queryFn: () => listInvoices(tenantId), enabled: Boolean(tenantId) });
  const paymentsQuery = useQuery({ queryKey: ["payments", tenantId], queryFn: () => listPayments(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });
  const accountingWorkspaceQuery = useQuery({
    queryKey: ["accounting-workspace", tenantId],
    queryFn: () => fetchAccountingWorkspace(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const financeDepartmentsQuery = useQuery({
    queryKey: ["finance-departments", tenantId],
    queryFn: () => fetchFinanceDepartments(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const accountsPayableQuery = useQuery({
    queryKey: ["accounts-payable", tenantId],
    queryFn: () => fetchAccountsPayableWorkspace(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const fixedAssetQuery = useQuery({
    queryKey: ["fixed-assets", tenantId],
    queryFn: () => fetchFixedAssetWorkspace(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const pettyCashImprestQuery = useQuery({
    queryKey: ["petty-cash-imprest", tenantId],
    queryFn: () => fetchPettyCashImprestWorkspace(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const journalReversalQuery = useQuery({
    queryKey: ["journal-reversal-workspace", tenantId],
    queryFn: () => fetchJournalReversalWorkspace(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const cashbookQuery = useQuery({
    queryKey: ["finance-cashbook", tenantId, selectedCashbookAccountId, selectedPeriodId],
    queryFn: () => fetchFinanceCashbook({
      tenantId,
      accountId: selectedCashbookAccountId,
      periodId: selectedPeriodId || null,
    }),
    enabled: Boolean(tenantId && selectedCashbookAccountId && can("finance.read")),
  });
  const budgetWorkspaceQuery = useQuery({
    queryKey: ["finance-budget-workspace", tenantId],
    queryFn: () => fetchFinanceBudgetWorkspace(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const departmentReportYearId = selectedBudgetYearId
    || budgetWorkspaceQuery.data?.financial_years.find((year) => year.status === "open")?.id
    || budgetWorkspaceQuery.data?.financial_years[0]?.id
    || "";
  const departmentExpenditureQuery = useQuery({
    queryKey: ["finance-department-expenditure", tenantId, departmentReportYearId],
    queryFn: () => fetchFinanceDepartmentExpenditure(tenantId, departmentReportYearId),
    enabled: Boolean(tenantId && departmentReportYearId && can("finance.read")),
  });
  const bankReconciliationDetailsQuery = useQuery({
    queryKey: ["bank-reconciliation-details", tenantId, selectedReconciliationId],
    queryFn: () => fetchBankReconciliationDetails(tenantId, selectedReconciliationId),
    enabled: Boolean(tenantId && selectedReconciliationId && can("finance.read")),
  });
  const trialBalanceQuery = useQuery({
    queryKey: ["trial-balance", tenantId, selectedPeriodId],
    queryFn: () => fetchTrialBalance(tenantId, selectedPeriodId || null),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const generalLedgerQuery = useQuery({
    queryKey: ["general-ledger", tenantId, selectedPeriodId, selectedLedgerAccountId],
    queryFn: () => fetchGeneralLedger(
      tenantId,
      selectedPeriodId || null,
      selectedLedgerAccountId || null
    ),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const incomeAndExpenditureQuery = useQuery({
    queryKey: ["income-expenditure", tenantId, selectedPeriodId],
    queryFn: () => fetchIncomeAndExpenditure(tenantId, selectedPeriodId || null),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const balanceSheetQuery = useQuery({
    queryKey: ["balance-sheet", tenantId, selectedPeriodId],
    queryFn: () => fetchBalanceSheet(tenantId, selectedPeriodId || null),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const cashFlowQuery = useQuery({
    queryKey: ["cash-flow", tenantId, selectedPeriodId],
    queryFn: () => fetchCashFlowStatement(tenantId, selectedPeriodId || null),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const studentFinanceWorkspaceQuery = useQuery({
    queryKey: ["student-finance-workspace", tenantId],
    queryFn: () => fetchStudentFinanceWorkspace(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const arrearsQuery = useQuery({
    queryKey: ["student-arrears", tenantId],
    queryFn: () => fetchStudentArrearsReport(tenantId),
    enabled: Boolean(tenantId && can("finance.read")),
  });
  const cashierWorkspaceQuery = useQuery({
    queryKey: ["cashier-workspace", tenantId],
    queryFn: () => fetchCashierWorkspace(tenantId),
    enabled: Boolean(
      tenantId &&
      (can("finance.invoices.manage") || can("finance.mpesa.reconcile"))
    ),
  });
  const refreshFinancialReports = () => {
    void queryClient.invalidateQueries({ queryKey: ["trial-balance", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["general-ledger", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["income-expenditure", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["balance-sheet", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["cash-flow", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["finance-cashbook", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["finance-budget-workspace", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["finance-department-expenditure", tenantId] });
  };

  const mpesaForm = useForm<z.infer<typeof mpesaSchema>>({
    resolver: zodResolver(mpesaSchema),
    defaultValues: { payment_method: "paybill" },
  });
  const manualForm = useForm<z.infer<typeof manualSchema>>({
    resolver: zodResolver(manualSchema),
    defaultValues: { channel: "helb" },
  });

  const stkMutation = useMutation({
    mutationFn: (vals: z.infer<typeof mpesaSchema>) => {
      const student = studentsQuery.data?.find((s) => s.id === vals.student_id);
      return initiateMpesaStkPush({
        tenantId,
        studentId: vals.student_id,
        phoneNumber: vals.phone_number,
        amountKes: vals.amount_kes,
        accountReference: student?.admission_number ?? vals.student_id,
        paymentMethod: vals.payment_method,
      });
    },
    onSuccess: (res) => {
      setErrMessage(null);
      setFeedback(res.message);
      void queryClient.invalidateQueries({ queryKey: ["payments", tenantId] });
    },
    onError: (e) => setErrMessage(e instanceof Error ? e.message : "STK push failed"),
  });

  const manualMutation = useMutation({
    mutationFn: (vals: z.infer<typeof manualSchema>) =>
      recordVerifiedNonMpesaPayment({
        tenantId,
        studentId: vals.student_id,
        channel: vals.channel,
        externalReceipt: vals.external_receipt,
        amountKes: vals.amount_kes,
      }),
    onSuccess: (res) => {
      setErrMessage(null);
      setFeedback(`Payment allocated and GL posted. Receipt: ${res.receiptNumber}`);
      manualForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["invoices", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["payments", tenantId] });
    },
    onError: (e) => setErrMessage(e instanceof Error ? e.message : "Failed to record payment"),
  });

  const financialYearMutation = useMutation({
    mutationFn: (values: { name: string; startsOn: string; endsOn: string }) =>
      createFinancialYear({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Financial year and monthly accounting periods created.");
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not create financial year"),
  });

  const chartAccountMutation = useMutation({
    mutationFn: (values: { code: string; name: string; type: "asset" | "liability" | "equity" | "income" | "expense" }) =>
      createChartAccount({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Chart-of-accounts entry created.");
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not create account"),
  });

  const periodCloseMutation = useMutation({
    mutationFn: (periodId: string) => closeAccountingPeriod(tenantId, periodId),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Accounting period closed. New journals can no longer be posted to it.");
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not close accounting period"),
  });

  const bankAccountMutation = useMutation({
    mutationFn: (values: {
      glAccountId: string;
      bankName: string;
      branchName: string;
      accountNumber: string;
      accountName: string;
      openingBalanceKes: number;
    }) => createBankAccount({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Bank account added.");
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not add bank account"),
  });

  const bankReconciliationMutation = useMutation({
    mutationFn: (values: {
      statementDate: string;
      statementOpeningKes: number;
      statementClosingKes: number;
    }) => {
      if (!selectedBankAccountId) throw new Error("Select a bank account.");
      return createBankReconciliation({
        tenantId,
        bankAccountId: selectedBankAccountId,
        periodId: selectedPeriodId || null,
        ...values,
      });
    },
    onSuccess: (sessionId) => {
      setErrMessage(null);
      setFeedback("Bank reconciliation created.");
      setSelectedReconciliationId(sessionId);
      setPendingStatementLines([]);
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not create reconciliation"),
  });

  const bankStatementImportMutation = useMutation({
    mutationFn: (values: { sessionId: string; lines: BankStatementLineInput[] }) =>
      importBankStatementLines({ tenantId, ...values }),
    onSuccess: (result, values) => {
      setErrMessage(null);
      setFeedback(`${result.linesImported} statement lines imported; ${result.linesAutoMatched} matched automatically.`);
      setPendingStatementLines([]);
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["bank-reconciliation-details", tenantId, values.sessionId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not import statement lines"),
  });

  const bankStatementMatchMutation = useMutation({
    mutationFn: (values: { sessionId: string; itemId: string; journalLineId: string }) =>
      matchBankReconciliationItem(tenantId, values.itemId, values.journalLineId),
    onSuccess: (_result, values) => {
      setErrMessage(null);
      setFeedback("Statement line matched to a posted ledger entry.");
      setSelectedMatchLineIds((current) => ({ ...current, [values.itemId]: "" }));
      void queryClient.invalidateQueries({ queryKey: ["bank-reconciliation-details", tenantId, values.sessionId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not match statement line"),
  });

  const bankStatementUnmatchMutation = useMutation({
    mutationFn: (values: { sessionId: string; itemId: string; reason: string }) =>
      unmatchBankReconciliationItem(tenantId, values.itemId, values.reason),
    onSuccess: (_result, values) => {
      setErrMessage(null);
      setFeedback("Statement line match removed.");
      void queryClient.invalidateQueries({ queryKey: ["bank-reconciliation-details", tenantId, values.sessionId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not remove statement line match"),
  });

  const completeReconciliationMutation = useMutation({
    mutationFn: (sessionId: string) => completeBankReconciliation(tenantId, sessionId),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Bank reconciliation completed.");
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["bank-reconciliation-details", tenantId, selectedReconciliationId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not complete reconciliation"),
  });

  const studentCategoryMutation = useMutation({
    mutationFn: (values: { code: string; name: string; description: string }) =>
      createStudentFinanceCategory({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Student fee category created.");
      void queryClient.invalidateQueries({ queryKey: ["student-finance-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not create fee category"),
  });

  const financialHoldMutation = useMutation({
    mutationFn: (values: {
      studentId: string;
      holdType: "registration" | "exam" | "graduation" | "certificate" | "accommodation" | "general";
      reason: string;
    }) => placeStudentFinancialHold({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Student financial hold placed.");
      void queryClient.invalidateQueries({ queryKey: ["student-finance-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not place hold"),
  });

  const releaseHoldMutation = useMutation({
    mutationFn: (values: { holdId: string; reason: string }) =>
      releaseStudentFinancialHold(tenantId, values.holdId, values.reason),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Student financial hold released.");
      void queryClient.invalidateQueries({ queryKey: ["student-finance-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not release hold"),
  });

  const openCashSessionMutation = useMutation({
    mutationFn: (openingFloatKes: number) => openCashCollectionSession(tenantId, openingFloatKes),
    onSuccess: () => {
      setFeedback("Cash collection session opened.");
      void queryClient.invalidateQueries({ queryKey: ["cashier-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not open cash session"),
  });

  const issueCashReceiptMutation = useMutation({
    mutationFn: (values: { sessionId: string; studentId: string; amountKes: number }) =>
      issueCashReceipt({ tenantId, ...values }),
    onSuccess: (result) => {
      setFeedback(`Official receipt ${result.receiptNumber} issued for ${formatKes(result.amountKes)}.`);
      void queryClient.invalidateQueries({ queryKey: ["cashier-workspace", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["payments", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["invoices", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not issue cash receipt"),
  });

  const cashUpMutation = useMutation({
    mutationFn: (values: { sessionId: string; declaredCashKes: number; notes?: string }) =>
      submitCashUp({ tenantId, ...values }),
    onSuccess: (result) => {
      setFeedback(`Cash-up submitted. Variance: ${formatKes(result.varianceKes)}.`);
      void queryClient.invalidateQueries({ queryKey: ["cashier-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not submit cash-up"),
  });

  const bankCashMutation = useMutation({
    mutationFn: (values: { sessionId: string; bankReference: string }) =>
      approveCashSubmission(tenantId, values.sessionId, values.bankReference),
    onSuccess: () => {
      setFeedback("Collected cash submission approved and recorded for banking.");
      void queryClient.invalidateQueries({ queryKey: ["cashier-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not approve cash submission"),
  });

  const cancelReceiptMutation = useMutation({
    mutationFn: (values: { receiptId: string; reason: string }) =>
      cancelOfficialReceipt(tenantId, values.receiptId, values.reason),
    onSuccess: () => {
      setFeedback("Official receipt cancelled.");
      void queryClient.invalidateQueries({ queryKey: ["cashier-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not cancel receipt"),
  });

  const paymentExceptionMutation = useMutation({
    mutationFn: (values: { exceptionId: string; status: "resolved" | "ignored"; resolutionNotes: string }) =>
      resolvePaymentException({ tenantId, ...values }),
    onSuccess: () => {
      setFeedback("Payment exception resolved.");
      void queryClient.invalidateQueries({ queryKey: ["cashier-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not resolve payment exception"),
  });

  const refreshAccountsPayable = () => {
    void queryClient.invalidateQueries({ queryKey: ["accounts-payable", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
    refreshFinancialReports();
  };

  const apSupplierMutation = useMutation({
    mutationFn: (values: { name: string; kraPin: string; email: string; phone: string; category: string }) =>
      createAccountsPayableSupplier({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Supplier added.");
      apSupplierFormRef.current?.reset();
      refreshAccountsPayable();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not add supplier"),
  });

  const apSettingsMutation = useMutation({
    mutationFn: (payableAccountId: string) => configureAccountsPayable(tenantId, payableAccountId),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Accounts-payable liability account saved.");
      refreshAccountsPayable();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not configure accounts payable"),
  });

  const apBillMutation = useMutation({
    mutationFn: (values: {
      supplierId: string;
      billNumber: string;
      invoiceDate: string;
      dueDate: string;
      description: string;
      amountKes: number;
      expenseAccountId: string;
      departmentId: string | null;
    }) => createAccountsPayableBill({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Supplier bill recorded and awaiting approval.");
      apBillFormRef.current?.reset();
      refreshAccountsPayable();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not record supplier bill"),
  });

  const apApproveMutation = useMutation({
    mutationFn: (billId: string) => {
      const period = accountingWorkspaceQuery.data?.periods.find(
        (candidate) => candidate.id === selectedPeriodId && candidate.status === "open"
      );
      if (!period) throw new Error("Select an open accounting period that contains the supplier invoice date.");
      return approveAccountsPayableBill({ tenantId, billId, periodId: period.id });
    },
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Supplier bill approved and posted to the general ledger.");
      refreshAccountsPayable();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not approve supplier bill"),
  });

  const apPayMutation = useMutation({
    mutationFn: (values: {
      billId: string;
      bankAccountId: string;
      amountKes: number;
      paymentReference: string;
      idempotencyKey: string;
      paymentDate: string;
    }) => {
      const period = accountingWorkspaceQuery.data?.periods.find(
        (candidate) => candidate.id === selectedPeriodId && candidate.status === "open"
      );
      if (!period) throw new Error("Select an open accounting period that contains the payment date.");
      return payAccountsPayableBill({
        tenantId,
        ...values,
        periodId: period.id,
      });
    },
    onSuccess: (result, values) => {
      setErrMessage(null);
      setFeedback(
        `Supplier payment of ${formatKes(result.amountKes)} posted to the ledger${result.idempotentReplay ? " (already recorded)" : ""}.`
      );
      setAccountsPayablePaymentKeys((current) => {
        const next = { ...current };
        delete next[values.billId];
        return next;
      });
      refreshAccountsPayable();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not post supplier payment"),
  });

  const apCancelMutation = useMutation({
    mutationFn: (values: { billId: string; reason: string }) =>
      cancelAccountsPayableBill(tenantId, values.billId, values.reason),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Pending supplier bill cancelled.");
      refreshAccountsPayable();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not cancel supplier bill"),
  });

  const fixedAssetMutation = useMutation({
    mutationFn: (values: {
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
    }) => createFixedAssetFromApBill({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Fixed asset registered against the approved supplier bill.");
      fixedAssetFormRef.current?.reset();
      setSelectedAssetSourceBillId("");
      void queryClient.invalidateQueries({ queryKey: ["fixed-assets", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["accounts-payable", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not register fixed asset"),
  });

  const depreciationMutation = useMutation({
    mutationFn: (assetId: string) => {
      const period = accountingWorkspaceQuery.data?.periods.find(
        (candidate) => candidate.id === selectedDepreciationPeriodId && candidate.status === "open"
      );
      if (!period) throw new Error("Select an open period for depreciation.");
      return postFixedAssetDepreciation({ tenantId, assetId, periodId: period.id });
    },
    onSuccess: (result) => {
      setErrMessage(null);
      setFeedback(`Depreciation of ${formatKes(result.amountKes)} posted to journal ${result.journalEntryId.slice(0, 8)}.`);
      void queryClient.invalidateQueries({ queryKey: ["fixed-assets", tenantId] });
      refreshFinancialReports();
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not post depreciation"),
  });

  const refreshBudgetWorkspace = () => {
    refreshFinancialReports();
  };

  const budgetLineMutation = useMutation({
    mutationFn: (values: { financialYearId: string; accountId: string; allocatedAmountKes: number }) =>
      createFinanceBudgetLine({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Annual budget line created.");
      refreshBudgetWorkspace();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not create budget line"),
  });

  const budgetRevisionRequestMutation = useMutation({
    mutationFn: (values: { budgetLineId: string; proposedAmountKes: number; reason: string }) =>
      requestFinanceBudgetRevision({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Budget revision submitted for approval.");
      refreshBudgetWorkspace();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not request budget revision"),
  });

  const budgetRevisionDecisionMutation = useMutation({
    mutationFn: (values: { revisionId: string; approve: boolean; decisionNotes?: string }) =>
      decideFinanceBudgetRevision({ tenantId, ...values }),
    onSuccess: (_result, values) => {
      setErrMessage(null);
      setFeedback(values.approve ? "Budget revision approved." : "Budget revision rejected.");
      refreshBudgetWorkspace();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not decide budget revision"),
  });

  const budgetCommitmentRequestMutation = useMutation({
    mutationFn: (values: { budgetLineId: string; description: string; amountKes: number }) =>
      requestFinanceBudgetCommitment({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Budget commitment submitted for approval.");
      refreshBudgetWorkspace();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not request commitment"),
  });

  const budgetCommitmentDecisionMutation = useMutation({
    mutationFn: (values: { commitmentId: string; approve: boolean; decisionNotes?: string }) =>
      decideFinanceBudgetCommitment({ tenantId, ...values }),
    onSuccess: (_result, values) => {
      setErrMessage(null);
      setFeedback(values.approve ? "Budget commitment approved and reserved." : "Budget commitment rejected.");
      refreshBudgetWorkspace();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not decide budget commitment"),
  });

  const budgetCommitmentReleaseMutation = useMutation({
    mutationFn: (values: { commitmentId: string; reason: string }) =>
      releaseFinanceBudgetCommitment({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Budget commitment released.");
      refreshBudgetWorkspace();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not release commitment"),
  });

  const budgetCommitmentFulfillMutation = useMutation({
    mutationFn: (values: { commitmentId: string; periodId: string; entryDate: string; creditAccountId: string }) =>
      fulfillFinanceBudgetCommitment({ tenantId, ...values }),
    onSuccess: (result) => {
      setErrMessage(null);
      setFeedback(`Commitment fulfilled and journal ${result.journalEntryId.slice(0, 8)} posted for ${formatKes(result.amountKes)}.`);
      refreshBudgetWorkspace();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not fulfill commitment"),
  });

  const refreshPettyCashImprest = () => {
    void queryClient.invalidateQueries({ queryKey: ["petty-cash-imprest", tenantId] });
    refreshFinancialReports();
  };

  const refreshJournalReversals = () => {
    void queryClient.invalidateQueries({ queryKey: ["journal-reversal-workspace", tenantId] });
    refreshFinancialReports();
  };

  const closeFinancialYearMutation = useMutation({
    mutationFn: (yearId: string) => closeFinancialYear(tenantId, yearId),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Financial year closed after period and reconciliation checks.");
      void queryClient.invalidateQueries({ queryKey: ["finance-budget-workspace", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not close financial year"),
  });

  const cashFlowCategoryMutation = useMutation({
    mutationFn: (values: { accountId: string; category: "operating" | "investing" | "financing" }) =>
      setChartAccountCashFlowCategory({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Chart-of-accounts cash-flow category updated.");
      void queryClient.invalidateQueries({ queryKey: ["accounting-workspace", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["cash-flow", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not update cash-flow category"),
  });

  const pettyCashFundMutation = useMutation({
    mutationFn: (values: { name: string; cashAccountId: string; maximumFloatKes: number }) =>
      createPettyCashFund({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Petty-cash fund configured.");
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not configure petty-cash fund"),
  });

  const pettyCashExpenseMutation = useMutation({
    mutationFn: (values: { fundId: string; expenseAccountId: string; description: string; amountKes: number; receiptReference: string }) =>
      requestPettyCashExpense({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Petty-cash expense submitted for independent approval.");
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not submit petty-cash expense"),
  });

  const pettyCashDecisionMutation = useMutation({
    mutationFn: (values: { requestId: string; approve: boolean; periodId: string | null; entryDate: string | null; decisionNotes?: string }) =>
      decidePettyCashExpense({ tenantId, ...values }),
    onSuccess: (_result, values) => {
      setErrMessage(null);
      setFeedback(values.approve ? "Petty-cash expense approved and posted." : "Petty-cash expense rejected.");
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not decide petty-cash expense"),
  });

  const pettyCashReplenishmentMutation = useMutation({
    mutationFn: (values: { fundId: string; bankAccountId: string; replenishmentDate: string; amountKes: number; reference: string; idempotencyKey: string }) => {
      if (!selectedOperationsPeriodId) throw new Error("Select an open period for petty-cash replenishment.");
      return replenishPettyCash({
        tenantId,
        ...values,
        periodId: selectedOperationsPeriodId,
      });
    },
    onSuccess: (result) => {
      setErrMessage(null);
      setFeedback(`Petty cash replenished by ${formatKes(result.amountKes)}${result.idempotentReplay ? " (already recorded)" : ""}.`);
      setPettyCashReplenishmentKey(crypto.randomUUID());
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not replenish petty cash"),
  });

  const imprestAccountMutation = useMutation({
    mutationFn: (accountId: string) => configureImprestAccount(tenantId, accountId),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Imprest receivable account configured.");
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not configure imprest account"),
  });

  const imprestRequestMutation = useMutation({
    mutationFn: (values: { purpose: string; amountKes: number }) => requestImprest({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Imprest request submitted for approval.");
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not request imprest"),
  });

  const imprestDecisionMutation = useMutation({
    mutationFn: (values: { requestId: string; approve: boolean; periodId: string | null; entryDate: string | null; disbursementAccountId: string | null; decisionNotes?: string }) =>
      decideImprestRequest({ tenantId, ...values }),
    onSuccess: (_result, values) => {
      setErrMessage(null);
      setFeedback(values.approve ? "Imprest issued and posted to the ledger." : "Imprest request rejected.");
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not decide imprest request"),
  });

  const imprestRetirementMutation = useMutation({
    mutationFn: (values: { imprestRequestId: string; expenseBreakdown: Array<{ account_id: string; amount_kes: number; memo?: string }>; cashReturnedKes: number }) =>
      submitImprestRetirement({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Imprest retirement submitted for independent review.");
      setImprestExpenseLines([{ accountId: "", amountKes: "", memo: "" }]);
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not submit imprest retirement"),
  });

  const imprestRetirementDecisionMutation = useMutation({
    mutationFn: (values: { retirementId: string; approve: boolean; periodId: string | null; entryDate: string | null; decisionNotes?: string }) =>
      decideImprestRetirement({ tenantId, ...values }),
    onSuccess: (_result, values) => {
      setErrMessage(null);
      setFeedback(values.approve ? "Imprest retired and posted to the ledger." : "Imprest retirement rejected.");
      refreshPettyCashImprest();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not decide imprest retirement"),
  });

  const journalReversalRequestMutation = useMutation({
    mutationFn: (values: { journalEntryId: string; reason: string }) =>
      requestJournalReversal({ tenantId, ...values }),
    onSuccess: () => {
      setErrMessage(null);
      setFeedback("Journal reversal submitted for independent approval.");
      void queryClient.invalidateQueries({ queryKey: ["journal-reversal-workspace", tenantId] });
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not request journal reversal"),
  });

  const journalReversalDecisionMutation = useMutation({
    mutationFn: (values: { requestId: string; approve: boolean; periodId: string | null; entryDate: string | null; decisionNotes?: string }) =>
      decideJournalReversal({ tenantId, ...values }),
    onSuccess: (result) => {
      setErrMessage(null);
      setFeedback(result.status === "approved"
        ? `Journal reversal posted${result.reversalJournalEntryId ? ` as ${result.reversalJournalEntryId.slice(0, 8)}` : ""}.`
        : "Journal reversal rejected.");
      refreshJournalReversals();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not decide journal reversal"),
  });

  const assetDisposalMutation = useMutation({
    mutationFn: (values: {
      assetId: string;
      disposalDate: string;
      proceedsKes: number;
      proceedsAccountId: string | null;
      gainAccountId: string | null;
      lossAccountId: string | null;
      reason: string;
    }) => {
      if (!selectedOperationsPeriodId) throw new Error("Select an open period for asset disposal.");
      return disposeFixedAsset({
        tenantId,
        ...values,
        periodId: selectedOperationsPeriodId,
      });
    },
    onSuccess: (result) => {
      setErrMessage(null);
      setFeedback(`Asset disposal posted as journal ${result.journalEntryId.slice(0, 8)}; gain ${formatKes(result.gainKes)}, loss ${formatKes(result.lossKes)}.`);
      setSelectedDisposalAssetId("");
      void queryClient.invalidateQueries({ queryKey: ["fixed-assets", tenantId] });
      refreshFinancialReports();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not dispose fixed asset"),
  });

  const journalMutation = useMutation({
    mutationFn: (values: FormData) => {
      const currentPeriod = accountingWorkspaceQuery.data?.periods.find((period) => period.id === selectedPeriodId);
      if (!currentPeriod) throw new Error("Select an open accounting period.");
      const lines = voucherLines.map((line) => ({
        ...line,
        debitKes: Number(line.debitKes),
        creditKes: Number(line.creditKes),
      }));
      return postJournalVoucher({
        tenantId,
        periodId: currentPeriod.id,
        entryDate: String(values.get("entryDate") ?? ""),
        description: String(values.get("description") ?? ""),
        lines,
      });
    },
    onSuccess: (result) => {
      setErrMessage(null);
      setFeedback(`Journal ${result.entry_number} posted. Debits and credits balanced at ${formatKes(result.total_debits_kes)}.`);
      setVoucherLines([
        { accountId: "", debitKes: 0, creditKes: 0, memo: "" },
        { accountId: "", debitKes: 0, creditKes: 0, memo: "" },
      ]);
      refreshFinancialReports();
    },
    onError: (error) => setErrMessage(error instanceof Error ? error.message : "Could not post journal voucher"),
  });

  const invoices = invoicesQuery.data ?? [];
  const payments = paymentsQuery.data ?? [];
  const summary = calculateStudentBalanceSummary(invoices, payments);

  const handleDownloadReceipt = (p: StudentPaymentRow) => {
    if (!membership) return;
    const student = studentsQuery.data?.find((s) => s.id === p.student_id);
    setErrMessage(null);
    openPdfDocumentInNewTab(() => generateFeeReceiptPdf({
      institution: membership.institution,
      studentName: student ? `${student.first_name} ${student.last_name}` : p.student_id,
      admissionNumber: student?.admission_number ?? p.student_id,
      receiptNumber: p.receipt_number,
      amountKes: Number(p.amount_kes),
      channel: p.funding_source,
      externalRef: p.receipt_number,
      balanceKes: 0,
    }), setErrMessage);
  };

  const invoiceCols: ColumnDef<StudentInvoiceRow>[] = [
    { key: "no", header: "Invoice No.", render: (i) => <span className="font-mono text-xs font-semibold">{i.invoice_number}</span> },
    { key: "student", header: "Student", render: (i) => studentsQuery.data?.find((s) => s.id === i.student_id)?.admission_number ?? i.student_id },
    { key: "total", header: "Billed", render: (i) => formatKes(Number(i.total_amount_kes)) },
    { key: "paid", header: "Paid", render: (i) => formatKes(Number(i.paid_amount_kes)) },
    { key: "bal", header: "Balance", render: (i) => <span className="font-semibold">{formatKes(Number(i.balance_kes))}</span> },
    { key: "status", header: "Status", render: (i) => <Badge tone={i.status === "paid" ? "success" : "warning"}>{i.status}</Badge> },
  ];

  const paymentCols: ColumnDef<StudentPaymentRow>[] = [
    { key: "rct", header: "Receipt", render: (p) => <span className="font-mono text-xs font-semibold">{p.receipt_number}</span> },
    { key: "student", header: "Student", render: (p) => studentsQuery.data?.find((s) => s.id === p.student_id)?.admission_number ?? p.student_id },
    { key: "src", header: "Channel", render: (p) => <Badge tone="info">{p.funding_source.toUpperCase()}</Badge> },
    { key: "amt", header: "Amount", render: (p) => formatKes(Number(p.amount_kes)) },
    { key: "date", header: "Paid At", render: (p) => formatDateKe(p.paid_at) },
    {
      key: "pdf",
      header: "Receipt PDF",
      render: (p) => (
        <Button size="sm" variant="outline" onClick={() => handleDownloadReceipt(p)}>
          <FileDown className="h-3.5 w-3.5" /> PDF
        </Button>
      ),
    },
  ];

  const trialBalanceRows = trialBalanceQuery.data ?? [];
  const trialBalanceColumns: ColumnDef<TrialBalanceRow>[] = [
    { key: "code", header: "Account", render: (row) => <span className="font-mono">{row.account_code}</span>, exportValue: (row) => row.account_code },
    { key: "name", header: "Name", render: (row) => row.account_name, exportValue: (row) => row.account_name },
    { key: "type", header: "Type", render: (row) => row.account_type, exportValue: (row) => row.account_type },
    { key: "debit", header: "Debit", render: (row) => formatKes(Number(row.debit_kes)), exportValue: (row) => Number(row.debit_kes) },
    { key: "credit", header: "Credit", render: (row) => formatKes(Number(row.credit_kes)), exportValue: (row) => Number(row.credit_kes) },
  ];

  const generalLedgerRows = generalLedgerQuery.data ?? [];
  const generalLedgerColumns: ColumnDef<GeneralLedgerRow>[] = [
    { key: "date", header: "Date", render: (row) => formatDateKe(row.entry_date), exportValue: (row) => row.entry_date },
    { key: "entry", header: "Journal", render: (row) => <span className="font-mono text-xs">{row.entry_number}</span>, exportValue: (row) => row.entry_number },
    { key: "account", header: "Account", render: (row) => `${row.account_code} · ${row.account_name}`, exportValue: (row) => `${row.account_code} · ${row.account_name}` },
    { key: "description", header: "Description", render: (row) => row.description, exportValue: (row) => row.description },
    { key: "debit", header: "Debit", render: (row) => formatKes(Number(row.debit_kes)), exportValue: (row) => Number(row.debit_kes) },
    { key: "credit", header: "Credit", render: (row) => formatKes(Number(row.credit_kes)), exportValue: (row) => Number(row.credit_kes) },
  ];

  const arrearsRows = arrearsQuery.data ?? [];
  const arrearsColumns: ColumnDef<StudentArrearsRow>[] = [
    { key: "number", header: "Admission No.", render: (row) => <span className="font-mono">{row.admission_number}</span>, exportValue: (row) => row.admission_number },
    { key: "name", header: "Student", render: (row) => row.student_name, exportValue: (row) => row.student_name },
    { key: "outstanding", header: "Outstanding", render: (row) => formatKes(Number(row.outstanding_kes)), exportValue: (row) => Number(row.outstanding_kes) },
    { key: "overdue", header: "Overdue", render: (row) => formatKes(Number(row.overdue_kes)), exportValue: (row) => Number(row.overdue_kes) },
    { key: "days", header: "Days overdue", render: (row) => row.overdue_days, exportValue: (row) => row.overdue_days },
    { key: "holds", header: "Financial holds", render: (row) => row.active_hold_count, exportValue: (row) => row.active_hold_count },
  ];

  const assetSourceBills = (accountsPayableQuery.data?.bills ?? []).filter((bill) =>
    ["approved", "partial", "paid"].includes(bill.status) &&
    Boolean(bill.approval_journal_entry_id) &&
    accountingWorkspaceQuery.data?.accounts.some(
      (account) => account.id === bill.expense_account_id && account.type === "asset"
    )
  );
  const selectedAssetSourceBill = assetSourceBills.find((bill) => bill.id === selectedAssetSourceBillId);
  const budgetWorkspace = budgetWorkspaceQuery.data;
  const budgetYears = budgetWorkspace?.financial_years ?? [];
  const selectedBudgetYear =
    budgetYears.find((year) => year.id === selectedBudgetYearId) ??
    budgetYears.find((year) => year.status === "open") ??
    budgetYears[0];
  const selectedBudgetLines = (budgetWorkspace?.budget_lines ?? []).filter(
    (line) => line.financial_year_id === selectedBudgetYear?.id
  );
  const selectedBudgetRevisions = (budgetWorkspace?.revisions ?? []).filter(
    (revision) => revision.financial_year_id === selectedBudgetYear?.id
  );
  const selectedBudgetCommitments = (budgetWorkspace?.commitments ?? []).filter(
    (commitment) => commitment.financial_year_id === selectedBudgetYear?.id
  );
  const selectedBudgetPeriods = (accountingWorkspaceQuery.data?.periods ?? []).filter(
    (period) => period.year_name === selectedBudgetYear?.name && period.status === "open"
  );
  const selectedOperationsPeriod = (accountingWorkspaceQuery.data?.periods ?? []).find(
    (period) => period.id === selectedOperationsPeriodId && period.status === "open"
  );
  const todayDate = new Date().toISOString().slice(0, 10);
  const operationsEntryDate = selectedOperationsPeriod
    ? todayDate >= selectedOperationsPeriod.starts_on
      && todayDate <= selectedOperationsPeriod.ends_on
      ? todayDate
      : selectedOperationsPeriod.starts_on
    : null;
  const cashbookRows = cashbookQuery.data?.rows ?? [];
  const cashbookColumns: ColumnDef<FinanceCashbookWorkspace["rows"][number]>[] = [
    { key: "date", header: "Date", render: (row) => formatDateKe(row.entry_date), exportValue: (row) => row.entry_date },
    { key: "entry", header: "Journal", render: (row) => <span className="font-mono">{row.entry_number}</span>, exportValue: (row) => row.entry_number },
    { key: "counter", header: "Account", render: (row) => row.counter_accounts ?? "-", exportValue: (row) => row.counter_accounts ?? "" },
    { key: "description", header: "Description", render: (row) => row.description, exportValue: (row) => row.description },
    { key: "debit", header: "Receipts", render: (row) => formatKes(Number(row.debit_kes)), exportValue: (row) => Number(row.debit_kes) },
    { key: "credit", header: "Payments", render: (row) => formatKes(Number(row.credit_kes)), exportValue: (row) => Number(row.credit_kes) },
    { key: "balance", header: "Balance", render: (row) => formatKes(Number(row.running_balance_kes)), exportValue: (row) => Number(row.running_balance_kes) },
  ];
  const departmentExpenditureRows = departmentExpenditureQuery.data?.rows ?? [];
  const departmentExpenditureColumns: ColumnDef<FinanceDepartmentExpenditureRow>[] = [
    { key: "department", header: "Department", render: (row) => row.department_name, exportValue: (row) => row.department_name },
    { key: "account", header: "Account", render: (row) => `${row.account_code} · ${row.account_name}`, exportValue: (row) => `${row.account_code} · ${row.account_name}` },
    { key: "actual", header: "Expenditure", render: (row) => formatKes(Number(row.actual_kes)), exportValue: (row) => Number(row.actual_kes) },
  ];
  const pettyCashWorkspace = pettyCashImprestQuery.data;
  const cashbookAccounts = [
    ...(accountingWorkspaceQuery.data?.bank_accounts ?? []).map((bank) => ({
      id: bank.gl_account_id,
      label: `${bank.bank_name} · ${bank.account_name}`,
    })),
    ...(pettyCashWorkspace?.funds ?? []).map((fund) => ({
      id: fund.cash_account_id,
      label: `Petty cash · ${fund.fund_name}`,
    })),
  ].filter((option, index, options) => options.findIndex((other) => other.id === option.id) === index);
  const reversalRequests = journalReversalQuery.data?.requests ?? [];
  const excludedReversalJournalIds = new Set(
    reversalRequests.flatMap((request) => [
      ...(request.status !== "rejected" ? [request.original_journal_entry_id] : []),
      ...(request.reversal_journal_entry_id ? [request.reversal_journal_entry_id] : []),
    ])
  );
  const reversalCandidates = Array.from(
    new Map(
      generalLedgerRows
        .filter((row) => !excludedReversalJournalIds.has(row.journal_id))
        .map((row) => [row.journal_id, row])
    ).values()
  );
  const disposalAssets = (fixedAssetQuery.data?.assets ?? []).filter(
    (asset) => asset.status === "active" || asset.status === "fully_depreciated"
  );
  const promptDecisionReason = (action: string) => {
    const reason = window.prompt(`Enter a reason to ${action}:`);
    const trimmed = reason?.trim() ?? "";
    if (trimmed.length < 3) {
      if (reason !== null) setErrMessage("Enter a decision reason with at least 3 characters.");
      return null;
    }
    return trimmed;
  };

  return (
    <ModuleGate moduleCode="finance" requiredPermission="finance.read" moduleTitle="Finance, M-Pesa & Accounting">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Finance, M-Pesa Daraja & General Ledger</h1>
          <p className="text-xs text-slate-500">
            Fee billing, server-verified M-Pesa STK/C2B settlement, HELB/CDF bursaries, FIFO invoice allocation & double-entry GL.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {errMessage && <ErrorState error={errMessage} />}

        <div className="max-w-sm">
          <Label>Open period for finance operations</Label>
          <Select value={selectedOperationsPeriodId} onChange={(event) => setSelectedOperationsPeriodId(event.target.value)}>
            <option value="">Select open period...</option>
            {(accountingWorkspaceQuery.data?.periods ?? []).filter((period) => period.status === "open").map((period) => <option key={period.id} value={period.id}>{period.year_name} · {period.name}</option>)}
          </Select>
        </div>

        <div className="sticky top-14 z-10 overflow-x-auto rounded-xl border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <div className="flex min-w-max gap-2" role="group" aria-label="Finance workspaces">
            {([
              ["overview", "Overview"],
              ["student-fees", "Student fees"],
              ["accounting", "Accounting"],
              ["banking", "Banking & cash"],
              ["budgets", "Budgets"],
              ["payables", "Payables & assets"],
              ["petty-cash", "Petty cash & imprest"],
              ["controls", "Controls"],
            ] as const).map(([workspace, label]) => (
              <Button
                key={workspace}
                type="button"
                size="sm"
                variant={activeWorkspace === workspace ? "default" : "outline"}
                aria-pressed={activeWorkspace === workspace}
                onClick={() => setActiveWorkspace(workspace)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>

        <section hidden={activeWorkspace !== "budgets"} className="space-y-6">
        <DepartmentBudgetApprovalCard />
        </section>

        <section hidden={activeWorkspace !== "accounting"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><BookOpen className="h-4 w-4" /> Accounting periods & general ledger</CardTitle>
            <CardDescription>Create a financial year with monthly periods, post balanced journal vouchers, and inspect the trial balance.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {accountingWorkspaceQuery.error instanceof Error && <ErrorState error={accountingWorkspaceQuery.error.message} />}
            {financeDepartmentsQuery.error instanceof Error && <ErrorState error={financeDepartmentsQuery.error.message} />}
            {trialBalanceQuery.error instanceof Error && <ErrorState error={trialBalanceQuery.error.message} />}
            {can("finance.accounting.manage") && (
              <>
                <form
                  className="grid gap-3 rounded-md border p-4 sm:grid-cols-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const formData = new FormData(event.currentTarget);
                    financialYearMutation.mutate({
                      name: String(formData.get("financialYearName") ?? ""),
                      startsOn: String(formData.get("financialYearStart") ?? ""),
                      endsOn: String(formData.get("financialYearEnd") ?? ""),
                    });
                    event.currentTarget.reset();
                  }}
                >
                  <div><Label>Financial year name</Label><Input name="financialYearName" required minLength={2} maxLength={80} placeholder="FY 2026/27" /></div>
                  <div><Label>Starts on</Label><Input name="financialYearStart" type="date" required /></div>
                  <div><Label>Ends on</Label><Input name="financialYearEnd" type="date" required /></div>
                  <div className="flex items-end"><Button type="submit" disabled={financialYearMutation.isPending}>Create year and periods</Button></div>
                </form>

                <form
                  className="grid gap-3 rounded-md border p-4 sm:grid-cols-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const formData = new FormData(event.currentTarget);
                    const accountType = String(formData.get("accountType") ?? "");
                    if (!isChartAccountType(accountType)) {
                      setErrMessage("Choose a valid chart-of-accounts type.");
                      return;
                    }
                    chartAccountMutation.mutate({
                      code: String(formData.get("accountCode") ?? ""),
                      name: String(formData.get("accountName") ?? ""),
                      type: accountType,
                    });
                    event.currentTarget.reset();
                  }}
                >
                  <div><Label>Account code</Label><Input name="accountCode" required maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,23}" /></div>
                  <div><Label>Account name</Label><Input name="accountName" required minLength={2} maxLength={150} /></div>
                  <div>
                    <Label>Account type</Label>
                    <Select name="accountType" defaultValue="expense">
                      <option value="asset">Asset</option>
                      <option value="liability">Liability</option>
                      <option value="equity">Equity</option>
                      <option value="income">Income</option>
                      <option value="expense">Expense</option>
                    </Select>
                  </div>
                  <div className="flex items-end"><Button type="submit" disabled={chartAccountMutation.isPending}>Add account</Button></div>
                </form>

                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {(accountingWorkspaceQuery.data?.periods ?? []).filter((period) => period.status === "open").map((period) => (
                    <div key={period.id} className="flex items-center justify-between gap-2 rounded-md border p-3 text-xs">
                      <span>{period.year_name} · {period.name}</span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={periodCloseMutation.isPending}
                        onClick={() => {
                          if (window.confirm(`Close ${period.year_name} ${period.name}? This prevents further journal posting to the period.`)) {
                            periodCloseMutation.mutate(period.id);
                          }
                        }}
                      >
                        Close period
                      </Button>
                    </div>
                  ))}
                </div>

                <form
                  className="space-y-3 rounded-md border p-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    journalMutation.mutate(new FormData(event.currentTarget));
                  }}
                >
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <Label>Open accounting period</Label>
                      <Select value={selectedPeriodId} onChange={(event) => setSelectedPeriodId(event.target.value)} required>
                        <option value="">Select period...</option>
                        {(accountingWorkspaceQuery.data?.periods ?? []).filter((period) => period.status === "open").map((period) => (
                          <option key={period.id} value={period.id}>{period.year_name} · {period.name} ({period.starts_on} to {period.ends_on})</option>
                        ))}
                      </Select>
                    </div>
                    <div><Label>Entry date</Label><Input type="date" name="entryDate" required /></div>
                    <div className="sm:col-span-3"><Label>Description</Label><Input name="description" minLength={3} maxLength={500} required /></div>
                  </div>
                  {voucherLines.map((line, index) => (
                    <div key={index} className="grid items-end gap-2 sm:grid-cols-6">
                      <div className="sm:col-span-2">
                        <Label>Account</Label>
                        <Select
                          value={line.accountId}
                          onChange={(event) => setVoucherLines((current) => current.map((item, lineIndex) =>
                            lineIndex === index ? { ...item, accountId: event.target.value } : item
                          ))}
                          required
                        >
                          <option value="">Select account...</option>
                          {(accountingWorkspaceQuery.data?.accounts ?? []).map((account) => (
                            <option key={account.id} value={account.id}>{account.code} · {account.name}</option>
                          ))}
                        </Select>
                      </div>
                      <div>
                        <Label>Department</Label>
                        <Select
                          value={line.departmentId ?? ""}
                          onChange={(event) => setVoucherLines((current) => current.map((item, lineIndex) =>
                            lineIndex === index ? { ...item, departmentId: event.target.value || null } : item
                          ))}
                        >
                          <option value="">Unassigned</option>
                          {(financeDepartmentsQuery.data ?? []).map((department) => <option key={department.id} value={department.id}>{department.code} · {department.name}</option>)}
                        </Select>
                      </div>
                      <div><Label>Debit KES</Label><Input type="number" min="0" step="0.01" value={line.debitKes || ""} onChange={(event) => setVoucherLines((current) => current.map((item, lineIndex) => lineIndex === index ? { ...item, debitKes: Number(event.target.value), creditKes: 0 } : item))} /></div>
                      <div><Label>Credit KES</Label><Input type="number" min="0" step="0.01" value={line.creditKes || ""} onChange={(event) => setVoucherLines((current) => current.map((item, lineIndex) => lineIndex === index ? { ...item, creditKes: Number(event.target.value), debitKes: 0 } : item))} /></div>
                      <Button type="button" variant="outline" aria-label="Remove journal line" disabled={voucherLines.length <= 2} onClick={() => setVoucherLines((current) => current.filter((_, lineIndex) => lineIndex !== index))}><Trash2 className="h-4 w-4" /></Button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="outline" onClick={() => setVoucherLines((current) => [...current, { accountId: "", departmentId: null, debitKes: 0, creditKes: 0, memo: "" }])}><Plus className="h-4 w-4" /> Add line</Button>
                    <Button type="submit" disabled={journalMutation.isPending || !selectedPeriodId || accountingWorkspaceQuery.isLoading}>Post journal voucher</Button>
                  </div>
                </form>
              </>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <Label>Trial balance period</Label>
                  <Select value={selectedPeriodId} onChange={(event) => setSelectedPeriodId(event.target.value)}>
                    <option value="">All posted entries</option>
                    {(accountingWorkspaceQuery.data?.periods ?? []).map((period) => (
                      <option key={period.id} value={period.id}>{period.year_name} · {period.name}</option>
                    ))}
                  </Select>
                </div>
                <div className="text-sm font-semibold">
                  Debits {formatKes(trialBalanceRows.reduce((sum, row) => sum + Number(row.debit_kes), 0))}
                  {" · "}
                  Credits {formatKes(trialBalanceRows.reduce((sum, row) => sum + Number(row.credit_kes), 0))}
                </div>
              </div>
              {trialBalanceQuery.isLoading ? <LoadingState /> : (
                <DataTable data={trialBalanceRows} columns={trialBalanceColumns} exportFilename="trial-balance.csv" pageSize={8} />
              )}
            </div>
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "banking"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Bank accounts & reconciliation</CardTitle>
            <CardDescription>Register institution bank accounts and reconcile statement balances against posted ledger entries.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {can("finance.accounting.manage") && (
              <form
                className="grid gap-3 rounded-md border p-4 sm:grid-cols-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const formData = new FormData(event.currentTarget);
                  const glAccountId = String(formData.get("glAccountId") ?? "");
                  if (!glAccountId) {
                    setErrMessage("Select an active asset account for the bank.");
                    return;
                  }
                  bankAccountMutation.mutate({
                    glAccountId,
                    bankName: String(formData.get("bankName") ?? ""),
                    branchName: String(formData.get("branchName") ?? ""),
                    accountNumber: String(formData.get("accountNumber") ?? ""),
                    accountName: String(formData.get("accountName") ?? ""),
                    openingBalanceKes: Number(formData.get("openingBalanceKes") ?? 0),
                  });
                  event.currentTarget.reset();
                }}
              >
                <div><Label>Asset ledger account</Label><Select name="glAccountId" required><option value="">Select asset account...</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.type === "asset").map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select></div>
                <div><Label>Bank name</Label><Input name="bankName" required minLength={2} maxLength={120} /></div>
                <div><Label>Branch</Label><Input name="branchName" maxLength={120} /></div>
                <div><Label>Account number</Label><Input name="accountNumber" required minLength={3} maxLength={64} /></div>
                <div><Label>Account name</Label><Input name="accountName" required minLength={2} maxLength={150} /></div>
                <div><Label>Opening balance KES</Label><Input name="openingBalanceKes" type="number" min="0" step="0.01" defaultValue="0" required /></div>
                <div className="sm:col-span-3"><Button type="submit" disabled={bankAccountMutation.isPending}>Add bank account</Button></div>
              </form>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              {(accountingWorkspaceQuery.data?.bank_accounts ?? []).map((bank) => (
                <div key={bank.id} className="rounded-md border p-3 text-xs">
                  <p className="font-semibold">{bank.bank_name}</p>
                  <p className="font-mono">{bank.account_number} · {bank.account_name}</p>
                  <p className="mt-1">Ledger balance: {formatKes(Number(bank.current_balance_kes))}</p>
                </div>
              ))}
            </div>

            {can("finance.accounting.manage") && (
              <form
                className="grid gap-3 rounded-md border p-4 sm:grid-cols-5"
                onSubmit={(event) => {
                  event.preventDefault();
                  const formData = new FormData(event.currentTarget);
                  bankReconciliationMutation.mutate({
                    statementDate: String(formData.get("statementDate") ?? ""),
                    statementOpeningKes: Number(formData.get("statementOpeningKes") ?? 0),
                    statementClosingKes: Number(formData.get("statementClosingKes") ?? 0),
                  });
                }}
              >
                <div><Label>Bank account</Label><Select value={selectedBankAccountId} onChange={(event) => setSelectedBankAccountId(event.target.value)} required><option value="">Select bank...</option>{(accountingWorkspaceQuery.data?.bank_accounts ?? []).filter((bank) => bank.is_active).map((bank) => <option key={bank.id} value={bank.id}>{bank.bank_name} · {bank.account_number}</option>)}</Select></div>
                <div><Label>Statement date</Label><Input name="statementDate" type="date" required /></div>
                <div><Label>Opening balance</Label><Input name="statementOpeningKes" type="number" min="0" step="0.01" required /></div>
                <div><Label>Closing balance</Label><Input name="statementClosingKes" type="number" min="0" step="0.01" required /></div>
                <div className="flex items-end"><Button type="submit" disabled={bankReconciliationMutation.isPending}>Create reconciliation</Button></div>
              </form>
            )}

            {(accountingWorkspaceQuery.data?.reconciliations ?? []).map((session) => (
              <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                <div>
                  <p>Statement date: {formatDateKe(session.statement_date)}</p>
                  <p>Statement: {formatKes(Number(session.statement_closing_kes))} · GL: {formatKes(Number(session.gl_closing_kes))}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={session.status === "completed" ? "success" : Number(session.difference_kes) === 0 ? "info" : "warning"}>
                    {session.status} · Difference {formatKes(Number(session.difference_kes))}
                  </Badge>
                  {session.status === "draft" && (
                    <Button type="button" size="sm" variant="outline" onClick={() => {
                      setSelectedReconciliationId(session.id);
                      setPendingStatementLines([]);
                      setSelectedMatchLineIds({});
                    }}>
                      Manage statement lines
                    </Button>
                  )}
                  {can("finance.accounting.manage") && session.status !== "completed" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        completeReconciliationMutation.isPending ||
                        session.id !== selectedReconciliationId ||
                        !bankReconciliationDetailsQuery.data ||
                        bankReconciliationDetailsQuery.data.items.some((item) => !item.matched_journal_line_id)
                      }
                      onClick={() => completeReconciliationMutation.mutate(session.id)}
                    >
                      Complete
                    </Button>
                  )}
                </div>
              </div>
            ))}

            {selectedReconciliationId && (
              <div className="space-y-4 rounded-md border p-4">
                <div>
                  <h3 className="text-sm font-semibold">Statement line matching</h3>
                  <p className="text-xs text-slate-500">
                    Upload CSV columns: transaction_date (YYYY-MM-DD), description, reference (optional), amount_kes, item_type (deposit or withdrawal). Amounts must reconcile to the statement opening and closing balances.
                  </p>
                  {bankReconciliationDetailsQuery.data && (
                    <p className="text-xs text-slate-500">
                      Current ledger closing {formatKes(Number(bankReconciliationDetailsQuery.data.gl_closing_kes))} · Difference {formatKes(Number(bankReconciliationDetailsQuery.data.difference_kes))}
                    </p>
                  )}
                </div>
                {bankReconciliationDetailsQuery.error instanceof Error && (
                  <ErrorState error={bankReconciliationDetailsQuery.error.message} />
                )}
                {can("finance.accounting.manage") && bankReconciliationDetailsQuery.data?.status === "draft" && (
                  <>
                    <div className="flex flex-wrap items-end gap-3">
                      <div>
                        <Label>Bank statement CSV</Label>
                        <Input
                          type="file"
                          accept=".csv,text/csv"
                          onChange={(event) => {
                            const input = event.currentTarget;
                            const file = input.files?.[0];
                            if (!file) return;
                            void file.text()
                              .then((text) => {
                                const lines = parseBankStatementCsv(text);
                                setPendingStatementLines(lines);
                                setErrMessage(null);
                                setFeedback(`${lines.length} statement lines ready to import.`);
                              })
                              .catch((error: unknown) => {
                                setPendingStatementLines([]);
                                setErrMessage(error instanceof Error ? error.message : "Could not read bank statement CSV");
                              })
                              .finally(() => {
                                input.value = "";
                              });
                          }}
                        />
                      </div>
                      <Button
                        type="button"
                        disabled={!pendingStatementLines.length || bankStatementImportMutation.isPending}
                        onClick={() => bankStatementImportMutation.mutate({
                          sessionId: selectedReconciliationId,
                          lines: pendingStatementLines,
                        })}
                      >
                        Import {pendingStatementLines.length || ""} lines
                      </Button>
                    </div>
                    {pendingStatementLines.length > 0 && (
                      <p className="text-xs text-slate-500">
                        Net statement activity: {formatKes(pendingStatementLines.reduce(
                          (total, line) => total + (line.item_type === "deposit" ? line.amount_kes : -line.amount_kes),
                          0
                        ))}
                      </p>
                    )}
                  </>
                )}

                {bankReconciliationDetailsQuery.isLoading ? <LoadingState /> : (
                  <div className="space-y-3">
                    {(bankReconciliationDetailsQuery.data?.items ?? []).map((item) => (
                      <div key={item.id} className="space-y-2 rounded-md border p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-semibold">{item.description} · {formatKes(Number(item.amount_kes))} · {item.item_type}</p>
                            <p className="text-slate-500">{formatDateKe(item.transaction_date)} · {item.reference ?? "No reference"}</p>
                          </div>
                          <Badge tone={item.matched_journal_line_id ? "success" : "warning"}>
                            {item.matched_journal_line_id ? `Matched · ${item.candidates.find((candidate) => candidate.line_id === item.matched_journal_line_id)?.entry_number ?? item.matched_journal_id}` : "Unmatched"}
                          </Badge>
                        </div>
                        {!item.matched_journal_line_id && can("finance.accounting.manage") && bankReconciliationDetailsQuery.data?.status === "draft" && (
                          <div className="flex flex-wrap items-end gap-2">
                            <div className="min-w-[16rem] flex-1">
                              <Label>Matching posted ledger entry</Label>
                              <Select
                                value={selectedMatchLineIds[item.id] ?? ""}
                                onChange={(event) => setSelectedMatchLineIds((current) => ({ ...current, [item.id]: event.target.value }))}
                              >
                                <option value="">Select candidate...</option>
                                {item.candidates.map((candidate) => (
                                  <option key={candidate.line_id} value={candidate.line_id}>
                                    {candidate.entry_number} · {candidate.entry_date} · {candidate.description} · {candidate.memo ?? ""}
                                  </option>
                                ))}
                              </Select>
                              {item.candidates.length === 0 && (
                                <p className="mt-1 text-xs text-slate-500">No exact posted ledger match. Post the missing bank transaction before matching.</p>
                              )}
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              disabled={!selectedMatchLineIds[item.id] || bankStatementMatchMutation.isPending}
                              onClick={() => bankStatementMatchMutation.mutate({
                                sessionId: selectedReconciliationId,
                                itemId: item.id,
                                journalLineId: selectedMatchLineIds[item.id],
                              })}
                            >
                              Match
                            </Button>
                          </div>
                        )}
                        {item.matched_journal_line_id && can("finance.accounting.manage") && bankReconciliationDetailsQuery.data?.status === "draft" && (
                          <Button type="button" size="sm" variant="outline" disabled={bankStatementUnmatchMutation.isPending} onClick={() => {
                            const reason = window.prompt("Enter the reason for removing this match:");
                            if (reason) bankStatementUnmatchMutation.mutate({
                              sessionId: selectedReconciliationId,
                              itemId: item.id,
                              reason,
                            });
                          }}>Unmatch</Button>
                        )}
                      </div>
                    ))}
                    {!bankReconciliationDetailsQuery.isLoading && !(bankReconciliationDetailsQuery.data?.items.length) && (
                      <p className="text-sm text-slate-500">No statement lines imported for this reconciliation yet.</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Cashier workspace</CardTitle>
            <CardDescription>Open a controlled cash session, issue official receipts, submit cash-up, and reconcile payment exceptions.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {cashierWorkspaceQuery.error instanceof Error && <ErrorState error={cashierWorkspaceQuery.error.message} />}
            {can("finance.invoices.manage") && (
              <div className="grid gap-3 rounded-md border p-4 sm:grid-cols-3">
                <div><Label>Opening float KES</Label><Input id="cash-opening-float" type="number" min="0" step="0.01" defaultValue="0" /></div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    disabled={openCashSessionMutation.isPending}
                    onClick={() => {
                      const input = document.getElementById("cash-opening-float") as HTMLInputElement | null;
                      openCashSessionMutation.mutate(Number(input?.value ?? 0));
                    }}
                  >
                    Open cash session
                  </Button>
                </div>
              </div>
            )}

            {(cashierWorkspaceQuery.data?.sessions ?? []).filter((session) => session.status === "open").map((session) => (
              <div key={session.id} className="grid gap-3 rounded-md border p-4 sm:grid-cols-4">
                <div><Label>Student</Label><Select id={`cash-student-${session.id}`}><option value="">Select student...</option>{(studentsQuery.data ?? []).map((student) => <option key={student.id} value={student.id}>{student.admission_number} · {student.first_name} {student.last_name}</option>)}</Select></div>
                <div><Label>Cash amount KES</Label><Input id={`cash-amount-${session.id}`} type="number" min="0.01" step="0.01" /></div>
                <div className="flex items-end"><Button type="button" disabled={issueCashReceiptMutation.isPending} onClick={() => {
                  const studentId = (document.getElementById(`cash-student-${session.id}`) as HTMLSelectElement | null)?.value;
                  const amountKes = Number((document.getElementById(`cash-amount-${session.id}`) as HTMLInputElement | null)?.value);
                  if (!studentId || amountKes <= 0) {
                    setErrMessage("Select a student and enter a positive cash amount.");
                    return;
                  }
                  issueCashReceiptMutation.mutate({ sessionId: session.id, studentId, amountKes });
                }}>Issue receipt</Button></div>
                <div className="flex items-end"><Button type="button" variant="outline" disabled={cashUpMutation.isPending} onClick={() => {
                  const declared = window.prompt("Enter the total physical cash for cash-up:");
                  if (declared !== null) {
                    cashUpMutation.mutate({ sessionId: session.id, declaredCashKes: Number(declared) });
                  }
                }}>Cash-up</Button></div>
              </div>
            ))}

            {(cashierWorkspaceQuery.data?.sessions ?? []).filter((session) => session.status === "submitted").map((session) => (
              <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                <div>
                  <p>Submitted cash-up · System {formatKes(Number(session.system_cash_kes ?? 0))} · Declared {formatKes(Number(session.declared_cash_kes ?? 0))}</p>
                  <p>Variance {formatKes(Number(session.variance_kes ?? 0))}</p>
                </div>
                {can("finance.accounting.manage") && (
                  <Button type="button" size="sm" variant="outline" disabled={bankCashMutation.isPending} onClick={() => {
                    const reference = window.prompt("Enter the bank submission reference:");
                    if (reference) bankCashMutation.mutate({ sessionId: session.id, bankReference: reference });
                  }}>Approve banking</Button>
                )}
              </div>
            ))}

            {(cashierWorkspaceQuery.data?.receipts ?? []).map((receipt) => (
              <div key={receipt.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                <div>
                  <p className="font-mono font-semibold">{receipt.receipt_number}</p>
                  <p>{receipt.channel.toUpperCase()} · {formatKes(Number(receipt.amount_kes))} · {receipt.status}</p>
                </div>
                {can("finance.accounting.manage") && receipt.status === "issued" && (
                  <Button type="button" size="sm" variant="outline" disabled={cancelReceiptMutation.isPending} onClick={() => {
                    const reason = window.prompt("Enter receipt cancellation/reversal reason:");
                    if (reason) cancelReceiptMutation.mutate({ receiptId: receipt.id, reason });
                  }}>Cancel receipt</Button>
                )}
              </div>
            ))}

            {(cashierWorkspaceQuery.data?.exceptions ?? []).filter((exception) => exception.status === "open").map((exception) => (
              <div key={exception.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                <div><p className="font-semibold">{exception.exception_type}</p><p>{exception.external_reference ?? "No reference"} · {formatKes(Number(exception.amount_kes ?? 0))}</p></div>
                {can("finance.mpesa.reconcile") && (
                  <Button type="button" size="sm" variant="outline" disabled={paymentExceptionMutation.isPending} onClick={() => {
                    const notes = window.prompt("Enter payment exception resolution notes:");
                    if (notes) paymentExceptionMutation.mutate({ exceptionId: exception.id, status: "resolved", resolutionNotes: notes });
                  }}>Resolve</Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "payables"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Accounts payable</CardTitle>
            <CardDescription>Record supplier bills, approve them into the ledger, and make traceable full or partial bank payments.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {accountsPayableQuery.error instanceof Error && <ErrorState error={accountsPayableQuery.error.message} />}
            {can("finance.accounting.manage") && (
              <div className="grid gap-3 rounded-md border p-4 sm:grid-cols-3">
                <div>
                  <Label>Accounts-payable liability account</Label>
                  <Select
                    value={accountsPayableQuery.data?.payable_account_id ?? ""}
                    onChange={(event) => {
                      if (event.target.value) apSettingsMutation.mutate(event.target.value);
                    }}
                  >
                    <option value="">Select liability account...</option>
                    {(accountingWorkspaceQuery.data?.accounts ?? [])
                      .filter((account) => account.type === "liability")
                      .map((account) => (
                        <option key={account.id} value={account.id}>{account.code} · {account.name}</option>
                      ))}
                  </Select>
                </div>
                <div>
                  <Label>Accounting period</Label>
                  <Select value={selectedPeriodId} onChange={(event) => setSelectedPeriodId(event.target.value)}>
                    <option value="">Select open period...</option>
                    {(accountingWorkspaceQuery.data?.periods ?? [])
                      .filter((period) => period.status === "open")
                      .map((period) => (
                        <option key={period.id} value={period.id}>{period.year_name} · {period.name}</option>
                      ))}
                  </Select>
                </div>
                {apSettingsMutation.isPending && <p className="self-end text-xs text-slate-500">Saving account...</p>}
              </div>
            )}

            {can("finance.invoices.manage") && (
              <>
                <form
                  ref={apSupplierFormRef}
                  className="grid gap-3 rounded-md border p-4 sm:grid-cols-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const formData = new FormData(event.currentTarget);
                    apSupplierMutation.mutate({
                      name: String(formData.get("supplierName") ?? ""),
                      kraPin: String(formData.get("supplierPin") ?? ""),
                      email: String(formData.get("supplierEmail") ?? ""),
                      phone: String(formData.get("supplierPhone") ?? ""),
                      category: String(formData.get("supplierCategory") ?? ""),
                    });
                  }}
                >
                  <div><Label>Supplier name</Label><Input name="supplierName" required minLength={2} maxLength={180} /></div>
                  <div><Label>KRA PIN</Label><Input name="supplierPin" maxLength={30} /></div>
                  <div><Label>Category</Label><Input name="supplierCategory" maxLength={80} /></div>
                  <div><Label>Email</Label><Input name="supplierEmail" type="email" maxLength={180} /></div>
                  <div><Label>Phone</Label><Input name="supplierPhone" maxLength={40} /></div>
                  <div className="flex items-end"><Button type="submit" disabled={apSupplierMutation.isPending}>Add supplier</Button></div>
                </form>

                <form
                  ref={apBillFormRef}
                  className="grid gap-3 rounded-md border p-4 sm:grid-cols-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const formData = new FormData(event.currentTarget);
                    apBillMutation.mutate({
                      supplierId: String(formData.get("supplierId") ?? ""),
                      billNumber: String(formData.get("billNumber") ?? ""),
                      invoiceDate: String(formData.get("invoiceDate") ?? ""),
                      dueDate: String(formData.get("dueDate") ?? ""),
                      description: String(formData.get("billDescription") ?? ""),
                      amountKes: Number(formData.get("billAmount") ?? 0),
                      expenseAccountId: String(formData.get("expenseAccountId") ?? ""),
                      departmentId: String(formData.get("billDepartmentId") ?? "") || null,
                    });
                  }}
                >
                  <div>
                    <Label>Supplier</Label>
                    <Select name="supplierId" required defaultValue="">
                      <option value="" disabled>Select supplier...</option>
                      {(accountsPayableQuery.data?.suppliers ?? []).filter((supplier) => supplier.is_active).map((supplier) => (
                        <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div><Label>Supplier invoice number</Label><Input name="billNumber" required maxLength={80} /></div>
                  <div><Label>Invoice date</Label><Input name="invoiceDate" type="date" required /></div>
                  <div><Label>Due date</Label><Input name="dueDate" type="date" required /></div>
                  <div className="sm:col-span-2"><Label>Description</Label><Input name="billDescription" required minLength={3} maxLength={500} /></div>
                  <div><Label>Amount KES</Label><Input name="billAmount" type="number" min="0.01" step="0.01" required /></div>
                  <div>
                    <Label>Expense or asset account</Label>
                    <Select name="expenseAccountId" required defaultValue="">
                      <option value="" disabled>Select account...</option>
                      {(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.type === "expense" || account.type === "asset").map((account) => (
                        <option key={account.id} value={account.id}>{account.code} · {account.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Department</Label>
                    <Select name="billDepartmentId" defaultValue="">
                      <option value="">Unassigned</option>
                      {(financeDepartmentsQuery.data ?? []).map((department) => <option key={department.id} value={department.id}>{department.code} · {department.name}</option>)}
                    </Select>
                  </div>
                  <div className="sm:col-span-4"><Button type="submit" disabled={apBillMutation.isPending || !accountsPayableQuery.data?.suppliers.some((supplier) => supplier.is_active)}>Record supplier bill</Button></div>
                </form>
              </>
            )}

            {(accountsPayableQuery.data?.suppliers ?? []).some((supplier) => Number(supplier.outstanding_balance_kes) > 0) && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold">Supplier balances</h3>
                {(accountsPayableQuery.data?.suppliers ?? [])
                  .filter((supplier) => Number(supplier.outstanding_balance_kes) > 0)
                  .map((supplier) => (
                    <div key={supplier.id} className="flex flex-wrap justify-between gap-2 rounded-md border p-3 text-xs">
                      <span>{supplier.name}</span>
                      <span>Outstanding {formatKes(Number(supplier.outstanding_balance_kes))} · Overdue {formatKes(Number(supplier.overdue_balance_kes))}</span>
                    </div>
                  ))}
              </div>
            )}

            {(accountsPayableQuery.data?.bills ?? []).length === 0 && !accountsPayableQuery.isLoading ? (
              <p className="text-sm text-slate-500">No supplier bills recorded yet.</p>
            ) : (
              (accountsPayableQuery.data?.bills ?? []).map((bill) => (
                <div key={bill.id} className="space-y-3 rounded-md border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{bill.supplier_name} · <span className="font-mono">{bill.bill_number}</span></p>
                      <p className="text-xs text-slate-500">{bill.description} · Invoiced {formatDateKe(bill.invoice_date)} · Due {formatDateKe(bill.due_date)}</p>
                    </div>
                    <Badge tone={bill.status === "paid" ? "success" : bill.status === "pending" ? "warning" : "info"}>{bill.status}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-4 text-sm">
                    <span>Bill: {formatKes(Number(bill.amount_kes))}</span>
                    <span>Paid: {formatKes(Number(bill.paid_amount_kes))}</span>
                    <span className="font-semibold">Outstanding: {formatKes(Number(bill.outstanding_kes))}</span>
                  </div>
                  {can("finance.accounting.manage") && bill.status === "pending" && (
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" disabled={apApproveMutation.isPending || !selectedPeriodId} onClick={() => apApproveMutation.mutate(bill.id)}>Approve and post</Button>
                      <Button type="button" size="sm" variant="outline" disabled={apCancelMutation.isPending} onClick={() => {
                        const reason = window.prompt("Enter the reason for cancelling this pending supplier bill:");
                        if (reason) apCancelMutation.mutate({ billId: bill.id, reason });
                      }}>Cancel pending bill</Button>
                    </div>
                  )}
                  {can("finance.accounting.manage") && (bill.status === "approved" || bill.status === "partial") && (
                    <form
                      className="grid gap-2 sm:grid-cols-5"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const formData = new FormData(event.currentTarget);
                        const paymentDetails = {
                          bankAccountId: String(formData.get("bankAccountId") ?? ""),
                          amountKes: Number(formData.get("paymentAmount") ?? 0),
                          paymentReference: String(formData.get("paymentReference") ?? ""),
                          paymentDate: String(formData.get("paymentDate") ?? ""),
                        };
                        const signature = JSON.stringify(paymentDetails);
                        const currentKey = accountsPayablePaymentKeys[bill.id];
                        const idempotencyKey = currentKey?.signature === signature
                          ? currentKey.key
                          : crypto.randomUUID();
                        setAccountsPayablePaymentKeys((current) => ({
                          ...current,
                          [bill.id]: { signature, key: idempotencyKey },
                        }));
                        apPayMutation.mutate({
                          billId: bill.id,
                          ...paymentDetails,
                          idempotencyKey,
                        });
                      }}
                    >
                      <div>
                        <Label>Pay from bank</Label>
                        <Select name="bankAccountId" required defaultValue="">
                          <option value="" disabled>Select bank...</option>
                          {(accountingWorkspaceQuery.data?.bank_accounts ?? []).filter((bank) => bank.is_active).map((bank) => (
                            <option key={bank.id} value={bank.id}>{bank.bank_name} · {bank.account_number}</option>
                          ))}
                        </Select>
                      </div>
                      <div><Label>Payment amount</Label><Input name="paymentAmount" type="number" min="0.01" max={bill.outstanding_kes} step="0.01" defaultValue={bill.outstanding_kes} required /></div>
                      <div><Label>Payment reference</Label><Input name="paymentReference" required maxLength={100} /></div>
                      <div><Label>Payment date</Label><Input name="paymentDate" type="date" required /></div>
                      <div className="flex items-end"><Button type="submit" disabled={apPayMutation.isPending || !selectedPeriodId}>Post payment</Button></div>
                    </form>
                  )}
                </div>
              ))
            )}

            {(accountsPayableQuery.data?.payments ?? []).length > 0 && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold">Supplier payment history</h3>
                {(accountsPayableQuery.data?.payments ?? []).map((payment) => (
                  <div key={payment.id} className="flex flex-wrap justify-between gap-2 rounded-md border p-3 text-xs">
                    <span>{payment.supplier_name} · {payment.bill_number} · {payment.payment_reference}</span>
                    <span>{formatDateKe(payment.payment_date)} · {formatKes(Number(payment.amount_kes))} · Journal {payment.journal_entry_id.slice(0, 8)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "budgets"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Budgets, revisions & commitments</CardTitle>
            <CardDescription>
              Monitor posted actuals against annual account budgets, approve revisions and reserve commitments.
              Commitment fulfillment posts a balanced journal; do not use it for supplier bills already posted through Accounts Payable.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {budgetWorkspaceQuery.error instanceof Error && <ErrorState error={budgetWorkspaceQuery.error.message} />}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Financial year</Label>
                <Select
                  value={selectedBudgetYear?.id ?? ""}
                  onChange={(event) => {
                    setSelectedBudgetYearId(event.target.value);
                    setSelectedBudgetPeriodId("");
                  }}
                  disabled={!budgetYears.length}
                >
                  <option value="">No financial year available</option>
                  {budgetYears.map((year) => (
                    <option key={year.id} value={year.id}>{year.name} · {year.status}</option>
                  ))}
                </Select>
              </div>
              {can("finance.accounting.manage") && (
                <div>
                  <Label>Commitment fulfillment period</Label>
                  <Select
                    value={selectedBudgetPeriodId}
                    onChange={(event) => setSelectedBudgetPeriodId(event.target.value)}
                    disabled={!selectedBudgetYear || selectedBudgetYear.status !== "open"}
                  >
                    <option value="">Select open period...</option>
                    {selectedBudgetPeriods.map((period) => (
                      <option key={period.id} value={period.id}>
                        {period.name} ({period.starts_on} to {period.ends_on})
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>

            {can("finance.accounting.manage") && selectedBudgetYear?.status === "open" && (
              <form
                className="grid gap-3 rounded-md border p-4 sm:grid-cols-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const values = new FormData(form);
                  budgetLineMutation.mutate({
                    financialYearId: selectedBudgetYear.id,
                    accountId: String(values.get("budgetAccountId") ?? ""),
                    allocatedAmountKes: Number(values.get("budgetAmountKes") ?? 0),
                  });
                  form.reset();
                }}
              >
                <div>
                  <Label>Budget account</Label>
                  <Select name="budgetAccountId" required defaultValue="">
                    <option value="" disabled>Select expense or asset account...</option>
                    {(accountingWorkspaceQuery.data?.accounts ?? [])
                      .filter((account) => account.active && ["expense", "asset"].includes(account.type))
                      .map((account) => (
                        <option key={account.id} value={account.id}>{account.code} · {account.name}</option>
                      ))}
                  </Select>
                </div>
                <div><Label>Annual allocation (KES)</Label><Input name="budgetAmountKes" type="number" min="0" step="0.01" required /></div>
                <div className="flex items-end">
                  <Button type="submit" disabled={budgetLineMutation.isPending || !accountingWorkspaceQuery.data?.accounts.length}>
                    Create budget line
                  </Button>
                </div>
              </form>
            )}

            {budgetWorkspaceQuery.isLoading ? <LoadingState /> : !selectedBudgetYear ? (
              <p className="text-sm text-slate-500">Create a financial year before setting budgets.</p>
            ) : (
              <div className="space-y-3">
                {selectedBudgetLines.map((line) => (
                  <div key={line.id} className="space-y-3 rounded-md border p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold">{line.account_code} · {line.account_name}</p>
                        <p className="text-xs text-slate-500">{line.account_type} · {line.financial_year_name}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-right text-xs sm:grid-cols-4">
                        <span>Budget <strong>{formatKes(Number(line.allocated_amount_kes))}</strong></span>
                        <span>Actual <strong>{formatKes(Number(line.actual_kes))}</strong></span>
                        <span>Committed <strong>{formatKes(Number(line.committed_kes))}</strong></span>
                        <span>Available <strong>{formatKes(Number(line.available_kes))}</strong></span>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {can("finance.invoices.manage") && selectedBudgetYear.status === "open" && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={budgetRevisionRequestMutation.isPending}
                            onClick={() => {
                              const proposedText = window.prompt("Enter the proposed annual budget in KES.");
                              if (proposedText === null) return;
                              const proposedAmountKes = Number(proposedText);
                              if (!Number.isFinite(proposedAmountKes) || proposedAmountKes < 0) {
                                setErrMessage("Enter a valid non-negative budget amount.");
                                return;
                              }
                              const reason = window.prompt("Why is this budget revision needed?");
                              if (reason === null || reason.trim().length < 3) return;
                              budgetRevisionRequestMutation.mutate({
                                budgetLineId: line.id,
                                proposedAmountKes,
                                reason: reason.trim(),
                              });
                            }}
                          >
                            Request revision
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={budgetCommitmentRequestMutation.isPending || Number(line.available_kes) <= 0}
                            onClick={() => {
                              const description = window.prompt("Describe the planned expenditure.");
                              if (description === null || description.trim().length < 3) return;
                              const amountText = window.prompt(`Enter the commitment amount in KES (available: ${formatKes(Number(line.available_kes))}).`);
                              if (amountText === null) return;
                              const amountKes = Number(amountText);
                              if (!Number.isFinite(amountKes) || amountKes <= 0) {
                                setErrMessage("Enter a valid positive commitment amount.");
                                return;
                              }
                              budgetCommitmentRequestMutation.mutate({
                                budgetLineId: line.id,
                                description: description.trim(),
                                amountKes,
                              });
                            }}
                          >
                            Request commitment
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
                {!selectedBudgetLines.length && (
                  <p className="text-sm text-slate-500">No budget lines for this financial year.</p>
                )}
              </div>
            )}

            {selectedBudgetRevisions.length > 0 && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold">Budget revision requests</h3>
                {selectedBudgetRevisions.map((revision) => (
                  <div key={revision.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm">
                    <div>
                      <p className="font-medium">{revision.account_name} · {formatKes(Number(revision.previous_amount_kes))} → {formatKes(Number(revision.proposed_amount_kes))}</p>
                      <p className="text-xs text-slate-500">{revision.reason} · Requested by {revision.requested_by?.slice(0, 8) ?? "unknown"}</p>
                      {revision.decision_notes && <p className="text-xs text-slate-500">Decision: {revision.decision_notes}</p>}
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={revision.status === "approved" ? "success" : revision.status === "pending" ? "warning" : "neutral"}>{revision.status}</Badge>
                      {revision.status === "pending" && can("finance.accounting.manage") && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            disabled={budgetRevisionDecisionMutation.isPending}
                            onClick={() => budgetRevisionDecisionMutation.mutate({ revisionId: revision.id, approve: true })}
                          >Approve</Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={budgetRevisionDecisionMutation.isPending}
                            onClick={() => {
                              const decisionNotes = window.prompt("Enter the reason for rejecting this revision.");
                              if (decisionNotes && decisionNotes.trim().length >= 3) {
                                budgetRevisionDecisionMutation.mutate({
                                  revisionId: revision.id,
                                  approve: false,
                                  decisionNotes: decisionNotes.trim(),
                                });
                              }
                            }}
                          >Reject</Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedBudgetCommitments.length > 0 && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold">Expenditure commitments</h3>
                {selectedBudgetCommitments.map((commitment) => (
                  <div key={commitment.id} className="space-y-3 rounded-md border p-3">
                    {commitment.description.startsWith("Purchase requisition ") && (
                      <p className="text-xs text-slate-500">Approval is controlled by the linked procurement workflow. Release this reservation only after the supplier bill has been paid.</p>
                    )}
                    <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
                      <div>
                        <p className="font-medium">{commitment.account_name} · {commitment.description}</p>
                        <p className="text-xs text-slate-500">
                          {formatKes(Number(commitment.amount_kes))} · Requested by {commitment.requested_by?.slice(0, 8) ?? "unknown"}
                          {commitment.fulfillment_journal_entry_id && ` · Journal ${commitment.fulfillment_journal_entry_id.slice(0, 8)}`}
                        </p>
                        {commitment.decision_notes && <p className="text-xs text-slate-500">Decision: {commitment.decision_notes}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={commitment.status === "approved" || commitment.status === "spent" ? "success" : commitment.status === "pending" ? "warning" : "neutral"}>{commitment.status}</Badge>
                        {commitment.status === "pending" && !commitment.description.startsWith("Purchase requisition ") && can("finance.accounting.manage") && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              disabled={budgetCommitmentDecisionMutation.isPending}
                              onClick={() => budgetCommitmentDecisionMutation.mutate({ commitmentId: commitment.id, approve: true })}
                            >Approve</Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={budgetCommitmentDecisionMutation.isPending}
                              onClick={() => {
                                const decisionNotes = window.prompt("Enter the reason for rejecting this commitment.");
                                if (decisionNotes && decisionNotes.trim().length >= 3) {
                                  budgetCommitmentDecisionMutation.mutate({
                                    commitmentId: commitment.id,
                                    approve: false,
                                    decisionNotes: decisionNotes.trim(),
                                  });
                                }
                              }}
                            >Reject</Button>
                          </>
                        )}
                        {commitment.status === "approved" && !commitment.description.startsWith("Purchase requisition ") && can("finance.accounting.manage") && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={budgetCommitmentReleaseMutation.isPending}
                            onClick={() => {
                              const reason = window.prompt("Why is this unspent commitment being released?");
                              if (reason && reason.trim().length >= 3) {
                                budgetCommitmentReleaseMutation.mutate({ commitmentId: commitment.id, reason: reason.trim() });
                              }
                            }}
                          >Release</Button>
                        )}
                      </div>
                    </div>
                    {commitment.status === "approved" && can("finance.accounting.manage") && (
                      <form
                        className="grid gap-2 sm:grid-cols-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const form = event.currentTarget;
                          const values = new FormData(form);
                          if (!selectedBudgetPeriodId) {
                            setErrMessage("Select an open period in this financial year before fulfillment.");
                            return;
                          }
                          budgetCommitmentFulfillMutation.mutate({
                            commitmentId: commitment.id,
                            periodId: selectedBudgetPeriodId,
                            entryDate: String(values.get("budgetEntryDate") ?? ""),
                            creditAccountId: String(values.get("budgetCreditAccountId") ?? ""),
                          });
                        }}
                      >
                        <div>
                          <Label>Credit account</Label>
                          <Select name="budgetCreditAccountId" required defaultValue="">
                            <option value="" disabled>Select asset or liability...</option>
                            {(accountingWorkspaceQuery.data?.accounts ?? [])
                              .filter((account) => account.active && ["asset", "liability"].includes(account.type))
                              .map((account) => (
                                <option key={account.id} value={account.id}>{account.code} · {account.name}</option>
                              ))}
                          </Select>
                        </div>
                        <div><Label>Journal date</Label><Input name="budgetEntryDate" type="date" required /></div>
                        <div className="flex items-end">
                          <Button type="submit" disabled={budgetCommitmentFulfillMutation.isPending || !selectedBudgetPeriodId}>
                            Fulfill and post journal
                          </Button>
                        </div>
                      </form>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "payables"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Fixed assets & depreciation</CardTitle>
            <CardDescription>Register capital assets from approved supplier bills and post straight-line depreciation to the general ledger.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {fixedAssetQuery.error instanceof Error && <ErrorState error={fixedAssetQuery.error.message} />}
            {can("finance.accounting.manage") && (
              <form
                ref={fixedAssetFormRef}
                className="grid gap-3 rounded-md border p-4 sm:grid-cols-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const formData = new FormData(event.currentTarget);
                  fixedAssetMutation.mutate({
                    billId: String(formData.get("sourceBillId") ?? ""),
                    assetTag: String(formData.get("assetTag") ?? ""),
                    assetName: String(formData.get("assetName") ?? ""),
                    category: String(formData.get("assetCategory") ?? ""),
                    description: String(formData.get("assetDescription") ?? ""),
                    acquisitionCostKes: Number(formData.get("acquisitionCostKes") ?? 0),
                    salvageValueKes: Number(formData.get("salvageValueKes") ?? 0),
                    usefulLifeMonths: Number(formData.get("usefulLifeMonths") ?? 0),
                    accumulatedDepreciationAccountId: String(formData.get("accumulatedDepreciationAccountId") ?? ""),
                    depreciationExpenseAccountId: String(formData.get("depreciationExpenseAccountId") ?? ""),
                    placedInServiceDate: String(formData.get("placedInServiceDate") ?? ""),
                  });
                }}
              >
                <div>
                  <Label>Approved supplier bill</Label>
                  <Select
                    name="sourceBillId"
                    value={selectedAssetSourceBillId}
                    onChange={(event) => setSelectedAssetSourceBillId(event.target.value)}
                    required
                  >
                    <option value="">Select asset bill...</option>
                    {assetSourceBills.map((bill) => (
                      <option key={bill.id} value={bill.id}>
                        {bill.supplier_name} · {bill.bill_number} · {formatKes(Number(bill.amount_kes))}
                      </option>
                    ))}
                  </Select>
                </div>
                <div><Label>Asset tag</Label><Input name="assetTag" required maxLength={80} /></div>
                <div><Label>Asset name</Label><Input name="assetName" required minLength={2} maxLength={180} /></div>
                <div><Label>Category</Label><Input name="assetCategory" maxLength={100} /></div>
                <div className="sm:col-span-2"><Label>Description</Label><Input name="assetDescription" maxLength={1000} /></div>
                <div><Label>Acquisition cost KES</Label><Input name="acquisitionCostKes" type="number" min="0.01" step="0.01" required /></div>
                <div><Label>Salvage value KES</Label><Input name="salvageValueKes" type="number" min="0" step="0.01" defaultValue="0" required /></div>
                <div><Label>Useful life (months)</Label><Input name="usefulLifeMonths" type="number" min="1" max="1200" step="1" required /></div>
                <div><Label>Placed in service</Label><Input name="placedInServiceDate" type="date" required /></div>
                <div>
                  <Label>Accumulated depreciation account</Label>
                  <Select name="accumulatedDepreciationAccountId" required defaultValue="">
                    <option value="" disabled>Select contra-asset account...</option>
                    {(accountingWorkspaceQuery.data?.accounts ?? [])
                      .filter((account) => account.type === "asset" && account.id !== selectedAssetSourceBill?.expense_account_id)
                      .map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
                  </Select>
                </div>
                <div>
                  <Label>Depreciation expense account</Label>
                  <Select name="depreciationExpenseAccountId" required defaultValue="">
                    <option value="" disabled>Select expense account...</option>
                    {(accountingWorkspaceQuery.data?.accounts ?? [])
                      .filter((account) => account.type === "expense")
                      .map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}
                  </Select>
                </div>
                <div className="sm:col-span-4">
                  <Button type="submit" disabled={fixedAssetMutation.isPending || !assetSourceBills.length}>
                    Register asset from posted bill
                  </Button>
                  {!assetSourceBills.length && (
                    <p className="mt-2 text-xs text-slate-500">Approve a supplier bill posted to an asset account before registering an asset.</p>
                  )}
                </div>
              </form>
            )}

            {can("finance.accounting.manage") && (
              <div className="max-w-sm">
                <Label>Depreciation accounting period</Label>
                <Select value={selectedDepreciationPeriodId} onChange={(event) => setSelectedDepreciationPeriodId(event.target.value)}>
                  <option value="">Select open period...</option>
                  {(accountingWorkspaceQuery.data?.periods ?? [])
                    .filter((period) => period.status === "open")
                    .map((period) => <option key={period.id} value={period.id}>{period.year_name} · {period.name}</option>)}
                </Select>
              </div>
            )}

            {fixedAssetQuery.isLoading ? <LoadingState /> : (
              <div className="space-y-3">
                {(fixedAssetQuery.data?.assets ?? []).map((asset) => {
                  const sourceBill = accountsPayableQuery.data?.bills.find((bill) => bill.id === asset.source_bill_id);
                  return (
                    <div key={asset.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
                      <div className="text-sm">
                        <p className="font-semibold">{asset.asset_tag} · {asset.asset_name}</p>
                        <p className="text-xs text-slate-500">
                          {asset.category ?? "Uncategorized"} · {sourceBill ? `Supplier bill ${sourceBill.bill_number}` : "Supplier bill"} · In service {formatDateKe(asset.placed_in_service_date)}
                        </p>
                        <p className="mt-1 text-xs">
                          Cost {formatKes(Number(asset.acquisition_cost_kes))} · Accumulated depreciation {formatKes(Number(asset.accumulated_depreciation_kes))} · Book value {formatKes(Number(asset.book_value_kes))}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={asset.status === "active" ? "info" : "success"}>{asset.status}</Badge>
                        {can("finance.accounting.manage") && asset.status === "active" && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={!selectedDepreciationPeriodId || depreciationMutation.isPending}
                            onClick={() => depreciationMutation.mutate(asset.id)}
                          >
                            Post depreciation
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {!fixedAssetQuery.isLoading && !(fixedAssetQuery.data?.assets.length) && (
                  <p className="text-sm text-slate-500">No fixed assets registered.</p>
                )}
              </div>
            )}

            {(fixedAssetQuery.data?.depreciations ?? []).length > 0 && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold">Depreciation history</h3>
                {(fixedAssetQuery.data?.depreciations ?? []).map((depreciation) => (
                  <div key={depreciation.id} className="flex flex-wrap justify-between gap-2 rounded-md border p-3 text-xs">
                    <span>{depreciation.asset_tag} · {depreciation.asset_name} · {depreciation.period_name}</span>
                    <span>{formatKes(Number(depreciation.amount_kes))} · Journal {depreciation.journal_entry_id.slice(0, 8)}</span>
                  </div>
                ))}
              </div>
            )}
            {can("finance.accounting.manage") && disposalAssets.length > 0 && (
              <form className="grid gap-3 rounded-md border p-4 sm:grid-cols-3" onSubmit={(event) => {
                event.preventDefault();
                const formData = new FormData(event.currentTarget);
                assetDisposalMutation.mutate({
                  assetId: String(formData.get("disposalAssetId") ?? ""),
                  disposalDate: String(formData.get("disposalDate") ?? ""),
                  proceedsKes: Number(formData.get("disposalProceedsKes") ?? 0),
                  proceedsAccountId: String(formData.get("disposalProceedsAccountId") ?? "") || null,
                  gainAccountId: String(formData.get("disposalGainAccountId") ?? "") || null,
                  lossAccountId: String(formData.get("disposalLossAccountId") ?? "") || null,
                  reason: String(formData.get("disposalReason") ?? ""),
                });
              }}>
                <h3 className="text-sm font-semibold sm:col-span-3">Dispose of fixed asset</h3>
                <div><Label>Asset</Label><Select name="disposalAssetId" value={selectedDisposalAssetId} onChange={(event) => setSelectedDisposalAssetId(event.target.value)} required><option value="">Select asset...</option>{disposalAssets.map((asset) => <option key={asset.id} value={asset.id}>{asset.asset_tag} · {asset.asset_name} · Book {formatKes(Number(asset.book_value_kes))}</option>)}</Select></div>
                <div><Label>Disposal date</Label><Input name="disposalDate" type="date" required /></div>
                <div><Label>Proceeds (KES)</Label><Input name="disposalProceedsKes" type="number" min="0" step="0.01" defaultValue="0" required /></div>
                <div><Label>Proceeds account</Label><Select name="disposalProceedsAccountId" defaultValue=""><option value="">No proceeds</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.active && account.type === "asset").map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select></div>
                <div><Label>Gain account</Label><Select name="disposalGainAccountId" defaultValue=""><option value="">Select if gain occurs...</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.active && account.type === "income").map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select></div>
                <div><Label>Loss account</Label><Select name="disposalLossAccountId" defaultValue=""><option value="">Select if loss occurs...</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.active && account.type === "expense").map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select></div>
                <div className="sm:col-span-2"><Label>Reason</Label><Input name="disposalReason" required minLength={3} maxLength={500} /></div>
                <div className="flex items-end"><Button type="submit" disabled={assetDisposalMutation.isPending || !selectedOperationsPeriodId}>Post disposal</Button></div>
              </form>
            )}
            {(fixedAssetQuery.data?.disposals ?? []).length > 0 && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold">Disposal history</h3>
                {fixedAssetQuery.data?.disposals.map((disposal) => (
                  <div key={disposal.id} className="flex flex-wrap justify-between gap-2 rounded-md border p-3 text-xs">
                    <span>{disposal.asset_tag} · {disposal.asset_name} · {formatDateKe(disposal.disposal_date)} · {disposal.reason}</span>
                    <span>Proceeds {formatKes(Number(disposal.proceeds_kes))} · Gain {formatKes(Number(disposal.gain_kes))} · Loss {formatKes(Number(disposal.loss_kes))} · Journal {disposal.journal_entry_id.slice(0, 8)}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "banking"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Cashbook & financial-year close</CardTitle>
            <CardDescription>Review posted cash movements, classify chart accounts for cash-flow reporting, and close years after server-side control checks.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {cashbookQuery.error instanceof Error && <ErrorState error={cashbookQuery.error.message} />}
            <div className="grid gap-3 sm:grid-cols-3">
              <div><Label>Cash or bank account</Label><Select value={selectedCashbookAccountId} onChange={(event) => setSelectedCashbookAccountId(event.target.value)}><option value="">Select account...</option>{cashbookAccounts.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}</Select></div>
              <div><Label>Cashbook period</Label><Select value={selectedPeriodId} onChange={(event) => setSelectedPeriodId(event.target.value)}><option value="">All posted entries</option>{(accountingWorkspaceQuery.data?.periods ?? []).map((period) => <option key={period.id} value={period.id}>{period.year_name} · {period.name}</option>)}</Select></div>
              {cashbookQuery.data && <div className="flex items-end text-sm font-medium">Opening {formatKes(Number(cashbookQuery.data.opening_balance_kes))} · Closing {formatKes(Number(cashbookQuery.data.closing_balance_kes))}</div>}
            </div>
            {cashbookQuery.isLoading && selectedCashbookAccountId ? <LoadingState /> : selectedCashbookAccountId && cashbookQuery.data ? <DataTable data={cashbookRows} columns={cashbookColumns} exportFilename="cashbook.csv" pageSize={8} /> : <p className="text-sm text-slate-500">Choose a bank or petty-cash account to view its posted cashbook.</p>}

            {can("finance.accounting.manage") && (
              <form className="grid gap-3 rounded-md border p-4 sm:grid-cols-3" onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                const category = String(form.get("cashFlowCategory") ?? "");
                if (category !== "operating" && category !== "investing" && category !== "financing") {
                  setErrMessage("Choose a valid cash-flow category.");
                  return;
                }
                cashFlowCategoryMutation.mutate({ accountId: String(form.get("cashFlowAccountId") ?? ""), category });
              }}>
                <div><Label>Chart account</Label><Select name="cashFlowAccountId" required defaultValue=""><option value="" disabled>Select account...</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.active).map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select></div>
                <div><Label>Cash-flow activity</Label><Select name="cashFlowCategory" defaultValue="operating"><option value="operating">Operating</option><option value="investing">Investing</option><option value="financing">Financing</option></Select></div>
                <div className="flex items-end"><Button type="submit" disabled={cashFlowCategoryMutation.isPending}>Set category</Button></div>
              </form>
            )}

            {can("finance.accounting.manage") && (
              <div className="space-y-2 border-t pt-4">
                <h3 className="text-sm font-semibold">Financial year closure</h3>
                {(budgetWorkspace?.financial_years ?? []).filter((year) => year.status === "open").map((year) => (
                  <div key={year.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-sm">
                    <span>{year.name} · {formatDateKe(year.starts_on)} to {formatDateKe(year.ends_on)}</span>
                    <Button type="button" variant="outline" disabled={closeFinancialYearMutation.isPending} onClick={() => {
                      if (window.confirm(`Close ${year.name}? The server will refuse closure if periods, reconciliations, budgets, or advances remain unresolved.`)) closeFinancialYearMutation.mutate(year.id);
                    }}>Close financial year</Button>
                  </div>
                ))}
                {!(budgetWorkspace?.financial_years ?? []).some((year) => year.status === "open") && <p className="text-xs text-slate-500">No open financial years.</p>}
              </div>
            )}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "budgets"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Expenditure by department and account</CardTitle>
            <CardDescription>Posted general-ledger expenditure is grouped by department and chart-of-accounts entry for the selected financial year.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {departmentExpenditureQuery.error instanceof Error && <ErrorState error={departmentExpenditureQuery.error.message} />}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <Label>Financial year</Label>
                <Select value={departmentReportYearId} onChange={(event) => setSelectedBudgetYearId(event.target.value)}>
                  <option value="">Select financial year...</option>
                  {(budgetWorkspace?.financial_years ?? []).map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
                </Select>
              </div>
              <div className="text-sm font-semibold">Total expenditure {formatKes(departmentExpenditureRows.reduce((total, row) => total + Number(row.actual_kes), 0))}</div>
            </div>
            {departmentExpenditureQuery.isLoading ? <LoadingState /> : departmentExpenditureRows.length > 0 ? (
              <DataTable data={departmentExpenditureRows} columns={departmentExpenditureColumns} exportFilename="department-expenditure.csv" pageSize={10} />
            ) : <p className="text-sm text-slate-500">No posted expense journal lines exist for this year. Assign departments to manual journals or supplier bills to improve attribution.</p>}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "petty-cash"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Petty cash & imprest</CardTitle>
            <CardDescription>Manage controlled petty-cash funds, independent approvals, float replenishments, staff advances and evidence-based retirement.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {pettyCashImprestQuery.error instanceof Error && <ErrorState error={pettyCashImprestQuery.error.message} />}
            {can("finance.accounting.manage") && (
              <>
                <form className="grid gap-3 rounded-md border p-4 sm:grid-cols-3" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  pettyCashFundMutation.mutate({
                    name: String(form.get("pettyFundName") ?? ""),
                    cashAccountId: String(form.get("pettyFundAccount") ?? ""),
                    maximumFloatKes: Number(form.get("pettyFundFloat") ?? 0),
                  });
                  event.currentTarget.reset();
                }}>
                  <h3 className="text-sm font-semibold sm:col-span-3">Configure petty-cash fund</h3>
                  <div><Label>Fund name</Label><Input name="pettyFundName" required minLength={2} maxLength={120} /></div>
                  <div><Label>Petty-cash ledger account</Label><Select name="pettyFundAccount" required defaultValue=""><option value="" disabled>Select asset account...</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.active && account.type === "asset").map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select></div>
                  <div><Label>Maximum float (KES)</Label><Input name="pettyFundFloat" type="number" min="0.01" step="0.01" required /></div>
                  <div className="sm:col-span-3"><Button type="submit" disabled={pettyCashFundMutation.isPending}>Create fund</Button></div>
                </form>

                <form className="grid gap-3 rounded-md border p-4 sm:grid-cols-4" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  pettyCashExpenseMutation.mutate({
                    fundId: String(form.get("pettyExpenseFund") ?? ""),
                    expenseAccountId: String(form.get("pettyExpenseAccount") ?? ""),
                    description: String(form.get("pettyExpenseDescription") ?? ""),
                    amountKes: Number(form.get("pettyExpenseAmount") ?? 0),
                    receiptReference: String(form.get("pettyExpenseReceipt") ?? ""),
                  });
                  event.currentTarget.reset();
                }}>
                  <h3 className="text-sm font-semibold sm:col-span-4">Submit petty-cash expense</h3>
                  <div><Label>Fund</Label><Select name="pettyExpenseFund" required defaultValue=""><option value="" disabled>Select fund...</option>{(pettyCashWorkspace?.funds ?? []).filter((fund) => fund.is_active).map((fund) => <option key={fund.id} value={fund.id}>{fund.fund_name} · Balance {formatKes(Number(fund.balance_kes))}</option>)}</Select></div>
                  <div><Label>Expense account</Label><Select name="pettyExpenseAccount" required defaultValue=""><option value="" disabled>Select expense account...</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.active && account.type === "expense").map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select></div>
                  <div><Label>Amount (KES)</Label><Input name="pettyExpenseAmount" type="number" min="0.01" step="0.01" required /></div>
                  <div><Label>Receipt reference</Label><Input name="pettyExpenseReceipt" maxLength={120} /></div>
                  <div className="sm:col-span-4"><Label>Description</Label><Input name="pettyExpenseDescription" required minLength={3} maxLength={500} /></div>
                  <div className="sm:col-span-4"><Button type="submit" disabled={pettyCashExpenseMutation.isPending}>Submit for approval</Button></div>
                </form>

                <form className="grid gap-3 rounded-md border p-4 sm:grid-cols-5" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  const idempotencyKey = pettyCashReplenishmentKey || crypto.randomUUID();
                  if (!pettyCashReplenishmentKey) setPettyCashReplenishmentKey(idempotencyKey);
                  pettyCashReplenishmentMutation.mutate({
                    fundId: String(form.get("replenishmentFund") ?? ""),
                    bankAccountId: String(form.get("replenishmentBank") ?? ""),
                    replenishmentDate: String(form.get("replenishmentDate") ?? ""),
                    amountKes: Number(form.get("replenishmentAmount") ?? 0),
                    reference: String(form.get("replenishmentReference") ?? ""),
                    idempotencyKey,
                  });
                }}>
                  <h3 className="text-sm font-semibold sm:col-span-5">Replenish petty-cash float</h3>
                  <div><Label>Fund</Label><Select name="replenishmentFund" required defaultValue=""><option value="" disabled>Select fund...</option>{(pettyCashWorkspace?.funds ?? []).filter((fund) => fund.is_active).map((fund) => <option key={fund.id} value={fund.id}>{fund.fund_name}</option>)}</Select></div>
                  <div><Label>Pay from bank</Label><Select name="replenishmentBank" required defaultValue=""><option value="" disabled>Select bank...</option>{(accountingWorkspaceQuery.data?.bank_accounts ?? []).filter((bank) => bank.is_active).map((bank) => <option key={bank.id} value={bank.id}>{bank.bank_name} · {bank.account_number}</option>)}</Select></div>
                  <div><Label>Date</Label><Input name="replenishmentDate" type="date" required /></div>
                  <div><Label>Amount (KES)</Label><Input name="replenishmentAmount" type="number" min="0.01" step="0.01" required /></div>
                  <div><Label>Reference</Label><Input name="replenishmentReference" required minLength={2} maxLength={120} /></div>
                  <div className="sm:col-span-5"><Button type="submit" disabled={pettyCashReplenishmentMutation.isPending || !selectedOperationsPeriodId}>Post replenishment</Button></div>
                </form>

                <form className="grid gap-3 rounded-md border p-4 sm:grid-cols-2" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  imprestAccountMutation.mutate(String(form.get("imprestReceivableAccount") ?? ""));
                }}>
                  <div><Label>Imprest receivable account</Label><Select name="imprestReceivableAccount" required defaultValue={pettyCashWorkspace?.imprest_receivable_account_id ?? ""}><option value="" disabled>Select asset account...</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.active && account.type === "asset").map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select></div>
                  <div className="flex items-end"><Button type="submit" disabled={imprestAccountMutation.isPending}>Save imprest account</Button></div>
                </form>

                <form className="grid gap-3 rounded-md border p-4 sm:grid-cols-3" onSubmit={(event) => {
                  event.preventDefault();
                  const form = new FormData(event.currentTarget);
                  imprestRequestMutation.mutate({ purpose: String(form.get("imprestPurpose") ?? ""), amountKes: Number(form.get("imprestAmount") ?? 0) });
                  event.currentTarget.reset();
                }}>
                  <div><Label>Imprest purpose</Label><Input name="imprestPurpose" required minLength={3} maxLength={500} /></div>
                  <div><Label>Amount (KES)</Label><Input name="imprestAmount" type="number" min="0.01" step="0.01" required /></div>
                  <div className="flex items-end"><Button type="submit" disabled={imprestRequestMutation.isPending}>Request imprest</Button></div>
                </form>
              </>
            )}

            {(pettyCashWorkspace?.funds ?? []).length > 0 && (
              <div className="grid gap-3 sm:grid-cols-2">
                {pettyCashWorkspace?.funds.map((fund) => <div key={fund.id} className="rounded-md border p-3 text-sm"><p className="font-semibold">{fund.fund_name} · {fund.account_code}</p><p>Balance {formatKes(Number(fund.balance_kes))} / float {formatKes(Number(fund.maximum_float_kes))}</p></div>)}
              </div>
            )}

            {(pettyCashWorkspace?.expense_requests ?? []).map((request) => (
              <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                <span>{request.fund_name} · {request.description} · {request.expense_account_name} · {formatKes(Number(request.amount_kes))} · {request.receipt_reference ?? "No receipt reference"}</span>
                <div className="flex items-center gap-2"><Badge tone={request.status === "posted" ? "success" : request.status === "pending" ? "warning" : "neutral"}>{request.status}</Badge>
                  {request.status === "pending" && request.requested_by !== session?.userId && can("finance.accounting.manage") && <>
                    <Button type="button" size="sm" disabled={pettyCashDecisionMutation.isPending || !selectedOperationsPeriodId || !operationsEntryDate} onClick={() => pettyCashDecisionMutation.mutate({ requestId: request.id, approve: true, periodId: selectedOperationsPeriodId || null, entryDate: operationsEntryDate })}>Approve & post</Button>
                    <Button type="button" size="sm" variant="outline" disabled={pettyCashDecisionMutation.isPending} onClick={() => {
                      const decisionNotes = promptDecisionReason("reject this expense");
                      if (decisionNotes) pettyCashDecisionMutation.mutate({ requestId: request.id, approve: false, periodId: null, entryDate: null, decisionNotes });
                    }}>Reject</Button>
                  </>}
                </div>
              </div>
            ))}

            {can("finance.accounting.manage") && (
              <div className="space-y-3 rounded-md border p-4">
                <h3 className="text-sm font-semibold">Imprest requests</h3>
                <div className="max-w-sm"><Label>Account for approved imprest disbursements</Label><Select value={selectedImprestDisbursementAccountId} onChange={(event) => setSelectedImprestDisbursementAccountId(event.target.value)}><option value="">Select bank or cash account...</option>{cashbookAccounts.map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}</Select></div>
                {(pettyCashWorkspace?.imprest_requests ?? []).map((request) => (
                  <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                    <span>{request.purpose} · {formatKes(Number(request.amount_kes))} · {request.status}</span>
                    {request.status === "pending" && request.requested_by !== session?.userId && <>
                      <Button type="button" size="sm" disabled={imprestDecisionMutation.isPending || !selectedOperationsPeriodId || !operationsEntryDate || !selectedImprestDisbursementAccountId} onClick={() => imprestDecisionMutation.mutate({ requestId: request.id, approve: true, periodId: selectedOperationsPeriodId || null, entryDate: operationsEntryDate, disbursementAccountId: selectedImprestDisbursementAccountId || null })}>Approve & issue</Button>
                      <Button type="button" size="sm" variant="outline" disabled={imprestDecisionMutation.isPending} onClick={() => {
                        const decisionNotes = promptDecisionReason("reject this imprest");
                        if (decisionNotes) imprestDecisionMutation.mutate({ requestId: request.id, approve: false, periodId: null, entryDate: null, disbursementAccountId: null, decisionNotes });
                      }}>Reject</Button>
                    </>}
                    {request.status === "issued" && <Badge tone="warning">Issued · retirement due</Badge>}
                  </div>
                ))}

                {(pettyCashWorkspace?.imprest_requests ?? []).some((request) => request.status === "issued" && request.requested_by === session?.userId) && (
                  <form className="space-y-3 border-t pt-3" onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const expenseBreakdown = imprestExpenseLines.map((line) => ({
                      account_id: line.accountId,
                      amount_kes: Number(line.amountKes),
                      memo: line.memo || undefined,
                    }));
                    if (expenseBreakdown.some((line) => !line.account_id || !Number.isFinite(line.amount_kes) || line.amount_kes <= 0)) {
                      setErrMessage("Enter a valid expense account and positive amount for each imprest receipt.");
                      return;
                    }
                    imprestRetirementMutation.mutate({
                      imprestRequestId: String(form.get("retireImprestId") ?? ""),
                      expenseBreakdown,
                      cashReturnedKes: Number(form.get("imprestCashReturned") ?? 0),
                    });
                  }}>
                    <h4 className="text-sm font-medium">Retire your issued imprest</h4>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div><Label>Issued imprest</Label><Select name="retireImprestId" required defaultValue=""><option value="" disabled>Select advance...</option>{(pettyCashWorkspace?.imprest_requests ?? []).filter((request) => request.status === "issued" && request.requested_by === session?.userId).map((request) => <option key={request.id} value={request.id}>{request.purpose} · {formatKes(Number(request.amount_kes))}</option>)}</Select></div>
                      <div><Label>Cash returned (KES)</Label><Input name="imprestCashReturned" type="number" min="0" step="0.01" defaultValue="0" required /></div>
                      <div className="flex items-end"><Button type="submit" disabled={imprestRetirementMutation.isPending}>Submit retirement</Button></div>
                    </div>
                    {imprestExpenseLines.map((line, index) => <div key={index} className="grid gap-2 sm:grid-cols-4">
                      <Select aria-label="Retirement expense account" value={line.accountId} onChange={(event) => setImprestExpenseLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, accountId: event.target.value } : item))}><option value="">Expense account...</option>{(accountingWorkspaceQuery.data?.accounts ?? []).filter((account) => account.active && account.type === "expense").map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</Select>
                      <Input aria-label="Retirement expense amount" type="number" min="0" step="0.01" value={line.amountKes} onChange={(event) => setImprestExpenseLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, amountKes: event.target.value } : item))} />
                      <Input aria-label="Retirement expense memo" value={line.memo} onChange={(event) => setImprestExpenseLines((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, memo: event.target.value } : item))} placeholder="Receipt memo" />
                      <Button type="button" variant="outline" disabled={imprestExpenseLines.length <= 1} onClick={() => setImprestExpenseLines((current) => current.filter((_item, itemIndex) => itemIndex !== index))}>Remove line</Button>
                    </div>)}
                    <Button type="button" variant="outline" onClick={() => setImprestExpenseLines((current) => [...current, { accountId: "", amountKes: "", memo: "" }])}>Add receipt line</Button>
                  </form>
                )}

                {(pettyCashWorkspace?.imprest_retirements ?? []).filter((retirement) => retirement.status === "pending" && retirement.submitted_by !== session?.userId).map((retirement) => (
                  <div key={retirement.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                    <span>{retirement.purpose} · Receipts {formatKes(Number(retirement.expenses_total_kes))} · Returned {formatKes(Number(retirement.cash_returned_kes))} · Total {formatKes(Number(retirement.amount_kes))}</span>
                    <div className="flex gap-2">
                      <Button type="button" size="sm" disabled={imprestRetirementDecisionMutation.isPending || !selectedOperationsPeriodId || !operationsEntryDate} onClick={() => imprestRetirementDecisionMutation.mutate({ retirementId: retirement.id, approve: true, periodId: selectedOperationsPeriodId || null, entryDate: operationsEntryDate })}>Approve & post</Button>
                      <Button type="button" size="sm" variant="outline" disabled={imprestRetirementDecisionMutation.isPending} onClick={() => {
                        const decisionNotes = promptDecisionReason("reject this retirement");
                        if (decisionNotes) imprestRetirementDecisionMutation.mutate({ retirementId: retirement.id, approve: false, periodId: null, entryDate: null, decisionNotes });
                      }}>Reject</Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(pettyCashWorkspace?.replenishments ?? []).length > 0 && (
              <div className="space-y-2 border-t pt-3"><h3 className="text-sm font-semibold">Petty-cash replenishments</h3>{pettyCashWorkspace?.replenishments.map((item) => <div key={item.id} className="flex justify-between gap-2 rounded-md border p-2 text-xs"><span>{item.fund_name} · {item.bank_name} · {item.reference} · {formatDateKe(item.replenishment_date)}</span><span>{formatKes(Number(item.amount_kes))}</span></div>)}</div>
            )}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "controls"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Journal reversal controls</CardTitle>
            <CardDescription>Posted journals remain immutable; reversals require a reason and a separate approver.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {journalReversalQuery.error instanceof Error && <ErrorState error={journalReversalQuery.error.message} />}
            {can("finance.accounting.manage") && (
              <form className="grid gap-3 rounded-md border p-4 sm:grid-cols-3" onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                journalReversalRequestMutation.mutate({
                  journalEntryId: String(form.get("reversalJournalId") ?? ""),
                  reason: String(form.get("reversalReason") ?? ""),
                });
                event.currentTarget.reset();
              }}>
                <div><Label>Posted journal</Label><Select name="reversalJournalId" required defaultValue=""><option value="" disabled>Select journal...</option>{reversalCandidates.map((row) => <option key={row.journal_id} value={row.journal_id}>{row.entry_number} · {formatDateKe(row.entry_date)} · {row.description}</option>)}</Select></div>
                <div><Label>Reason</Label><Input name="reversalReason" required minLength={3} maxLength={500} /></div>
                <div className="flex items-end"><Button type="submit" disabled={journalReversalRequestMutation.isPending || !reversalCandidates.length}>Request reversal</Button></div>
              </form>
            )}
            {reversalRequests.map((request) => (
              <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                <span>{request.original_entry_number} · {request.original_description} · Reason: {request.reason} · {request.status}{request.reversal_journal_entry_id ? ` · Reversal ${request.reversal_journal_entry_id.slice(0, 8)}` : ""}</span>
                {request.status === "pending" && request.requested_by !== session?.userId && can("finance.accounting.manage") && (
                  <div className="flex gap-2">
                    <Button type="button" size="sm" disabled={journalReversalDecisionMutation.isPending || !selectedOperationsPeriodId || !operationsEntryDate} onClick={() => journalReversalDecisionMutation.mutate({ requestId: request.id, approve: true, periodId: selectedOperationsPeriodId || null, entryDate: operationsEntryDate })}>Approve & post</Button>
                    <Button type="button" size="sm" variant="outline" disabled={journalReversalDecisionMutation.isPending} onClick={() => {
                      const decisionNotes = promptDecisionReason("reject this reversal");
                      if (decisionNotes) journalReversalDecisionMutation.mutate({ requestId: request.id, approve: false, periodId: null, entryDate: null, decisionNotes });
                    }}>Reject</Button>
                  </div>
                )}
              </div>
            ))}
            {!journalReversalQuery.isLoading && reversalRequests.length === 0 && <p className="text-sm text-slate-500">No reversal requests.</p>}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "student-fees"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Student finance controls</CardTitle>
            <CardDescription>Manage student fee categories and institutional financial holds.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {studentFinanceWorkspaceQuery.error instanceof Error && <ErrorState error={studentFinanceWorkspaceQuery.error.message} />}
            {can("finance.invoices.manage") && (
              <form
                className="grid gap-3 rounded-md border p-4 sm:grid-cols-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const formData = new FormData(event.currentTarget);
                  studentCategoryMutation.mutate({
                    code: String(formData.get("categoryCode") ?? ""),
                    name: String(formData.get("categoryName") ?? ""),
                    description: String(formData.get("categoryDescription") ?? ""),
                  });
                  event.currentTarget.reset();
                }}
              >
                <div><Label>Category code</Label><Input name="categoryCode" required maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,31}" /></div>
                <div><Label>Category name</Label><Input name="categoryName" required minLength={2} maxLength={120} /></div>
                <div><Label>Description</Label><Input name="categoryDescription" maxLength={500} /></div>
                <div className="flex items-end"><Button type="submit" disabled={studentCategoryMutation.isPending}>Add fee category</Button></div>
              </form>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              {(studentFinanceWorkspaceQuery.data?.categories ?? []).map((category) => (
                <div key={category.id} className="rounded-md border p-3 text-xs">
                  <p className="font-mono font-semibold">{category.code}</p>
                  <p>{category.name}</p>
                  {category.description && <p className="text-slate-500">{category.description}</p>}
                </div>
              ))}
            </div>

            {can("finance.invoices.manage") && (
              <form
                className="grid gap-3 rounded-md border p-4 sm:grid-cols-4"
                onSubmit={(event) => {
                  event.preventDefault();
                  const formData = new FormData(event.currentTarget);
                  financialHoldMutation.mutate({
                    studentId: String(formData.get("holdStudentId") ?? ""),
                    holdType: String(formData.get("holdType") ?? "general") as "registration" | "exam" | "graduation" | "certificate" | "accommodation" | "general",
                    reason: String(formData.get("holdReason") ?? ""),
                  });
                  event.currentTarget.reset();
                }}
              >
                <div><Label>Student</Label><Select name="holdStudentId" required><option value="">Select student...</option>{(studentsQuery.data ?? []).map((student) => <option key={student.id} value={student.id}>{student.admission_number} · {student.first_name} {student.last_name}</option>)}</Select></div>
                <div><Label>Hold type</Label><Select name="holdType" defaultValue="general"><option value="registration">Registration</option><option value="exam">Exam</option><option value="graduation">Graduation</option><option value="certificate">Certificate</option><option value="accommodation">Accommodation</option><option value="general">General</option></Select></div>
                <div><Label>Reason</Label><Input name="holdReason" required minLength={3} maxLength={500} /></div>
                <div className="flex items-end"><Button type="submit" disabled={financialHoldMutation.isPending}>Place hold</Button></div>
              </form>
            )}

            {(studentFinanceWorkspaceQuery.data?.holds ?? []).filter((hold) => hold.status === "active").map((hold) => (
              <div key={hold.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3 text-xs">
                <div><p className="font-semibold">{hold.hold_type}</p><p>{hold.reason}</p></div>
                {can("finance.accounting.manage") && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={releaseHoldMutation.isPending}
                    onClick={() => {
                      const reason = window.prompt("Enter the financial hold release reason:");
                      if (reason) releaseHoldMutation.mutate({ holdId: hold.id, reason });
                    }}
                  >
                    Release hold
                  </Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Student debtors & arrears</CardTitle>
            <CardDescription>Outstanding and overdue balances with active financial-hold counts.</CardDescription>
          </CardHeader>
          <CardContent>
            {arrearsQuery.isLoading ? <LoadingState /> : (
              <DataTable
                data={arrearsRows}
                columns={arrearsColumns}
                exportFilename="student-arrears.csv"
                pageSize={8}
                searchPlaceholder="Search debtors..."
              />
            )}
            {arrearsQuery.error instanceof Error && <ErrorState error={arrearsQuery.error.message} />}
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "accounting"} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Financial reports</CardTitle>
            <CardDescription>Posted-ledger reports filtered by accounting period.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {generalLedgerQuery.error instanceof Error && <ErrorState error={generalLedgerQuery.error.message} />}
            {incomeAndExpenditureQuery.error instanceof Error && <ErrorState error={incomeAndExpenditureQuery.error.message} />}
            {balanceSheetQuery.error instanceof Error && <ErrorState error={balanceSheetQuery.error.message} />}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>General ledger account</Label>
                <Select value={selectedLedgerAccountId} onChange={(event) => setSelectedLedgerAccountId(event.target.value)}>
                  <option value="">All accounts</option>
                  {(accountingWorkspaceQuery.data?.accounts ?? []).map((account) => (
                    <option key={account.id} value={account.id}>{account.code} · {account.name}</option>
                  ))}
                </Select>
              </div>
              <div>
                <Label>Report period</Label>
                <Select value={selectedPeriodId} onChange={(event) => setSelectedPeriodId(event.target.value)}>
                  <option value="">All posted periods</option>
                  {(accountingWorkspaceQuery.data?.periods ?? []).map((period) => (
                    <option key={period.id} value={period.id}>{period.year_name} · {period.name}</option>
                  ))}
                </Select>
              </div>
            </div>

            {generalLedgerQuery.isLoading ? <LoadingState /> : (
              <div>
                <h3 className="mb-2 text-sm font-semibold">General ledger</h3>
                <DataTable
                  data={generalLedgerRows}
                  columns={generalLedgerColumns}
                  exportFilename="general-ledger.csv"
                  pageSize={8}
                  searchPlaceholder="Search journal ledger..."
                />
              </div>
            )}

            {cashFlowQuery.isLoading ? <LoadingState /> : (() => {
              const cashFlow = cashFlowQuery.data;
              if (!cashFlow) return <p className="text-xs text-slate-500">No cash flow data.</p>;
              return (
                <div className="grid gap-3 rounded-md border p-4 sm:grid-cols-4">
                  <div><p className="text-xs text-slate-500">Operating</p><p className="font-semibold">{formatKes(Number(cashFlow.operating_cash_kes))}</p></div>
                  <div><p className="text-xs text-slate-500">Investing</p><p className="font-semibold">{formatKes(Number(cashFlow.investing_cash_kes))}</p></div>
                  <div><p className="text-xs text-slate-500">Financing</p><p className="font-semibold">{formatKes(Number(cashFlow.financing_cash_kes))}</p></div>
                  <div><p className="text-xs text-slate-500">Net cash change</p><p className="font-bold">{formatKes(Number(cashFlow.net_cash_change_kes))}</p></div>
                </div>
              );
            })()}

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-md border p-4">
                <h3 className="mb-3 text-sm font-semibold">Income and expenditure</h3>
                {incomeAndExpenditureQuery.isLoading ? <LoadingState /> : (() => {
                  const statement = incomeAndExpenditureQuery.data;
                  if (!statement) return <p className="text-xs text-slate-500">No statement data.</p>;
                  return (
                    <div className="space-y-2 text-xs">
                      <p className="font-medium">Income</p>
                      {statement.income.map((row) => (
                        <div key={row.account_id} className="flex justify-between gap-3">
                          <span>{row.account_code} · {row.account_name}</span>
                          <span>{formatKes(Number(row.amount_kes))}</span>
                        </div>
                      ))}
                      <p className="font-medium pt-2">Expenditure</p>
                      {statement.expenditure.map((row) => (
                        <div key={row.account_id} className="flex justify-between gap-3">
                          <span>{row.account_code} · {row.account_name}</span>
                          <span>{formatKes(Number(row.amount_kes))}</span>
                        </div>
                      ))}
                      <div className="mt-3 border-t pt-2 space-y-1">
                        <div className="flex justify-between font-semibold"><span>Total income</span><span>{formatKes(Number(statement.total_income_kes))}</span></div>
                        <div className="flex justify-between font-semibold"><span>Total expenditure</span><span>{formatKes(Number(statement.total_expenditure_kes))}</span></div>
                        <div className="flex justify-between font-bold"><span>Surplus / (deficit)</span><span>{formatKes(Number(statement.surplus_or_deficit_kes))}</span></div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="rounded-md border p-4">
                <h3 className="mb-3 text-sm font-semibold">Balance sheet</h3>
                {balanceSheetQuery.isLoading ? <LoadingState /> : (() => {
                  const sheet = balanceSheetQuery.data;
                  if (!sheet) return <p className="text-xs text-slate-500">No balance-sheet data.</p>;
                  return (
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between"><span>Total assets</span><span className="font-semibold">{formatKes(Number(sheet.total_assets_kes))}</span></div>
                      <div className="flex justify-between"><span>Total liabilities</span><span className="font-semibold">{formatKes(Number(sheet.total_liabilities_kes))}</span></div>
                      <div className="flex justify-between"><span>Equity</span><span className="font-semibold">{formatKes(Number(sheet.total_equity_kes))}</span></div>
                      <div className="mt-3 flex justify-between border-t pt-2 font-bold"><span>Liabilities and equity</span><span>{formatKes(Number(sheet.liabilities_and_equity_kes))}</span></div>
                    </div>
                  );
                })()}
              </div>
            </div>
          </CardContent>
        </Card>
        </section>

        <section hidden={activeWorkspace !== "overview"}>
        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Total Fees Billed" value={formatKes(summary.totalInvoiced)} icon={<Receipt className="h-4 w-4" />} />
          <KpiCard title="Verified Collections" value={formatKes(summary.totalPaid)} icon={<Wallet className="h-4 w-4" />} />
          <KpiCard title="Outstanding Receivables" value={formatKes(summary.balance)} icon={<Smartphone className="h-4 w-4" />} />
        </div>
        </section>

        <section hidden={activeWorkspace !== "student-fees"} className="space-y-6">
        {can("finance.invoices.manage") && (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Initiate M-Pesa Daraja STK Push</CardTitle>
                <CardDescription>
                  Server-side Daraja initiation; student balances update only upon verified callback.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={mpesaForm.handleSubmit((v) => stkMutation.mutate(v))} className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-3">
                    <Label>Student</Label>
                    <Select {...mpesaForm.register("student_id")}>
                      <option value="">Select student...</option>
                      {(studentsQuery.data ?? []).map((s) => (
                        <option key={s.id} value={s.id}>{s.admission_number} — {s.first_name} {s.last_name}</option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Label>M-Pesa Phone (07XXXXXXXX / 2547XXXXXXXX)</Label>
                    <Input {...mpesaForm.register("phone_number")} placeholder="0712345678" />
                  </div>
                  <div>
                    <Label>Amount (KES)</Label>
                    <Input type="number" {...mpesaForm.register("amount_kes")} placeholder="5000" />
                  </div>
                  <div className="sm:col-span-3">
                    <Label>Collection method</Label>
                    <Select {...mpesaForm.register("payment_method")}>
                      <option value="paybill">PayBill</option>
                      <option value="buygoods">Buy Goods</option>
                    </Select>
                  </div>
                  <div className="sm:col-span-3">
                    <Button type="submit" disabled={stkMutation.isPending}>Send STK Push</Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Record HELB / Bursary / Bank Deposit</CardTitle>
                <CardDescription>Allocates payment across open invoices and posts double-entry GL journal.</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={manualForm.handleSubmit((v) => manualMutation.mutate(v))} className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Label>Student</Label>
                    <Select {...manualForm.register("student_id")}>
                      <option value="">Select student...</option>
                      {(studentsQuery.data ?? []).map((s) => (
                        <option key={s.id} value={s.id}>{s.admission_number} — {s.first_name} {s.last_name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Funding Channel</Label>
                    <Select {...manualForm.register("channel")}>
                      <option value="helb">HELB Disbursement</option>
                      <option value="bursary">CDF / County Bursary</option>
                      <option value="sponsor">Sponsor / NGO</option>
                      <option value="bank_deposit">Bank Slip</option>
                      <option value="cash_office">Cash Office</option>
                    </Select>
                  </div>
                  <div>
                    <Label>Reference No.</Label>
                    <Input {...manualForm.register("external_receipt")} placeholder="HELB-2026-8812" />
                  </div>
                  <div>
                    <Label>Amount (KES)</Label>
                    <Input type="number" {...manualForm.register("amount_kes")} placeholder="15000" />
                  </div>
                  <div className="flex items-end">
                    <Button type="submit" disabled={manualMutation.isPending}>Post & Allocate Payment</Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>
        )}

        {(invoicesQuery.isLoading || paymentsQuery.isLoading) ? (
          <LoadingState />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Student Invoices</CardTitle></CardHeader>
              <CardContent><DataTable data={invoices} columns={invoiceCols} exportFilename="student-invoices.csv" pageSize={6} /></CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Verified Payments & Receipts</CardTitle></CardHeader>
              <CardContent><DataTable data={payments} columns={paymentCols} exportFilename="student-payments.csv" pageSize={6} /></CardContent>
            </Card>
          </div>
        )}
        </section>
      </div>
    </ModuleGate>
  );
}
