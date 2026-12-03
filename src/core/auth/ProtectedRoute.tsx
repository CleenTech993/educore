import React from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "./AuthContext";
import { getAuthenticatedHomePath } from "./authRouting";
import { LoadingState } from "../../shared/components/PageStates";

export function ProtectedRoute({ children, redirectPath }: { children: React.ReactNode; redirectPath?: string }) {
  const { session, isLoading } = useAuth();

  if (isLoading) return <div className="p-8"><LoadingState message="Verifying multi-tenant session..." /></div>;
  if (!session) {
    if (redirectPath === "/super-admin" || redirectPath === "/platform") {
      return <Navigate to="/super-admin/login" replace />;
    }
    const target = redirectPath ? `/login?next=${encodeURIComponent(redirectPath)}` : "/login";
    return <Navigate to={target} replace />;
  }

  if (
    (redirectPath === "/super-admin" || redirectPath === "/platform") &&
    !session.isPlatformSuperAdmin
  ) {
    return <Navigate to={getAuthenticatedHomePath(session)} replace />;
  }

  if (
    session.isPlatformSuperAdmin &&
    !session.activeMembership &&
    redirectPath !== "/super-admin" &&
    redirectPath !== "/platform"
  ) {
    return <Navigate to="/super-admin" replace />;
  }

  if (session.pendingInstitutionAdminApproval && !session.isPlatformSuperAdmin) {
    return <Navigate to="/admin-login" replace />;
  }

  if (!session.activeMembership && !session.isPlatformSuperAdmin) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
