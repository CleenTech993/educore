import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, GraduationCap } from "lucide-react";
import { getSupabaseClient, tryGetSupabaseClient } from "../../../core/configuration/supabaseClient";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { submitOnlineApplication } from "../services/admissionsService";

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
  const hasDb = Boolean(tryGetSupabaseClient());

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

  const form = useForm<z.infer<typeof publicApplySchema>>({
    resolver: zodResolver(publicApplySchema),
    defaultValues: { gender: "male", guardian_relationship: "Parent" },
  });

  const submitMutation = useMutation({
    mutationFn: (vals: z.infer<typeof publicApplySchema>) =>
      submitOnlineApplication(instQuery.data!.inst.code, {
        ...vals,
        tenant_id: instQuery.data!.inst.id,
      }),
    onSuccess: (app) => {
      setErrMsg(null);
      setSubmittedRef(app.application_number);
      form.reset();
    },
    onError: (e) => setErrMsg(e instanceof Error ? e.message : "Failed to submit application"),
  });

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
                <div><Label>Email</Label><Input type="email" {...form.register("email")} /></div>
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
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
