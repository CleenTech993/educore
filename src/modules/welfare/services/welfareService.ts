import { fetchTenantRows, insertTenantRow } from "../../../shared/services/tenantQuery";

export interface WelfareCaseRow {
  id: string;
  tenant_id: string;
  student_id: string;
  case_number: string;
  case_category: "counselling" | "welfare_support" | "disciplinary" | "complaint" | "medical_referral";
  severity: "low" | "normal" | "high" | "critical";
  summary: string;
  status: "open" | "in_progress" | "hearing_scheduled" | "resolved" | "closed";
  created_at: string;
}

export const listConfidentialWelfareCases = (tenantId: string) =>
  fetchTenantRows<WelfareCaseRow>(tenantId, "welfare_cases", "*", { column: "created_at", ascending: false });

export const createWelfareCase = (
  tenantId: string,
  input: {
    student_id: string;
    case_number: string;
    case_category: WelfareCaseRow["case_category"];
    severity: WelfareCaseRow["severity"];
    summary: string;
    confidential_notes: string;
    assigned_officer_id: string;
  }
) => insertTenantRow<WelfareCaseRow>(tenantId, "welfare_cases", { ...input, is_confidential: true });
