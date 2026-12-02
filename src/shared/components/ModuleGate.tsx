import React from "react";
import type { ModuleCode } from "../../core/tenancy/types";
import type { PermissionCode } from "../../core/permissions/permissions";
import { useAuth } from "../../core/auth/AuthContext";
import { PermissionDeniedState } from "./PageStates";

interface ModuleGateProps {
  moduleCode: ModuleCode;
  requiredPermission?: PermissionCode;
  moduleTitle: string;
  children: React.ReactNode;
}

export function ModuleGate({
  moduleCode,
  requiredPermission,
  moduleTitle,
  children,
}: ModuleGateProps) {
  const { session, can, moduleActive } = useAuth();

  if (!session?.activeMembership) {
    return <PermissionDeniedState moduleName={moduleTitle} requiredPermission="Active institution membership" />;
  }

  if (moduleCode !== "platform" && !moduleActive(moduleCode)) {
    return (
      <PermissionDeniedState
        moduleName={moduleTitle}
        requiredPermission={`Module entitlement '${moduleCode}' (disabled or subscription inactive)`}
      />
    );
  }

  if (requiredPermission && !can(requiredPermission)) {
    return <PermissionDeniedState moduleName={moduleTitle} requiredPermission={requiredPermission} />;
  }

  return <>{children}</>;
}
