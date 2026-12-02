import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { user } = await authenticateRequest(req);
    const admin = createServiceClient();
    const { tenant_id, document_type, entity_type, entity_id, metadata } = await req.json();

    if (!tenant_id || !document_type || !entity_type || !entity_id) {
      return jsonResponse({ error: "Missing document parameters" }, 400);
    }

    const secret = Deno.env.get("DOCUMENT_VERIFICATION_SECRET") ?? "educore-dev-signing-key";
    const refNo = `DOC-${document_type.slice(0, 3).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;
    const raw = `${tenant_id}:${document_type}:${entity_id}:${refNo}:${secret}`;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    const verificationHash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");

    const { data, error } = await admin
      .from("generated_documents")
      .insert({
        tenant_id,
        document_type,
        reference_number: refNo,
        verification_hash: verificationHash,
        entity_type,
        entity_id,
        metadata: metadata ?? {},
        issued_by: user.id,
      })
      .select()
      .single();

    if (error) return jsonResponse({ error: error.message }, 400);
    return jsonResponse({ document: data }, 201);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Document generation error" }, 500);
  }
});
