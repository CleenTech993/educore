import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Award,
  Building2,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  GraduationCap,
  Lock,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";
import { getAppEnvironment } from "../../../core/configuration/env";
import { listActivePublicInstitutions } from "../../institutions/services/institutionWebsiteService";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
} from "../../../shared/components/ui";
import { ErrorState, SuccessBanner } from "../../../shared/components/PageStates";
import { submitInstitutionOnboardingApplication } from "../services/platformService";

const onboardingSchema = z.object({
  institution_name: z.string().min(4, "Enter full institution name"),
  proposed_code: z
    .string()
    .min(2, "2–12 characters")
    .max(12, "Max 12 characters")
    .regex(/^[A-Za-z0-9]+$/, "Alphanumeric code only (e.g., KTTI)"),
  proposed_slug: z
    .string()
    .min(3, "Min 3 characters")
    .max(48)
    .regex(/^[a-z0-9-]+$/, "Lowercase letters, numbers, and hyphens only"),
  education_model: z.enum(["tvet", "university", "secondary", "primary"]),
  tvet_registration_no: z.string().optional(),
  county: z.string().min(2, "County is required"),
  contact_name: z.string().min(3, "Contact person name is required"),
  contact_email: z.string().email("Valid institutional email required"),
  contact_phone: z.string().min(9, "Valid phone number required"),
  requested_plan_code: z.enum(["starter", "professional", "enterprise"]),
});

type OnboardingFormValues = z.infer<typeof onboardingSchema>;

const PLANS = [
  {
    code: "starter" as const,
    name: "TVET Starter",
    price: "KES 15,000 / mo",
    annual: "KES 150,000 / yr",
    limits: "Up to 500 students • 40 staff • 1 campus",
    highlights: ["Admissions & Student Records", "Academic Structure", "Fee Billing & Receipts", "Student Portal & Attendance"],
  },
  {
    code: "professional" as const,
    name: "TVET Professional",
    price: "KES 45,000 / mo",
    annual: "KES 450,000 / yr",
    limits: "Up to 3,000 students • 200 staff • 3 campuses",
    highlights: ["Full CBET (CDACC / KNEC)", "M-Pesa Daraja & Accounting", "HR, Payroll, Library & Hostels", "Industrial Attachment & Portals"],
    featured: true,
  },
  {
    code: "enterprise" as const,
    name: "National Polytechnic Enterprise",
    price: "KES 120,000 / mo",
    annual: "KES 1,200,000 / yr",
    limits: "Up to 25,000 students • 1,500 staff • 15 campuses",
    highlights: ["Procurement, Stores & Welfare", "Graduation & Alumni Tracer", "Custom Domains & Dedicated SLA", "Self-Hosted Docker Licensing"],
  },
];

export function LandingPage() {
  const env = getAppEnvironment();
  const [submittedInfo, setSubmittedInfo] = useState<{ id: string; institution_name: string; proposed_code: string } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const institutionsQuery = useQuery({
    queryKey: ["public-institutions-directory"],
    queryFn: listActivePublicInstitutions,
    enabled: env.isSupabaseConfigured,
  });

  const form = useForm<OnboardingFormValues>({
    resolver: zodResolver(onboardingSchema),
    defaultValues: {
      education_model: "tvet",
      requested_plan_code: "professional",
    },
  });

  const registerMutation = useMutation({
    mutationFn: (values: OnboardingFormValues) => submitInstitutionOnboardingApplication(values),
    onSuccess: (res) => {
      setSubmitError(null);
      setSubmittedInfo(res);
      form.reset({ education_model: "tvet", requested_plan_code: "professional" });
    },
    onError: (err) => {
      setSubmitError(err instanceof Error ? err.message : "Failed to submit institution registration.");
    },
  });

  const handleNameBlur = (name: string) => {
    const currentSlug = form.getValues("proposed_slug");
    if (!currentSlug && name.trim().length >= 3) {
      const generatedSlug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40);
      form.setValue("proposed_slug", generatedSlug, { shouldValidate: true });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-900 text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                EduCore IMS
              </span>
              <p className="text-[11px] text-slate-500">Multi-Tenant Institution ERP</p>
            </div>
          </div>

          <nav className="hidden items-center gap-6 text-xs font-medium text-slate-600 md:flex dark:text-slate-300">
            <a href="#capabilities" className="hover:text-blue-800 dark:hover:text-blue-400">Capabilities</a>
            <a href="#plans" className="hover:text-blue-800 dark:hover:text-blue-400">Plans</a>
            <a href="#register" className="hover:text-blue-800 dark:hover:text-blue-400">Register Institution</a>
            <Link to="/apply/nairobi-tti" className="hover:text-blue-800 dark:hover:text-blue-400">Student Admissions</Link>
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <Link to="/student-login">
              <Button variant="outline" size="sm">
                <Users className="h-3.5 w-3.5" /> Student Login
              </Button>
            </Link>
            <Link to="/admin-login">
              <Button size="sm">Admin Login</Button>
            </Link>
            <Link to="/super-admin">
              <Button variant="ghost" size="sm">
                <Lock className="h-3.5 w-3.5" /> Super Admin
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="border-b border-slate-200 bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 py-16 text-white dark:border-slate-800">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-5 lg:col-span-7">
            <Badge tone="info" className="bg-blue-800/60 text-blue-100">
              Built for Kenyan TVETs, National Polytechnics &amp; Multi-Model Schools
            </Badge>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl lg:text-5xl">
              Complete Institution Operations from Admission to Graduation.
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              EduCore IMS unifies Online Admissions, TVET CDACC &amp; KNEC CBET Competency Tracking,
              M-Pesa Daraja Fee Settlement, General Ledger Accounting, HR &amp; Payroll, Hostels,
              Library, Industrial Attachment, and Self-Service Portals inside a PostgreSQL RLS-isolated multi-tenant SaaS.
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
              <a href="#register">
                <Button size="lg" className="bg-blue-600 hover:bg-blue-500">
                  Register Your Institution
                </Button>
              </a>
              <Link to="/login">
                <Button size="lg" variant="outline" className="border-slate-600 bg-transparent text-white hover:bg-slate-800">
                  Institution Portal Sign In
                </Button>
              </Link>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:col-span-5">
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
              <ShieldCheck className="h-5 w-5 text-blue-400" />
              <h3 className="mt-2 text-sm font-semibold">Strict Tenant Isolation</h3>
              <p className="mt-1 text-xs text-slate-400">PostgreSQL Row Level Security and composite tenant-aware foreign keys on every table.</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
              <Award className="h-5 w-5 text-emerald-400" />
              <h3 className="mt-2 text-sm font-semibold">Native CBET Engine</h3>
              <p className="mt-1 text-xs text-slate-400">Occupational standards, elements, practical portfolios, moderation &amp; reassessments.</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
              <Smartphone className="h-5 w-5 text-sky-400" />
              <h3 className="mt-2 text-sm font-semibold">M-Pesa Daraja &amp; GL</h3>
              <p className="mt-1 text-xs text-slate-400">Idempotent STK Push &amp; C2B callbacks, automated receipts, HELB/CDF allocation &amp; ledger.</p>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
              <GraduationCap className="h-5 w-5 text-amber-400" />
              <h3 className="mt-2 text-sm font-semibold">Cloud or Self-Hosted</h3>
              <p className="mt-1 text-xs text-slate-400">Shared SaaS cloud or independent Docker institutional deployment from one codebase.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section id="capabilities" className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
        <div className="mb-8 max-w-2xl">
          <h2 className="text-2xl font-bold">23 Integrated Institutional Modules</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Every workflow shares one identity system, RBAC permission matrix, and immutable audit trail.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Online Admissions", "Applicant tracking, KCSE verification, departmental review & automatic student registration."],
            ["Student Lifecycle", "Digital profiles, ID cards, transfers, deferments, unit registration & DPA 2019 exports."],
            ["TVET & CBET", "CDACC & KNEC competency frameworks, trainer assessments, moderation & learner portfolios."],
            ["Exams & Transcripts", "Theory/practical marks, multi-stage approvals, result history & verifiable PDF transcripts."],
            ["Finance & Accounting", "Programme fee structures, M-Pesa STK Push, HELB/bursaries, budgets & double-entry GL."],
            ["HR & Kenyan Payroll", "Staff contracts, workload allocation, leave approvals & PAYE/NSSF/SHA/Housing Levy."],
            ["Campus Operations", "Conflict-checked timetables, QR attendance, hostel bed allocation, library & stores."],
            ["Attachment & Alumni", "Industry partner placements, weekly logbooks, 5-dept graduation clearance & alumni tracer."],
          ].map(([title, desc]) => (
            <Card key={title}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{title}</CardTitle>
              </CardHeader>
              <CardContent className="text-xs text-slate-600 dark:text-slate-400">{desc}</CardContent>
            </Card>
          ))}
        </div>
      </section>

      {/* Subscription Plans */}
      <section id="plans" className="border-y border-slate-200 bg-white py-14 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-8 text-center">
            <h2 className="text-2xl font-bold">Institutional Subscription Packages</h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Select a plan below when registering your institution for Platform Super Admin approval.
            </p>
          </div>
          <div className="grid gap-6 lg:grid-cols-3">
            {PLANS.map((plan) => (
              <Card key={plan.code} className={plan.featured ? "border-blue-700 ring-1 ring-blue-700" : ""}>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle>{plan.name}</CardTitle>
                    {plan.featured && <Badge tone="info">Recommended</Badge>}
                  </div>
                  <CardDescription>{plan.limits}</CardDescription>
                  <p className="pt-2 text-2xl font-bold text-blue-900 dark:text-blue-400">{plan.price}</p>
                  <p className="text-xs text-slate-500">or {plan.annual} billed annually</p>
                </CardHeader>
                <CardContent className="space-y-2">
                  {plan.highlights.map((h) => (
                    <div key={h} className="flex items-center gap-2 text-xs">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                      <span>{h}</span>
                    </div>
                  ))}
                  <div className="pt-3">
                    <a href="#register">
                      <Button
                        variant={plan.featured ? "default" : "outline"}
                        className="w-full"
                        onClick={() => form.setValue("requested_plan_code", plan.code)}
                      >
                        <CreditCard className="h-3.5 w-3.5" /> Choose {plan.name}
                      </Button>
                    </a>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* Institution Websites Directory */}
      {institutionsQuery.data && institutionsQuery.data.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-xl font-bold">Active Institution Websites &amp; Portals</h2>
              <p className="text-xs text-slate-500">Each approved institution hosts its own customizable website, student login, and admin portal.</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {institutionsQuery.data.map((inst) => (
              <Card key={inst.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-semibold text-blue-800 dark:text-blue-400">{inst.code}</span>
                    <Badge tone="info">{inst.education_model.toUpperCase()}</Badge>
                  </div>
                  <CardTitle className="text-sm">{inst.name}</CardTitle>
                  <CardDescription>{inst.county ?? "Kenya"}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-wrap gap-2">
                  <Link to={`/i/${inst.slug}`}>
                    <Button size="sm" variant="outline"><ExternalLink className="h-3 w-3" /> School Website</Button>
                  </Link>
                  <Link to={`/i/${inst.slug}/student-login`}>
                    <Button size="sm" variant="ghost">Student Portal</Button>
                  </Link>
                  <Link to={`/i/${inst.slug}/admin-login`}>
                    <Button size="sm" variant="ghost">Admin Login</Button>
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Institution Registration Form */}
      <section id="register" className="mx-auto max-w-4xl px-4 py-14 sm:px-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Register Your Educational Institution</CardTitle>
            <CardDescription>
              Submit your institutional onboarding application. Approved institutions are provisioned with isolated
              tenant databases, default RBAC roles, campuses, and enabled modules by the Platform Super Admin.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!env.isSupabaseConfigured && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                Backend connection (`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`) is not configured yet in this environment. Form submissions require a connected Supabase PostgreSQL project.
              </div>
            )}

            {submittedInfo && (
              <SuccessBanner
                message={`Application submitted for ${submittedInfo.institution_name} (${submittedInfo.proposed_code}). Reference ID: ${submittedInfo.id}. A Platform Super Admin will review and provision your tenant.`}
              />
            )}
            {submitError && <ErrorState error={submitError} />}

            <form
              onSubmit={form.handleSubmit((vals) => registerMutation.mutate(vals))}
              className="grid gap-4 sm:grid-cols-2"
            >
              <div className="sm:col-span-2">
                <Label htmlFor="institution_name">Institution Official Name</Label>
                <Input
                  id="institution_name"
                  {...form.register("institution_name")}
                  onBlur={(e) => handleNameBlur(e.target.value)}
                  placeholder="Kisumu National Polytechnic"
                />
                {form.formState.errors.institution_name && (
                  <p className="mt-1 text-xs text-red-600">{form.formState.errors.institution_name.message}</p>
                )}
              </div>

              <div>
                <Label htmlFor="proposed_code">Institution Code (e.g., KNP, NTTI)</Label>
                <Input id="proposed_code" {...form.register("proposed_code")} placeholder="KNP" />
                {form.formState.errors.proposed_code && (
                  <p className="mt-1 text-xs text-red-600">{form.formState.errors.proposed_code.message}</p>
                )}
              </div>

              <div>
                <Label htmlFor="proposed_slug">Portal Subdomain / Slug</Label>
                <Input id="proposed_slug" {...form.register("proposed_slug")} placeholder="kisumu-polytechnic" />
                {form.formState.errors.proposed_slug && (
                  <p className="mt-1 text-xs text-red-600">{form.formState.errors.proposed_slug.message}</p>
                )}
              </div>

              <div>
                <Label htmlFor="education_model">Education Model</Label>
                <Select id="education_model" {...form.register("education_model")}>
                  <option value="tvet">TVET / Technical College / VTC (CDACC &amp; KNEC)</option>
                  <option value="university">University / Higher Education</option>
                  <option value="secondary">Secondary School (CBC / KCSE)</option>
                  <option value="primary">Primary &amp; Junior School (CBC)</option>
                </Select>
              </div>

              <div>
                <Label htmlFor="tvet_registration_no">TVETA / MoE Registration No. (Optional)</Label>
                <Input id="tvet_registration_no" {...form.register("tvet_registration_no")} placeholder="TVETA/PUBLIC/NP/0012" />
              </div>

              <div>
                <Label htmlFor="county">County</Label>
                <Input id="county" {...form.register("county")} placeholder="Kisumu" />
              </div>

              <div>
                <Label htmlFor="requested_plan_code">Subscription Package</Label>
                <Select id="requested_plan_code" {...form.register("requested_plan_code")}>
                  <option value="starter">TVET Starter (KES 15,000/mo)</option>
                  <option value="professional">TVET Professional (KES 45,000/mo)</option>
                  <option value="enterprise">National Polytechnic Enterprise (KES 120,000/mo)</option>
                </Select>
              </div>

              <div>
                <Label htmlFor="contact_name">Principal / Administrator Full Name</Label>
                <Input id="contact_name" {...form.register("contact_name")} placeholder="Dr. Grace Achieng" />
              </div>

              <div>
                <Label htmlFor="contact_email">Official Contact Email</Label>
                <Input id="contact_email" type="email" {...form.register("contact_email")} placeholder="principal@kisumupoly.ac.ke" />
              </div>

              <div className="sm:col-span-2">
                <Label htmlFor="contact_phone">Official Contact Phone</Label>
                <Input id="contact_phone" {...form.register("contact_phone")} placeholder="+254712345678" />
              </div>

              <div className="sm:col-span-2">
                <Button type="submit" size="lg" className="w-full" disabled={registerMutation.isPending}>
                  {registerMutation.isPending ? "Submitting Application..." : "Submit Institution Registration"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </section>

      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        EduCore Institution Management System • Built for Kenyan TVET &amp; Multi-Tier Education •{" "}
        <Link to="/super-admin" className="font-medium text-blue-700 hover:underline dark:text-blue-400">
          Platform Super Admin Portal
        </Link>
      </footer>
    </div>
  );
}
