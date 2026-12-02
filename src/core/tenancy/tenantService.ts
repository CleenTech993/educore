import type { ModuleCode, TenantMembership, UserSessionContext } from "./types";
import { tryGetSupabaseClient } from "../configuration/supabaseClient";

export class TenantSecurityError extends Error {
  constructor(message: string, public readonly code: "CROSS_TENANT" | "MODULE_DISABLED" | "SUBSCRIPTION_BLOCKED" | "UNAUTHORIZED") {
    super(message);
    this.name = "TenantSecurityError";
  }
}

export function isModuleEnabled(membership: TenantMembership | null, moduleCode: ModuleCode): boolean {
  if (!membership) return false;
  if (membership.subscriptionStatus === "expired" || membership.subscriptionStatus === "suspended") {
    return false;
  }
  return membership.enabledModules.includes(moduleCode);
}

export function assertTenantAccess(
  session: UserSessionContext,
  targetTenantId: string,
  requiredModule?: ModuleCode
): TenantMembership {
  const membership = session.memberships.find(
    (m) => m.tenantId === targetTenantId && m.status === "active"
  );

  if (!membership) {
    throw new TenantSecurityError(
      `Access denied: user does not hold an active membership for institution ${targetTenantId}.`,
      "CROSS_TENANT"
    );
  }

  if (membership.institution.status === "suspended" || membership.institution.status === "deactivated") {
    throw new TenantSecurityError(
      `Institution ${membership.institution.name} is currently ${membership.institution.status}.`,
      "SUBSCRIPTION_BLOCKED"
    );
  }

  if (requiredModule && !isModuleEnabled(membership, requiredModule)) {
    throw new TenantSecurityError(
      `Module '${requiredModule}' is disabled or subscription is inactive for ${membership.institution.name}. Historical data remains preserved.`,
      "MODULE_DISABLED"
    );
  }

  return membership;
}

export async function switchInstitutionSession(
  session: UserSessionContext,
  targetTenantId: string
): Promise<UserSessionContext> {
  const membership = assertTenantAccess(session, targetTenantId);
  const client = tryGetSupabaseClient();

  if (client) {
    const { error } = await client.rpc("switch_active_tenant", { p_tenant_id: targetTenantId });
    if (error) {
      throw new TenantSecurityError(error.message, "UNAUTHORIZED");
    }
  }

  return {
    ...session,
    activeTenantId: targetTenantId,
    activeMembership: membership,
  };
}

export function applyInstitutionTheme(membership: TenantMembership | null): void {
  if (typeof document === "undefined" || !membership) return;
  const root = document.documentElement;
  root.style.setProperty("--educore-brand-primary", membership.institution.branding.primaryColor);
  root.style.setProperty("--educore-brand-secondary", membership.institution.branding.secondaryColor);
  root.style.setProperty("--educore-brand-accent", membership.institution.branding.accentColor);
}
