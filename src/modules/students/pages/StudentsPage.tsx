import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, ShieldCheck, Users } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { buildDpa2019SubjectExport } from "../../../core/audit/auditService";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { InstitutionDocumentHeading } from "../../../shared/components/InstitutionDocumentHeading";
import { downloadCsv, formatDateKe } from "../../../shared/utilities/cn";
import {
  listCohorts,
  listCurriculumVersions,
  listIntakes,
  listProgrammes,
} from "../../academics/services/academicsService";
import { listCampuses } from "../../institutions/services/institutionService";
import {
  bulkImportStudents,
  listStudents,
  transitionStudentStatus,
  type StudentRow,
  type StudentStatus,
} from "../services/studentsService";
import { parseStudentCsv, STUDENT_IMPORT_COLUMNS, type StudentImportRow } from "../services/studentCsv";

export function StudentsPage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [importRows, setImportRows] = useState<StudentImportRow[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [importUrl, setImportUrl] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [isLoadingCsv, setIsLoadingCsv] = useState(false);
  const [idCardStudent, setIdCardStudent] = useState<StudentRow | null>(null);

  useEffect(() => {
    if (!idCardStudent) return;
    const afterPrint = () => setIdCardStudent(null);
    window.addEventListener("afterprint", afterPrint);
    let printTimer: number | undefined;
    let cancelled = false;
    const logos = Array.from(
      document.querySelectorAll<HTMLImageElement>("#student-id-card-print img[data-institution-logo]")
    );
    void Promise.all(logos.map((image) => {
      if (image.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        image.addEventListener("load", () => resolve(), { once: true });
        image.addEventListener("error", () => resolve(), { once: true });
      });
    })).then(() => {
      if (!cancelled) printTimer = window.setTimeout(() => window.print(), 150);
    });
    return () => {
      cancelled = true;
      if (printTimer !== undefined) window.clearTimeout(printTimer);
      window.removeEventListener("afterprint", afterPrint);
    };
  }, [idCardStudent]);

  const studentsQuery = useQuery({ queryKey: ["students", tenantId], queryFn: () => listStudents(tenantId), enabled: Boolean(tenantId) });
  const progsQuery = useQuery({ queryKey: ["programmes", tenantId], queryFn: () => listProgrammes(tenantId), enabled: Boolean(tenantId) });
  const campusesQuery = useQuery({ queryKey: ["campuses", tenantId], queryFn: () => listCampuses(tenantId), enabled: Boolean(tenantId) });
  const intakesQuery = useQuery({ queryKey: ["intakes", tenantId], queryFn: () => listIntakes(tenantId), enabled: Boolean(tenantId) });
  const cohortsQuery = useQuery({ queryKey: ["cohorts", tenantId], queryFn: () => listCohorts(tenantId), enabled: Boolean(tenantId) });
  const curriculaQuery = useQuery({ queryKey: ["curriculum-versions", tenantId], queryFn: () => listCurriculumVersions(tenantId), enabled: Boolean(tenantId) });

  const importMutation = useMutation({
    mutationFn: () => bulkImportStudents(tenantId, importRows),
    onSuccess: async (result) => {
      setFeedback(`${result.importedCount} student records imported successfully.`);
      setImportRows([]);
      setImportFileName("");
      setImportError(null);
      await queryClient.invalidateQueries({ queryKey: ["students", tenantId] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ s, to }: { s: StudentRow; to: StudentStatus }) =>
      transitionStudentStatus({
        tenantId,
        studentId: s.id,
        fromStatus: s.status,
        toStatus: to,
        reason: `Status updated to ${to} by Registrar`,
      }),
    onSuccess: () => {
      setFeedback("Student lifecycle status updated and recorded in student history.");
      void queryClient.invalidateQueries({ queryKey: ["students", tenantId] });
    },
  });

  const handleDpaExport = (s: StudentRow) => {
    const payload = buildDpa2019SubjectExport({
      studentId: s.id,
      admissionNumber: s.admission_number,
      fullName: `${s.first_name} ${s.last_name}`,
      email: s.email,
      phone: s.phone,
      academicRecordsCount: 1,
      financialTransactionsCount: 0,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dpa2019-export-${s.admission_number.replace(/\W+/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const students = (studentsQuery.data ?? []).filter((s) =>
    statusFilter === "all" ? true : s.status === statusFilter
  );

  const readCsv = (content: string, fileName: string) => {
    try {
      const rows = parseStudentCsv(content);
      setImportRows(rows);
      setImportFileName(fileName);
      setImportError(null);
      setFeedback(null);
      if (rows.length > 500) setImportError("Import files are limited to 500 students per batch.");
    } catch (error) {
      setImportRows([]);
      setImportFileName("");
      setImportError(error instanceof Error ? error.message : "Could not read the student CSV.");
    }
  };

  const loadCsvFromUrl = async () => {
    setIsLoadingCsv(true);
    try {
      setImportError(null);
      setFeedback(null);
      const url = new URL(importUrl);
      if (url.protocol !== "https:") throw new Error("CSV links must use HTTPS.");
      const response = await fetch(url.toString(), { credentials: "omit" });
      if (!response.ok) throw new Error(`Could not download CSV (HTTP ${response.status}).`);
      const content = await response.text();
      if (content.length > 5 * 1024 * 1024) throw new Error("CSV files must be 5 MB or smaller.");
      readCsv(content, url.pathname.split("/").pop() || "linked-students.csv");
    } catch (error) {
      setImportRows([]);
      setImportFileName("");
      setImportError(error instanceof Error ? error.message : "Could not download the CSV link.");
    } finally {
      setIsLoadingCsv(false);
    }
  };

  const columns: ColumnDef<StudentRow>[] = [
    { key: "adm", header: "Admission No.", exportHeader: "admission_number", render: (s) => <span className="font-mono text-xs font-semibold">{s.admission_number}</span>, exportValue: (s) => s.admission_number },
    { key: "first", header: "First Name", exportHeader: "first_name", render: (s) => s.first_name, exportValue: (s) => s.first_name },
    { key: "middle", header: "Middle Name", exportHeader: "middle_name", render: (s) => s.middle_name ?? "", exportValue: (s) => s.middle_name ?? "" },
    { key: "last", header: "Last Name", exportHeader: "last_name", render: (s) => s.last_name, exportValue: (s) => s.last_name },
    { key: "gender", header: "Gender", exportHeader: "gender", render: (s) => s.gender, exportValue: (s) => s.gender },
    { key: "dob", header: "Date of Birth", exportHeader: "date_of_birth", render: (s) => s.date_of_birth, exportValue: (s) => s.date_of_birth },
    { key: "national-id", header: "National ID", exportHeader: "national_id", render: (s) => s.national_id ?? "", exportValue: (s) => s.national_id ?? "" },
    { key: "email", header: "Email", exportHeader: "email", render: (s) => s.email, exportValue: (s) => s.email },
    { key: "phone", header: "Phone", exportHeader: "phone", render: (s) => s.phone, exportValue: (s) => s.phone },
    { key: "county", header: "County", exportHeader: "county", render: (s) => s.county ?? "", exportValue: (s) => s.county ?? "" },
    { key: "prog", header: "Programme", exportHeader: "programme_code", render: (s) => progsQuery.data?.find((p) => p.id === s.programme_id)?.code ?? "-", exportValue: (s) => progsQuery.data?.find((p) => p.id === s.programme_id)?.code ?? "" },
    { key: "curriculum", header: "Curriculum Version", exportHeader: "curriculum_version_code", render: (s) => curriculaQuery.data?.find((v) => v.id === s.curriculum_version_id)?.version_code ?? "-", exportValue: (s) => curriculaQuery.data?.find((v) => v.id === s.curriculum_version_id)?.version_code ?? "" },
    { key: "campus", header: "Campus", exportHeader: "campus_code", render: (s) => campusesQuery.data?.find((c) => c.id === s.campus_id)?.code ?? "-", exportValue: (s) => campusesQuery.data?.find((c) => c.id === s.campus_id)?.code ?? "" },
    { key: "intake", header: "Intake", exportHeader: "intake_code", render: (s) => intakesQuery.data?.find((i) => i.id === s.intake_id)?.code ?? "-", exportValue: (s) => intakesQuery.data?.find((i) => i.id === s.intake_id)?.code ?? "" },
    { key: "cohort", header: "Cohort", exportHeader: "cohort_code", render: (s) => cohortsQuery.data?.find((c) => c.id === s.cohort_id)?.code ?? "", exportValue: (s) => cohortsQuery.data?.find((c) => c.id === s.cohort_id)?.code ?? "" },
    { key: "admission-date", header: "Admission Date", exportHeader: "admission_date", render: (s) => s.admission_date, exportValue: (s) => s.admission_date },
    {
      key: "status",
      header: "Status",
      exportHeader: "status",
      render: (s) => (
        <Badge tone={s.status === "active" || s.status === "graduated" ? "success" : s.status === "suspended" ? "danger" : "info"}>
          {s.status}
        </Badge>
      ),
      exportValue: (s) => s.status,
    },
    { key: "admDate", header: "Admitted", render: (s) => formatDateKe(s.admission_date), exportValue: (s) => s.admission_date },
    {
      key: "actions",
      header: "Lifecycle",
      render: (s) => (
        <div className="flex flex-wrap gap-1">
          {can("students.manage") && s.status === "admitted" && (
            <Button size="sm" onClick={() => statusMutation.mutate({ s, to: "active" })}>
              Activate
            </Button>
          )}
          {can("students.manage") && s.status === "active" && (
            <Button size="sm" variant="outline" onClick={() => statusMutation.mutate({ s, to: "deferred" })}>
              Defer
            </Button>
          )}
          {can("students.manage") && s.status === "active" && (
            <Button size="sm" variant="outline" onClick={() => setIdCardStudent(s)}>
              Print ID card
            </Button>
          )}
          <Button size="sm" variant="ghost" title="DPA 2019 Export" onClick={() => handleDpaExport(s)}>
            <FileText className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <ModuleGate moduleCode="students" requiredPermission="students.read" moduleTitle="Student Information System">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Student Information Management</h1>
          <p className="text-xs text-slate-500">Consolidated digital learner records, lifecycle statuses, transfers, and DPA 2019 exports.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {studentsQuery.error && <ErrorState error="Failed to load student records." />}
        {importError && <ErrorState title="Student CSV Import Failed" error={importError} />}
        {importMutation.error && (
          <ErrorState
            title="Student Import Failed"
            error={importMutation.error instanceof Error ? importMutation.error.message : "Student CSV import failed."}
          />
        )}

        <div className="grid gap-4 sm:grid-cols-4">
          <KpiCard title="Total Learners" value={(studentsQuery.data ?? []).length} icon={<Users className="h-4 w-4" />} />
          <KpiCard title="Active" value={(studentsQuery.data ?? []).filter((s) => s.status === "active").length} icon={<ShieldCheck className="h-4 w-4" />} />
          <KpiCard title="Admitted (Pending Reg)" value={(studentsQuery.data ?? []).filter((s) => s.status === "admitted").length} />
          <KpiCard title="Graduated" value={(studentsQuery.data ?? []).filter((s) => s.status === "graduated").length} />
        </div>

        {studentsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <>
            {can("students.manage") && (
              <Card>
                <CardHeader>
                  <CardTitle>Bulk Student Import</CardTitle>
                  <CardDescription>
                    Upload a CSV from this computer or load an HTTPS CSV link. Import uses existing programme,
                    curriculum, campus and intake codes. Each batch is limited to 500 records; imported students default
                    to admitted if status is blank.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="min-w-[220px] flex-1 space-y-1.5">
                      <Label htmlFor="student-csv-file">Choose CSV from this device</Label>
                      <Input
                        id="student-csv-file"
                        type="file"
                        accept=".csv,text/csv"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          event.currentTarget.value = "";
                          if (!file) return;
                          if (file.size > 5 * 1024 * 1024) {
                            setImportError("CSV files must be 5 MB or smaller.");
                            setImportRows([]);
                            setImportFileName("");
                            return;
                          }
                          void file.text().then((content) => readCsv(content, file.name)).catch((error: unknown) => {
                            setImportRows([]);
                            setImportFileName("");
                            setImportError(error instanceof Error ? error.message : "Could not read the selected file.");
                          });
                        }}
                      />
                    </div>
                    <div className="min-w-[220px] flex-1 space-y-1.5">
                      <Label htmlFor="student-csv-url">Or paste a public CSV link</Label>
                      <Input
                        id="student-csv-url"
                        type="url"
                        value={importUrl}
                        onChange={(event) => setImportUrl(event.target.value)}
                        placeholder="https://example.com/students.csv"
                      />
                    </div>
                    <Button type="button" variant="outline" onClick={() => void loadCsvFromUrl()} disabled={!importUrl || importMutation.isPending || isLoadingCsv}>
                      {isLoadingCsv ? "Loading..." : "Load Link"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => downloadCsv("student-import-template.csv", [...STUDENT_IMPORT_COLUMNS], [])}
                    >
                      Download Template
                    </Button>
                  </div>
                  {importRows.length > 0 && (
                    <div className="space-y-3 rounded-md border border-slate-200 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-medium">
                          {importFileName}: {importRows.length} valid student rows ready to import
                        </p>
                        <Button
                          size="sm"
                          onClick={() => {
                            setFeedback(null);
                            importMutation.mutate();
                          }}
                          disabled={importMutation.isPending || importRows.length > 500}
                        >
                          {importMutation.isPending ? "Importing..." : `Import ${importRows.length} Students`}
                        </Button>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Required: admission number, names, gender, date of birth, email, phone, programme code, campus code and intake code.
                        Dates must use YYYY-MM-DD. Codes must already exist in this institution.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            <Card>
              <CardHeader>
                <CardTitle>Student Directory</CardTitle>
              </CardHeader>
              <CardContent>
                <DataTable
                  data={students}
                  columns={columns}
                  searchPlaceholder="Search by admission number, name, phone..."
                  searchFilter={(s, q) =>
                    `${s.admission_number} ${s.first_name} ${s.last_name} ${s.email} ${s.phone}`.toLowerCase().includes(q)
                  }
                  exportFilename="students-directory.csv"
                  toolbarExtra={
                    <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-8 w-36 text-xs">
                      <option value="all">All Statuses</option>
                      <option value="admitted">Admitted</option>
                      <option value="active">Active</option>
                      <option value="deferred">Deferred</option>
                      <option value="suspended">Suspended</option>
                      <option value="completed">Completed</option>
                      <option value="graduated">Graduated</option>
                    </Select>
                  }
                />
              </CardContent>
            </Card>
          </>
        )}
        {idCardStudent && (
          <div id="student-id-card-print" className="hidden print:block">
            <article className="student-id-card overflow-hidden rounded-lg border-2 border-blue-900 bg-white text-slate-900">
              <header className="block border-b border-blue-900 bg-white px-2 py-1">
                {session?.activeMembership && (
                  <InstitutionDocumentHeading institution={session.activeMembership.institution} compact />
                )}
                <p className="mt-1 text-center text-[7px] font-semibold uppercase tracking-widest text-blue-900">
                  Student identification
                </p>
              </header>
              <div className="flex h-[calc(100%-64px)] items-center gap-3 p-3">
                <div className="relative flex h-24 w-20 shrink-0 items-center justify-center overflow-hidden rounded border bg-slate-100 text-xl font-bold text-blue-900">
                  <span>{`${idCardStudent.first_name[0] ?? ""}${idCardStudent.last_name[0] ?? ""}`}</span>
                  {idCardStudent.photo_url && (
                    <img className="absolute inset-0 h-full w-full object-cover" src={idCardStudent.photo_url} alt="" />
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-base font-bold">{idCardStudent.first_name} {idCardStudent.middle_name ?? ""} {idCardStudent.last_name}</p>
                  <p className="font-mono text-xs font-semibold">{idCardStudent.admission_number}</p>
                  <p className="truncate text-[10px]">{progsQuery.data?.find((programme) => programme.id === idCardStudent.programme_id)?.name ?? "Programme"}</p>
                  <p className="truncate text-[10px]">{campusesQuery.data?.find((campus) => campus.id === idCardStudent.campus_id)?.name ?? "Campus"}</p>
                </div>
              </div>
            </article>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
