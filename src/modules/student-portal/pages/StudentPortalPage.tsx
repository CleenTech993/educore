import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Award, CheckSquare, ClipboardList, CreditCard, FileDown, Smartphone } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { generateFeeReceiptPdf, openPdfDocumentInNewTab } from "../../../core/integrations/documentPdfService";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { formatKes } from "../../../shared/utilities/cn";
import { initiateMpesaStkPush } from "../../finance/services/financeService";
import type { MpesaPaymentMethod } from "../../institutions/services/mpesaConfigService";
import { fetchStudentPortalBundle, submitStudentAssignment } from "../services/studentPortalService";
import { createStudentLifecycleRequest, type StudentLifecycleRequestType } from "../../students/services/studentsService";
import { StudentLibraryPanel } from "../../library/components/StudentLibraryPanel";

export function StudentPortalPage() {
  const { session } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState("");
  const [amount, setAmount] = useState("5000");
  const [paymentMethod, setPaymentMethod] = useState<MpesaPaymentMethod>("paybill");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, string>>({});
  const [lifecycleType, setLifecycleType] = useState<StudentLifecycleRequestType>("course_change");
  const [lifecycleTargetId, setLifecycleTargetId] = useState("");
  const [lifecycleReason, setLifecycleReason] = useState("");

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
        paymentMethod,
      }),
    onSuccess: (res) => {
      setErrMsg(null);
      setFeedback(res.message);
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Payment initiation failed"),
  });
  const assignmentMutation = useMutation({
    mutationFn: ({ assignmentId }: { assignmentId: string }) =>
      submitStudentAssignment({
        tenantId,
        assignmentId,
        submissionText: assignmentDrafts[assignmentId] ?? "",
      }),
    onSuccess: () => {
      setErrMsg(null);
      setFeedback("Assignment submitted successfully.");
      void queryClient.invalidateQueries({ queryKey: ["student-portal", tenantId, session?.userId] });
    },
    onError: (submissionError) =>
      setErrMsg(submissionError instanceof Error ? submissionError.message : "Assignment submission failed."),
  });
  const lifecycleMutation = useMutation({
    mutationFn: () => createStudentLifecycleRequest({
      tenantId,
      studentId: data!.student!.id,
      requestType: lifecycleType,
      targetProgrammeId: lifecycleType === "course_change" ? lifecycleTargetId : null,
      targetCampusId: lifecycleType === "campus_transfer" ? lifecycleTargetId : null,
      reason: lifecycleReason,
    }),
    onSuccess: () => {
      setErrMsg(null);
      setLifecycleTargetId("");
      setLifecycleReason("");
      setFeedback("Your lifecycle request was submitted for review.");
      void queryClient.invalidateQueries({ queryKey: ["student-portal", tenantId, session?.userId] });
    },
    onError: (requestError) =>
      setErrMsg(requestError instanceof Error ? requestError.message : "Lifecycle request submission failed."),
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

          <StudentLibraryPanel tenantId={tenantId} />

          <Card>
            <CardHeader>
              <CardTitle>Programme and student status requests</CardTitle>
              <CardDescription>Submit programme changes, campus transfers, deferments, resumptions or withdrawals for official review.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.lifecycleRequests.filter((request) => request.status === "pending" || request.status === "hod_reviewed").length > 0 ? (
                <p className="text-sm text-amber-700">You already have an unresolved lifecycle request. It must be decided before another request can be submitted.</p>
              ) : (
                <>
                  <div>
                    <Label>Request type</Label>
                    <Select
                      value={lifecycleType}
                      onChange={(event) => {
                        setLifecycleType(event.target.value as StudentLifecycleRequestType);
                        setLifecycleTargetId("");
                      }}
                    >
                      <option value="course_change">Change programme/course</option>
                      <option value="campus_transfer">Transfer campus</option>
                      <option value="deferment">Defer studies</option>
                      <option value="resumption">Resume studies</option>
                      <option value="withdrawal">Withdraw</option>
                    </Select>
                  </div>
                  {(lifecycleType === "course_change" || lifecycleType === "campus_transfer") && (
                    <div>
                      <Label>{lifecycleType === "course_change" ? "New programme" : "New campus"}</Label>
                      <Select value={lifecycleTargetId} onChange={(event) => setLifecycleTargetId(event.target.value)}>
                        <option value="">Select {lifecycleType === "course_change" ? "programme" : "campus"}</option>
                        {data.lifecycleOptions
                          .filter((option) => option.option_type === (lifecycleType === "course_change" ? "programme" : "campus"))
                          .map((option) => (
                            <option key={option.id} value={option.id}>{option.code} - {option.name}</option>
                          ))}
                      </Select>
                    </div>
                  )}
                  <div>
                    <Label htmlFor="lifecycle-request-reason">Reason</Label>
                    <textarea
                      id="lifecycle-request-reason"
                      maxLength={1000}
                      rows={3}
                      className="flex w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      value={lifecycleReason}
                      onChange={(event) => setLifecycleReason(event.target.value)}
                      placeholder="Explain the reason for this request"
                    />
                  </div>
                  <Button
                    disabled={
                      lifecycleMutation.isPending
                      || lifecycleReason.trim().length < 10
                      || ((lifecycleType === "course_change" || lifecycleType === "campus_transfer") && !lifecycleTargetId)
                    }
                    onClick={() => lifecycleMutation.mutate()}
                  >
                    Submit request
                  </Button>
                </>
              )}
              {data.lifecycleRequests.length > 0 && (
                <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                  {data.lifecycleRequests.slice(0, 5).map((request) => (
                    <div key={request.id} className="flex flex-wrap items-start justify-between gap-2 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                      <div>
                        <p className="font-medium">{request.request_type.replace(/_/g, " ")}</p>
                        <p className="text-slate-500">{request.reason}</p>
                        {request.decision_notes && <p className="mt-1 text-slate-600 dark:text-slate-300">Decision: {request.decision_notes}</p>}
                      </div>
                      <Badge tone={request.status === "approved" ? "success" : request.status === "rejected" ? "danger" : "warning"}>{request.status}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Smartphone className="h-4 w-4 text-emerald-600" /> Pay Fees via M-Pesa</CardTitle>
                <CardDescription>Choose your school&apos;s collection method. Receipts post upon verified callback.</CardDescription>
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
                <div>
                  <Label>Collection method</Label>
                  <Select
                    value={paymentMethod}
                    onChange={(event) => setPaymentMethod(event.target.value === "buygoods" ? "buygoods" : "paybill")}
                  >
                    <option value="paybill">PayBill</option>
                    <option value="buygoods">Buy Goods</option>
                  </Select>
                </div>
                <Button onClick={() => payMutation.mutate()} disabled={payMutation.isPending}>
                  Initiate M-Pesa STK Push
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Fee Statement</CardTitle>
                <CardDescription>Invoices, payments, and current balances.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {data.invoices.length === 0 ? (
                  <p className="text-xs text-slate-500">No fee invoices issued.</p>
                ) : (
                  data.invoices.map((invoice) => (
                    <div key={invoice.id} className="rounded border border-slate-200 p-2.5 text-xs dark:border-slate-800">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono font-semibold">{invoice.invoice_number}</p>
                          {data.invoiceItems
                            .filter((item) => item.invoice_id === invoice.id)
                            .map((item) => (
                              <p key={`${invoice.id}-${item.description}`} className="text-slate-500">{item.description}</p>
                            ))}
                        </div>
                        <Badge tone={invoice.status === "paid" ? "success" : "warning"}>{invoice.status}</Badge>
                      </div>
                      <p className="mt-1 text-slate-600 dark:text-slate-300">
                        Billed {formatKes(Number(invoice.total_amount_kes))} · Paid {formatKes(Number(invoice.paid_amount_kes))} · Balance {formatKes(Number(invoice.balance_kes))}
                      </p>
                    </div>
                  ))
                )}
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

          <Card>
            <CardHeader>
              <CardTitle>Learning materials</CardTitle>
              <CardDescription>Resources published for your currently registered units.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {data.learningMaterials.filter((material) => material.external_url || material.download_url).length === 0 ? (
                <p className="text-sm text-slate-500">No linked learning materials are available.</p>
              ) : (
                data.learningMaterials.filter((material) => material.external_url || material.download_url).map((material) => (
                  <div key={material.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-3 dark:border-slate-800">
                    <div>
                      <p className="font-medium">{material.title}</p>
                      <p className="text-xs text-slate-500">{material.material_type.replace(/_/g, " ")} · Published {new Date(material.created_at).toLocaleDateString()}</p>
                    </div>
                    <a
                      className="inline-flex h-8 items-center rounded-md border border-slate-300 px-3 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
                      href={material.external_url ?? material.download_url ?? undefined}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Open resource
                    </a>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><ClipboardList className="h-4 w-4" /> Learning assignments</CardTitle>
              <CardDescription>Assignments for your registered units, submission status, marks and trainer feedback.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.assignments.length === 0 ? (
                <p className="text-sm text-slate-500">No assignments are available for your registered units.</p>
              ) : (
                data.assignments.map((assignment) => {
                  const submission = data.assignmentSubmissions.find((item) => item.assignment_id === assignment.id);
                  const isPastDue = new Date(assignment.due_at).getTime() < Date.now();
                  const alreadyGraded = submission?.score !== null && submission?.score !== undefined;
                  return (
                    <div key={assignment.id} className="rounded border border-slate-200 p-3 dark:border-slate-800">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="font-semibold">{assignment.title}</h3>
                          <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600 dark:text-slate-300">{assignment.instructions}</p>
                          <p className="mt-1 text-xs text-slate-500">Due {new Date(assignment.due_at).toLocaleString()} · Max score {assignment.max_score}</p>
                        </div>
                        {submission && <Badge tone={alreadyGraded ? "success" : "info"}>{alreadyGraded ? `${submission.score}/${assignment.max_score}` : "Submitted"}</Badge>}
                      </div>
                      {submission?.feedback && <p className="mt-2 text-xs text-slate-600">Trainer feedback: {submission.feedback}</p>}
                      {!alreadyGraded && !isPastDue && (
                        <div className="mt-3 space-y-2">
                          <Label htmlFor={`assignment-${assignment.id}`}>Your submission</Label>
                          <textarea
                            id={`assignment-${assignment.id}`}
                            maxLength={20000}
                            rows={4}
                            className="flex w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                            value={assignmentDrafts[assignment.id] ?? submission?.submission_text ?? ""}
                            onChange={(event) => setAssignmentDrafts((current) => ({ ...current, [assignment.id]: event.target.value }))}
                            placeholder="Enter your response or work summary"
                          />
                          <Button
                            size="sm"
                            disabled={assignmentMutation.isPending || !(assignmentDrafts[assignment.id] ?? submission?.submission_text ?? "").trim()}
                            onClick={() => assignmentMutation.mutate({ assignmentId: assignment.id })}
                          >
                            {submission ? "Resubmit assignment" : "Submit assignment"}
                          </Button>
                        </div>
                      )}
                      {isPastDue && !submission && <p className="mt-2 text-xs text-amber-700">Submission deadline has passed.</p>}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </ModuleGate>
  );
}
