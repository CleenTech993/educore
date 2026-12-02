import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

/**
 * Advisory AI Insights Extension Point
 * IMPORTANT: AI never executes high-impact admission, exam, disciplinary or financial decisions.
 * All recommendations return requiresHumanReview: true for authorized staff sign-off.
 */
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    await authenticateRequest(req);
    const admin = createServiceClient();
    const { tenant_id, analysis_type } = (await req.json()) as {
      tenant_id: string;
      analysis_type: "at_risk_students" | "competency_gaps" | "fee_collection_trend";
    };

    if (!tenant_id) return jsonResponse({ error: "tenant_id is required" }, 400);

    if (analysis_type === "at_risk_students") {
      const { data: attendance } = await admin
        .from("attendance_records")
        .select("student_id, status")
        .eq("tenant_id", tenant_id);

      const stats = new Map<string, { total: number; present: number }>();
      for (const row of attendance ?? []) {
        const cur = stats.get(row.student_id) ?? { total: 0, present: 0 };
        cur.total += 1;
        if (row.status === "present" || row.status === "late") cur.present += 1;
        stats.set(row.student_id, cur);
      }

      const flagged = Array.from(stats.entries())
        .map(([student_id, s]) => ({
          student_id,
          attendance_rate: s.total > 0 ? Math.round((s.present / s.total) * 100) : 100,
          sessions_recorded: s.total,
        }))
        .filter((r) => r.sessions_recorded >= 4 && r.attendance_rate < 75);

      return jsonResponse({
        advisoryOnly: true,
        requiresHumanReview: true,
        analysis_type,
        findings: flagged,
        disclaimer: "Advisory analytics only. Academic/welfare interventions require staff review.",
      });
    }

    return jsonResponse({
      advisoryOnly: true,
      requiresHumanReview: true,
      analysis_type,
      findings: [],
      disclaimer: "Advisory analytics only.",
    });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "AI insights error" }, 500);
  }
});
