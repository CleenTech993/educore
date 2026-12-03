import type { StudentStatus } from "./studentsService";

export const STUDENT_IMPORT_COLUMNS = [
  "admission_number",
  "first_name",
  "middle_name",
  "last_name",
  "gender",
  "date_of_birth",
  "national_id",
  "email",
  "phone",
  "county",
  "programme_code",
  "curriculum_version_code",
  "campus_code",
  "intake_code",
  "cohort_code",
  "admission_date",
  "status",
] as const;

export interface StudentImportRow {
  admission_number: string;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  gender: string;
  date_of_birth: string;
  national_id: string | null;
  email: string;
  phone: string;
  county: string | null;
  programme_code: string;
  curriculum_version_code: string | null;
  campus_code: string;
  intake_code: string;
  cohort_code: string | null;
  admission_date: string | null;
  status: StudentStatus;
}

function parseCsvTable(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let index = 0; index < csv.length; index += 1) {
    const character = csv[index];
    if (quoted) {
      if (character === '"' && csv[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && csv[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (quoted) throw new Error("CSV contains an unclosed quoted field.");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  }
  return rows;
}

function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function parseStudentCsv(csv: string): StudentImportRow[] {
  const table = parseCsvTable(csv.replace(/^\uFEFF/, ""));
  if (table.length < 2) throw new Error("CSV must include a header row and at least one student.");

  const headers = table[0].map((header) => header.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  const headerIndexes = new Map<string, number>();
  headers.forEach((header, index) => {
    if (!header) throw new Error(`CSV header column ${index + 1} is blank.`);
    if (headerIndexes.has(header)) throw new Error(`CSV contains a duplicate '${header}' column.`);
    headerIndexes.set(header, index);
  });

  const required = [
    "admission_number",
    "first_name",
    "last_name",
    "gender",
    "date_of_birth",
    "email",
    "phone",
    "programme_code",
    "campus_code",
    "intake_code",
  ];
  const missing = required.filter((column) => !headerIndexes.has(column));
  if (missing.length) throw new Error(`CSV is missing required columns: ${missing.join(", ")}.`);

  const seenAdmissionNumbers = new Set<string>();
  const rows = table.slice(1).map((cells, rowIndex) => {
    if (cells.length > headers.length && cells.slice(headers.length).some((cell) => cell.trim())) {
      throw new Error(`CSV row ${rowIndex + 2} has more values than the header.`);
    }
    const value = (name: string) => cells[headerIndexes.get(name) ?? -1]?.trim() ?? "";
    const admissionNumber = value("admission_number");
    const firstName = value("first_name");
    const lastName = value("last_name");
    const gender = value("gender");
    const dateOfBirth = value("date_of_birth");
    const email = value("email");
    const phone = value("phone");

    const rowRequired: Array<[string, string]> = [
      ["admission_number", admissionNumber],
      ["first_name", firstName],
      ["last_name", lastName],
      ["gender", gender],
      ["date_of_birth", dateOfBirth],
      ["email", email],
      ["phone", phone],
      ["programme_code", value("programme_code")],
      ["campus_code", value("campus_code")],
      ["intake_code", value("intake_code")],
    ];
    const empty = rowRequired.filter(([, field]) => !field).map(([name]) => name);
    if (empty.length) throw new Error(`CSV row ${rowIndex + 2} is missing: ${empty.join(", ")}.`);
    if (!validIsoDate(dateOfBirth)) {
      throw new Error(`CSV row ${rowIndex + 2} date_of_birth must use a real YYYY-MM-DD date.`);
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error(`CSV row ${rowIndex + 2} email is invalid.`);
    }

    const duplicateKey = admissionNumber.toLowerCase();
    if (seenAdmissionNumbers.has(duplicateKey)) {
      throw new Error(`CSV row ${rowIndex + 2} repeats admission number '${admissionNumber}'.`);
    }
    seenAdmissionNumbers.add(duplicateKey);

    const statusValue = value("status") || "admitted";
    const statuses: StudentStatus[] = [
      "applicant",
      "admitted",
      "active",
      "deferred",
      "suspended",
      "withdrawn",
      "completed",
      "graduated",
    ];
    if (!statuses.includes(statusValue as StudentStatus)) {
      throw new Error(`CSV row ${rowIndex + 2} has an unsupported status '${statusValue}'.`);
    }

    return {
      admission_number: admissionNumber,
      first_name: firstName,
      middle_name: value("middle_name") || null,
      last_name: lastName,
      gender,
      date_of_birth: dateOfBirth,
      national_id: value("national_id") || null,
      email,
      phone,
      county: value("county") || null,
      programme_code: value("programme_code"),
      curriculum_version_code: value("curriculum_version_code") || null,
      campus_code: value("campus_code"),
      intake_code: value("intake_code"),
      cohort_code: value("cohort_code") || null,
      admission_date: value("admission_date") || null,
      status: statusValue as StudentStatus,
    };
  });

  return rows;
}
