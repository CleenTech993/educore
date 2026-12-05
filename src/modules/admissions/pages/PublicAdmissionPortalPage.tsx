import { useEffect, useState, type FormEvent } from "react";
import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, GraduationCap } from "lucide-react";
import { getSupabaseClient, tryGetSupabaseClient } from "../../../core/configuration/supabaseClient";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  listApplicationDocuments,
  listMyAdmissionApplications,
  listMyAdmissionOffers,
  respondToAdmissionOffer,
  submitPublicAdmissionApplication,
  uploadApplicationDocument,
} from "../services/admissionsService";

const publicApplySchema = z.object({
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
  kcse_index_number: z.string().optional(),
  kcse_mean_grade: z.string().optional(),
});

export function PublicAdmissionPortalPage() {
  const { slug = "nairobi-tti" } = useParams();
  const [submittedRef, setSubmittedRef] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountFeedback, setAccountFeedback] = useState<string | null>(null);
  const [applicantUserId, setApplicantUserId] = useState<string | null>(null);
  const [applicantEmail, setApplicantEmail] = useState("");
  const [accountName, setAccountName] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountMode, setAccountMode] = useState<"register" | "sign_in">("register");
  const [activeApplicationId, setActiveApplicationId] = useState<string | null>(null);
  const [documentType, setDocumentType] = useState("national_id");
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const hasDb = Boolean(tryGetSupabaseClient());
  const queryClient = useQueryClient();
  const form = useForm<z.infer<typeof publicApplySchema>>({
    resolver: zodResolver(publicApplySchema),
    defaultValues: { gender: "male", guardian_relationship: "Parent" },
  });
  const { setValue } = form;

  useEffect(() => {
    if (!hasDb) return;
    const client = getSupabaseClient();
    let active = true;
    void client.auth.getUser().then(({ data, error }) => {
      if (error) {
        setAccountError(error.message);
        return;
      }
      if (active && data.user) {
        setApplicantUserId(data.user.id);
        setApplicantEmail(data.user.email ?? "");
        setValue("email", data.user.email ?? "");
      }
    });
    const { data: authListener } = client.auth.onAuthStateChange((_event, session) => {
      const user = session?.user ?? null;
      setApplicantUserId(user?.id ?? null);
      setApplicantEmail(user?.email ?? "");
      if (user?.email) setValue("email", user.email);
      if (!user) {
        setActiveApplicationId(null);
        setSubmittedRef(null);
      }
    });
    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, [hasDb, setValue]);

  const instQuery = useQuery({
    queryKey: ["public-inst", slug],
    enabled: hasDb,
    queryFn: async () => {
      const client = getSupabaseClient();
      const { data: inst, error } = await client
        .from("institutions")
        .select("*")
        .eq("slug", slug)
        .eq("status", "active")
        .single();
      if (error || !inst) throw new Error("Institution admission portal not found.");

      const [{ data: intakes }, { data: programmes }] = await Promise.all([
        client.from("intakes").select("*").eq("tenant_id", inst.id).eq("is_open", true),
        client.from("programmes").select("*").eq("tenant_id", inst.id).eq("is_active", true),
      ]);
      return { inst, intakes: intakes ?? [], programmes: programmes ?? [] };
    },
  });

  const applicationsQuery = useQuery({
    queryKey: ["my-admission-applications", applicantUserId, instQuery.data?.inst.id],
    queryFn: () => listMyAdmissionApplications(instQuery.data!.inst.id),
    enabled: Boolean(applicantUserId && instQuery.data?.inst.id),
  });
  const offersQuery = useQuery({
    queryKey: ["my-admission-offers", applicantUserId, instQuery.data?.inst.id],
    queryFn: () => listMyAdmissionOffers(instQuery.data!.inst.id),
    enabled: Boolean(applicantUserId && instQuery.data?.inst.id),
  });
  const tenantApplications = (applicationsQuery.data ?? []).filter(
    (application) => application.tenant_id === instQuery.data?.inst.id
  );
  const activeApplication = tenantApplications.find((application) => application.id === activeApplicationId)
    ?? tenantApplications[0]
    ?? null;
  const documentsQuery = useQuery({
    queryKey: ["my-application-documents", activeApplication?.tenant_id, activeApplication?.id],
    queryFn: () => listApplicationDocuments(activeApplication!.tenant_id, activeApplication!.id),
    enabled: Boolean(activeApplication),
  });

  const selectedProgrammeId = form.watch("first_choice_programme_id");
  const selectedProgramme = instQuery.data?.programmes.find(
    (programme: { id: string }) => programme.id === selectedProgrammeId
  );

  const submitMutation = useMutation({
    mutationFn: (vals: z.infer<typeof publicApplySchema>) => {
      if (!instQuery.data) throw new Error("The admission portal is not ready.");
      return submitPublicAdmissionApplication({
        ...vals,
        tenant_id: instQuery.data!.inst.id,
      });
    },
    onSuccess: (app) => {
      setErrMsg(null);
      setSubmittedRef(app.application_number);
      setActiveApplicationId(app.id);
      form.reset();
      void queryClient.invalidateQueries({
        queryKey: ["my-admission-applications", applicantUserId, instQuery.data?.inst.id],
      });
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Failed to submit application"),
  });

  const documentMutation = useMutation({
    mutationFn: () => {
      if (!documentFile || !activeApplication) throw new Error("Choose an application and document file.");
      return uploadApplicationDocument({
        tenantId: activeApplication.tenant_id,
        applicationId: activeApplication.id,
        documentType,
        file: documentFile,
      });
    },
    onSuccess: async () => {
      setDocumentFile(null);
      setAccountFeedback("Document uploaded securely for admissions review.");
      await queryClient.invalidateQueries({
        queryKey: ["my-application-documents", activeApplication?.tenant_id, activeApplication?.id],
      });
    },
  });

  const offerResponseMutation = useMutation({
    mutationFn: (params: { offerId: string; accept: boolean }) => {
      if (!instQuery.data) throw new Error("The admission portal is not ready.");
      return respondToAdmissionOffer({
        tenantId: instQuery.data.inst.id,
        offerId: params.offerId,
        accept: params.accept,
      });
    },
    onSuccess: async (result) => {
      setAccountError(null);
      setAccountFeedback(
        result.status === "expired"
          ? "This offer has expired. Contact the institution's Admissions Office."
          : result.status === "declined"
            ? "The admission offer was declined."
            : result.admissionNumber
              ? `Offer accepted. Your admission number is ${result.admissionNumber}.`
              : "Offer accepted. Complete the stated admission-fee requirements before your student record is issued."
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["my-admission-offers", applicantUserId, instQuery.data?.inst.id] }),
        queryClient.invalidateQueries({ queryKey: ["my-admission-applications", applicantUserId, instQuery.data?.inst.id] }),
      ]);
    },
    onError: (error) => setAccountError(error instanceof Error ? error.message : "Could not respond to the admission offer."),
  });

  const handleAccountSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAccountError(null);
    setAccountFeedback(null);
    try {
      const client = getSupabaseClient();
      if (accountMode === "register") {
        if (accountName.trim().length < 3) throw new Error("Enter your full name.");
        const { data, error } = await client.auth.signUp({
          email: applicantEmail.trim(),
          password: accountPassword,
          options: { data: { full_name: accountName.trim(), portal_kind: "applicant" } },
        });
        if (error) throw new Error(error.message);
        if (data.session && data.user) {
          setApplicantUserId(data.user.id);
          setApplicantEmail(data.user.email ?? applicantEmail);
          setAccountFeedback("Applicant account created. You can now submit and track applications.");
        } else {
          setAccountFeedback("Check your email to confirm your applicant account, then sign in here.");
          setAccountMode("sign_in");
        }
      } else {
        const { data, error } = await client.auth.signInWithPassword({
          email: applicantEmail.trim(),
          password: accountPassword,
        });
        if (error) throw new Error(error.message);
        setApplicantUserId(data.user.id);
        setApplicantEmail(data.user.email ?? applicantEmail);
        setAccountPassword("");
        setAccountFeedback("Signed in to your applicant account.");
      }
    } catch (error) {
      setAccountError(error instanceof Error ? error.message : "Applicant account action failed.");
    }
  };

  const handleSignOut = async () => {
    setAccountError(null);
    const { error } = await getSupabaseClient().auth.signOut();
    if (error) setAccountError(error.message);
  };

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-8 dark:bg-slate-950">
      <div className="mx-auto max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-800 hover:underline dark:text-blue-400">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to EduCore Sign In
          </Link>
          <span className="text-xs text-slate-500">Public Online Admission Portal</span>
        </div>

        {!hasDb ? (
          <ErrorState
            title="Database Configuration Required"
            error="Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env to enable live online admissions."
          />
        ) : instQuery.isLoading ? (
          <LoadingState message="Loading institution admission portal..." />
        ) : instQuery.error || !instQuery.data ? (
          <ErrorState error={instQuery.error instanceof Error ? instQuery.error.message : "Portal unavailable"} />
        ) : (
          <Card>
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="rounded-lg bg-blue-900 p-2.5 text-white">
                  <GraduationCap className="h-5 w-5" />
                </div>
                <div>
                  <CardTitle>{instQuery.data.inst.name} — Online Application</CardTitle>
                  <CardDescription>
                    Code: {instQuery.data.inst.code} • County: {instQuery.data.inst.county} • {instQuery.data.inst.email}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {submittedRef && (
                <SuccessBanner message={`Application submitted! Your tracking reference is ${submittedRef}.`} />
              )}
              {errMsg && <ErrorState error={errMsg} />}

              {accountError && <ErrorState error={accountError} />}
              {accountFeedback && <SuccessBanner message={accountFeedback} />}
              {applicantUserId ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs dark:border-emerald-900 dark:bg-emerald-950/30">
                  <p>Signed in as <strong>{applicantEmail}</strong>. Use this account to submit and track applications.</p>
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleSignOut()}>Sign out</Button>
                </div>
              ) : (
                <form onSubmit={(event) => void handleAccountSubmit(event)} className="grid gap-3 rounded-md border border-slate-200 p-4 sm:grid-cols-2 dark:border-slate-800">
                  <div className="sm:col-span-2 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold">Applicant account</h3>
                      <p className="text-xs text-slate-500">An account is required to submit applications and protect your documents.</p>
                    </div>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setAccountMode(accountMode === "register" ? "sign_in" : "register")}>
                      {accountMode === "register" ? "I already have an account" : "Create account"}
                    </Button>
                  </div>
                  {accountMode === "register" && (
                    <div className="sm:col-span-2">
                      <Label htmlFor="applicant-account-name">Full name</Label>
                      <Input id="applicant-account-name" value={accountName} onChange={(event) => setAccountName(event.target.value)} autoComplete="name" />
                    </div>
                  )}
                  <div>
                    <Label htmlFor="applicant-account-email">Email</Label>
                    <Input id="applicant-account-email" type="email" value={applicantEmail} onChange={(event) => setApplicantEmail(event.target.value)} autoComplete="email" required />
                  </div>
                  <div>
                    <Label htmlFor="applicant-account-password">Password</Label>
                    <Input id="applicant-account-password" type="password" value={accountPassword} onChange={(event) => setAccountPassword(event.target.value)} autoComplete={accountMode === "register" ? "new-password" : "current-password"} minLength={8} required />
                  </div>
                  <Button type="submit" className="sm:col-span-2">
                    {accountMode === "register" ? "Create applicant account" : "Sign in"}
                  </Button>
                </form>
              )}

              {applicantUserId && (
                <div className="grid gap-4 lg:grid-cols-2">
                  <Card>
                    <CardHeader>
                      <CardTitle>Your applications</CardTitle>
                      <CardDescription>Application status is retrieved from your authenticated account.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {applicationsQuery.error && <ErrorState error={applicationsQuery.error.message} />}
                      {offersQuery.error && <ErrorState error={offersQuery.error.message} />}
                      {tenantApplications.map((application) => (
                        <button
                          key={application.id}
                          type="button"
                          className="flex w-full items-center justify-between gap-3 rounded border border-slate-200 p-3 text-left text-xs hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900"
                          onClick={() => setActiveApplicationId(application.id)}
                        >
                          <span>
                            <strong className="block font-mono">{application.application_number}</strong>
                            <span className="text-slate-500">{application.first_name} {application.last_name}</span>
                            {application.decision_reason && <span className="block text-slate-500">{application.decision_reason}</span>}
                          </span>
                          <Badge tone={application.status === "enrolled" || application.status === "approved" ? "success" : "info"}>
                            {application.status.replace(/_/g, " ")}
                          </Badge>
                        </button>
                      ))}
                      {!applicationsQuery.isLoading && tenantApplications.length === 0 && (
                        <p className="text-xs text-slate-500">No applications have been submitted from this account.</p>
                      )}
                      {(offersQuery.data ?? []).map((offer) => (
                        <div key={offer.id} className="space-y-2 rounded border border-blue-200 bg-blue-50/60 p-3 text-xs dark:border-blue-900 dark:bg-blue-950/20">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <span>
                              <strong className="block">{offer.programme_name} · {offer.offer_number}</strong>
                              <span className="text-slate-500">Expires {offer.expires_at}</span>
                              {offer.admission_number && <span className="block text-emerald-700">Admission number: {offer.admission_number}</span>}
                              {offer.status === "accepted" && !offer.admission_number && <span className="block text-amber-700">Accepted — admission fee is pending.</span>}
                            </span>
                            <Badge tone={offer.status === "accepted" ? "success" : offer.status === "pending" ? "warning" : "neutral"}>
                              {offer.status}
                            </Badge>
                          </div>
                          {offer.status === "pending" && (
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                disabled={offerResponseMutation.isPending}
                                onClick={() => {
                                  if (window.confirm(`Accept the offer for ${offer.programme_name}?`)) {
                                    offerResponseMutation.mutate({ offerId: offer.id, accept: true });
                                  }
                                }}
                              >
                                Accept offer
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={offerResponseMutation.isPending}
                                onClick={() => {
                                  if (window.confirm(`Decline the offer for ${offer.programme_name}? This cannot be undone.`)) {
                                    offerResponseMutation.mutate({ offerId: offer.id, accept: false });
                                  }
                                }}
                              >
                                Decline
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Application documents</CardTitle>
                      <CardDescription>PDF, JPEG or PNG; maximum 10 MB per document. Files are stored privately.</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {activeApplication ? (
                        <>
                          <div>
                            <Label>Document type</Label>
                            <Select value={documentType} onChange={(event) => setDocumentType(event.target.value)}>
                              <option value="national_id">National ID / Birth certificate</option>
                              <option value="passport_photo">Passport photograph</option>
                              <option value="kcse_slip">KCSE certificate / result slip</option>
                              <option value="previous_certificate">Previous academic certificate</option>
                              <option value="leaving_certificate">Leaving certificate</option>
                              <option value="professional_certificate">Professional certificate</option>
                              <option value="application_form">Application form</option>
                              <option value="other">Other required document</option>
                            </Select>
                          </div>
                          <div>
                            <Label>Choose file</Label>
                            <Input
                              type="file"
                              accept="application/pdf,image/jpeg,image/png"
                              onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)}
                            />
                          </div>
                          <Button type="button" onClick={() => documentMutation.mutate()} disabled={!documentFile || documentMutation.isPending}>
                            {documentMutation.isPending ? "Uploading..." : "Upload document"}
                          </Button>
                          {documentMutation.error && <ErrorState error={documentMutation.error.message} />}
                          {documentsQuery.error && <ErrorState error={documentsQuery.error.message} />}
                          <div className="space-y-2">
                            {(documentsQuery.data ?? []).map((document) => (
                              <div key={document.id} className="flex items-center justify-between gap-3 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                                <span>{document.document_type.replace(/_/g, " ")} · {document.file_name}</span>
                                <Badge tone={document.verified ? "success" : document.rejection_reason ? "danger" : "warning"}>
                                  {document.verified ? "Verified" : document.rejection_reason ? "Needs replacement" : "Under review"}
                                </Badge>
                              </div>
                            ))}
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-slate-500">Submit an application before uploading its supporting documents.</p>
                      )}
                    </CardContent>
                  </Card>
                </div>
              )}

              {applicantUserId && (
              <form onSubmit={form.handleSubmit((v) => submitMutation.mutate(v))} className="grid gap-3 sm:grid-cols-2">
                <div>
                  <Label>Open Intake</Label>
                  <Select {...form.register("intake_id")}>
                    <option value="">Select intake...</option>
                    {instQuery.data.intakes.map((i: { id: string; name: string }) => (
                      <option key={i.id} value={i.id}>{i.name}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label>Programme Choice</Label>
                  <Select {...form.register("first_choice_programme_id")}>
                    <option value="">Select programme...</option>
                    {instQuery.data.programmes.map((p: { id: string; code: string; name: string }) => (
                      <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
                    ))}
                  </Select>
                </div>
                {selectedProgramme && (
                  <div className="sm:col-span-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
                    <h3 className="font-semibold">{selectedProgramme.qualification_title || selectedProgramme.name}</h3>
                    {selectedProgramme.programme_description && <p className="mt-1">{selectedProgramme.programme_description}</p>}
                    <div className="mt-2 grid gap-1 sm:grid-cols-2">
                      {selectedProgramme.qualification_framework && <p>Framework: {selectedProgramme.qualification_framework}</p>}
                      {selectedProgramme.awarding_body && <p>Awarding / examining body: {selectedProgramme.awarding_body}</p>}
                      {selectedProgramme.duration_months && <p>Duration: {selectedProgramme.duration_months} months</p>}
                      {selectedProgramme.delivery_mode && <p>Delivery: {selectedProgramme.delivery_mode.replace(/_/g, " ")}</p>}
                      {selectedProgramme.entry_requirements && <p>Entry requirements: {selectedProgramme.entry_requirements}</p>}
                      {selectedProgramme.programme_capacity && <p>Programme capacity: {selectedProgramme.programme_capacity}</p>}
                    </div>
                    {selectedProgramme.accreditation_reference && (
                      <p className="mt-2 text-slate-600 dark:text-slate-400">
                        Institution-provided accreditation reference: {selectedProgramme.accreditation_reference}. This reference is not independently verified here.
                      </p>
                    )}
                  </div>
                )}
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
                <div><Label>Home County</Label><Input {...form.register("county")} /></div>
                <div><Label>Email</Label><Input type="email" {...form.register("email")} readOnly /></div>
                <div><Label>Phone</Label><Input {...form.register("phone")} placeholder="+2547..." /></div>
                <div><Label>KCSE Index No.</Label><Input {...form.register("kcse_index_number")} /></div>
                <div><Label>KCSE Mean Grade</Label><Input {...form.register("kcse_mean_grade")} /></div>
                <div><Label>Guardian Name</Label><Input {...form.register("guardian_name")} /></div>
                <div><Label>Guardian Phone</Label><Input {...form.register("guardian_phone")} /></div>
                <div className="sm:col-span-2">
                  <Label>Guardian Relationship</Label>
                  <Input {...form.register("guardian_relationship")} />
                </div>
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={submitMutation.isPending}>Submit Admission Application</Button>
                </div>
              </form>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
