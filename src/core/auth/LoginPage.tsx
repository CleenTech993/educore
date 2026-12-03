import React, { useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowLeft, Building2, GraduationCap, Lock, Server, Shield, UserPlus } from "lucide-react";
import { useAuth } from "./AuthContext";
import { getAuthenticatedHomePath } from "./authRouting";
import { getErrorMessage } from "./authErrors";
import { getAppEnvironment } from "../configuration/env";
import { tryGetSupabaseClient } from "../configuration/supabaseClient";
import { fetchPublicInstitutionWebsite } from "../../modules/institutions/services/institutionWebsiteService";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "../../shared/components/ui";
import { ErrorState, SuccessBanner } from "../../shared/components/PageStates";

export type LoginPortalKind = "general" | "student" | "admin" | "super_admin";

function getAuthenticationErrorMessage(error: unknown): string {
  const message = getErrorMessage(error, "Authentication failed");
  if (/email rate limit exceeded/i.test(message)) {
    return "Supabase has temporarily rate-limited confirmation emails for this project. Wait before trying again and avoid repeated account creation attempts. For reliable email delivery, the project administrator should configure a custom SMTP provider in Supabase Auth settings. If you already created this account, confirm it from an existing email before trying to register again.";
  }
  return message;
}

export function LoginPage({ portalKind = "general" }: { portalKind?: LoginPortalKind }) {
  const {
    session,
    isConfigured,
    isLoading,
    signIn,
    signInStudent,
    signUpStudent,
    signUp,
    signOut,
    reloadSession,
  } = useAuth();
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const nextPath = searchParams.get("next");

  const resolvedKind: LoginPortalKind =
    portalKind !== "general"
      ? portalKind
      : nextPath === "/super-admin" || nextPath === "/platform"
      ? "super_admin"
      : "general";

  const hasDb = Boolean(tryGetSupabaseClient());
  const siteQuery = useQuery({
    queryKey: ["public-site", slug],
    queryFn: () => fetchPublicInstitutionWebsite(slug!),
    enabled: Boolean(slug && hasDb),
  });

  const env = getAppEnvironment();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [admissionNumber, setAdmissionNumber] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const inst = siteQuery.data?.institution;
  const primaryColor = inst?.primary_color ?? (resolvedKind === "student" ? "#0369A1" : "#1E3A8A");
  const secondaryColor = inst?.secondary_color ?? "#0F172A";

  if (session) {
    if (session.pendingInstitutionAdminApproval && !session.isPlatformSuperAdmin) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
          <Card className="w-full max-w-lg">
            <CardHeader>
              <CardTitle>School administrator approval pending</CardTitle>
              <CardDescription>
                Your account is registered as the school&apos;s first administrator. A Platform Super Admin must approve
                this access before you can manage staff and roles.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button onClick={() => void reloadSession()} disabled={isLoading}>
                {isLoading ? "Checking approval..." : "Check approval"}
              </Button>
              <Button variant="outline" onClick={() => void signOut()}>Sign Out</Button>
            </CardContent>
          </Card>
        </div>
      );
    }

    if (!session.activeMembership && !session.isPlatformSuperAdmin) {
      if (resolvedKind === "admin") {
        return (
          <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
            <Card className="w-full max-w-lg">
              <CardHeader>
                <CardTitle>No school admin access yet</CardTitle>
                <CardDescription>
                  This account is signed in, but it does not have an active membership at a school. A submitted
                  institution must first be approved and provisioned, then its application contact must be approved
                  as the first school administrator.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-slate-600">
                  Use the email address listed as the institution&apos;s application contact. If the school and first
                  administrator have already been approved, recheck access or ask the Platform Super Admin to review
                  the request.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => void reloadSession()} disabled={isLoading}>
                    {isLoading ? "Checking access..." : "Recheck access"}
                  </Button>
                  <Button variant="outline" onClick={() => void signOut()}>Sign Out</Button>
                </div>
                <Link
                  to={slug ? `/i/${slug}` : "/"}
                  className="inline-block text-xs font-medium text-blue-700 hover:underline"
                >
                  Back to {inst?.short_name ?? "school website"}
                </Link>
              </CardContent>
            </Card>
          </div>
        );
      }
      return <Navigate to="/" replace />;
    }

    const activeRole = session.activeMembership?.roleCode;
    if (resolvedKind === "super_admin") {
      return <Navigate to={session.isPlatformSuperAdmin ? "/super-admin" : getAuthenticatedHomePath(session)} replace />;
    }
    if (resolvedKind === "student") {
      if (
        (activeRole === "student" || activeRole === "guardian") &&
        (!slug || session.activeMembership?.institution.slug === slug)
      ) {
        return <Navigate to={activeRole === "guardian" ? "/app/guardian-portal" : "/app/student-portal"} replace />;
      }
      return <Navigate to={getAuthenticatedHomePath(session)} replace />;
    }
    if (resolvedKind === "admin") {
      if (
        activeRole &&
        activeRole !== "student" &&
        activeRole !== "guardian" &&
        (!slug || session.activeMembership?.institution.slug === slug)
      ) {
        return <Navigate to={activeRole === "trainer" ? "/app/trainer-portal" : "/app/dashboard"} replace />;
      }
      return <Navigate to={getAuthenticatedHomePath(session)} replace />;
    }
    if (nextPath && (nextPath.startsWith("/super-admin") || nextPath.startsWith("/platform") || nextPath.startsWith("/app"))) {
      return <Navigate to={nextPath} replace />;
    }
    return <Navigate to={getAuthenticatedHomePath(session)} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);
      setNotice(null);
      if (mode === "signin") {
        const newSession =
          resolvedKind === "student" && slug && !email.includes("@")
            ? await signInStudent(slug, email.trim(), password)
            : await signIn(email, password);
        const roleCode = newSession?.activeMembership?.roleCode;
        if (newSession?.pendingInstitutionAdminApproval && !newSession.activeMembership) {
          setNotice("Your first administrator access request is awaiting Platform Super Admin approval.");
          return;
        }
        if (resolvedKind === "super_admin" && !newSession?.isPlatformSuperAdmin) {
          await signOut();
          setError("This account is not authorized for the Platform Super Admin Console.");
          return;
        }
        const validAdminRole = Boolean(roleCode && roleCode !== "student" && roleCode !== "guardian");
        const wrongStaffInstitution = Boolean(
          resolvedKind === "admin" &&
            slug &&
            validAdminRole &&
            newSession?.activeMembership?.institution.slug !== slug
        );
        if (resolvedKind === "admin" && (!validAdminRole || wrongStaffInstitution)) {
          await signOut();
          setError(wrongStaffInstitution
            ? "This account does not have staff access at this school."
            : roleCode
            ? `Students and Guardians must use the Student Login Portal (${slug ? `/i/${slug}/student-login` : "/student-login"}).`
            : "No active institution membership was found for this account.");
          return;
        }
        const validStudentRole = roleCode === "student" || roleCode === "guardian";
        const wrongStudentInstitution = Boolean(
          resolvedKind === "student" &&
            slug &&
            validStudentRole &&
            newSession?.activeMembership?.institution.slug !== slug
        );
        if (resolvedKind === "student" && (!validStudentRole || wrongStudentInstitution)) {
          await signOut();
          setError(wrongStudentInstitution
            ? "This account does not have student access at this school."
            : roleCode
            ? `Staff and Administrators must use the staff login (${slug ? `/${slug}/` : "/admin-login"}).`
            : "No active student or guardian membership was found for this account.");
          return;
        }
      } else {
        const res =
          resolvedKind === "student" && slug
            ? await signUpStudent(slug, admissionNumber.trim(), email, password, fullName)
            : await signUp(email, password, fullName);
        if (res.needsEmailConfirmation) {
          setNotice(
            resolvedKind === "student"
              ? "Account created. Confirm the email address listed in your student record, then sign in with your admission number and the password you chose."
              : "Account created. Check your email to confirm before signing in."
          );
          setMode("signin");
        }
      }
    } catch (err) {
      setError(getAuthenticationErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const titleText =
    resolvedKind === "super_admin"
      ? "Platform Super Admin Console"
      : resolvedKind === "student"
      ? `${inst?.short_name ?? "EduCore"} — Student Portal Login`
      : resolvedKind === "admin"
      ? `${inst?.short_name ?? "EduCore"} — Institution Admin & Staff Login`
      : `${inst?.short_name ?? "EduCore IMS"} Sign In`;

  const subtitleText =
    resolvedKind === "super_admin"
      ? "Platform governance, tenant provisioning & subscription licensing"
      : resolvedKind === "student"
      ? "Access your timetable, CBET progress, exam results, fee statements & M-Pesa payments"
      : "Principal, Registrar, Finance Officer, HOD, HR & Trainer operations portal";

  return (
    <div
      className="flex min-h-screen items-center justify-center px-4 py-12"
      style={{
        background: `linear-gradient(135deg, ${secondaryColor} 0%, ${primaryColor} 100%)`,
      }}
    >
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-between text-xs text-white/80">
          <Link to={slug ? `/i/${slug}` : "/"} className="inline-flex items-center gap-1 hover:text-white">
            <ArrowLeft className="h-3.5 w-3.5" /> {slug ? `Back to ${inst?.short_name ?? slug} Website` : "Back to EduCore Home"}
          </Link>
          <span>
            {resolvedKind === "student"
              ? "Student Portal"
              : resolvedKind === "super_admin"
              ? "Super Admin"
              : "Staff & Admin"}
          </span>
        </div>

        <div className="text-center text-white">
          <div
            className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-white/15 font-bold text-white shadow-lg backdrop-blur"
          >
            {resolvedKind === "student" ? (
              <GraduationCap className="h-6 w-6" />
            ) : resolvedKind === "super_admin" ? (
              <Shield className="h-6 w-6" />
            ) : (
              <Building2 className="h-6 w-6" />
            )}
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{inst?.name ?? "EduCore IMS"}</h1>
          <p className="mt-1 text-xs text-white/80">{subtitleText}</p>
        </div>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                {mode === "signin" ? <Lock className="h-4 w-4 text-blue-800" /> : <UserPlus className="h-4 w-4 text-blue-800" />}
                {mode === "signin" ? titleText : "Create Account"}
              </CardTitle>
              <button
                hidden={resolvedKind === "student" && !slug}
                type="button"
                className="text-xs font-medium text-blue-700 hover:underline dark:text-blue-400"
                onClick={() => {
                  setMode(mode === "signin" ? "signup" : "signin");
                  setError(null);
                  setNotice(null);
                }}
              >
                {mode === "signin" ? "Create account" : "Back to sign in"}
              </button>
            </div>
            <CardDescription>
              Deployment mode: <span className="font-mono font-semibold">{env.deploymentMode}</span>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!isConfigured && (
              <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">Backend Configuration Required</p>
                    <p className="mt-1">
                      Set <code className="font-mono">VITE_SUPABASE_URL</code> and{" "}
                      <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> and apply migrations{" "}
                      <code className="font-mono">0001</code>–<code className="font-mono">0024</code>.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {resolvedKind === "admin" && mode === "signin" && (
              <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                Registering a school submits an application; it does not create a login account or password. If this is
                your first sign-in, choose <span className="font-semibold">Create account</span>, use the application
                contact email, and set a password. School access is available after the institution and first admin are
                approved.
              </div>
            )}
            {resolvedKind === "student" && slug && mode === "signin" && (
              <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                First time here? Create an account with the email recorded by your school, confirm it from your inbox,
                then sign in using your admission number and your own password. Admission numbers are never used as
                passwords.
              </div>
            )}
            {resolvedKind === "student" && mode === "signup" && (
              <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200">
                Your email must match the one in your student record. You will need to confirm it before your student
                profile is linked to this account.
              </div>
            )}

            {notice && <SuccessBanner message={notice} />}
            {error && <ErrorState error={error} />}

            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === "signup" && (
                <div>
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input
                    id="fullName"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Clinton Ochieng"
                  />
                </div>
              )}
              {resolvedKind === "student" && mode === "signup" && (
                <div>
                  <Label htmlFor="admissionNumber">Admission Number</Label>
                  <Input
                    id="admissionNumber"
                    required
                    value={admissionNumber}
                    onChange={(e) => setAdmissionNumber(e.target.value)}
                    placeholder="e.g. ZTTI/ICT/2026/001"
                  />
                </div>
              )}
              <div>
                <Label htmlFor="email">
                  {resolvedKind === "student"
                    ? mode === "signin" && slug
                      ? "Admission Number (or guardian email)"
                      : "Student Email"
                    : "Institutional Email"}
                </Label>
                <Input
                  id="email"
                  type={resolvedKind === "student" && mode === "signin" && slug ? "text" : "email"}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    resolvedKind === "super_admin"
                      ? "ochiengclinton993@gmail.com"
                      : resolvedKind === "student"
                      ? mode === "signin" && slug
                        ? "NORTH/ICT/2026/001 or guardian@email"
                        : "student@nairobitti.ac.ke"
                      : "principal@nairobitti.ac.ke"
                  }
                />
              </div>
              <div>
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  minLength={resolvedKind === "student" && mode === "signup" ? 8 : 6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <Button type="submit" className="w-full" disabled={submitting || !isConfigured}>
                {submitting
                  ? "Verifying credentials..."
                  : mode === "signin"
                  ? "Sign In"
                  : "Create Account"}
              </Button>
            </form>

            {/* Clear cross-links between separate login portals */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-800">
              {resolvedKind !== "student" && (
                <Link
                  to={slug ? `/i/${slug}/student-login` : "/student-login"}
                  className="font-medium text-blue-700 hover:underline dark:text-blue-400"
                >
                  Student Login Portal →
                </Link>
              )}
              {resolvedKind !== "admin" && resolvedKind !== "student" && (
                <Link
                  to={slug ? `/${slug}/` : "/admin-login"}
                  className="font-medium text-blue-700 hover:underline dark:text-blue-400"
                >
                  Staff Login →
                </Link>
              )}
              <Link
                to={slug ? `/apply/${slug}` : "/#register"}
                className="font-medium text-slate-600 hover:underline dark:text-slate-300"
              >
                {slug ? "Apply Online" : "Register Institution"}
              </Link>
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center justify-center gap-2 text-[11px] text-white/70">
          <Server className="h-3.5 w-3.5" />
          <span>Separate Student, Institution Admin &amp; Platform Super Admin Authentication</span>
        </div>
      </div>
    </div>
  );
}
