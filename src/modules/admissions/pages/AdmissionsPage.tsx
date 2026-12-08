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
  detectAdmissionDuplicates,
  getApplicationDocumentUrl,
  listAdmissionOffers,
  listApplicationDocuments,
  listAdmissionApplications,
  listAdmissionSelectionRecords,
  recordAdmissionSelection,
  recordAdmissionFeePayment,
  reviewApplicationDocument,
  submitOnlineApplication,
  submitAdmissionApplicationForApproval,
  updateApplicationWorkflowStatus,
  type AdmissionApplicationDocumentRow,
  type AdmissionApplicationRow,
  type AdmissionDuplicateRow,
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
  const [documentsApplicationId, setDocumentsApplicationId] = useState<string | null>(null);
  const [documentReviewReason, setDocumentReviewReason] = useState("");
  const [feePhone, setFeePhone] = useState("");
  const [feeMpesaMethod, setFeeMpesaMethod] = useState<MpesaPaymentMethod>("paybill");
  const [feePaymentMethod, setFeePaymentMethod] = useState<"bank_deposit" | "helb" | "bursary" | "sponsor">("bank_deposit");
  const [feeExternalReference, setFeeExternalReference] = useState("");
  const [selectionApplicationId, setSelectionApplicationId] = useState<string | null>(null);
  const [selectionProgrammeId, setSelectionProgrammeId] = useState("");
  const [selectionRecommendation, setSelectionRecommendation] = useState<"offer" | "waitlist" | "reject">("offer");
  const [selectionScore, setSelectionScore] = useState("");
  const [selectionRationale, setSelectionRationale] = useState("");
  const [selectionCommitteeMembers, setSelectionCommitteeMembers] = useState("");
  const [selectionConflicts, setSelectionConflicts] = useState("");
  const [channelFilter, setChannelFilter] = useState<"ALL" | "ONLINE" | "WALK_IN">("ALL");
  const [duplicateMatches, setDuplicateMatches] = useState<AdmissionDuplicateRow[]>([]);

  const appsQuery = useQuery({ queryKey: ["admissions", tenantId], queryFn: () => listAdmissionApplications(tenantId), enabled: Boolean(tenantId) });
  const offersQuery = useQuery({ queryKey: ["admission-offers", tenantId], queryFn: () => listAdmissionOffers(tenantId), enabled: Boolean(tenantId) });
  const progsQuery = useQuery({ queryKey: ["programmes", tenantId], queryFn: () => listProgrammes(tenantId), enabled: Boolean(tenantId) });
  const intakesQuery = useQuery({ queryKey: ["intakes", tenantId], queryFn: () => listIntakes(tenantId), enabled: Boolean(tenantId) });
  const documentsQuery = useQuery({
    queryKey: ["admission-documents", tenantId, documentsApplicationId],
    queryFn: () => listApplicationDocuments(tenantId, documentsApplicationId!),
    enabled: Boolean(tenantId && documentsApplicationId),
  });

  const form = useForm<z.infer<typeof applySchema>>({
    resolver: zodResolver(applySchema),
    defaultValues: { gender: "male", guardian_relationship: "Parent" },
  });

  const submitMutation = useMutation({
    mutationFn: async (vals: z.infer<typeof applySchema>) => {
      const matches = await detectAdmissionDuplicates({
        tenantId,
        nationalId: vals.national_id_or_birth_cert,
        phone: vals.phone,
        email: vals.email,
        kcseIndex: vals.kcse_index_number,
      });
      setDuplicateMatches(matches);
      if (matches.length > 0) {
        throw new Error("Possible duplicate applicant found. Review the existing application record before continuing.");
      }
      return submitOnlineApplication(membership!.institution.code, { ...vals, tenant_id: tenantId });
    },
    onSuccess: (created) => {
      setFeedback(`Application ${created.application_number} submitted.`);
      setActionError(null);
      setDuplicateMatches([]);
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

  const selectionMutation = useMutation({
    mutationFn: () => {
      if (!selectionApplicationId) throw new Error("Select an application before recording a selection decision.");
      return recordAdmissionSelection({
        tenantId,
        applicationId: selectionApplicationId,
        programmeId: selectionProgrammeId,
        recommendation: selectionRecommendation,
        meritScore: selectionScore.trim() ? Number(selectionScore) : null,
        rationale: selectionRationale,
        committeeMembers: selectionCommitteeMembers.split(/\r?\n/).map((name) => name.trim()).filter(Boolean),
        conflictDeclarations: selectionConflicts.split(/\r?\n/).map((declaration) => declaration.trim()).filter(Boolean),
      });
    },
    onSuccess: async () => {
      setActionError(null);
      setFeedback("Admission selection recommendation recorded with committee and conflict declarations.");
      setSelectionApplicationId(null);
      setSelectionRationale("");
      setSelectionCommitteeMembers("");
      setSelectionConflicts("");
      setSelectionScore("");
      await queryClient.invalidateQueries({ queryKey: ["admissions", tenantId] });
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : "Could not record the selection decision."),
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
          : "Verified admission fee recorded. The admission number is issued after the applicant accepts an approved offer."
      );
      setFeeExternalReference("");
      void queryClient.invalidateQueries({ queryKey: ["admissions", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["students", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["invoices", tenantId] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : "Failed to record admission fee payment"),
  });

  const documentReviewMutation = useMutation({
    mutationFn: (params: { documentId: string; verified: boolean }) =>
      reviewApplicationDocument({
        tenantId,
        documentId: params.documentId,
        verified: params.verified,
        rejectionReason: documentReviewReason,
      }),
    onSuccess: async (_result, params) => {
      setActionError(null);
      setFeedback(params.verified ? "Application document verified." : "Document returned with a replacement reason.");
      setDocumentReviewReason("");
      await queryClient.invalidateQueries({ queryKey: ["admission-documents", tenantId, documentsApplicationId] });
    },
    onError: (error) => setActionError(error instanceof Error ? error.message : "Failed to review application document"),
  });

  const handleOpenApplicationDocument = async (document: AdmissionApplicationDocumentRow) => {
    const popup = window.open("about:blank", "_blank");
    if (!popup) {
      setActionError("Allow pop-ups to open the private application document.");
      return;
    }
    try {
      setActionError(null);
      const url = await getApplicationDocumentUrl(tenantId, document.storage_path);
      popup.location.replace(url);
    } catch (error) {
      popup.close();
      setActionError(error instanceof Error ? error.message : "Could not open application document");
    }
  };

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

  const allApps = appsQuery.data ?? [];
  const apps = channelFilter === "ALL"
    ? allApps
    : allApps.filter((application) => (application.application_channel ?? "ONLINE") === channelFilter);
  const selectionApplication = apps.find((application) => application.id === selectionApplicationId) ?? null;
  const selectionHistoryQuery = useQuery({
    queryKey: ["admission-selection-records", tenantId, selectionApplicationId],
    queryFn: () => listAdmissionSelectionRecords(tenantId, selectionApplicationId!),
    enabled: Boolean(tenantId && selectionApplicationId),
  });
  const feeApplication = apps.find((application) => application.id === feeApplicationId) ?? null;
  const columns: ColumnDef<AdmissionApplicationRow>[] = [
    { key: "appNo", header: "App No.", render: (a) => <span className="font-mono text-xs font-semibold">{a.application_number}</span>, exportValue: (a) => a.application_number },
    { key: "channel", header: "Channel", render: (a) => (
      <Badge tone={a.application_channel === "WALK_IN" ? "warning" : "info"}>
        {(a.application_channel ?? "ONLINE").replace("_", "-")}
      </Badge>
    ), exportValue: (a) => a.application_channel ?? "ONLINE" },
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
    {
      key: "offer",
      header: "Offer",
      render: (application) => {
        const offer = offersQuery.data?.find((row) => row.application_id === application.id);
        return offer
          ? <span>{offer.status.replace(/_/g, " ")} · expires {formatDateKe(offer.expires_at)}</span>
          : "Not issued";
      },
    },
    { key: "date", header: "Submitted", render: (a) => formatDateKe(a.submitted_at), exportValue: (a) => a.submitted_at },
    {
      key: "actions",
      header: "Workflow Actions",
      render: (a) => (
        <div className="flex flex-wrap gap-1">
          {can("admissions.read") && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setDocumentsApplicationId(a.id);
                setDocumentReviewReason("");
                setActionError(null);
              }}
            >
              Documents
            </Button>
          )}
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
            a.status === "enrolled" && <Button size="sm" variant="outline" onClick={() => handleDownloadAdmissionLetter(a)}>
              <FileDown className="h-3.5 w-3.5" /> Letter
            </Button>
          )}
          {can("admissions.review") && !["enrolled", "rejected", "withdrawn"].includes(a.status) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSelectionApplicationId(a.id);
                setSelectionProgrammeId(a.admitted_programme_id ?? a.first_choice_programme_id);
                setSelectionRecommendation("offer");
                setSelectionScore("");
                setSelectionRationale("");
                setSelectionCommitteeMembers("");
                setSelectionConflicts("");
              }}
            >
              Selection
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
          <div className="flex items-center gap-2">
            <Select
              aria-label="Application channel filter"
              value={channelFilter}
              onChange={(event) => setChannelFilter(event.target.value as "ALL" | "ONLINE" | "WALK_IN")}
            >
              <option value="ALL">All channels</option>
              <option value="ONLINE">Online applications</option>
              <option value="WALK_IN">Walk-in applications</option>
            </Select>
            <Button onClick={() => setShowForm((v) => !v)}>
              <UserPlus className="h-4 w-4" />
              {showForm ? "Close Walk-in Form" : "New Walk-in Application"}
            </Button>
          </div>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {actionError && <ErrorState error={actionError} />}
        {appsQuery.error instanceof Error && <ErrorState error={appsQuery.error.message} />}
        {offersQuery.error instanceof Error && <ErrorState error={offersQuery.error.message} />}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Total Applications" value={apps.length} />
          <KpiCard title="Online" value={allApps.filter((a) => (a.application_channel ?? "ONLINE") === "ONLINE").length} />
          <KpiCard title="Walk-in" value={allApps.filter((a) => a.application_channel === "WALK_IN").length} icon={<UserPlus className="h-4 w-4" />} />
          <KpiCard title="Pending Review" value={apps.filter((a) => ["submitted", "under_verification", "departmental_review"].includes(a.status)).length} icon={<Clock className="h-4 w-4" />} />
        </div>

        {showForm && (
          <Card>
            <CardHeader>
              <CardTitle>Register Walk-in Admission Application</CardTitle>
              <CardDescription>Capture an applicant assisted by authorized admissions staff. Online and walk-in records share one workflow.</CardDescription>
            </CardHeader>
            <CardContent>
              {duplicateMatches.length > 0 && (
                <div className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-900 dark:bg-amber-950/30">
                  <strong>Possible duplicate applicant:</strong>
                  {duplicateMatches.map((match) => (
                    <span key={match.application_id} className="ml-2">
                      {match.application_number} — {match.first_name} {match.last_name} ({match.matched_on.join(", ")})
                    </span>
                  ))}
                </div>
              )}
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
            {selectionApplication && (
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle>Selection decision — {selectionApplication.application_number}</CardTitle>
                      <CardDescription>Record a programme recommendation, merit score, committee members and any conflict declarations.</CardDescription>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={() => setSelectionApplicationId(null)}>Close</Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div>
                      <Label htmlFor="selection-programme">Recommended programme</Label>
                      <Select id="selection-programme" value={selectionProgrammeId} onChange={(event) => setSelectionProgrammeId(event.target.value)}>
                        {(progsQuery.data ?? []).filter((programme) => programme.is_active).map((programme) => (
                          <option key={programme.id} value={programme.id}>{programme.code} — {programme.name}</option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="selection-recommendation">Committee recommendation</Label>
                      <Select id="selection-recommendation" value={selectionRecommendation} onChange={(event) => setSelectionRecommendation(event.target.value as "offer" | "waitlist" | "reject")}>
                        <option value="offer">Recommend offer</option>
                        <option value="waitlist">Waitlist</option>
                        <option value="reject">Do not recommend</option>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="selection-score">Merit score (0–100, optional)</Label>
                      <Input id="selection-score" type="number" min={0} max={100} step="0.01" value={selectionScore} onChange={(event) => setSelectionScore(event.target.value)} />
                    </div>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="selection-committee">Committee members (one per line)</Label>
                      <textarea id="selection-committee" className="min-h-24 w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950" value={selectionCommitteeMembers} onChange={(event) => setSelectionCommitteeMembers(event.target.value)} maxLength={4000} />
                    </div>
                    <div>
                      <Label htmlFor="selection-conflicts">Conflict declarations (one per line)</Label>
                      <textarea id="selection-conflicts" className="min-h-24 w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950" value={selectionConflicts} onChange={(event) => setSelectionConflicts(event.target.value)} maxLength={4000} placeholder="Enter each committee member's declaration or 'None declared'." />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="selection-rationale">Rationale</Label>
                    <textarea id="selection-rationale" className="min-h-20 w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-950" value={selectionRationale} onChange={(event) => setSelectionRationale(event.target.value)} minLength={5} maxLength={2000} />
                  </div>
                  {selectionMutation.error && <ErrorState error={selectionMutation.error.message} />}
                  <Button
                    type="button"
                    disabled={
                      selectionMutation.isPending
                      || !selectionProgrammeId
                      || selectionRationale.trim().length < 5
                      || !selectionCommitteeMembers.split(/\r?\n/).some((member) => member.trim())
                      || (selectionScore !== "" && (!Number.isFinite(Number(selectionScore)) || Number(selectionScore) < 0 || Number(selectionScore) > 100))
                    }
                    onClick={() => selectionMutation.mutate()}
                  >
                    {selectionMutation.isPending ? "Recording..." : "Record selection"}
                  </Button>
                  <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <h3 className="text-sm font-semibold">Selection and committee history</h3>
                    {selectionHistoryQuery.error && <ErrorState error={selectionHistoryQuery.error instanceof Error ? selectionHistoryQuery.error.message : "Could not load selection history."} />}
                    {selectionHistoryQuery.isLoading ? <LoadingState /> : (selectionHistoryQuery.data ?? []).length === 0 ? (
                      <p className="text-xs text-slate-500">No selection decisions recorded yet.</p>
                    ) : (
                      (selectionHistoryQuery.data ?? []).map((record) => (
                        <div key={record.id} className="space-y-1 rounded border border-slate-200 p-3 text-xs dark:border-slate-800">
                          <div className="flex flex-wrap justify-between gap-2">
                            <strong>{record.recommendation.replace(/_/g, " ")} · {progsQuery.data?.find((programme) => programme.id === record.recommended_programme_id)?.code ?? "Programme"}</strong>
                            <span>{record.merit_score === null ? "No score" : `Merit ${record.merit_score}`} · {formatDateKe(record.created_at.slice(0, 10))}</span>
                          </div>
                          <p>{record.rationale}</p>
                          <p><strong>Committee:</strong> {record.committee_members.join(", ")}</p>
                          <p><strong>Conflicts:</strong> {record.conflict_declarations.join("; ") || "None declared"}</p>
                        </div>
                      ))
                    )}
                  </div>
                </CardContent>
              </Card>
            )}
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
            {documentsApplicationId && (
              <Card>
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle>Application documents</CardTitle>
                      <CardDescription>
                        {apps.find((application) => application.id === documentsApplicationId)?.application_number ?? "Selected application"}
                        {" · "}Private files; verification actions are permission controlled.
                      </CardDescription>
                    </div>
                    <Button type="button" size="sm" variant="outline" onClick={() => setDocumentsApplicationId(null)}>Close</Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {documentsQuery.error && <ErrorState error={documentsQuery.error.message} />}
                  {(documentsQuery.data ?? []).map((document) => (
                    <div key={document.id} className="grid gap-3 rounded border border-slate-200 p-3 text-xs dark:border-slate-800 sm:grid-cols-[1fr_auto]">
                      <div>
                        <p className="font-semibold">{document.document_type.replace(/_/g, " ")} · {document.file_name}</p>
                        <p className="text-slate-500">Uploaded {formatDateKe(document.uploaded_at)}</p>
                        {document.rejection_reason && <p className="mt-1 text-red-600">Replacement requested: {document.rejection_reason}</p>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={document.verified ? "success" : document.rejection_reason ? "danger" : "warning"}>
                          {document.verified ? "Verified" : document.rejection_reason ? "Needs replacement" : "Pending"}
                        </Badge>
                        <Button size="sm" variant="outline" onClick={() => void handleOpenApplicationDocument(document)}>Open</Button>
                        {can("admissions.review") && !document.verified && (
                          <>
                            <Button
                              size="sm"
                              disabled={documentReviewMutation.isPending}
                              onClick={() => documentReviewMutation.mutate({ documentId: document.id, verified: true })}
                            >
                              Verify
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={documentReviewMutation.isPending || !documentReviewReason.trim()}
                              onClick={() => documentReviewMutation.mutate({ documentId: document.id, verified: false })}
                            >
                              Request replacement
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                  {can("admissions.review") && (documentsQuery.data ?? []).some((document) => !document.verified) && (
                    <div>
                      <Label htmlFor="document-rejection-reason">Replacement reason (required to reject)</Label>
                      <Input
                        id="document-rejection-reason"
                        value={documentReviewReason}
                        onChange={(event) => setDocumentReviewReason(event.target.value)}
                        maxLength={500}
                      />
                    </div>
                  )}
                  {!documentsQuery.isLoading && (documentsQuery.data ?? []).length === 0 && (
                    <p className="text-xs text-slate-500">No supporting documents have been uploaded for this application.</p>
                  )}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </div>
    </ModuleGate>
  );
}
