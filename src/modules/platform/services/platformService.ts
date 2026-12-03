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
  education_model: "tvet" | "university" | "secondary" | "primary" | "mixed";
  tvet_registration_no: string | null;
  county: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  requested_plan_code: string;
  status: "pending" | "verified" | "approved" | "rejected";
  created_at: string;
}

export interface InstitutionRegistrationDetails {
  applicationId: string;
  institutionName: string;
  proposedCode: string;
  proposedSlug: string;
  educationModel: "tvet" | "university" | "secondary" | "primary" | "mixed";
  tvetRegistrationNo: string;
  county: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
}

export interface InitialInstitutionAdminApprovalRow {
  id: string;
  tenant_id: string;
  user_id: string;
  institution_name: string;
  institution_code: string;
  email: string;
  full_name: string;
  requested_at: string;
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
  initialAdminApprovals: InitialInstitutionAdminApprovalRow[];
  plans: SubscriptionPlanRow[];
  tickets: SupportTicketRow[];
}> {
  const client = getSupabaseClient();
  const [instRes, appRes, planRes, subRes, invRes, ticketRes, approvalsRes] = await Promise.all([
    client.from("institutions").select("*").order("created_at", { ascending: false }),
    client.from("institution_applications").select("*").order("created_at", { ascending: false }),
    client.from("subscription_plans").select("*").order("price_annual_kes", { ascending: true }),
    client.from("tenant_subscriptions").select("id, status"),
    client.from("subscription_invoices").select("amount_kes, status"),
    client.from("support_tickets").select("*").order("created_at", { ascending: false }),
    client
      .from("initial_institution_admin_approvals")
      .select("id, tenant_id, user_id, requested_at")
      .eq("status", "pending")
      .order("requested_at", { ascending: true }),
  ]);

  const institutions = (instRes.data ?? []) as PlatformInstitutionRow[];
  const applications = (appRes.data ?? []) as InstitutionApplicationRow[];
  const plans = (planRes.data ?? []) as SubscriptionPlanRow[];
  const subs = (subRes.data ?? []) as Array<{ id: string; status: SubscriptionStatus }>;
  const invoices = (invRes.data ?? []) as Array<{ amount_kes: number; status: string }>;
  const tickets = (ticketRes.data ?? []) as SupportTicketRow[];
  const approvalRows = approvalsRes.data ?? [];
  if (approvalsRes.error) {
    throw new Error(
      `Could not load first-administrator approvals. Apply migration 0017_initial_admin_approval_and_staff_roles.sql. (${approvalsRes.error.message})`
    );
  }

  let initialAdminApprovals: InitialInstitutionAdminApprovalRow[] = [];
  if (approvalRows.length > 0) {
    const tenantIds = [...new Set(approvalRows.map((row) => row.tenant_id))];
    const userIds = [...new Set(approvalRows.map((row) => row.user_id))];
    const [approvalInstitutions, approvalUsers] = await Promise.all([
      client.from("institutions").select("id, name, code").in("id", tenantIds),
      client.from("user_profiles").select("id, email, full_name").in("id", userIds),
    ]);

    if (approvalInstitutions.error) throw new Error(approvalInstitutions.error.message);
    if (approvalUsers.error) throw new Error(approvalUsers.error.message);

    const institutionsById = new Map((approvalInstitutions.data ?? []).map((row) => [row.id, row]));
    const usersById = new Map((approvalUsers.data ?? []).map((row) => [row.id, row]));
    initialAdminApprovals = approvalRows.map((row) => {
      const institution = institutionsById.get(row.tenant_id);
      const user = usersById.get(row.user_id);
      if (!institution || !user) {
        throw new Error("An initial administrator approval is missing its institution or user profile.");
      }
      return {
        id: row.id,
        tenant_id: row.tenant_id,
        user_id: row.user_id,
        institution_name: institution.name,
        institution_code: institution.code,
        email: user.email,
        full_name: user.full_name,
        requested_at: row.requested_at,
      };
    });
  }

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
    initialAdminApprovals,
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
  const normalizedCode = input.proposed_code.toUpperCase().trim();
  const normalizedSlug = input.proposed_slug.toLowerCase().trim();

  // Prefer SECURITY DEFINER RPC so anonymous visitors do not hit INSERT+SELECT RLS conflicts
  const { data: rpcData, error: rpcError } = await client.rpc("submit_institution_onboarding", {
    p_institution_name: input.institution_name.trim(),
    p_proposed_code: normalizedCode,
    p_proposed_slug: normalizedSlug,
    p_education_model: input.education_model,
    p_county: input.county.trim(),
    p_contact_name: input.contact_name.trim(),
    p_contact_email: input.contact_email.trim().toLowerCase(),
    p_contact_phone: input.contact_phone.trim(),
    p_requested_plan_code: input.requested_plan_code,
    p_tvet_registration_no: input.tvet_registration_no?.trim() || null,
  });

  if (!rpcError && rpcData) {
    return rpcData as { id: string; institution_name: string; proposed_code: string };
  }

  // Fallback to direct INSERT without .select() (avoids requiring public SELECT policy)
  const generatedId = crypto.randomUUID();
  const { error } = await client.from("institution_applications").insert({
    id: generatedId,
    ...input,
    proposed_code: normalizedCode,
    proposed_slug: normalizedSlug,
    status: "pending",
  });

  if (error) throw new Error(error.message);
  return {
    id: generatedId,
    institution_name: input.institution_name.trim(),
    proposed_code: normalizedCode,
  };
}

export async function provisionInstitutionFromApplication(app: InstitutionApplicationRow): Promise<void> {
  const client = getSupabaseClient();

  // Execute transactional PostgreSQL RPC first (works without separate Edge Function deployment)
  const { error: rpcError } = await client.rpc("approve_and_provision_institution", {
    p_application_id: app.id,
  });

  if (!rpcError) return;

  // Fallback to Edge Function only if RPC is not yet deployed
  if (rpcError.message.includes("approve_and_provision_institution")) {
    const { data, error } = await client.functions.invoke("tenant-provision", {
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
    if (error) {
      throw new Error(
        `Provisioning failed. Apply migration 0016_provision_institution_rpc.sql in Supabase SQL Editor. (${error.message})`
      );
    }
    if (data?.error) throw new Error(String(data.error));

    await client
      .from("institution_applications")
      .update({ status: "approved", reviewed_at: new Date().toISOString() })
      .eq("id", app.id);
    return;
  }

  throw new Error(rpcError.message);
}

export async function rejectInstitutionApplication(applicationId: string, reason?: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client
    .from("institution_applications")
    .update({
      status: "rejected",
      review_notes: reason ?? "Rejected by Platform Super Admin",
      reviewed_at: new Date().toISOString(),
    })
    .eq("id", applicationId);
  if (error) throw new Error(error.message);
}

export async function updateInstitutionRegistrationDetails(
  details: InstitutionRegistrationDetails
): Promise<{ contactEmailChanged: boolean; institutionId: string | null }> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc("update_institution_registration_details", {
    p_application_id: details.applicationId,
    p_institution_name: details.institutionName.trim(),
    p_proposed_code: details.proposedCode.trim().toUpperCase(),
    p_proposed_slug: details.proposedSlug.trim().toLowerCase(),
    p_education_model: details.educationModel,
    p_tvet_registration_no: details.tvetRegistrationNo.trim() || null,
    p_county: details.county.trim(),
    p_contact_name: details.contactName.trim(),
    p_contact_email: details.contactEmail.trim().toLowerCase(),
    p_contact_phone: details.contactPhone.trim(),
  });

  if (error) {
    throw new Error(
      error.message.includes("update_institution_registration_details")
        ? `Could not update school details. Apply migration 0019_update_institution_registration_details.sql. (${error.message})`
        : error.message
    );
  }

  const result = data as { contact_email_changed?: boolean; provisioned_institution_id?: string | null };
  return {
    contactEmailChanged: Boolean(result.contact_email_changed),
    institutionId: result.provisioned_institution_id ?? null,
  };
}

export async function approveInitialInstitutionAdmin(approvalId: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc("approve_initial_institution_admin", {
    p_approval_id: approvalId,
  });
  if (error) throw new Error(error.message);
}

export async function rejectInitialInstitutionAdmin(approvalId: string, reason?: string): Promise<void> {
  const client = getSupabaseClient();
  const { error } = await client.rpc("reject_initial_institution_admin", {
    p_approval_id: approvalId,
    p_reason: reason ?? null,
  });
  if (error) throw new Error(error.message);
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
