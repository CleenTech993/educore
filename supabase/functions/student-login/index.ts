import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.47.10";
import { corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

const invalidCredentials = () =>
  jsonResponse(
    { error: "Admission number or password is incorrect, or the student account has not been activated." },
    401
  );

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const body = await req.json();
    const slug = typeof body.slug === "string" ? body.slug.trim().toLowerCase() : "";
    const admissionNumber =
      typeof body.admission_number === "string" ? body.admission_number.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (
      !/^[a-z0-9-]{3,64}$/.test(slug) ||
      admissionNumber.length < 1 ||
      admissionNumber.length > 64 ||
      password.length < 1 ||
      password.length > 128
    ) {
      return invalidCredentials();
    }

    const admin = createServiceClient();
    const { data: institution, error: institutionError } = await admin
      .from("institutions")
      .select("id")
      .eq("slug", slug)
      .eq("status", "active")
      .maybeSingle();
    if (institutionError) throw institutionError;

    let loginEmail: string | null = null;
    if (institution) {
      const { data: student, error: studentError } = await admin
        .from("students")
        .select("email")
        .eq("tenant_id", institution.id)
        .eq("admission_number", admissionNumber)
        .in("status", ["admitted", "active"])
        .maybeSingle();
      if (studentError) throw studentError;
      loginEmail = student?.email ?? null;
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) {
      throw new Error("Missing SUPABASE_URL or SUPABASE_ANON_KEY");
    }
    const authClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false },
    });
    const { data, error } = await authClient.auth.signInWithPassword({
      email: loginEmail ?? `unmatched-${crypto.randomUUID()}@invalid.educore`,
      password: loginEmail ? password : crypto.randomUUID(),
    });

    if (error || !data.session) return invalidCredentials();
    return jsonResponse({
      session: {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
    });
  } catch (error) {
    console.error("Student sign-in failed.", error);
    return jsonResponse({ error: "Student sign-in is temporarily unavailable. Please try again." }, 500);
  }
});
