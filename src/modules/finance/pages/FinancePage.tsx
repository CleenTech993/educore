import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { FileDown, Receipt, Smartphone, Wallet } from "lucide-react";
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
import {
  calculateStudentBalanceSummary,
  initiateMpesaStkPush,
  listInvoices,
  listPayments,
  recordVerifiedNonMpesaPayment,
  type StudentInvoiceRow,
  type StudentPaymentRow,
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

export function FinancePage() {
  const { session, can } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMessage, setErrMessage] = useState<string | null>(null);

  const invoicesQuery = useQuery({ queryKey: ["invoices", tenantId], queryFn: () => listInvoices(tenantId), enabled: Boolean(tenantId) });
  const paymentsQuery = useQuery({ queryKey: ["payments", tenantId], queryFn: () => listPayments(tenantId), enabled: Boolean(tenantId) });
  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });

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

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Total Fees Billed" value={formatKes(summary.totalInvoiced)} icon={<Receipt className="h-4 w-4" />} />
          <KpiCard title="Verified Collections" value={formatKes(summary.totalPaid)} icon={<Wallet className="h-4 w-4" />} />
          <KpiCard title="Outstanding Receivables" value={formatKes(summary.balance)} icon={<Smartphone className="h-4 w-4" />} />
        </div>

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
      </div>
    </ModuleGate>
  );
}
