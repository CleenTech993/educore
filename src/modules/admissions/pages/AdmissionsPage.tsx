import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Clock, CreditCard, FileDown, Smartphone, UserPlus } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { generateAdmissionLetterPdf, openPdfDocumentInNewTab } from "../../../core/integrations/documentPdfService";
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
import { listIntakes, listProgrammes } from "../../academics/services/academicsService";
import { initiateMpesaStkPush } from "../../finance/services/financeService";
import type { MpesaPaymentMethod } from "../../institutions/services/mpesaConfigService";
import {
  listAdmissionApplications,
  recordAdmissionFeePayment,
  submitOnlineApplication,
  submitAdmissionApplicationForApproval,
  updateApplicationWorkflowStatus,
  type AdmissionApplicationRow,
} from "../services/admissionsService";

const applySchema = z.object({
  intake_id: z.string().uuid(),
  first_choice_programme_id: z.string().uuid(),
  first_name: z.string().min(2),
  last_name: z.string().min(2),
  gender: z.enum(["male", "female", "other"]),
  date_of_birth: z.string().min(8),
  national_id_or_birth_cert: z.string().min(5),
  email: z.string().email(),
  phone: z.string().min(9),
  county: z.string().min(2),
  guardian_name: z.string().min(3),
  guardian_phone: z.string().min(9),
  guardian_relationship: z.string().min(2),
  previous_school: z.string().optional(),
  kcse_index_number: z.string().optional(),
  kcse_mean_grade: z.string().optional(),
});

export function AdmissionsPage() {
  const { session, can } = useAuth();
  const membership = session?.activeMembership;
  const tenantId = membership?.tenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [feeApplicationId, setFeeApplicationId] = useState<string | null>(null);
  const [feePhone, setFeePhone] = useState("");
  const [feeMpesaMethod, setFeeMpesaMethod] = useState<MpesaPaymentMethod>("paybill");
  const [feePaymentMethod, setFeePaymentMethod] = useState<"bank_deposit" | "helb" | "bursary" | "sponsor">("bank_deposit");
  const [feeExternalReference, setFeeExternalReference] = useState("");

  const appsQuery = useQuery({ queryKey: ["admissions", tenantId], queryFn: () => listAdmissionApplications(tenantId), enabled: Boolean(tenantId) });
  const progsQuery = useQuery({ queryKey: ["programmes", tenantId], queryFn: () => listProgrammes(tenantId), enabled: Boolean(tenantId) });
  const intakesQuery = useQuery({ queryKey: ["intakes", tenantId], queryFn: () => listIntakes(tenantId), enabled: Boolean(tenantId) });

  const form = useForm<z.infer<typeof applySchema>>({
    resolver: zodResolver(applySchema),
    defaultValues: { gender: "male", guardian_relationship: "Parent" },
  });

  const submitMutation = useMutation({
    mutationFn: (vals: z.infer<typeof applySchema>) =>
      submitOnlineApplication(membership!.institution.code, { ...vals, tenant_id: tenantId }),
    onSuccess: (created) => {
      setFeedback(`Application ${created.application_number} submitted.`);
      setActionError(null);
      setShowForm(false);
      form.reset();
      void queryClient.invalidateQueries({ queryKey: ["admissions", tenantId] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : "Failed to submit application"),
  });

  const workflowMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "under_verification" | "departmental_review" | "waitlisted" }) =>
      updateApplicationWorkflowStatus(tenantId, id, status),
    onSuccess: () => {
      setFeedback("Application workflow stage updated.");
      void queryClient.invalidateQueries({ queryKey: ["admissions", tenantId] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : "Failed to update status"),
  });

  const approvalMutation = useMutation({
    mutationFn: (app: AdmissionApplicationRow) =>
      submitAdmissionApplicationForApproval(tenantId, app.id),
    onSuccess: () => {
      setFeedback("Application submitted for sequential admission approval.");
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["admissions", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["institution-workflow-inbox", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["my-institution-workflow-requests", tenantId] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : "Failed to submit admission approval"),
  });

  const admissionFeeStkMutation = useMutation({
    mutationFn: (params: { application: AdmissionApplicationRow; phone: string; paymentMethod: MpesaPaymentMethod }) =>
      initiateMpesaStkPush({
        tenantId,
        applicationId: params.application.id,
        phoneNumber: params.phone,
        amountKes: Number(params.application.admission_fee_amount_kes),
        accountReference: params.application.application_number,
        paymentMethod: params.paymentMethod,
      }),
    onSuccess: (result) => {
      setActionError(null);
      setFeedback(result.message);
      void queryClient.invalidateQueries({ queryKey: ["admissions", tenantId] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : "Failed to initiate admission-fee STK payment"),
  });

  const admissionFeeRecordMutation = useMutation({
    mutationFn: (params: { application: AdmissionApplicationRow; paymentMethod: "bank_deposit" | "helb" | "bursary" | "sponsor"; externalReference: string }) =>
      recordAdmissionFeePayment({
        tenantId,
        applicationId: params.application.id,
        paymentMethod: params.paymentMethod,
        externalReference: params.externalReference,
      }),
    onSuccess: (result) => {
      setActionError(null);
      setFeedback(
        result.admissionNumber
          ? `Verified admission fee recorded. Admission number ${result.admissionNumber} issued.`
          : "Verified admission fee recorded. The admission number will be issued after final admission approval."
      );
      setFeeExternalReference("");
      void queryClient.invalidateQueries({ queryKey: ["admissions", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["students", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["invoices", tenantId] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : "Failed to record admission fee payment"),
  });

  const handleDownloadAdmissionLetter = (app: AdmissionApplicationRow) => {
    if (!membership) return;
    const prog = progsQuery.data?.find((p) => p.id === (app.admitted_programme_id ?? app.first_choice_programme_id));
    const intake = intakesQuery.data?.find((i) => i.id === app.intake_id);
    setActionError(null);
    openPdfDocumentInNewTab(() => generateAdmissionLetterPdf({
      institution: membership.institution,
      applicantName: `${app.first_name} ${app.last_name}`,
      admissionNumber: app.student_admission_number ?? app.application_number,
      programmeName: prog?.name ?? "TVET Programme",
      intakeName: intake?.name ?? "Current Intake",
      reportingDate: intake?.reporting_date ?? new Date().toISOString().slice(0, 10),
      referenceNumber: `${membership.institution.code}/ADM/${app.application_number}`,
    }), setActionError);
  };

  const apps = appsQuery.data ?? [];
  const feeApplication = apps.find((application) => application.id === feeApplicationId) ?? null;
  const columns: ColumnDef<AdmissionApplicationRow>[] = [
    { key: "appNo", header: "App No.", render: (a) => <span className="font-mono text-xs font-semibold">{a.application_number}</span>, exportValue: (a) => a.application_number },
    { key: "name", header: "Applicant", render: (a) => `${a.first_name} ${a.last_name}`, exportValue: (a) => `${a.first_name} ${a.last_name}` },
    { key: "admissionNo", header: "Admission No.", render: (a) => a.student_admission_number ?? "Not issued", exportValue: (a) => a.student_admission_number ?? "" },
    {
      key: "admissionFee",
      header: "Admission Fee",
      render: (a) => !a.admission_fee_required
        ? "Not required"
        : <span>{formatKes(Number(a.admission_fee_amount_kes))}<span className="block text-xs text-slate-500">{a.admission_fee_paid ? `Paid · ${a.admission_fee_payment_method ?? "verified"}` : "Payment due"}</span></span>,
      exportValue: (a) => a.admission_fee_required ? `${a.admission_fee_amount_kes} ${a.admission_fee_paid ? "paid" : "due"}` : "not required",
    },
    { key: "kcse", header: "KCSE", render: (a) => a.kcse_mean_grade ?? "-", exportValue: (a) => a.kcse_mean_grade ?? "" },
    {
      key: "prog",
      header: "Programme",
      render: (a) => progsQuery.data?.find((p) => p.id === a.first_choice_programme_id)?.code ?? "-",
      exportValue: (a) => progsQuery.data?.find((p) => p.id === a.first_choice_programme_id)?.name ?? "",
    },
    {
      key: "status",
      header: "Status",
      render: (a) => (
        <Badge
          tone={
            a.status === "enrolled" || a.status === "approved"
              ? "success"
              : a.status === "rejected"
              ? "danger"
              : "warning"
          }
        >
          {a.status.replace(/_/g, " ")}
        </Badge>
      ),
      exportValue: (a) => a.status,
    },
    {
      key: "approval",
      header: "Approval",
      render: (a) =>
        a.workflow_request_status === "pending"
          ? `Awaiting ${a.current_step_name ?? "approval"}`
          : a.workflow_request_status === "cancelled"
          ? "Approval cancelled"
          : a.workflow_request_status === "rejected"
          ? "Rejected"
          : a.workflow_request_status === "approved"
          ? "Approved"
          : "Not submitted",
    },
    { key: "date", header: "Submitted", render: (a) => formatDateKe(a.submitted_at), exportValue: (a) => a.submitted_at },
    {
      key: "actions",
      header: "Workflow Actions",
      render: (a) => (
        <div className="flex flex-wrap gap-1">
          {a.admission_fee_required &&
            !a.admission_fee_paid &&
            !["enrolled", "rejected", "withdrawn"].includes(a.status) &&
            can("finance.invoices.manage") && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setFeeApplicationId(a.id);
                  setFeePhone(a.phone);
                  setFeeExternalReference("");
                  setActionError(null);
                }}
              >
                <CreditCard className="h-3.5 w-3.5" /> Admission fee
              </Button>
            )}
          {a.status === "submitted" && can("admissions.review") && (
            <Button
              size="sm"
              variant="outline"
              disabled={workflowMutation.isPending}
              onClick={() => workflowMutation.mutate({ id: a.id, status: "departmental_review" })}
            >
              Verify
            </Button>
          )}
          {["submitted", "under_verification", "departmental_review", "waitlisted"].includes(a.status) &&
            can("admissions.approve") &&
            a.workflow_request_status !== "pending" &&
            a.workflow_request_status !== "approved" &&
            a.workflow_request_status !== "rejected" && (
              <Button size="sm" onClick={() => approvalMutation.mutate(a)} disabled={approvalMutation.isPending}>
                Submit for approval
              </Button>
            )}
          {(a.status === "enrolled" || a.status === "approved") && (
            <Button size="sm" variant="outline" onClick={() => handleDownloadAdmissionLetter(a)}>
              <FileDown className="h-3.5 w-3.5" /> Letter
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <ModuleGate moduleCode="admissions" requiredPermission="admissions.read" moduleTitle="Admissions Management">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold">Admissions & Intake Portal</h1>
            <p className="text-xs text-slate-500">
              End-to-end applicant intake, KCSE verification, departmental review, admission approval & automatic student registration.
            </p>
          </div>
          <Button onClick={() => setShowForm((v) => !v)}>
            <UserPlus className="h-4 w-4" />
            {showForm ? "Close Application Form" : "New Application"}
          </Button>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {actionError && <ErrorState error={actionError} />}
        {appsQuery.error instanceof Error && <ErrorState error={appsQuery.error.message} />}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Total Applications" value={apps.length} />
          <KpiCard title="Pending Review" value={apps.filter((a) => ["submitted", "under_verification", "departmental_review"].includes(a.status)).length} icon={<Clock className="h-4 w-4" />} />
          <KpiCard title="Enrolled Students" value={apps.filter((a) => a.status === "enrolled").length} />
          <KpiCard title="Waitlisted / Rejected" value={apps.filter((a) => a.status === "waitlisted" || a.status === "rejected").length} />
        </div>

        {showForm && (
          <Card>
            <CardHeader>
              <CardTitle>Submit Online Admission Application</CardTitle>
              <CardDescription>Creates a verifiable intake application and enforces duplicate ID protection.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={form.handleSubmit((v) => submitMutation.mutate(v))} className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label>Intake</Label>
                  <Select {...form.register("intake_id")}>
                    <option value="">Select intake...</option>
                    {(intakesQuery.data ?? []).map((i) => (
                      <option key={i.id} value={i.id}>{i.name}</option>
                    ))}
                  </Select>
                </div>
                <div className="sm:col-span-2">
                  <Label>Programme First Choice</Label>
                  <Select {...form.register("first_choice_programme_id")}>
                    <option value="">Select programme...</option>
                    {(progsQuery.data ?? []).map((p) => (
                      <option key={p.id} value={p.id}>{p.code} — {p.name} ({p.level})</option>
                    ))}
                  </Select>
                </div>
                <div><Label>First Name</Label><Input {...form.register("first_name")} /></div>
                <div><Label>Last Name</Label><Input {...form.register("last_name")} /></div>
                <div>
                  <Label>Gender</Label>
                  <Select {...form.register("gender")}>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="other">Other</option>
                  </Select>
                </div>
                <div><Label>Date of Birth</Label><Input type="date" {...form.register("date_of_birth")} /></div>
                <div><Label>National ID / Birth Cert No.</Label><Input {...form.register("national_id_or_birth_cert")} /></div>
                <div><Label>County</Label><Input {...form.register("county")} placeholder="Nairobi" /></div>
                <div><Label>Email</Label><Input type="email" {...form.register("email")} /></div>
                <div><Label>Phone</Label><Input {...form.register("phone")} placeholder="+2547..." /></div>
                <div><Label>KCSE Mean Grade</Label><Input {...form.register("kcse_mean_grade")} placeholder="C-" /></div>
                <div><Label>Guardian Name</Label><Input {...form.register("guardian_name")} /></div>
                <div><Label>Guardian Phone</Label><Input {...form.register("guardian_phone")} /></div>
                <div><Label>Relationship</Label><Input {...form.register("guardian_relationship")} /></div>
                <div className="sm:col-span-3">
                  <Button type="submit" disabled={submitMutation.isPending}>Submit Application</Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {appsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Applications Queue</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  data={apps}
                  columns={columns}
                  searchPlaceholder="Search by name, app number, ID..."
                  searchFilter={(a, q) =>
                    `${a.first_name} ${a.last_name} ${a.application_number} ${a.national_id_or_birth_cert}`
                      .toLowerCase()
                      .includes(q)
                  }
                  exportFilename="admission-applications.csv"
                />
              </CardContent>
            </Card>
            {feeApplication && (
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <CreditCard className="h-4 w-4 text-emerald-600" />
                        Admission fee — {feeApplication.application_number}
                      </CardTitle>
                      <CardDescription>
                        {feeApplication.first_name} {feeApplication.last_name} · Amount due {formatKes(Number(feeApplication.admission_fee_amount_kes))}
                      </CardDescription>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={() => setFeeApplicationId(null)}>Close</Button>
                  </div>
                </CardHeader>
                <CardContent className="grid gap-5 lg:grid-cols-2">
                  <div className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                    <h3 className="flex items-center gap-2 text-sm font-semibold"><Smartphone className="h-4 w-4" /> M-Pesa STK</h3>
                    <p className="text-xs text-slate-500">The server charges the configured admission fee and only issues a number after a verified Daraja callback and final approval.</p>
                    <div>
                      <Label htmlFor="admission-fee-phone">Applicant phone</Label>
                      <Input id="admission-fee-phone" value={feePhone} onChange={(event) => setFeePhone(event.target.value)} />
                    </div>
                    <div>
                      <Label htmlFor="admission-fee-mpesa-method">Collection method</Label>
                      <Select id="admission-fee-mpesa-method" value={feeMpesaMethod} onChange={(event) => setFeeMpesaMethod(event.target.value === "buygoods" ? "buygoods" : "paybill")}>
                        <option value="paybill">PayBill</option>
                        <option value="buygoods">Buy Goods</option>
                      </Select>
                    </div>
                    <Button
                      type="button"
                      disabled={!feePhone.trim() || admissionFeeStkMutation.isPending || feeApplication.admission_fee_paid}
                      onClick={() => admissionFeeStkMutation.mutate({
                        application: feeApplication,
                        phone: feePhone,
                        paymentMethod: feeMpesaMethod,
                      })}
                    >
                      {admissionFeeStkMutation.isPending ? "Sending STK prompt..." : "Send admission-fee STK"}
                    </Button>
                  </div>
                  <div className="space-y-3 rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                    <h3 className="text-sm font-semibold">Record verified non-cash payment</h3>
                    <p className="text-xs text-slate-500">Cash is not accepted. The finance officer records the verified bank, HELB, bursary, or sponsor reference for the full fee.</p>
                    <div>
                      <Label htmlFor="admission-fee-channel">Payment source</Label>
                      <Select id="admission-fee-channel" value={feePaymentMethod} onChange={(event) => {
                        const value = event.target.value;
                        if (value === "helb" || value === "bursary" || value === "sponsor") setFeePaymentMethod(value);
                        else setFeePaymentMethod("bank_deposit");
                      }}>
                        <option value="bank_deposit">Bank deposit/transfer</option>
                        <option value="helb">HELB</option>
                        <option value="bursary">Bursary</option>
                        <option value="sponsor">Sponsor</option>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="admission-fee-reference">Verified receipt/reference</Label>
                      <Input id="admission-fee-reference" value={feeExternalReference} onChange={(event) => setFeeExternalReference(event.target.value)} maxLength={80} />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={!feeExternalReference.trim() || admissionFeeRecordMutation.isPending || feeApplication.admission_fee_paid}
                      onClick={() => admissionFeeRecordMutation.mutate({
                        application: feeApplication,
                        paymentMethod: feePaymentMethod,
                        externalReference: feeExternalReference,
                      })}
                    >
                      {admissionFeeRecordMutation.isPending ? "Recording payment..." : "Record verified payment"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </ModuleGate>
  );
}
