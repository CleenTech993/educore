import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows, insertTenantRow } from "../../../shared/services/tenantQuery";

export interface AcademicYearRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string;
  start_date: string;
  end_date: string;
  is_current: boolean;
}

export interface AcademicCalendarEventRow {
  id: string;
  tenant_id: string;
  academic_year_id: string;
  academic_term_id: string | null;
  title: string;
  event_type:
    | "registration"
    | "teaching"
    | "assessment"
    | "examination"
    | "holiday"
    | "industrial_attachment"
    | "graduation"
    | "reporting"
    | "other";
  starts_at: string;
  ends_at: string;
  department_id: string | null;
  programme_id: string | null;
  description: string | null;
  created_by: string | null;
  created_at: string;
}

export interface AcademicTermRow {
  id: string;
  tenant_id: string;
  academic_year_id: string;
  code: string;
  name: string;
  term_type: "term" | "semester" | "trimester" | "module_block";
  sequence_number: number;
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
  application_open_date: string;
  application_close_date: string;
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
  entry_requirements?: string | null;
  qualification_title?: string | null;
  qualification_framework?: string | null;
  awarding_body?: string | null;
  programme_description?: string | null;
  delivery_mode?: "in_person" | "online" | "hybrid" | "distance" | "other";
  programme_capacity?: number | null;
  accreditation_reference?: string | null;
  coordinator_user_id?: string | null;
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
  stage_number: number;
}

export interface CurriculumUnitRow {
  id: string;
  tenant_id: string;
  curriculum_version_id: string;
  unit_id: string;
  stage_number: number;
  term_sequence: number;
  is_mandatory: boolean;
}

export interface UnitPrerequisiteRow {
  id: string;
  tenant_id: string;
  unit_id: string;
  prerequisite_unit_id: string;
  created_at: string;
}

export interface AcademicDashboardGroup {
  id: string;
  name: string;
  student_count: number;
}

export interface AcademicDashboardEvent {
  id: string;
  title: string;
  event_type?: string;
  starts_at?: string;
  ends_at?: string;
}

export interface AcademicDashboardExam {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
}

export interface AcademicDashboardMetrics {
  total_active_students: number;
  new_applicants: number;
  applications_awaiting_review: number;
  approved_applications: number;
  students_awaiting_registration: number;
  students_awaiting_class_allocation: number;
  total_departments: number;
  total_programmes: number;
  total_active_classes: number;
  pending_academic_clearances: number;
  pending_results_approvals: number;
  students_with_retake_units: number;
  students_missing_current_term_registration: number;
  students_by_programme: AcademicDashboardGroup[];
  students_by_department: AcademicDashboardGroup[];
  upcoming_examinations: AcademicDashboardExam[];
  calendar_alerts: AcademicDashboardEvent[];
}

export const listAcademicYears = (tenantId: string) => fetchTenantRows<AcademicYearRow>(tenantId, "academic_years");
export const listAcademicTerms = (tenantId: string) => fetchTenantRows<AcademicTermRow>(tenantId, "academic_terms");
export const listIntakes = (tenantId: string) => fetchTenantRows<IntakeRow>(tenantId, "intakes");
export const listAcademicCalendarEvents = (tenantId: string) =>
  fetchTenantRows<AcademicCalendarEventRow>(tenantId, "academic_calendar_events", "*", {
    column: "starts_at",
    ascending: true,
  });
export const listProgrammes = (tenantId: string) => fetchTenantRows<ProgrammeRow>(tenantId, "programmes");
export const listCurriculumVersions = (tenantId: string) => fetchTenantRows<CurriculumVersionRow>(tenantId, "curriculum_versions");
export const listUnits = (tenantId: string) => fetchTenantRows<UnitRow>(tenantId, "units");
export const listCohorts = (tenantId: string) => fetchTenantRows<CohortRow>(tenantId, "class_cohorts");
export async function listCurriculumUnits(tenantId: string, curriculumVersionId: string): Promise<CurriculumUnitRow[]> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient()
    .from("curriculum_units")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("curriculum_version_id", curriculumVersionId)
    .order("stage_number", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as CurriculumUnitRow[];
}
export const listUnitPrerequisites = (tenantId: string) =>
  fetchTenantRows<UnitPrerequisiteRow>(tenantId, "unit_prerequisites");

export async function getAcademicDashboard(
  tenantId: string,
  filters: {
    academicYearId?: string;
    departmentId?: string;
    intakeId?: string;
    programmeId?: string;
  } = {}
): Promise<AcademicDashboardMetrics> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("get_academic_dashboard", {
    p_tenant_id: tenantId,
    p_academic_year_id: filters.academicYearId || null,
    p_department_id: filters.departmentId || null,
    p_intake_id: filters.intakeId || null,
    p_programme_id: filters.programmeId || null,
  });
  if (error) throw new Error(error.message);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Academic dashboard returned an invalid response.");
  }
  const result = data as AcademicDashboardMetrics;
  const countFields: Array<keyof AcademicDashboardMetrics> = [
    "total_active_students",
    "new_applicants",
    "applications_awaiting_review",
    "approved_applications",
    "students_awaiting_registration",
    "students_awaiting_class_allocation",
    "total_departments",
    "total_programmes",
    "total_active_classes",
    "pending_academic_clearances",
    "pending_results_approvals",
    "students_with_retake_units",
    "students_missing_current_term_registration",
  ];
  if (
    countFields.some((field) => typeof result[field] !== "number")
    || !Array.isArray(result.students_by_programme)
    || !result.students_by_programme.every((group) =>
      typeof group.id === "string" && typeof group.name === "string" && typeof group.student_count === "number")
    || !Array.isArray(result.students_by_department)
    || !result.students_by_department.every((group) =>
      typeof group.id === "string" && typeof group.name === "string" && typeof group.student_count === "number")
    || !Array.isArray(result.upcoming_examinations)
    || !result.upcoming_examinations.every((exam) =>
      typeof exam.id === "string" && typeof exam.name === "string"
      && typeof exam.start_date === "string" && typeof exam.end_date === "string")
    || !Array.isArray(result.calendar_alerts)
    || !result.calendar_alerts.every((event) =>
      typeof event.id === "string" && typeof event.title === "string")
  ) {
    throw new Error("Academic dashboard returned an invalid response.");
  }
  return result;
}

export const createAcademicYear = (
  tenantId: string,
  input: Pick<AcademicYearRow, "code" | "name" | "start_date" | "end_date">
) => insertTenantRow<AcademicYearRow>(tenantId, "academic_years", { ...input, is_current: false });

export const createAcademicTerm = (
  tenantId: string,
  input: Pick<AcademicTermRow, "academic_year_id" | "code" | "name" | "term_type" | "sequence_number" | "start_date" | "end_date">
    & Partial<Pick<AcademicTermRow, "registration_open">>
) =>
  insertTenantRow<AcademicTermRow>(tenantId, "academic_terms", {
    ...input,
    is_current: false,
    registration_open: input.registration_open ?? false,
  });

export const createIntake = (
  tenantId: string,
  input: Pick<
    IntakeRow,
    "academic_year_id" | "code" | "name" | "intake_month" | "application_open_date" | "application_close_date" | "reporting_date"
  >
) => insertTenantRow<IntakeRow>(tenantId, "intakes", { ...input, is_open: true });

export const createAcademicCalendarEvent = (
  tenantId: string,
  input: Pick<
    AcademicCalendarEventRow,
    | "academic_year_id"
    | "academic_term_id"
    | "title"
    | "event_type"
    | "starts_at"
    | "ends_at"
    | "department_id"
    | "programme_id"
    | "description"
    | "created_by"
  >
) => insertTenantRow<AcademicCalendarEventRow>(tenantId, "academic_calendar_events", input);

export const createProgramme = (
  tenantId: string,
  input: {
    department_id: string;
    code: string;
    name: string;
    level: string;
    duration_months: number;
    min_kcse_grade?: string;
    application_fee_kes: number;
    entry_requirements?: string;
    qualification_title?: string;
    qualification_framework?: string;
    awarding_body?: string;
    programme_description?: string;
    delivery_mode: NonNullable<ProgrammeRow["delivery_mode"]>;
    programme_capacity?: number;
    accreditation_reference?: string;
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

export const addUnitToCurriculum = (
  tenantId: string,
  input: Pick<CurriculumUnitRow, "curriculum_version_id" | "unit_id" | "stage_number" | "term_sequence" | "is_mandatory">
) => insertTenantRow<CurriculumUnitRow>(tenantId, "curriculum_units", input);

export const addUnitPrerequisite = (
  tenantId: string,
  input: Pick<UnitPrerequisiteRow, "unit_id" | "prerequisite_unit_id">
) => insertTenantRow<UnitPrerequisiteRow>(tenantId, "unit_prerequisites", input);

export async function createClassCohort(
  tenantId: string,
  input: {
    programme_id: string;
    curriculum_version_id: string;
    intake_id: string;
    campus_id: string;
    code: string;
    name: string;
    capacity: number;
    stage_number: number;
  }
): Promise<string> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc("create_class_cohort", {
    p_tenant_id: tenantId,
    p_programme_id: input.programme_id,
    p_curriculum_version_id: input.curriculum_version_id,
    p_intake_id: input.intake_id,
    p_campus_id: input.campus_id,
    p_code: input.code,
    p_name: input.name,
    p_capacity: input.capacity,
    p_stage_number: input.stage_number,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("Class creation returned no cohort identifier.");
  return data;
}

export async function allocateStudentToCohort(params: {
  tenantId: string;
  studentId: string;
  cohortId: string;
  reason: string;
}): Promise<string> {
  assertTenantContext(params.tenantId);
  const { data, error } = await getSupabaseClient().rpc("allocate_student_to_class", {
    p_tenant_id: params.tenantId,
    p_student_id: params.studentId,
    p_cohort_id: params.cohortId,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
  if (typeof data !== "string") throw new Error("Class allocation returned no membership identifier.");
  return data;
}
