import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import type { InstitutionStatus, ModuleCode, SubscriptionStatus } from "../../../core/tenancy/types";

export interface PlatformOverviewStats {
  totalInstitutions: number;
  activeInstitutions: number;
  pendingApplications: number;
  suspendedInstitutions: number;
  activeSubscriptions: number;
  totalRevenueKes: number;
  openTickets: number;
}

export interface PlatformInstitutionRow {
  id: string;
  code: string;
  slug: string;
  name: string;
  county: string;
  education_model: string;
  status: InstitutionStatus;
  email: string;
  created_at: string;
}

export interface SubscriptionPlanRow {
  id: string;
  code: string;
  name: string;
  max_students: number;
  max_staff: number;
  max_campuses: number;
  storage_limit_mb: number;
  price_monthly_kes: number;
  price_annual_kes: number;
  included_modules: ModuleCode[];
}

export interface InstitutionApplicationRow {
  id: string;
  institution_name: string;
  proposed_code: string;
  proposed_slug: string;
  education_model: "tvet" | "university" | "secondary" | "primary";
  county: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  requested_plan_code: string;
  status: "pending" | "verified" | "approved" | "rejected";
  created_at: string;
}

export interface SupportTicketRow {
  id: string;
  tenant_id: string;
  ticket_number: string;
  subject: string;
  priority: string;
  status: string;
  created_at: string;
}

export async function fetchPlatformOverview(): Promise<{
  stats: PlatformOverviewStats;
  institutions: PlatformInstitutionRow[];
  applications: InstitutionApplicationRow[];
  plans: SubscriptionPlanRow[];
  tickets: SupportTicketRow[];
}> {
  const client = getSupabaseClient();
  const [instRes, appRes, planRes, subRes, invRes, ticketRes] = await Promise.all([
    client.from("institutions").select("*").order("created_at", { ascending: false }),
    client.from("institution_applications").select("*").order("created_at", { ascending: false }),
    client.from("subscription_plans").select("*").order("price_annual_kes", { ascending: true }),
    client.from("tenant_subscriptions").select("id, status"),
    client.from("subscription_invoices").select("amount_kes, status"),
    client.from("support_tickets").select("*").order("created_at", { ascending: false }),
  ]);

  const institutions = (instRes.data ?? []) as PlatformInstitutionRow[];
  const applications = (appRes.data ?? []) as InstitutionApplicationRow[];
  const plans = (planRes.data ?? []) as SubscriptionPlanRow[];
  const subs = (subRes.data ?? []) as Array<{ id: string; status: SubscriptionStatus }>;
  const invoices = (invRes.data ?? []) as Array<{ amount_kes: number; status: string }>;
  const tickets = (ticketRes.data ?? []) as SupportTicketRow[];

  const totalRevenueKes = invoices
    .filter((i) => i.status === "paid")
    .reduce((acc, i) => acc + Number(i.amount_kes), 0);

  return {
    stats: {
      totalInstitutions: institutions.length,
      activeInstitutions: institutions.filter((i) => i.status === "active").length,
      pendingApplications: applications.filter((a) => a.status === "pending" || a.status === "verified").length,
      suspendedInstitutions: institutions.filter((i) => i.status === "suspended").length,
      activeSubscriptions: subs.filter((s) => s.status === "active" || s.status === "trial").length,
      totalRevenueKes,
      openTickets: tickets.filter((t) => t.status === "open" || t.status === "in_progress").length,
    },
    institutions,
    applications,
    plans,
    tickets,
  };
}

export interface InstitutionOnboardingInput {
  institution_name: string;
  proposed_code: string;
  proposed_slug: string;
  education_model: "tvet" | "university" | "secondary" | "primary";
  tvet_registration_no?: string;
  county: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  requested_plan_code: "starter" | "professional" | "enterprise";
}

export async function submitInstitutionOnboardingApplication(
  input: InstitutionOnboardingInput
): Promise<{ id: string; institution_name: string; proposed_code: string }> {
  const client = getSupabaseClient();
  const { data, error } = await client
    .from("institution_applications")
    .insert({
      ...input,
      proposed_code: input.proposed_code.toUpperCase().trim(),
      proposed_slug: input.proposed_slug.toLowerCase().trim(),
      status: "pending",
    })
    .select("id, institution_name, proposed_code")
    .single();

  if (error) throw new Error(error.message);
  return data;
}

export async function provisionInstitutionFromApplication(app: InstitutionApplicationRow): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.functions.invoke("tenant-provision", {
    body: {
      code: app.proposed_code,
      slug: app.proposed_slug,
      name: app.institution_name,
      education_model: app.education_model,
      email: app.contact_email,
      phone: app.contact_phone,
      county: app.county,
      plan_code: app.requested_plan_code,
    },
  });
  if (error) throw new Error(error.message);

  await client
    .from("institution_applications")
    .update({ status: "approved", reviewed_at: new Date().toISOString() })
    .eq("id", app.id);
}

export async function updateInstitutionLifecycleStatus(
  institutionId: string,
  status: InstitutionStatus
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from("institutions").update({ status }).eq("id", institutionId);
  if (error) throw new Error(error.message);
}

export async function toggleTenantModuleEntitlement(
  tenantId: string,
  moduleCode: ModuleCode,
  isEnabled: boolean
): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.from("tenant_module_entitlements").upsert(
    {
      tenant_id: tenantId,
      module_code: moduleCode,
      is_enabled: isEnabled,
      disabled_at: isEnabled ? null : new Date().toISOString(),
    },
    { onConflict: "tenant_id,module_code" }
  );
  if (error) throw new Error(error.message);
}

export async function grantAuditedSupportAccess(params: {
  platformAdminUserId: string;
  tenantId: string;
  ticketRef: string;
  reason: string;
  hoursValid: number;
}): Promise<void> {
  const client = getSupabaseClient();
  const expiresAt = new Date(Date.now() + params.hoursValid * 3600 * 1000).toISOString();
  const { error } = await client.from("platform_support_access_grants").insert({
    platform_admin_user_id: params.platformAdminUserId,
    tenant_id: params.tenantId,
    support_ticket_ref: params.ticketRef,
    reason: params.reason,
    granted_by_user_id: params.platformAdminUserId,
    expires_at: expiresAt,
  });
  if (error) throw new Error(error.message);
}
