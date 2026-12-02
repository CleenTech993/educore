import React, { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { AlertCircle, Building2, Lock, Server } from "lucide-react";
import { useAuth } from "./AuthContext";
import { getAppEnvironment } from "../configuration/env";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from "../../shared/components/ui";
import { ErrorState } from "../../shared/components/PageStates";

export function LoginPage() {
  const { session, isConfigured, signIn } = useAuth();
  const env = getAppEnvironment();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session) {
    return <Navigate to={session.isPlatformSuperAdmin && !session.activeMembership ? "/platform" : "/app/dashboard"} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);
      await signIn(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950 to-slate-900 px-4 py-12">
      <div className="w-full max-w-md space-y-4">
        <div className="text-center text-white">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-blue-600 font-bold text-white shadow-lg">
            <Building2 className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">EduCore IMS</h1>
          <p className="mt-1 text-xs text-blue-200">
            Multi-Tenant Education Institution Management System
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-blue-800" />
              Institutional Sign In
            </CardTitle>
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
                      <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> in <code className="font-mono">.env</code>{" "}
                      (see <code className="font-mono">.env.example</code>) and apply migrations in{" "}
                      <code className="font-mono">supabase/migrations/</code> to authenticate against PostgreSQL.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {error && <ErrorState error={error} />}

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <Label htmlFor="email">Institution Email</Label>
                <Input
                  id="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="principal@nairobitti.ac.ke"
                />
              </div>
              <div>
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <Button type="submit" className="w-full" disabled={submitting || !isConfigured}>
                {submitting ? "Verifying credentials..." : "Sign In to EduCore"}
              </Button>
            </form>

            <div className="border-t border-slate-200 pt-3 text-center text-xs text-slate-500 dark:border-slate-800">
              Prospective student?{" "}
              <Link to="/apply/nairobi-tti" className="font-medium text-blue-700 hover:underline dark:text-blue-400">
                Open Public Admission Portal
              </Link>
            </div>
          </CardContent>
        </Card>

        <div className="flex items-center justify-center gap-2 text-[11px] text-slate-400">
          <Server className="h-3.5 w-3.5" />
          <span>Supports Cloud SaaS &amp; Self-Hosted Docker PostgreSQL Deployments</span>
        </div>
      </div>
    </div>
  );
}
