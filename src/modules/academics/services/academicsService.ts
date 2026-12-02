import { fetchTenantRows, insertTenantRow } from "../../../shared/services/tenantQuery";

export interface AcademicYearRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

export interface AcademicTermRow {
  id: string;
  tenant_id: string;
  academic_year_id: string;
  code: string;
  name: string;
  term_type: "term" | "semester" | "trimester" | "module_block";
  start_date: string;
  end_date: string;
  is_current: boolean;
  registration_open: boolean;
}

export interface IntakeRow {
  id: string;
  tenant_id: string;
  academic_year_id: string;
  code: string;
  name: string;
  intake_month: string;
  reporting_date: string;
  is_open: boolean;
}

export interface ProgrammeRow {
  id: string;
  tenant_id: string;
  department_id: string;
  code: string;
  name: string;
  level: string;
  duration_months: number;
  min_kcse_grade: string | null;
  application_fee_kes: number;
  is_cbet: boolean;
  is_active: boolean;
}

export interface CurriculumVersionRow {
  id: string;
  tenant_id: string;
  programme_id: string;
  version_code: string;
  effective_from: string;
  status: "draft" | "active" | "archived";
}

export interface UnitRow {
  id: string;
  tenant_id: string;
  department_id: string;
  code: string;
  name: string;
  unit_type: "theory" | "practical" | "both" | "attachment" | "project";
  credit_hours: number;
  theory_hours: number;
  practical_hours: number;
}

export interface CohortRow {
  id: string;
  tenant_id: string;
  programme_id: string;
  curriculum_version_id: string;
  intake_id: string;
  campus_id: string;
  code: string;
  name: string;
  capacity: number;
}

export const listAcademicYears = (tenantId: string) => fetchTenantRows<AcademicYearRow>(tenantId, "academic_years");
export const listAcademicTerms = (tenantId: string) => fetchTenantRows<AcademicTermRow>(tenantId, "academic_terms");
export const listIntakes = (tenantId: string) => fetchTenantRows<IntakeRow>(tenantId, "intakes");
export const listProgrammes = (tenantId: string) => fetchTenantRows<ProgrammeRow>(tenantId, "programmes");
export const listCurriculumVersions = (tenantId: string) => fetchTenantRows<CurriculumVersionRow>(tenantId, "curriculum_versions");
export const listUnits = (tenantId: string) => fetchTenantRows<UnitRow>(tenantId, "units");
export const listCohorts = (tenantId: string) => fetchTenantRows<CohortRow>(tenantId, "class_cohorts");

export const createProgramme = (
  tenantId: string,
  input: {
    department_id: string;
    code: string;
    name: string;
    level: string;
    duration_months: number;
    min_kcse_grade?: string;
    is_cbet: boolean;
  }
) => insertTenantRow<ProgrammeRow>(tenantId, "programmes", input);

export const createUnit = (
  tenantId: string,
  input: {
    department_id: string;
    code: string;
    name: string;
    unit_type: UnitRow["unit_type"];
    theory_hours: number;
    practical_hours: number;
  }
) => insertTenantRow<UnitRow>(tenantId, "units", input);

export const createCurriculumVersion = (
  tenantId: string,
  input: { programme_id: string; version_code: string; effective_from: string; notes?: string }
) => insertTenantRow<CurriculumVersionRow>(tenantId, "curriculum_versions", { ...input, status: "active" });
