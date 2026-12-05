import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { authenticateRequest, corsHeaders, createServiceClient, jsonResponse } from "../_shared/supabaseAdmin.ts";

interface ProvisionPayload {
  code: string;
  slug: string;
  name: string;
  education_model: "tvet" | "university" | "secondary" | "primary";
  email: string;
  phone: string;
  county: string;
  plan_code: string;
  principal_user_id?: string;
}

const DEFAULT_ROLES = [
  { code: "principal", name: "Principal", hierarchy: 100, perms: ["leadership.dashboard.view", "leadership.executive.view", "leadership.decisions.manage", "leadership.directives.manage", "leadership.meetings.manage", "leadership.meetings.approve", "leadership.correspondence.manage", "leadership.reports.view"] },
  { code: "deputy_principal", name: "Deputy Principal", hierarchy: 90, perms: ["leadership.dashboard.view", "leadership.reports.view"] },
  { code: "registrar", name: "Registrar", hierarchy: 80, perms: ["admissions.configure", "admissions.read", "admissions.review", "admissions.approve", "students.read", "students.manage", "documents.read", "reports.read"] },
  { code: "academic_registrar", name: "Academic Registrar", hierarchy: 80, perms: ["academics.configure", "academics.programmes.manage", "academics.curriculum.manage", "academics.cohorts.manage", "exams.results.read", "exams.results.approve", "graduation.manage", "reports.read"] },
  { code: "hod", name: "Head of Department", hierarchy: 70, perms: ["students.read", "cbet.assess", "cbet.moderate", "exams.results.read", "timetable.manage", "attendance.mark", "reports.read"] },
  { code: "trainer", name: "Trainer / Lecturer", hierarchy: 50, perms: ["students.read", "cbet.assess", "exams.marks.enter", "attendance.mark"] },
  { code: "finance_officer", name: "Finance Officer", hierarchy: 75, perms: ["students.read", "finance.read", "finance.invoices.manage", "finance.mpesa.reconcile", "finance.accounting.manage", "documents.read", "reports.read"] },
  { code: "hr_officer", name: "HR Officer", hierarchy: 70, perms: ["hr.staff.read", "hr.payroll.manage", "reports.read"] },
  { code: "librarian", name: "Librarian", hierarchy: 50, perms: ["students.read", "library.manage"] },
  { code: "hostel_manager", name: "Hostel Manager", hierarchy: 50, perms: ["students.read", "hostel.manage"] },
  { code: "attachment_coordinator", name: "Attachment Coordinator", hierarchy: 55, perms: ["students.read", "attachment.manage"] },
  { code: "storekeeper", name: "Storekeeper / Procurement", hierarchy: 50, perms: ["inventory.manage"] },
  { code: "welfare_officer", name: "Welfare & Counselling Officer", hierarchy: 60, perms: ["students.read", "welfare.confidential.manage"] },
  { code: "student", name: "Student", hierarchy: 10, perms: [] },
  { code: "guardian", name: "Parent / Guardian", hierarchy: 10, perms: [] },
];

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { user } = await authenticateRequest(req);
    const admin = createServiceClient();

    // Verify caller is an active Platform Super Admin
    const { data: platformAdmin } = await admin
      .from("platform_admins")
      .select("id, can_provision_tenants")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .single();

    if (!platformAdmin?.can_provision_tenants) {
      return jsonResponse({ error: "Forbidden: Platform Super Admin privilege required" }, 403);
    }

    const payload = (await req.json()) as ProvisionPayload;
    const { data: plan } = await admin
      .from("subscription_plans")
      .select("*")
      .eq("code", payload.plan_code)
      .single();

    if (!plan) return jsonResponse({ error: "Invalid subscription plan" }, 400);

    // 1. Create institution
    const { data: inst, error: instErr } = await admin
      .from("institutions")
      .insert({
        code: payload.code.toUpperCase(),
        slug: payload.slug.toLowerCase(),
        name: payload.name,
        education_model: payload.education_model,
        status: "active",
        email: payload.email,
        phone: payload.phone,
        county: payload.county,
        subdomain: payload.slug.toLowerCase(),
        approved_at: new Date().toISOString(),
        approved_by: user.id,
      })
      .select()
      .single();

    if (instErr) return jsonResponse({ error: instErr.message }, 400);

    // 2. Provision subscription & module entitlements
    await admin.from("tenant_subscriptions").insert({
      tenant_id: inst.id,
      plan_id: plan.id,
      status: "active",
      billing_cycle: "annual",
      ends_at: new Date(Date.now() + 365 * 86400 * 1000).toISOString(),
    });

    await admin.from("tenant_module_entitlements").insert(
      plan.included_modules.map((m: string) => ({
        tenant_id: inst.id,
        module_code: m,
        is_enabled: true,
        updated_by: user.id,
      }))
    );

    // 3. Provision default campus & assessment body
    await admin.from("campuses").insert({
      tenant_id: inst.id,
      code: "MAIN",
      name: `${payload.name} - Main Campus`,
      county: payload.county,
      is_main: true,
    });

    await admin.from("assessment_bodies").insert([
      { tenant_id: inst.id, code: "TVET_CDACC", name: "TVET Curriculum Development, Assessment and Certification Council", framework_type: "CBET" },
      { tenant_id: inst.id, code: "KNEC", name: "Kenya National Examinations Council", framework_type: "SUMMATIVE" },
    ]);

    // 4. Seed default Chart of Accounts
    await admin.from("chart_of_accounts").insert([
      { tenant_id: inst.id, account_code: "1010", account_name: "Cash & M-Pesa Clearing", account_type: "asset", is_system: true },
      { tenant_id: inst.id, account_code: "1200", account_name: "Student Fee Receivables", account_type: "asset", is_system: true },
      { tenant_id: inst.id, account_code: "4000", account_name: "Tuition & Training Fees Income", account_type: "income", is_system: true },
      { tenant_id: inst.id, account_code: "5010", account_name: "Workshop & Training Consumables", account_type: "expense", is_system: true },
    ]);

    // 5. Provision standard RBAC roles and attach permissions
    const { data: allPerms } = await admin.from("permissions").select("id, code");
    const permMap = new Map((allPerms ?? []).map((p: { id: string; code: string }) => [p.code, p.id]));

    let principalRoleId: string | null = null;
    for (const r of DEFAULT_ROLES) {
      const { data: role } = await admin
        .from("tenant_roles")
        .insert({
          tenant_id: inst.id,
          code: r.code,
          name: r.name,
          is_system: true,
          hierarchy_level: r.hierarchy,
        })
        .select()
        .single();

      if (role) {
        if (r.code === "principal") principalRoleId = role.id;
        const inserts = r.perms
          .map((code) => permMap.get(code))
          .filter(Boolean)
          .map((permission_id) => ({ tenant_id: inst.id, role_id: role.id, permission_id }));
        if (inserts.length > 0) {
          await admin.from("tenant_role_permissions").insert(inserts);
        }
      }
    }

    if (payload.principal_user_id && principalRoleId) {
      await admin.from("tenant_memberships").insert({
        tenant_id: inst.id,
        user_id: payload.principal_user_id,
        role_id: principalRoleId,
        status: "active",
        is_default: true,
        invited_by: user.id,
      });
    }

    await admin.from("audit_logs").insert({
      tenant_id: null,
      actor_user_id: user.id,
      actor_role: "platform_super_admin",
      action: "platform.tenant_provisioned",
      module_code: "platform",
      entity_type: "institution",
      entity_id: inst.id,
      new_values: { code: inst.code, plan: payload.plan_code },
    });

    return jsonResponse({ institution: inst, provisioned: true }, 201);
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : "Provisioning error" }, 500);
  }
});
