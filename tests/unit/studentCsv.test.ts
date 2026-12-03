import { describe, expect, it } from "vitest";
import { parseStudentCsv, STUDENT_IMPORT_COLUMNS } from "../../src/modules/students/services/studentCsv";

describe("student CSV import", () => {
  it("parses quoted CSV values and applies the admitted default status", () => {
    const row = [
      "STU-001",
      '"Amina, Wanjiku"',
      "",
      "Otieno",
      "female",
      "2004-02-29",
      "",
      "amina@example.org",
      "0712345678",
      "Nairobi",
      "ICT",
      "2026",
      "MAIN",
      "JAN-2026",
      "",
      "",
      "",
    ].join(",");

    const [student] = parseStudentCsv(`${STUDENT_IMPORT_COLUMNS.join(",")}\r\n${row}\r\n`);
    expect(student.first_name).toBe("Amina, Wanjiku");
    expect(student.admission_date).toBeNull();
    expect(student.status).toBe("admitted");
  });

  it("rejects duplicate admission numbers with the source row", () => {
    const row = [
      "STU-001", "Amina", "", "Otieno", "female", "2004-02-29", "",
      "amina@example.org", "0712345678", "Nairobi", "ICT", "", "MAIN",
      "JAN-2026", "", "", "",
    ].join(",");
    expect(() => parseStudentCsv(`${STUDENT_IMPORT_COLUMNS.join(",")}\n${row}\n${row}`)).toThrow(/row 3 repeats admission number/i);
  });

  it("rejects impossible dates with the source row", () => {
    const row = [
      "STU-001", "Amina", "", "Otieno", "female", "2004-02-30", "",
      "amina@example.org", "0712345678", "Nairobi", "ICT", "", "MAIN",
      "JAN-2026", "", "", "",
    ].join(",");
    expect(() => parseStudentCsv(`${STUDENT_IMPORT_COLUMNS.join(",")}\n${row}`)).toThrow(/row 2.*real YYYY-MM-DD/i);
  });
});
