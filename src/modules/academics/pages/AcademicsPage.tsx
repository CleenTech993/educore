import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CalendarClock } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../../core/auth/AuthContext";
import type { PermissionCode } from "../../../core/permissions/permissions";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { DataTable } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { downloadCsv } from "../../../shared/utilities/cn";
import { listCampuses, listDepartments } from "../../institutions/services/institutionService";
import {
  addUnitToCurriculum,
  addUnitPrerequisite,
  createAcademicCalendarEvent,
  createAcademicTerm,
  createAcademicYear,
  createClassCohort,
  createIntake,
  createCurriculumVersion,
  createProgramme,
  createUnit,
  listAcademicCalendarEvents,
  getAcademicDashboard,
  listAcademicTerms,
  listAcademicYears,
  listCohorts,
  listCurriculumVersions,
  listIntakes,
  listProgrammes,
  listUnits,
  type ProgrammeRow,
  type UnitRow,
} from "../services/academicsService";

const progSchema = z.object({
  department_id: z.string().uuid(),
  code: z.string().min(2).max(24),
  name: z.string().min(4).max(160),
  level: z.enum(["artisan", "craft", "certificate", "diploma", "higher_diploma", "undergraduate", "secondary_cbc", "primary_cbc"]),
  duration_months: z.coerce.number().int().min(3).max(72),
  min_kcse_grade: z.string().optional(),
  application_fee_kes: z.coerce.number().min(0).max(100000),
  entry_requirements: z.string().max(2000).optional(),
  qualification_title: z.string().max(180).optional(),
  qualification_framework: z.string().max(120).optional(),
  awarding_body: z.string().max(150).optional(),
  programme_description: z.string().max(3000).optional(),
  delivery_mode: z.enum(["in_person", "online", "hybrid", "distance", "other"]),
  programme_capacity: z.coerce.number().int().min(1).max(10000),
  accreditation_reference: z.string().max(120).optional(),
  curriculum_version_code: z.string().min(1).max(32),
  is_cbet: z.boolean().default(true),
});
const unitSchema = z.object({
  department_id: z.string().uuid(),
  code: z.string().min(2).max(24),
  name: z.string().min(3).max(160),
  unit_type: z.enum(["theory", "practical", "both", "attachment", "project"]),
  theory_hours: z.coerce.number().int().min(0),
  practical_hours: z.coerce.number().int().min(0),
});
const academicYearSchema = z.object({
  code: z.string().min(2).max(24),
  name: z.string().min(3).max(100),
  start_date: z.string().date(),
  end_date: z.string().date(),
}).refine((value) => value.end_date > value.start_date, {
  message: "The end date must be after the start date.",
  path: ["end_date"],
});

const academicTermSchema = z.object({
  academic_year_id: z.string().uuid(),
  code: z.string().min(2).max(32),
  name: z.string().min(3).max(100),
  term_type: z.enum(["term", "semester", "trimester", "module_block"]),
  sequence_number: z.coerce.number().int().min(1).max(20),
  start_date: z.string().date(),
  end_date: z.string().date(),
  registration_open: z.boolean().default(false),
}).refine((value) => value.end_date > value.start_date, {
  message: "The end date must be after the start date.",
  path: ["end_date"],
});

const curriculumUnitSchema = z.object({
  curriculum_version_id: z.string().uuid(),
  unit_id: z.string().uuid(),
  stage_number: z.coerce.number().int().min(1).max(20),
  term_sequence: z.coerce.number().int().min(1).max(20),
  is_mandatory: z.boolean(),
});

const prerequisiteSchema = z.object({
  unit_id: z.string().uuid(),
  prerequisite_unit_id: z.string().uuid(),
}).refine((value) => value.unit_id !== value.prerequisite_unit_id, {
  message: "A unit cannot be its own prerequisite.",
  path: ["prerequisite_unit_id"],
});

const cohortSchema = z.object({
  programme_id: z.string().uuid(),
  curriculum_version_id: z.string().uuid(),
  intake_id: z.string().uuid(),
  campus_id: z.string().uuid(),
  code: z.string().min(2).max(40),
  name: z.string().min(3).max(150),
  capacity: z.coerce.number().int().min(1).max(1000),
  stage_number: z.coerce.number().int().min(1).max(20),
});

const intakeSchema = z.object({
  academic_year_id: z.string().uuid(),
  code: z.string().min(2).max(32),
  name: z.string().min(3).max(120),
  intake_month: z.string().min(2).max(20),
  application_open_date: z.string().date(),
  application_close_date: z.string().date(),
  reporting_date: z.string().date(),
}).refine((value) => value.application_close_date >= value.application_open_date, {
  message: "The application closing date must not be before its opening date.",
  path: ["application_close_date"],
});

const calendarEventSchema = z.object({
  academic_year_id: z.string().uuid(),
  academic_term_id: z.string().uuid().optional(),
  title: z.string().min(3).max(180),
  event_type: z.enum([
    "registration",
    "teaching",
    "assessment",
    "examination",
    "holiday",
    "industrial_attachment",
    "graduation",
    "reporting",
    "other",
  ]),
  starts_at: z.string().date(),
  ends_at: z.string().date(),
  description: z.string().max(2000).optional(),
}).refine((value) => value.ends_at >= value.starts_at, {
  message: "The event end date must not be before its start date.",
  path: ["ends_at"],
});

export function AcademicsPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [dashboardFilters, setDashboardFilters] = useState({
    academicYearId: "",
    departmentId: "",
    intakeId: "",
    programmeId: "",
  });
  const canViewAllAcademicDashboard = ([
    "academics.configure",
    "academics.cohorts.manage",
    "academics.programmes.manage",
    "students.manage",
    "admissions.configure",
    "admissions.approve",
  ] satisfies PermissionCode[]).some((permission) => can(permission));

  const deptsQuery = useQuery({ queryKey: ["departments", tenantId], queryFn: () => listDepartments(tenantId), enabled: Boolean(tenantId) });
  const campusesQuery = useQuery({ queryKey: ["campuses", tenantId], queryFn: () => listCampuses(tenantId), enabled: Boolean(tenantId) });
  const yearsQuery = useQuery({ queryKey: ["academic-years", tenantId], queryFn: () => listAcademicYears(tenantId), enabled: Boolean(tenantId) });
  const termsQuery = useQuery({ queryKey: ["academic-terms", tenantId], queryFn: () => listAcademicTerms(tenantId), enabled: Boolean(tenantId) });
  const intakesQuery = useQuery({ queryKey: ["intakes", tenantId], queryFn: () => listIntakes(tenantId), enabled: Boolean(tenantId) });
  const cohortsQuery = useQuery({ queryKey: ["cohorts", tenantId], queryFn: () => listCohorts(tenantId), enabled: Boolean(tenantId) });
  const calendarQuery = useQuery({ queryKey: ["academic-calendar-events", tenantId], queryFn: () => listAcademicCalendarEvents(tenantId), enabled: Boolean(tenantId) });
  const progsQuery = useQuery({ queryKey: ["programmes", tenantId], queryFn: () => listProgrammes(tenantId), enabled: Boolean(tenantId) });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });
  const currQuery = useQuery({ queryKey: ["curricula", tenantId], queryFn: () => listCurriculumVersions(tenantId), enabled: Boolean(tenantId) });
  const dashboardQuery = useQuery({
    queryKey: ["academic-dashboard", tenantId, dashboardFilters],
    queryFn: () => getAcademicDashboard(tenantId, dashboardFilters),
    enabled: Boolean(tenantId),
  });
  const dashboardDepartments = (deptsQuery.data ?? []).filter((department) =>
    canViewAllAcademicDashboard || department.hod_user_id === session?.userId
  );

  const progForm = useForm<z.infer<typeof progSchema>>({
    resolver: zodResolver(progSchema),
    defaultValues: {
      level: "diploma",
      duration_months: 24,
      delivery_mode: "in_person",
      programme_capacity: 100,
      application_fee_kes: 500,
      curriculum_version_code: "V1.0",
      is_cbet: true,
    },
  });
  const unitForm = useForm<z.infer<typeof unitSchema>>({
    resolver: zodResolver(unitSchema),
    defaultValues: { unit_type: "both", theory_hours: 30, practical_hours: 45 },
  });
  const yearForm = useForm<z.infer<typeof academicYearSchema>>({ resolver: zodResolver(academicYearSchema) });
  const termForm = useForm<z.infer<typeof academicTermSchema>>({
    resolver: zodResolver(academicTermSchema),
    defaultValues: { term_type: "semester", sequence_number: 1, registration_open: false },
  });
  const intakeForm = useForm<z.infer<typeof intakeSchema>>({ resolver: zodResolver(intakeSchema) });
  const eventForm = useForm<z.infer<typeof calendarEventSchema>>({
    resolver: zodResolver(calendarEventSchema),
    defaultValues: { event_type: "teaching" },
  });
  const curriculumUnitForm = useForm<z.infer<typeof curriculumUnitSchema>>({
    resolver: zodResolver(curriculumUnitSchema),
    defaultValues: { stage_number: 1, term_sequence: 1, is_mandatory: true },
  });
  const prerequisiteForm = useForm<z.infer<typeof prerequisiteSchema>>({ resolver: zodResolver(prerequisiteSchema) });
  const cohortForm = useForm<z.infer<typeof cohortSchema>>({
    resolver: zodResolver(cohortSchema),
    defaultValues: { capacity: 40, stage_number: 1 },
  });

  const refreshCalendarRecords = () => {
    void queryClient.invalidateQueries({ queryKey: ["academic-years", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["academic-terms", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["intakes", tenantId] });
    void queryClient.invalidateQueries({ queryKey: ["academic-calendar-events", tenantId] });
  };

  const addYear = useMutation({
    mutationFn: (values: z.infer<typeof academicYearSchema>) => createAcademicYear(tenantId, values),
    onSuccess: () => {
      setFeedback("Academic year created.");
      yearForm.reset();
      refreshCalendarRecords();
    },
  });
  const addTerm = useMutation({
    mutationFn: (values: z.infer<typeof academicTermSchema>) => createAcademicTerm(tenantId, values),
    onSuccess: () => {
      setFeedback("Academic term created.");
      termForm.reset({ term_type: "semester", sequence_number: 1, registration_open: false });
      refreshCalendarRecords();
    },
  });
  const addIntake = useMutation({
    mutationFn: (values: z.infer<typeof intakeSchema>) => createIntake(tenantId, values),
    onSuccess: () => {
      setFeedback("Admission intake created.");
      intakeForm.reset();
      refreshCalendarRecords();
    },
  });
  const addCalendarEvent = useMutation({
    mutationFn: (values: z.infer<typeof calendarEventSchema>) =>
      createAcademicCalendarEvent(tenantId, {
        ...values,
        academic_term_id: values.academic_term_id || null,
        department_id: null,
        programme_id: null,
        created_by: session?.userId ?? null,
        description: values.description || null,
      }),
    onSuccess: () => {
      setFeedback("Academic calendar event created.");
      eventForm.reset({ event_type: "teaching" });
      refreshCalendarRecords();
    },
  });
  const addCurriculumUnitMutation = useMutation({
    mutationFn: (values: z.infer<typeof curriculumUnitSchema>) => addUnitToCurriculum(tenantId, values),
    onSuccess: () => {
      setFeedback("Unit linked to the selected curriculum version.");
      curriculumUnitForm.reset({ stage_number: 1, term_sequence: 1, is_mandatory: true });
    },
  });
  const addPrerequisiteMutation = useMutation({
    mutationFn: (values: z.infer<typeof prerequisiteSchema>) => addUnitPrerequisite(tenantId, values),
    onSuccess: () => {
      setFeedback("Unit prerequisite added.");
      prerequisiteForm.reset();
    },
  });
  const createCohortMutation = useMutation({
    mutationFn: (values: z.infer<typeof cohortSchema>) => createClassCohort(tenantId, values),
    onSuccess: () => {
      setFeedback("Class/cohort created.");
      cohortForm.reset({ capacity: 40, stage_number: 1 });
      void queryClient.invalidateQueries({ queryKey: ["cohorts", tenantId] });
    },
  });

  const addProg = useMutation({
    mutationFn: async (vals: z.infer<typeof progSchema>) => {
      const { curriculum_version_code: versionCode, ...programmeInput } = vals;
      const created = await createProgramme(tenantId, programmeInput);
      await createCurriculumVersion(tenantId, {
        programme_id: created.id,
        version_code: versionCode,
        effective_from: new Date().toISOString().slice(0, 10),
        notes: "Initial programme curriculum version",
      });
      return created;
    },
    onSuccess: () => {
      setFeedback("Programme and initial versioned curriculum created.");
      progForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["programmes", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["curricula", tenantId] });
    },
  });

  const addUnit = useMutation({
    mutationFn: (vals: z.infer<typeof unitSchema>) => createUnit(tenantId, vals),
    onSuccess: () => {
      setFeedback("Training unit added to institutional catalogue.");
      unitForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["units", tenantId] });
    },
  });

  return (
    <ModuleGate moduleCode="academics" moduleTitle="Academic & Curriculum Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Academic Management</h1>
          <p className="text-xs text-slate-500">
            Registrar overview and academic operations for configurable programmes, curricula and student cohorts.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>Academic Registrar Dashboard</CardTitle>
                <CardDescription>Filtered, live counts from admissions, student registration, academic records, results and calendar schedules.</CardDescription>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={!dashboardQuery.data}
                onClick={() => {
                  const metrics = dashboardQuery.data;
                  if (!metrics) return;
                  downloadCsv("academic-summary.csv", ["Metric", "Value"], [
                    ["Active students", metrics.total_active_students],
                    ["New applicants", metrics.new_applicants],
                    ["Applications awaiting review", metrics.applications_awaiting_review],
                    ["Approved applications", metrics.approved_applications],
                    ["Students awaiting registration", metrics.students_awaiting_registration],
                    ["Students awaiting class allocation", metrics.students_awaiting_class_allocation],
                    ["Departments", metrics.total_departments],
                    ["Programmes", metrics.total_programmes],
                    ["Active classes", metrics.total_active_classes],
                    ["Pending academic clearances", metrics.pending_academic_clearances],
                    ["Pending results approvals", metrics.pending_results_approvals],
                    ["Students with retake units", metrics.students_with_retake_units],
                    ["Missing current-term registration", metrics.students_missing_current_term_registration],
                  ]);
                }}
              >
                Export filtered summary
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div>
                <Label>Academic year</Label>
                <Select
                  aria-label="Dashboard academic year"
                  value={dashboardFilters.academicYearId}
                  onChange={(event) => setDashboardFilters((filters) => ({ ...filters, academicYearId: event.target.value }))}
                >
                  <option value="">All academic years</option>
                  {(yearsQuery.data ?? []).map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
                </Select>
              </div>
              <div>
                <Label>Department</Label>
                <Select
                  aria-label="Dashboard department"
                  value={dashboardFilters.departmentId}
                  onChange={(event) => setDashboardFilters((filters) => ({ ...filters, departmentId: event.target.value }))}
                >
                  <option value="">All accessible departments</option>
                  {dashboardDepartments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
                </Select>
              </div>
              <div>
                <Label>Intake</Label>
                <Select
                  aria-label="Dashboard intake"
                  value={dashboardFilters.intakeId}
                  onChange={(event) => setDashboardFilters((filters) => ({ ...filters, intakeId: event.target.value }))}
                >
                  <option value="">All intakes</option>
                  {(intakesQuery.data ?? []).map((intake) => <option key={intake.id} value={intake.id}>{intake.name}</option>)}
                </Select>
              </div>
              <div>
                <Label>Programme</Label>
                <Select
                  aria-label="Dashboard programme"
                  value={dashboardFilters.programmeId}
                  onChange={(event) => setDashboardFilters((filters) => ({ ...filters, programmeId: event.target.value }))}
                >
                  <option value="">All programmes</option>
                  {(progsQuery.data ?? []).map((programme) => <option key={programme.id} value={programme.id}>{programme.name}</option>)}
                </Select>
              </div>
            </div>

            {dashboardQuery.isLoading ? <LoadingState /> : dashboardQuery.error ? (
              <ErrorState error={dashboardQuery.error instanceof Error ? dashboardQuery.error.message : "Could not load academic dashboard."} />
            ) : dashboardQuery.data ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Link to="/app/students" aria-label="View active student records"><KpiCard title="Active students" value={dashboardQuery.data.total_active_students} /></Link>
                  <Link to="/app/admissions"><KpiCard title="New applicants" value={dashboardQuery.data.new_applicants} /></Link>
                  <Link to="/app/admissions"><KpiCard title="Applications awaiting review" value={dashboardQuery.data.applications_awaiting_review} /></Link>
                  <Link to="/app/admissions"><KpiCard title="Approved applications" value={dashboardQuery.data.approved_applications} /></Link>
                  <Link to="/app/students"><KpiCard title="Awaiting registration" value={dashboardQuery.data.students_awaiting_registration} /></Link>
                  <Link to="/app/students"><KpiCard title="Awaiting class allocation" value={dashboardQuery.data.students_awaiting_class_allocation} /></Link>
                  <Link to="/app/academics"><KpiCard title="Departments" value={dashboardQuery.data.total_departments} /></Link>
                  <Link to="/app/academics"><KpiCard title="Programmes" value={dashboardQuery.data.total_programmes} /></Link>
                  <Link to="/app/academics"><KpiCard title="Active classes" value={dashboardQuery.data.total_active_classes} /></Link>
                  <Link to="/app/graduation"><KpiCard title="Pending academic clearances" value={dashboardQuery.data.pending_academic_clearances} /></Link>
                  <Link to="/app/examinations"><KpiCard title="Pending results approvals" value={dashboardQuery.data.pending_results_approvals} /></Link>
                  <Link to="/app/students"><KpiCard title="Students with retake units" value={dashboardQuery.data.students_with_retake_units} /></Link>
                  <Link to="/app/students"><KpiCard title="Missing current-term registration" value={dashboardQuery.data.students_missing_current_term_registration} /></Link>
                </div>

                <div className="grid gap-5 xl:grid-cols-2">
                  <Card>
                    <CardHeader><CardTitle>Students by programme</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {dashboardQuery.data.students_by_programme.length === 0 ? <p className="text-sm text-slate-500">No active student records match these filters.</p> :
                        dashboardQuery.data.students_by_programme.map((group) => (
                          <Link key={group.id} to="/app/students" className="flex items-center justify-between rounded border border-slate-200 p-2 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900">
                            <span>{group.name}</span><Badge tone="info">{group.student_count}</Badge>
                          </Link>
                        ))}
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader><CardTitle>Students by department</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {dashboardQuery.data.students_by_department.length === 0 ? <p className="text-sm text-slate-500">No active student records match these filters.</p> :
                        dashboardQuery.data.students_by_department.map((group) => (
                          <Link key={group.id} to="/app/students" className="flex items-center justify-between rounded border border-slate-200 p-2 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900">
                            <span>{group.name}</span><Badge tone="info">{group.student_count}</Badge>
                          </Link>
                        ))}
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader><CardTitle>Upcoming examinations</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {dashboardQuery.data.upcoming_examinations.length === 0 ? <p className="text-sm text-slate-500">No upcoming examinations for these filters.</p> :
                        dashboardQuery.data.upcoming_examinations.map((exam) => (
                          <Link key={exam.id} to="/app/examinations" className="flex items-center justify-between gap-3 rounded border border-slate-200 p-2 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900">
                            <span>{exam.name}</span><span className="text-xs text-slate-500">{exam.start_date} – {exam.end_date}</span>
                          </Link>
                        ))}
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader><CardTitle>Academic calendar alerts</CardTitle></CardHeader>
                    <CardContent className="space-y-2">
                      {dashboardQuery.data.calendar_alerts.length === 0 ? <p className="text-sm text-slate-500">No calendar events in the next 30 days.</p> :
                        dashboardQuery.data.calendar_alerts.map((event) => (
                          <Link key={event.id} to="/app/academics" className="flex items-center justify-between gap-3 rounded border border-slate-200 p-2 text-sm hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900">
                            <span>{event.title}</span><span className="text-xs text-slate-500">{event.starts_at}</span>
                          </Link>
                        ))}
                    </CardContent>
                  </Card>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>

        {(progsQuery.isLoading || unitsQuery.isLoading || yearsQuery.isLoading || termsQuery.isLoading || intakesQuery.isLoading || campusesQuery.isLoading) ? (
          <LoadingState />
        ) : (
          <>
          {(yearsQuery.error || termsQuery.error || intakesQuery.error || cohortsQuery.error || calendarQuery.error || progsQuery.error || unitsQuery.error || campusesQuery.error ||
            addYear.error || addTerm.error || addIntake.error || addCalendarEvent.error || addProg.error || addUnit.error ||
            addCurriculumUnitMutation.error || addPrerequisiteMutation.error || createCohortMutation.error) && (
            <ErrorState
              error={[
                yearsQuery.error,
                termsQuery.error,
                intakesQuery.error,
                cohortsQuery.error,
                calendarQuery.error,
                progsQuery.error,
                unitsQuery.error,
                campusesQuery.error,
                addYear.error,
                addTerm.error,
                addIntake.error,
                addCalendarEvent.error,
                addProg.error,
                addUnit.error,
                addCurriculumUnitMutation.error,
                addPrerequisiteMutation.error,
                createCohortMutation.error,
              ].find((error): error is Error => error instanceof Error)?.message ?? "Could not load academic records."}
            />
          )}
          {can("academics.configure") && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><CalendarClock className="h-4 w-4" /> Academic calendar &amp; intakes</CardTitle>
                <CardDescription>Configure academic years, terms, admission intakes, and dated institution calendar events.</CardDescription>
              </CardHeader>
              <CardContent className="grid gap-6 xl:grid-cols-2">
                <div className="space-y-4">
                  <form onSubmit={yearForm.handleSubmit((values) => addYear.mutate(values))} className="grid gap-2 sm:grid-cols-2">
                    <div><Label>Academic year code</Label><Input {...yearForm.register("code")} placeholder="2027" /></div>
                    <div><Label>Academic year name</Label><Input {...yearForm.register("name")} placeholder="Academic Year 2027" /></div>
                    <div><Label>Start date</Label><Input type="date" {...yearForm.register("start_date")} /></div>
                    <div><Label>End date</Label><Input type="date" {...yearForm.register("end_date")} /></div>
                    <Button type="submit" size="sm" disabled={addYear.isPending}>Create academic year</Button>
                  </form>

                  <form onSubmit={termForm.handleSubmit((values) => addTerm.mutate(values))} className="grid gap-2 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label>Academic year</Label>
                      <Select {...termForm.register("academic_year_id")}>
                        <option value="">Select academic year...</option>
                        {(yearsQuery.data ?? []).map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
                      </Select>
                    </div>
                    <div><Label>Term code</Label><Input {...termForm.register("code")} placeholder="2027-S1" /></div>
                    <div><Label>Term name</Label><Input {...termForm.register("name")} placeholder="Semester 1" /></div>
                    <div>
                      <Label>Period type</Label>
                      <Select {...termForm.register("term_type")}>
                        <option value="semester">Semester</option>
                        <option value="term">Term</option>
                        <option value="trimester">Trimester</option>
                        <option value="module_block">Module block</option>
                      </Select>
                    </div>
                    <div><Label>Term sequence</Label><Input type="number" min={1} max={20} {...termForm.register("sequence_number")} /></div>
                    <div><Label>Start date</Label><Input type="date" {...termForm.register("start_date")} /></div>
                    <div><Label>End date</Label><Input type="date" {...termForm.register("end_date")} /></div>
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" {...termForm.register("registration_open")} />
                      Open unit registration for this term
                    </label>
                    <Button type="submit" size="sm" disabled={addTerm.isPending || (yearsQuery.data ?? []).length === 0}>Create academic term</Button>
                  </form>

                  <form onSubmit={intakeForm.handleSubmit((values) => addIntake.mutate(values))} className="grid gap-2 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label>Academic year</Label>
                      <Select {...intakeForm.register("academic_year_id")}>
                        <option value="">Select academic year...</option>
                        {(yearsQuery.data ?? []).map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
                      </Select>
                    </div>
                    <div><Label>Intake code</Label><Input {...intakeForm.register("code")} placeholder="2027-MAY" /></div>
                    <div><Label>Intake name</Label><Input {...intakeForm.register("name")} placeholder="May 2027 Intake" /></div>
                    <div><Label>Intake month/period</Label><Input {...intakeForm.register("intake_month")} placeholder="May" /></div>
                    <div><Label>Application opens</Label><Input type="date" {...intakeForm.register("application_open_date")} /></div>
                    <div><Label>Application closes</Label><Input type="date" {...intakeForm.register("application_close_date")} /></div>
                    <div><Label>Reporting date</Label><Input type="date" {...intakeForm.register("reporting_date")} /></div>
                    <Button type="submit" size="sm" disabled={addIntake.isPending || (yearsQuery.data ?? []).length === 0}>Create intake</Button>
                  </form>
                </div>

                <div className="space-y-4">
                  <form onSubmit={eventForm.handleSubmit((values) => addCalendarEvent.mutate(values))} className="grid gap-2 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label>Academic year</Label>
                      <Select {...eventForm.register("academic_year_id")}>
                        <option value="">Select academic year...</option>
                        {(yearsQuery.data ?? []).map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}
                      </Select>
                    </div>
                    <div className="sm:col-span-2"><Label>Event title</Label><Input {...eventForm.register("title")} placeholder="Mid-semester examinations" /></div>
                    <div>
                      <Label>Event type</Label>
                      <Select {...eventForm.register("event_type")}>
                        <option value="registration">Registration</option>
                        <option value="teaching">Teaching</option>
                        <option value="assessment">Assessment</option>
                        <option value="examination">Examination</option>
                        <option value="holiday">Holiday</option>
                        <option value="industrial_attachment">Industrial attachment</option>
                        <option value="graduation">Graduation</option>
                        <option value="reporting">Reporting</option>
                        <option value="other">Other</option>
                      </Select>
                    </div>
                    <div>
                      <Label>Term (optional)</Label>
                      <Select {...eventForm.register("academic_term_id")}>
                        <option value="">No specific term</option>
                        {(termsQuery.data ?? []).map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
                      </Select>
                    </div>
                    <div><Label>Starts</Label><Input type="date" {...eventForm.register("starts_at")} /></div>
                    <div><Label>Ends</Label><Input type="date" {...eventForm.register("ends_at")} /></div>
                    <div className="sm:col-span-2"><Label>Description</Label><Input {...eventForm.register("description")} /></div>
                    <Button type="submit" size="sm" disabled={addCalendarEvent.isPending || (yearsQuery.data ?? []).length === 0}>Add calendar event</Button>
                  </form>

                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">Upcoming calendar events</h3>
                    {(calendarQuery.data ?? []).filter((event) => event.ends_at >= new Date().toISOString().slice(0, 10)).slice(0, 8).map((event) => (
                      <div key={event.id} className="flex items-center justify-between gap-3 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                        <div>
                          <p className="font-medium">{event.title}</p>
                          <p className="text-slate-500">{event.starts_at} – {event.ends_at}</p>
                        </div>
                        <Badge tone={event.event_type === "examination" ? "warning" : "info"}>{event.event_type.replace(/_/g, " ")}</Badge>
                      </div>
                    ))}
                    {(calendarQuery.data ?? []).length === 0 && <p className="text-xs text-slate-500">No calendar events have been added.</p>}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Academic Programmes</CardTitle>
                <CardDescription>{(currQuery.data ?? []).length} active curriculum versions maintained.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={progForm.handleSubmit((v) => addProg.mutate(v))} className="grid gap-2.5 sm:grid-cols-2">
                  {Object.entries(progForm.formState.errors).map(([field, error]) => (
                    <p key={field} role="alert" className="sm:col-span-2 text-xs text-red-700">
                      {field.replace(/_/g, " ")}: {error.message}
                    </p>
                  ))}
                  <div>
                    <Label htmlFor="programme-department">Department</Label>
                    <Select id="programme-department" {...progForm.register("department_id")}>
                      <option value="">Select department...</option>
                      {(deptsQuery.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Level</Label>
                    <Select {...progForm.register("level")}>
                      <option value="artisan">Artisan (Level 3)</option>
                      <option value="craft">Craft Certificate (Level 4/5)</option>
                      <option value="certificate">Certificate</option>
                      <option value="diploma">Diploma (Level 6)</option>
                      <option value="higher_diploma">Higher Diploma</option>
                      <option value="undergraduate">Undergraduate</option>
                      <option value="secondary_cbc">Secondary CBC</option>
                      <option value="primary_cbc">Primary CBC</option>
                    </Select>
                  </div>
                  <div><Label>Programme Code</Label><Input {...progForm.register("code")} placeholder="DICT-6" /></div>
                  <div><Label>Duration (Months)</Label><Input type="number" {...progForm.register("duration_months")} /></div>
                  <div><Label htmlFor="programme-application-fee">Application fee (KES)</Label><Input id="programme-application-fee" type="number" min={0} {...progForm.register("application_fee_kes")} /></div>
                  <div><Label htmlFor="programme-minimum-grade">Minimum entry grade</Label><Input id="programme-minimum-grade" {...progForm.register("min_kcse_grade")} /></div>
                  <div className="sm:col-span-2"><Label>Programme Title</Label><Input {...progForm.register("name")} placeholder="Diploma in Information Communication Technology" /></div>
                  <div><Label htmlFor="qualification-title">Qualification title</Label><Input id="qualification-title" {...progForm.register("qualification_title")} /></div>
                  <div><Label htmlFor="qualification-framework">Qualification framework</Label><Input id="qualification-framework" {...progForm.register("qualification_framework")} placeholder="Institution-configured framework" /></div>
                  <div><Label htmlFor="awarding-body">Awarding / examining body</Label><Input id="awarding-body" {...progForm.register("awarding_body")} /></div>
                  <div><Label htmlFor="programme-entry-requirements">Entry requirements</Label><Input id="programme-entry-requirements" {...progForm.register("entry_requirements")} /></div>
                  <div><Label htmlFor="programme-delivery-mode">Delivery mode</Label>
                    <Select id="programme-delivery-mode" {...progForm.register("delivery_mode")}>
                      <option value="in_person">In person</option>
                      <option value="online">Online</option>
                      <option value="hybrid">Hybrid</option>
                      <option value="distance">Distance</option>
                      <option value="other">Other</option>
                    </Select>
                  </div>
                  <div><Label htmlFor="programme-capacity">Programme capacity</Label><Input id="programme-capacity" type="number" min={1} max={10000} {...progForm.register("programme_capacity")} /></div>
                  <label className="flex items-center gap-2 text-xs">
                    <input type="checkbox" {...progForm.register("is_cbet")} />
                    Competency-based programme
                  </label>
                  <div><Label htmlFor="accreditation-reference">Accreditation reference</Label><Input id="accreditation-reference" {...progForm.register("accreditation_reference")} /></div>
                  <div><Label htmlFor="curriculum-version">Curriculum version</Label><Input id="curriculum-version" {...progForm.register("curriculum_version_code")} placeholder="V1.0" /></div>
                  <div className="sm:col-span-2"><Label htmlFor="programme-description">Programme description</Label><Input id="programme-description" {...progForm.register("programme_description")} /></div>
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm" disabled={addProg.isPending}>Create Programme & Curriculum</Button>
                  </div>
                </form>

                <DataTable<ProgrammeRow>
                  data={progsQuery.data ?? []}
                  columns={[
                    { key: "code", header: "Code", render: (p) => <span className="font-mono font-semibold">{p.code}</span> },
                    { key: "name", header: "Programme", render: (p) => p.name },
                    { key: "level", header: "Level", render: (p) => <Badge tone="info">{p.level}</Badge> },
                    { key: "cbet", header: "Mode", render: (p) => <Badge tone={p.is_cbet ? "success" : "neutral"}>{p.is_cbet ? "CBET" : "Standard"}</Badge> },
                  ]}
                  pageSize={6}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Units & Modules Catalogue</CardTitle>
                <CardDescription>Theory, practical workshop hours, and industrial attachment modules.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={unitForm.handleSubmit((v) => addUnit.mutate(v))} className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <Label>Department</Label>
                    <Select {...unitForm.register("department_id")}>
                      <option value="">Select department...</option>
                      {(deptsQuery.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Unit Type</Label>
                    <Select {...unitForm.register("unit_type")}>
                      <option value="both">Theory + Practical</option>
                      <option value="practical">Workshop Practical</option>
                      <option value="theory">Theory</option>
                      <option value="attachment">Industrial Attachment</option>
                      <option value="project">Trade Project</option>
                    </Select>
                  </div>
                  <div><Label>Unit Code</Label><Input {...unitForm.register("code")} placeholder="ICT-MOD-04" /></div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><Label>Theory Hrs</Label><Input type="number" {...unitForm.register("theory_hours")} /></div>
                    <div><Label>Practical Hrs</Label><Input type="number" {...unitForm.register("practical_hours")} /></div>
                  </div>
                  <div className="sm:col-span-2"><Label>Unit Name</Label><Input {...unitForm.register("name")} placeholder="Computer Networking & Troubleshooting" /></div>
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm" disabled={addUnit.isPending}>Add Unit</Button>
                  </div>
                </form>

                <DataTable<UnitRow>
                  data={unitsQuery.data ?? []}
                  columns={[
                    { key: "code", header: "Code", render: (u) => <span className="font-mono">{u.code}</span> },
                    { key: "name", header: "Unit Title", render: (u) => u.name },
                    { key: "hrs", header: "T / P Hrs", render: (u) => `${u.theory_hours}h / ${u.practical_hours}h` },
                  ]}
                  pageSize={6}
                />
              </CardContent>
            </Card>
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            {can("academics.curriculum.manage") && (
              <Card>
                <CardHeader>
                  <CardTitle>Curriculum structure &amp; prerequisites</CardTitle>
                  <CardDescription>Link catalogue units to a versioned programme curriculum and define prerequisite units.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <form onSubmit={curriculumUnitForm.handleSubmit((values) => addCurriculumUnitMutation.mutate(values))} className="grid gap-2 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Label>Curriculum version</Label>
                      <Select {...curriculumUnitForm.register("curriculum_version_id")}>
                        <option value="">Select curriculum...</option>
                        {(currQuery.data ?? []).map((curriculum) => <option key={curriculum.id} value={curriculum.id}>{curriculum.version_code}</option>)}
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Label>Unit</Label>
                      <Select {...curriculumUnitForm.register("unit_id")}>
                        <option value="">Select unit...</option>
                        {(unitsQuery.data ?? []).map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unit.name}</option>)}
                      </Select>
                    </div>
                    <div><Label>Programme stage / level</Label><Input type="number" min={1} {...curriculumUnitForm.register("stage_number")} /></div>
                    <div><Label>Term sequence</Label><Input type="number" min={1} {...curriculumUnitForm.register("term_sequence")} /></div>
                    <label className="flex items-center gap-2 text-xs">
                      <input type="checkbox" {...curriculumUnitForm.register("is_mandatory")} />
                      Mandatory unit
                    </label>
                    <Button type="submit" size="sm" disabled={addCurriculumUnitMutation.isPending || !currQuery.data?.length || !unitsQuery.data?.length}>
                      Add unit to curriculum
                    </Button>
                  </form>

                  <form onSubmit={prerequisiteForm.handleSubmit((values) => addPrerequisiteMutation.mutate(values))} className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <Label>Unit requiring prerequisite</Label>
                      <Select {...prerequisiteForm.register("unit_id")}>
                        <option value="">Select unit...</option>
                        {(unitsQuery.data ?? []).map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unit.name}</option>)}
                      </Select>
                    </div>
                    <div>
                      <Label>Prerequisite unit</Label>
                      <Select {...prerequisiteForm.register("prerequisite_unit_id")}>
                        <option value="">Select prerequisite...</option>
                        {(unitsQuery.data ?? []).map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unit.name}</option>)}
                      </Select>
                    </div>
                    <Button type="submit" size="sm" disabled={addPrerequisiteMutation.isPending}>Add prerequisite</Button>
                  </form>
                  {(addCurriculumUnitMutation.error || addPrerequisiteMutation.error) && (
                    <ErrorState error={(addCurriculumUnitMutation.error ?? addPrerequisiteMutation.error)?.message ?? "Could not update curriculum."} />
                  )}
                </CardContent>
              </Card>
            )}

            {can("academics.cohorts.manage") && (
              <Card>
                <CardHeader>
                  <CardTitle>Classes, cohorts &amp; streams</CardTitle>
                  <CardDescription>Create actual class groups tied to an active programme version, intake and campus.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <form onSubmit={cohortForm.handleSubmit((values) => createCohortMutation.mutate(values))} className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <Label>Programme</Label>
                      <Select {...cohortForm.register("programme_id")}>
                        <option value="">Select programme...</option>
                        {(progsQuery.data ?? []).filter((programme) => programme.is_active).map((programme) => <option key={programme.id} value={programme.id}>{programme.code} — {programme.name}</option>)}
                      </Select>
                    </div>
                    <div>
                      <Label>Active curriculum</Label>
                      <Select {...cohortForm.register("curriculum_version_id")}>
                        <option value="">Select curriculum...</option>
                        {(currQuery.data ?? []).filter((curriculum) => curriculum.status === "active").map((curriculum) => <option key={curriculum.id} value={curriculum.id}>{curriculum.version_code}</option>)}
                      </Select>
                    </div>
                    <div>
                      <Label>Intake</Label>
                      <Select {...cohortForm.register("intake_id")}>
                        <option value="">Select intake...</option>
                        {(intakesQuery.data ?? []).map((intake) => <option key={intake.id} value={intake.id}>{intake.name}</option>)}
                      </Select>
                    </div>
                    <div>
                      <Label>Campus</Label>
                      <Select {...cohortForm.register("campus_id")}>
                        <option value="">Select campus...</option>
                        {(campusesQuery.data ?? []).map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}
                      </Select>
                    </div>
                    <div><Label>Class code</Label><Input {...cohortForm.register("code")} /></div>
                    <div><Label>Class name / stream</Label><Input {...cohortForm.register("name")} /></div>
                    <div><Label>Programme stage / level</Label><Input type="number" min={1} max={20} {...cohortForm.register("stage_number")} /></div>
                    <div><Label>Capacity</Label><Input type="number" min={1} max={1000} {...cohortForm.register("capacity")} /></div>
                    <Button type="submit" size="sm" disabled={createCohortMutation.isPending}>Create class</Button>
                  </form>
                  {createCohortMutation.error && <ErrorState error={createCohortMutation.error.message} />}
                  <div className="space-y-2">
                    <h3 className="text-sm font-semibold">Current classes ({(cohortsQuery.data ?? []).length})</h3>
                    {(cohortsQuery.data ?? []).map((cohort) => (
                      <div key={cohort.id} className="flex items-center justify-between gap-3 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                        <span><strong>{cohort.code}</strong> · {cohort.name}</span>
                        <Badge tone="info">{cohort.capacity} places</Badge>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
