import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows, insertTenantRow } from "../../../shared/services/tenantQuery";

export interface CampusRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  county: string | null;
  is_main: boolean;
  is_active: boolean;
}

export interface DepartmentRow {
  id: string;
  tenant_id: string;
  campus_id: string | null;
  code: string;
  name: string;
  description: string | null;
  hod_user_id?: string | null;
}

export interface FacilityRow {
  id: string;
  tenant_id: string;
  campus_id: string;
  code: string;
  name: string;
  facility_type: "classroom" | "workshop" | "laboratory" | "lecture_hall" | "exam_room" | "computer_lab";
  capacity: number;
}

export interface InstitutionDashboardMetrics {
  totalStudents: number;
  totalStaff: number;
  totalProgrammes: number;
  totalDepartments: number;
  pendingApplications: number;
  totalBilledKes: number;
  totalCollectedKes: number;
  competentRatePct: number;
  monthlyCollections: Array<{ month: string; collected: number }>;
  restrictedSections?: string[];
}

function isPermissionDeniedError(err: { code?: string; message?: string; status?: number } | null | undefined): boolean {
  if (!err) return false;
  const msg = (err.message ?? "").toLowerCase();
  return err.code === "42501" || err.status === 401 || err.status === 403 || msg.includes("permission denied") || msg.includes("row-level security");
}

export async function fetchInstitutionDashboardMetrics(tenantId: string): Promise<InstitutionDashboardMetrics> {
  assertTenantContext(tenantId);
  const client = getSupabaseClient();

  const results = await Promise.all([
    client.from("students").select("id, status").eq("tenant_id", tenantId),
    client.from("staff_profiles").select("id, status").eq("tenant_id", tenantId),
    client.from("programmes").select("id").eq("tenant_id", tenantId).eq("is_active", true),
    client.from("departments").select("id").eq("tenant_id", tenantId).eq("is_active", true),
    client.from("admission_applications").select("id, status").eq("tenant_id", tenantId),
    client.from("student_invoices").select("total_amount_kes").eq("tenant_id", tenantId),
    client.from("student_payments").select("amount_kes, paid_at, is_reversed").eq("tenant_id", tenantId),
    client.from("cbet_learner_assessments").select("outcome").eq("tenant_id", tenantId),
  ]);

  const sectionLabels = [
    "Students",
    "Staff",
    "Programmes",
    "Departments",
    "Admissions",
    "Student Invoices",
    "Fee Payments",
    "CBET Assessments",
  ];

  const restrictedSections: string[] = [];
  for (let i = 0; i < results.length; i += 1) {
    const err = results[i]?.error;
    if (!err) continue;
    if (isPermissionDeniedError(err as { code?: string; message?: string; status?: number })) {
      restrictedSections.push(sectionLabels[i]);
    } else {
      throw new Error(`Unable to load ${sectionLabels[i].toLowerCase()} metrics: ${err.message}`);
    }
  }

  if (restrictedSections.length === results.length) {
    throw new Error("You do not have permission to view institutional dashboard metrics.");
  }

  const [studentsRes, staffRes, progsRes, deptsRes, appsRes, invRes, payRes, cbetRes] = results;

  const students = studentsRes.data ?? [];
  const staff = staffRes.data ?? [];
  const apps = appsRes.data ?? [];
  const invoices = invRes.data ?? [];
  const payments = (payRes.data ?? []).filter((p) => !p.is_reversed);
  const cbet = cbetRes.data ?? [];

  const totalBilledKes = invoices.reduce((s, r) => s + Number(r.total_amount_kes ?? 0), 0);
  const totalCollectedKes = payments.reduce((s, r) => s + Number(r.amount_kes ?? 0), 0);

  const assessed = cbet.filter((c) => c.outcome !== "not_assessed");
  const competent = assessed.filter((c) => c.outcome === "competent");
  const competentRatePct = assessed.length > 0 ? Math.round((competent.length / assessed.length) * 100) : 0;

  const byMonth = new Map<string, number>();
  for (const p of payments) {
    const label = new Date(String(p.paid_at)).toLocaleDateString("en-KE", { month: "short", year: "2-digit" });
    byMonth.set(label, (byMonth.get(label) ?? 0) + Number(p.amount_kes));
  }

  return {
    totalStudents: students.length,
    totalStaff: staff.length,
    totalProgrammes: progsRes.data?.length ?? 0,
    totalDepartments: deptsRes.data?.length ?? 0,
    pendingApplications: apps.filter((a) => ["submitted", "under_verification", "departmental_review"].includes(String(a.status))).length,
    totalBilledKes,
    totalCollectedKes,
    competentRatePct,
    monthlyCollections: Array.from(byMonth.entries()).map(([month, collected]) => ({ month, collected })),
    restrictedSections,
  };
}

export const listCampuses = (tenantId: string) => fetchTenantRows<CampusRow>(tenantId, "campuses");
export const listDepartments = (tenantId: string) => fetchTenantRows<DepartmentRow>(tenantId, "departments");
export const listFacilities = (tenantId: string) => fetchTenantRows<FacilityRow>(tenantId, "facilities");

export const createDepartment = (tenantId: string, input: { code: string; name: string; campus_id?: string; description?: string }) =>
  insertTenantRow<DepartmentRow>(tenantId, "departments", input);

export const createFacility = (
  tenantId: string,
  input: { code: string; name: string; campus_id: string; facility_type: FacilityRow["facility_type"]; capacity: number }
) => insertTenantRow<FacilityRow>(tenantId, "facilities", input);
