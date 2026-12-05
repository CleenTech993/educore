import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = resolve(
  process.cwd(),
  "supabase",
  "migrations",
  "0084_security_operations_and_health_unit.sql"
);
const migration = readFileSync(migrationPath, "utf8");

describe("support services database access controls", () => {
  it("seeds separate sensitive permissions without granting them to broad roles", () => {
    expect(migration).toContain("'security.operations.manage'");
    expect(migration).toContain("'health.records.manage'");
    expect(migration).not.toMatch(/INSERT\s+INTO\s+public\.tenant_role_permissions/i);
    expect(migration).not.toContain("institution.structure.manage");
    expect(migration).not.toContain("institution.settings.update");
  });

  it("protects health tables and every health RPC with the granular health permission", () => {
    expect(migration).toMatch(/'health_unit_visits', 'health_first_aid_stock'[\s\S]*health\.records\.manage/);
    expect(migration.match(/has_permission\(p_tenant_id, 'health\.records\.manage'\)/g)?.length).toBeGreaterThanOrEqual(5);
    expect(migration).toContain("Explicit health.records.manage permission is required.");
  });

  it("uses tenant predicates and an exact security permission for security records", () => {
    expect(migration).toContain("app_security.is_tenant_member(p_tenant_id)");
    expect(migration).toContain("app_security.has_permission(p_tenant_id, 'security.operations.manage')");
    expect(migration).toContain("'security_incidents', 'security_lost_property'");
    expect(migration).toMatch(/FOREIGN KEY \(tenant_id, staff_profile_id\)/);
    expect(migration).toMatch(/FOREIGN KEY \(tenant_id, inventory_item_id\)/);
  });

  it("keeps health dashboard metrics aggregate-only", () => {
    const start = migration.indexOf("CREATE OR REPLACE FUNCTION public.get_health_unit_dashboard");
    const end = migration.indexOf("CREATE OR REPLACE FUNCTION public.record_health_unit_visit", start);
    const body = migration.slice(start, end);
    expect(body).toContain("'metrics', jsonb_build_object(");
    expect(body).toContain("'visits_today'");
    expect(body).not.toContain("'visitor_label'");
    expect(body).not.toContain("'basic_service_note'");
  });
});
