import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ModuleCode, TenantMembership, UserSessionContext } from "../tenancy/types";
import { applyInstitutionTheme, isModuleEnabled, switchInstitutionSession } from "../tenancy/tenantService";
import { hasPermission, type PermissionCode } from "../permissions/permissions";
import { getAppEnvironment } from "../configuration/env";
import { tryGetSupabaseClient } from "../configuration/supabaseClient";
import { getErrorMessage } from "./authErrors";

interface AuthContextValue {
  session: UserSessionContext | null;
  isLoading: boolean;
  error: string | null;
  isConfigured: boolean;
  signIn: (email: string, password: string) => Promise<UserSessionContext | null>;
  signInStudent: (slug: string, admissionNumber: string, password: string) => Promise<UserSessionContext | null>;
  signUpStudent: (
    slug: string,
    admissionNumber: string,
    email: string,
    password: string,
    fullName: string
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  signUp: (email: string, password: string, fullName: string) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  switchInstitution: (tenantId: string) => Promise<void>;
  can: (permission: PermissionCode) => boolean;
  moduleActive: (moduleCode: ModuleCode) => boolean;
  reloadSession: () => Promise<UserSessionContext | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const env = getAppEnvironment();
  const [session, setSession] = useState<UserSessionContext | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sessionLoadErrorRef = useRef<string | null>(null);

  const loadSupabaseSession = useCallback(async (): Promise<UserSessionContext | null> => {
    const client = tryGetSupabaseClient();
    if (!client) {
      setIsLoading(false);
      return null;
    }

    try {
      setIsLoading(true);
      setError(null);
      sessionLoadErrorRef.current = null;
      const { data: authData, error: authErr } = await client.auth.getUser();
      if (authErr) throw authErr;
      if (!authData.user) {
        setSession(null);
        return null;
      }

      const user = authData.user;

      // Self-heal allowlisted Platform Super Admins (e.g., ochiengclinton993@gmail.com)
      let rpcSuperAdmin = false;
      const { data: bootstrapData, error: bootstrapErr } = await client.rpc("bootstrap_super_admin_session");
      if (bootstrapErr) throw bootstrapErr;
      if (bootstrapData && typeof bootstrapData === "object") {
        rpcSuperAdmin = Boolean((bootstrapData as { is_platform_super_admin?: boolean }).is_platform_super_admin);
      }

      const [profileResult, platformAdminResult, membershipsResult] = await Promise.all([
        client.from("user_profiles").select("*").eq("id", user.id).maybeSingle(),
        client.from("platform_admins").select("id, is_active").eq("user_id", user.id).maybeSingle(),
        client
          .from("tenant_memberships")
          .select(`
            id, tenant_id, user_id, role_id, status, is_default, scoped_campus_id, scoped_department_id,
            role:tenant_roles!tenant_memberships_tenant_id_role_id_fkey(code, name),
            institution:institutions(*)
          `)
          .eq("user_id", user.id)
          .eq("status", "active"),
      ]);
      const queryError = profileResult.error ?? platformAdminResult.error ?? membershipsResult.error;
      if (queryError) throw queryError;

      const { data: profile } = profileResult;
      const { data: platformAdmin } = platformAdminResult;
      const { data: membershipRows } = membershipsResult;
      const { data: pendingAdminApprovals, error: pendingApprovalError } = await client
        .from("initial_institution_admin_approvals")
        .select("id")
        .eq("user_id", user.id)
        .eq("status", "pending");
      if (pendingApprovalError) {
        throw new Error(
          `Could not verify first-administrator approval status. Apply migration 0017_initial_admin_approval_and_staff_roles.sql. (${pendingApprovalError.message})`
        );
      }

      const tenantIds = [...new Set((membershipRows ?? []).map((row: Record<string, unknown>) => String(row.tenant_id)))];
      let entitlementsByTenant = new Map<string, Array<{ module_code: ModuleCode; is_enabled: boolean }>>();
      const permissionsByRole = new Map<string, string[]>();
      const rolesByMembership = new Map<string, Array<{ roleId: string; code: string; name: string }>>();
      const departmentPermissionsByTenant = new Map<string, string[]>();

      if (tenantIds.length > 0) {
        const { data: entitlementRows, error: entitlementError } = await client
          .from("tenant_module_entitlements")
          .select("tenant_id, module_code, is_enabled")
          .in("tenant_id", tenantIds);
        if (entitlementError) throw entitlementError;

        entitlementsByTenant = new Map();
        for (const entitlement of entitlementRows ?? []) {
          const tenantId = String(entitlement.tenant_id);
          const tenantEntitlements = entitlementsByTenant.get(tenantId) ?? [];
          tenantEntitlements.push({
            module_code: entitlement.module_code as ModuleCode,
            is_enabled: Boolean(entitlement.is_enabled),
          });
          entitlementsByTenant.set(tenantId, tenantEntitlements);
        }

        const { data: rolePermissionRows, error: rolePermissionError } = await client
          .from("tenant_role_permissions")
          .select("tenant_id, role_id, permission:permissions(code)")
          .in("tenant_id", tenantIds);
        if (rolePermissionError) throw rolePermissionError;

        const { data: membershipRoleRows, error: membershipRoleError } = await client
          .from("tenant_membership_roles")
          .select(
            "tenant_id, membership_id, role_id, role:tenant_roles!tenant_membership_roles_tenant_id_role_id_fkey(code, name)"
          )
          .in("tenant_id", tenantIds);
        if (membershipRoleError) {
          throw new Error(
            `Could not load additional staff roles. Apply migration 0025_multiple_staff_roles.sql. (${membershipRoleError.message})`
          );
        }

        for (const membershipRole of membershipRoleRows ?? []) {
          const roleRows = membershipRole.role;
          const role = Array.isArray(roleRows) ? roleRows[0] : roleRows;
          if (!role || typeof role.code !== "string" || typeof role.name !== "string") continue;
          const membershipId = String(membershipRole.membership_id);
          const assignments = rolesByMembership.get(membershipId) ?? [];
          assignments.push({
            roleId: String(membershipRole.role_id),
            code: role.code,
            name: role.name,
          });
          rolesByMembership.set(membershipId, assignments);
        }

        for (const rolePermission of rolePermissionRows ?? []) {
          const permissionRows = rolePermission.permission;
          const permission = Array.isArray(permissionRows) ? permissionRows[0] : permissionRows;
          if (!permission || typeof permission.code !== "string") continue;
          const roleId = String(rolePermission.role_id);
          const rolePermissions = permissionsByRole.get(roleId) ?? [];
          rolePermissions.push(permission.code);
          permissionsByRole.set(roleId, rolePermissions);
        }

        const { data: departmentPermissionRows, error: departmentPermissionError } = await client.rpc(
          "list_my_department_permissions"
        );
        if (departmentPermissionError) {
          throw new Error(
            `Could not load departmental position permissions. Apply migration 0072_department_position_permissions.sql. (${departmentPermissionError.message})`
          );
        }
        for (const row of departmentPermissionRows ?? []) {
          const tenantId = String((row as Record<string, unknown>).tenant_id);
          const permissionCode = (row as Record<string, unknown>).permission_code;
          if (!tenantIds.includes(tenantId) || typeof permissionCode !== "string") continue;
          const permissions = departmentPermissionsByTenant.get(tenantId) ?? [];
          permissions.push(permissionCode);
          departmentPermissionsByTenant.set(tenantId, permissions);
        }
      }

      const memberships: TenantMembership[] = (membershipRows ?? []).map((row: Record<string, unknown>) => {
        const inst = row.institution as Record<string, unknown>;
        const role = row.role as { code: string; name: string };
        const extraRoles = rolesByMembership.get(String(row.id)) ?? [];
        const roleCodes = [role?.code ?? "staff", ...extraRoles.map((assignedRole) => assignedRole.code)];
        const roleIds = [String(row.role_id), ...extraRoles.map((assignedRole) => assignedRole.roleId)];
        const effectivePermissions = [
          ...new Set([
            ...roleIds.flatMap((roleId) => permissionsByRole.get(roleId) ?? []),
            ...(departmentPermissionsByTenant.get(String(row.tenant_id)) ?? []),
          ]),
        ];
        const ents = entitlementsByTenant.get(String(row.tenant_id)) ?? [];

        return {
          id: String(row.id),
          tenantId: String(row.tenant_id),
          userId: String(row.user_id),
          roleCode: role?.code ?? "staff",
          roleName: role?.name ?? "Staff",
          roleCodes,
          roleNames: [role?.name ?? "Staff", ...extraRoles.map((assignedRole) => assignedRole.name)],
          permissions: roleCodes.some((code) => code === "principal" || code === "deputy_principal")
            ? ["*"]
            : effectivePermissions,
          status: row.status as TenantMembership["status"],
          isDefault: Boolean(row.is_default),
          scopedCampusId: row.scoped_campus_id ? String(row.scoped_campus_id) : undefined,
          scopedDepartmentId: row.scoped_department_id ? String(row.scoped_department_id) : undefined,
          enabledModules: ents.filter((e) => e.is_enabled).map((e) => e.module_code),
          subscriptionStatus: "active",
          institution: {
            id: String(inst.id),
            code: String(inst.code),
            slug: String(inst.slug),
            name: String(inst.name),
            shortName: String(inst.short_name ?? inst.code),
            educationModel: inst.education_model as TenantMembership["institution"]["educationModel"],
            status: inst.status as TenantMembership["institution"]["status"],
            email: String(inst.email),
            phone: String(inst.phone),
            county: String(inst.county ?? ""),
            physicalAddress: inst.physical_address ? String(inst.physical_address) : undefined,
            postalAddress: inst.postal_address ? String(inst.postal_address) : undefined,
            admissionNumberTemplate: String(inst.admission_number_template),
            branding: {
              logoUrl: inst.logo_url ? String(inst.logo_url) : undefined,
              primaryColor: String(inst.primary_color ?? "#1E3A8A"),
              secondaryColor: String(inst.secondary_color ?? "#0F172A"),
              accentColor: String(inst.accent_color ?? "#0284C7"),
            },
          },
        };
      });

      const activeId =
        (profile?.active_tenant_id as string | null) ??
        memberships.find((m) => m.isDefault)?.tenantId ??
        memberships[0]?.tenantId ??
        null;

      const activeMembership = memberships.find((m) => m.tenantId === activeId) ?? null;
      applyInstitutionTheme(activeMembership);

      const builtSession: UserSessionContext = {
        userId: user.id,
        email: user.email ?? "",
        fullName: String(profile?.full_name ?? user.email ?? "User"),
        isPlatformSuperAdmin: rpcSuperAdmin || Boolean(platformAdmin?.is_active),
        pendingInstitutionAdminApproval: (pendingAdminApprovals ?? []).length > 0,
        memberships,
        activeTenantId: activeId,
        activeMembership,
      };
      setSession(builtSession);
      return builtSession;
    } catch (err) {
      setSession(null);
      const message = getErrorMessage(err, "Failed to initialize session");
      sessionLoadErrorRef.current = message;
      setError(message);
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSupabaseSession();
  }, [loadSupabaseSession]);

  const signIn = async (email: string, password: string) => {
    const client = tryGetSupabaseClient();
    if (!client) throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
    const { error: signInErr } = await client.auth.signInWithPassword({ email, password });
    if (signInErr) throw signInErr;
    const verifiedSession = await loadSupabaseSession();
    if (!verifiedSession) {
      await client.auth.signOut();
      throw new Error(
        sessionLoadErrorRef.current ??
          "Unable to verify this account's access. Check your account status or contact your institution."
      );
    }
    return verifiedSession;
  };

  const activateStudentAccount = async (slug: string, admissionNumber: string) => {
    const client = tryGetSupabaseClient();
    if (!client) throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
    const { error: activationError } = await client.rpc("activate_student_account", {
      p_slug: slug,
      p_admission_number: admissionNumber,
    });
    if (activationError) throw activationError;
    const verifiedSession = await loadSupabaseSession();
    if (!verifiedSession) {
      throw new Error(
        sessionLoadErrorRef.current ??
          "Unable to verify this account's student access. Contact your institution."
      );
    }
    return verifiedSession;
  };

  const signInStudent = async (slug: string, admissionNumber: string, password: string) => {
    const client = tryGetSupabaseClient();
    if (!client) throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");

    const { data, error: loginError } = await client.functions.invoke("student-login", {
      body: { slug, admission_number: admissionNumber, password },
    });
    if (loginError) {
      const errorContext =
        typeof loginError === "object" && loginError !== null && "context" in loginError
          ? loginError.context
          : null;
      if (errorContext instanceof Response && errorContext.status >= 500) {
        throw new Error("Student sign-in is temporarily unavailable. Please try again later.");
      }
      throw new Error("Admission number or password is incorrect, or the student account has not been activated.");
    }

    const tokens = data?.session as { access_token?: string; refresh_token?: string } | undefined;
    if (!tokens?.access_token || !tokens.refresh_token) {
      throw new Error("Student sign-in could not be completed. Please try again or contact your institution.");
    }

    const { error: sessionError } = await client.auth.setSession({
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
    });
    if (sessionError) throw sessionError;

    try {
      return await activateStudentAccount(slug, admissionNumber);
    } catch (activationError) {
      await client.auth.signOut();
      throw activationError;
    }
  };

  const signUpStudent = async (
    slug: string,
    admissionNumber: string,
    email: string,
    password: string,
    fullName: string
  ) => {
    const client = tryGetSupabaseClient();
    if (!client) throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
    const { data, error: signUpError } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    if (signUpError) throw signUpError;
    if (!data.session) return { needsEmailConfirmation: true };

    try {
      await activateStudentAccount(slug, admissionNumber);
    } catch (activationError) {
      await client.auth.signOut();
      throw activationError;
    }
    return { needsEmailConfirmation: false };
  };

  const signUp = async (email: string, password: string, fullName: string) => {
    const client = tryGetSupabaseClient();
    if (!client) throw new Error("Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.");
    const { data, error: signUpErr } = await client.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    });
    if (signUpErr) throw signUpErr;
    if (data.session) {
      await loadSupabaseSession();
      return { needsEmailConfirmation: false };
    }
    return { needsEmailConfirmation: true };
  };

  const signOut = async () => {
    const client = tryGetSupabaseClient();
    if (client) await client.auth.signOut();
    setSession(null);
  };

  const switchInstitution = async (tenantId: string) => {
    if (!session) throw new Error("No active user session");
    const updated = await switchInstitutionSession(session, tenantId);
    applyInstitutionTheme(updated.activeMembership);
    setSession(updated);
  };

  const can = (permission: PermissionCode) =>
    hasPermission(session?.activeMembership ?? null, permission);

  const moduleActive = (moduleCode: ModuleCode) =>
    isModuleEnabled(session?.activeMembership ?? null, moduleCode);

  return (
    <AuthContext.Provider
      value={{
        session,
        isLoading,
        error,
        isConfigured: env.isSupabaseConfigured,
        signIn,
        signInStudent,
        signUpStudent,
        signUp,
        signOut,
        switchInstitution,
        can,
        moduleActive,
        reloadSession: loadSupabaseSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
