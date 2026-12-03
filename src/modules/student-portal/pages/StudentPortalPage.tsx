import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Award, CheckSquare, CreditCard, FileDown, Smartphone } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { generateFeeReceiptPdf, openPdfDocumentInNewTab } from "../../../core/integrations/documentPdfService";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label } from "../../../shared/components/ui";
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import { initiateMpesaStkPush } from "../../finance/services/financeService";
import { fetchStudentPortalBundle } from "../services/studentPortalService";

export function StudentPortalPage() {
  const { session } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("5000");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ["student-portal", tenantId, session?.userId],
    queryFn: () => fetchStudentPortalBundle(tenantId, session!.userId),
    enabled: Boolean(tenantId && session?.userId),
  });

  const payMutation = useMutation({
    mutationFn: () =>
      initiateMpesaStkPush({
        tenantId,
        studentId: data!.student!.id,
        phoneNumber: phone || data!.student!.phone,
        amountKes: Number(amount),
        accountReference: data!.student!.admission_number,
      }),
    onSuccess: (res) => {
      setErrMsg(null);
      setFeedback(res.message);
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Payment initiation failed"),
  });

  if (isLoading) return <LoadingState message="Loading your student portal..." />;
  if (error) return <ErrorState error={error instanceof Error ? error.message : "Failed to load student portal"} />;

  return (
    <ModuleGate moduleCode="student-portal" moduleTitle="Student Self-Service Portal">
      {!data?.student ? (
        <EmptyState
          title="No Student Profile Linked"
          description="Your user account is not linked to an enrolled student profile in this institution."
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/60 p-4 dark:border-blue-900 dark:bg-blue-950/30">
            <div>
              <p className="text-xs font-semibold uppercase text-blue-800 dark:text-blue-300">Digital Student ID</p>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                {data.student.first_name} {data.student.last_name}
              </h1>
              <p className="font-mono text-xs text-slate-600 dark:text-slate-300">
                Adm No: {data.student.admission_number} • Status: {data.student.status.toUpperCase()}
              </p>
            </div>
            <Badge tone="success">Active Learner</Badge>
          </div>

          {feedback && <SuccessBanner message={feedback} />}
          {errMsg && <ErrorState error={errMsg} />}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard title="Fee Balance" value={formatKes(data.balanceSummary.balance)} subtitle={`Paid: ${formatKes(data.balanceSummary.totalPaid)}`} icon={<CreditCard className="h-4 w-4" />} />
            <KpiCard title="CBET Competency" value={`${data.competencyProgress.completionPct}%`} subtitle={`${data.competencyProgress.competent}/${data.competencyProgress.total} Competent`} icon={<Award className="h-4 w-4" />} />
            <KpiCard title="Attendance" value={`${data.attendanceRatePct}%`} subtitle="Minimum required: 75%" icon={<CheckSquare className="h-4 w-4" />} />
            <KpiCard title="Published Results" value={data.publishedResults.length} subtitle="Verified units" />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Smartphone className="h-4 w-4 text-emerald-600" /> Pay Fees via M-Pesa</CardTitle>
                <CardDescription>Instant STK Push to your Safaricom/Airtel line. Receipts post upon verified callback.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <Label>M-Pesa Phone Number</Label>
                  <Input value={phone || data.student.phone} onChange={(e) => setPhone(e.target.value)} placeholder="07XXXXXXXX" />
                </div>
                <div>
                  <Label>Amount (KES)</Label>
                  <Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </div>
                <Button onClick={() => payMutation.mutate()} disabled={payMutation.isPending}>
                  Initiate M-Pesa STK Push
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Recent Payments & Receipts</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.payments.length === 0 ? (
                  <p className="text-xs text-slate-500">No payments recorded yet.</p>
                ) : (
                  data.payments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between rounded border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                      <div>
                        <p className="font-mono font-semibold">{p.receipt_number}</p>
                        <p className="text-slate-500">{p.funding_source.toUpperCase()} • {formatKes(Number(p.amount_kes))}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const student = data.student;
                          if (!membership || !student) return;
                          setErrMsg(null);
                          openPdfDocumentInNewTab(() => generateFeeReceiptPdf({
                            institution: membership.institution,
                            studentName: `${student.first_name} ${student.last_name}`,
                            admissionNumber: student.admission_number,
                            receiptNumber: p.receipt_number,
                            amountKes: Number(p.amount_kes),
                            channel: p.funding_source,
                            externalRef: p.receipt_number,
                            balanceKes: data.balanceSummary.balance,
                          }), setErrMsg);
                        }}
                      >
                        <FileDown className="h-3.5 w-3.5" /> Receipt
                      </Button>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </ModuleGate>
  );
}
