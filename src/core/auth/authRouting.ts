import type { UserSessionContext } from "../tenancy/types";

export function getAuthenticatedHomePath(session: UserSessionContext): string {
  if (session.isPlatformSuperAdmin && !session.activeMembership) return "/super-admin";

  switch (session.activeMembership?.roleCode) {
    case "student":
      return "/app/student-portal";
    case "guardian":
      return "/app/guardian-portal";
    case "trainer":
      return "/app/trainer-portal";
    default:
      return "/app/dashboard";
  }
}
