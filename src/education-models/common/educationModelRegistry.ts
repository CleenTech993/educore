import type { EducationModelType } from "../../core/tenancy/types";

export interface GradingBand {
  min: number;
  max: number;
  grade: string;
  label: string;
  points: number;
}

export interface EducationModelProfile {
  model: EducationModelType;
  displayName: string;
  periodLabel: "Term" | "Semester" | "Module Block";
  unitLabel: "Unit of Competency" | "Subject" | "Course Unit";
  trainerLabel: "Trainer" | "Teacher" | "Lecturer";
  supportsCbet: boolean;
  supportsIndustrialAttachment: boolean;
  defaultAssessmentBodies: string[];
  defaultLevels: string[];
  gradingBands: GradingBand[];
}

export const EDUCATION_MODEL_PROFILES: Record<EducationModelType, EducationModelProfile> = {
  tvet: {
    model: "tvet",
    displayName: "Kenyan TVET / Polytechnic (CDACC & KNEC)",
    periodLabel: "Term",
    unitLabel: "Unit of Competency",
    trainerLabel: "Trainer",
    supportsCbet: true,
    supportsIndustrialAttachment: true,
    defaultAssessmentBodies: ["TVET_CDACC", "KNEC", "NITA", "INTERNAL"],
    defaultLevels: ["artisan", "craft", "certificate", "diploma", "higher_diploma", "short_course"],
    gradingBands: [
      { min: 70, max: 100, grade: "A", label: "Distinction", points: 4.0 },
      { min: 60, max: 69.99, grade: "B", label: "Credit", points: 3.0 },
      { min: 50, max: 59.99, grade: "C", label: "Pass", points: 2.0 },
      { min: 0, max: 49.99, grade: "F", label: "Fail / Referral", points: 0.0 },
    ],
  },
  university: {
    model: "university",
    displayName: "University / Higher Education",
    periodLabel: "Semester",
    unitLabel: "Course Unit",
    trainerLabel: "Lecturer",
    supportsCbet: false,
    supportsIndustrialAttachment: true,
    defaultAssessmentBodies: ["SENATE", "CUE"],
    defaultLevels: ["certificate", "diploma", "undergraduate", "postgraduate"],
    gradingBands: [
      { min: 70, max: 100, grade: "A", label: "First Class", points: 4.0 },
      { min: 60, max: 69.99, grade: "B", label: "Upper Second", points: 3.0 },
      { min: 50, max: 59.99, grade: "C", label: "Lower Second", points: 2.0 },
      { min: 40, max: 49.99, grade: "D", label: "Pass", points: 1.0 },
      { min: 0, max: 39.99, grade: "E", label: "Fail", points: 0.0 },
    ],
  },
  secondary: {
    model: "secondary",
    displayName: "Secondary School (CBC / KCSE)",
    periodLabel: "Term",
    unitLabel: "Subject",
    trainerLabel: "Teacher",
    supportsCbet: true,
    supportsIndustrialAttachment: false,
    defaultAssessmentBodies: ["KNEC"],
    defaultLevels: ["secondary_cbc"],
    gradingBands: [
      { min: 80, max: 100, grade: "EE", label: "Exceeding Expectations", points: 4.0 },
      { min: 60, max: 79.99, grade: "ME", label: "Meeting Expectations", points: 3.0 },
      { min: 40, max: 59.99, grade: "AE", label: "Approaching Expectations", points: 2.0 },
      { min: 0, max: 39.99, grade: "BE", label: "Below Expectations", points: 1.0 },
    ],
  },
  primary: {
    model: "primary",
    displayName: "Primary & Junior School (CBC)",
    periodLabel: "Term",
    unitLabel: "Subject",
    trainerLabel: "Teacher",
    supportsCbet: true,
    supportsIndustrialAttachment: false,
    defaultAssessmentBodies: ["KNEC"],
    defaultLevels: ["primary_cbc"],
    gradingBands: [
      { min: 80, max: 100, grade: "EE", label: "Exceeding Expectations", points: 4.0 },
      { min: 60, max: 79.99, grade: "ME", label: "Meeting Expectations", points: 3.0 },
      { min: 40, max: 59.99, grade: "AE", label: "Approaching Expectations", points: 2.0 },
      { min: 0, max: 39.99, grade: "BE", label: "Below Expectations", points: 1.0 },
    ],
  },
  mixed: {
    model: "mixed",
    displayName: "Multi-Model Institution",
    periodLabel: "Term",
    unitLabel: "Unit of Competency",
    trainerLabel: "Trainer",
    supportsCbet: true,
    supportsIndustrialAttachment: true,
    defaultAssessmentBodies: ["TVET_CDACC", "KNEC", "INTERNAL"],
    defaultLevels: ["artisan", "craft", "certificate", "diploma", "secondary_cbc"],
    gradingBands: [
      { min: 70, max: 100, grade: "A", label: "Distinction", points: 4.0 },
      { min: 60, max: 69.99, grade: "B", label: "Credit", points: 3.0 },
      { min: 50, max: 59.99, grade: "C", label: "Pass", points: 2.0 },
      { min: 0, max: 49.99, grade: "F", label: "Fail", points: 0.0 },
    ],
  },
};

export function resolveGrade(score: number, bands: GradingBand[]): GradingBand {
  const matched = bands.find((b) => score >= b.min && score <= b.max);
  return matched ?? bands[bands.length - 1];
}
