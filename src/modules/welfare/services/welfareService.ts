import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface WelfareStudentRow {
  id: string;
  admission_number: string;
  first_name: string;
  last_name: string;
  status: string;
}

export interface WelfareOfficerRow {
  id: string;
  full_name: string;
}

export interface WelfareStaffRow {
  id: string;
  staff_number: string;
  first_name: string;
  last_name: string;
  job_title: string;
}

export interface WelfareRequestRow {
  id: string;
  student_id: string;
  student_name: string;
  admission_number: string;
  request_number: string;
  category: "counselling" | "financial_support" | "accommodation" | "medical_referral" | "safety" | "other";
  subject: string;
  description: string;
  status: "submitted" | "reviewing" | "referred" | "resolved" | "closed" | "withdrawn";
  assigned_officer_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface WelfareRequestHistoryRow {
  id: string;
  request_id: string;
  request_number: string;
  old_status: WelfareRequestRow["status"] | null;
  new_status: WelfareRequestRow["status"];
  note: string;
  actor_user_id: string;
  created_at: string;
}

export interface WelfareCaseRow {
  id: string;
  student_id: string;
  student_name: string;
  admission_number: string;
  case_number: string;
  case_category: "counselling" | "welfare_support" | "disciplinary" | "complaint" | "medical_referral";
  severity: "low" | "normal" | "high" | "critical";
  summary: string;
  confidential_notes: string;
  assigned_officer_id: string | null;
  status: "open" | "in_progress" | "hearing_scheduled" | "resolved" | "closed";
  hearing_scheduled_at: string | null;
  resolution_summary: string | null;
  created_at: string;
}

export interface WelfareCaseHistoryRow {
  id: string;
  case_id: string;
  case_number: string;
  old_status: WelfareCaseRow["status"] | null;
  new_status: WelfareCaseRow["status"];
  old_assigned_officer_id: string | null;
  new_assigned_officer_id: string | null;
  old_hearing_scheduled_at: string | null;
  new_hearing_scheduled_at: string | null;
  note: string;
  actor_user_id: string;
  created_at: string;
}

export interface WelfareReferralRow {
  id: string;
  student_id: string;
  student_name: string;
  admission_number: string;
  source_case_id: string | null;
  source_request_id: string | null;
  referral_type: "counselling" | "medical" | "financial_aid" | "accommodation" | "safeguarding" | "external_support" | "other";
  service_provider: string;
  reason: string;
  status: "referred" | "accepted" | "completed" | "cancelled";
  follow_up_on: string | null;
  confidential_notes: string;
  created_at: string;
}

export interface WelfareReferralHistoryRow {
  id: string;
  referral_id: string;
  student_name: string;
  referral_type: WelfareReferralRow["referral_type"];
  old_status: WelfareReferralRow["status"] | null;
  new_status: WelfareReferralRow["status"];
  note: string;
  actor_user_id: string;
  created_at: string;
}

export interface StudentClubRow {
  id: string;
  club_code: string;
  name: string;
  category: string;
  patron_staff_id: string | null;
  patron_name: string | null;
  description: string | null;
  meeting_details: string;
  is_active: boolean;
}

export interface StudentClubMembershipRow {
  id: string;
  club_id: string;
  club_name: string;
  student_id: string;
  student_name: string;
  admission_number: string;
  status: "pending" | "active" | "rejected" | "left";
  leadership_position: string | null;
  requested_at: string;
  joined_at: string | null;
}

export interface StudentClubMembershipHistoryRow {
  id: string;
  membership_id: string;
  club_name: string;
  admission_number: string;
  old_status: StudentClubMembershipRow["status"] | null;
  new_status: StudentClubMembershipRow["status"];
  old_leadership_position: string | null;
  new_leadership_position: string | null;
  note: string;
  created_at: string;
}

export interface WelfareDashboard {
  can_manage: boolean;
  officers: WelfareOfficerRow[];
  staff: WelfareStaffRow[];
  students: WelfareStudentRow[];
  requests: WelfareRequestRow[];
  request_history: WelfareRequestHistoryRow[];
  cases: WelfareCaseRow[];
  case_history: WelfareCaseHistoryRow[];
  referrals: WelfareReferralRow[];
  referral_history: WelfareReferralHistoryRow[];
  clubs: StudentClubRow[];
  memberships: StudentClubMembershipRow[];
  membership_history: StudentClubMembershipHistoryRow[];
  metrics: {
    open_cases: number;
    open_requests: number;
    active_clubs: number;
  };
}

async function welfareRpc<T>(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    p_tenant_id: tenantId,
    ...params,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

async function welfareId(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown>
): Promise<string> {
  const id = await welfareRpc<unknown>(tenantId, functionName, params);
  if (typeof id !== "string") throw new Error(`${functionName} returned no record ID.`);
  return id;
}

export async function getWelfareDashboard(tenantId: string): Promise<WelfareDashboard> {
  const result = await welfareRpc<WelfareDashboard>(tenantId, "get_welfare_dashboard");
  if (!result || typeof result.can_manage !== "boolean"
      || !Array.isArray(result.officers) || !Array.isArray(result.staff)
      || !Array.isArray(result.students) || !Array.isArray(result.requests)
      || !Array.isArray(result.request_history) || !Array.isArray(result.cases)
      || !Array.isArray(result.case_history) || !Array.isArray(result.referrals)
      || !Array.isArray(result.referral_history)
      || !Array.isArray(result.clubs) || !Array.isArray(result.memberships)
      || !Array.isArray(result.membership_history) || !result.metrics) {
    throw new Error("Welfare dashboard returned an invalid response.");
  }
  return result;
}

export const submitStudentWelfareRequest = (
  tenantId: string,
  input: {
    studentId: string;
    category: WelfareRequestRow["category"];
    subject: string;
    description: string;
  }
) => welfareId(tenantId, "submit_student_welfare_request", {
  p_student_id: input.studentId,
  p_category: input.category,
  p_subject: input.subject,
  p_description: input.description,
});

export const withdrawStudentWelfareRequest = (
  tenantId: string,
  input: { requestId: string; note: string }
) => welfareRpc<void>(tenantId, "withdraw_student_welfare_request", {
  p_request_id: input.requestId,
  p_note: input.note,
});

export const updateStudentWelfareRequest = (
  tenantId: string,
  input: {
    requestId: string;
    status: WelfareRequestRow["status"];
    assignedOfficerId: string | null;
    note: string;
  }
) => welfareRpc<void>(tenantId, "update_student_welfare_request", {
  p_request_id: input.requestId,
  p_status: input.status,
  p_assigned_officer_id: input.assignedOfficerId,
  p_note: input.note,
});

export const createWelfareCase = (
  tenantId: string,
  input: {
    studentId: string;
    category: WelfareCaseRow["case_category"];
    severity: WelfareCaseRow["severity"];
    summary: string;
    confidentialNotes: string;
    assignedOfficerId: string | null;
  }
) => welfareId(tenantId, "create_welfare_case", {
  p_student_id: input.studentId,
  p_case_category: input.category,
  p_severity: input.severity,
  p_summary: input.summary,
  p_confidential_notes: input.confidentialNotes,
  p_assigned_officer_id: input.assignedOfficerId,
});

export const updateWelfareCase = (
  tenantId: string,
  input: {
    caseId: string;
    status: WelfareCaseRow["status"];
    assignedOfficerId: string | null;
    hearingScheduledAt: string | null;
    resolutionSummary: string;
    note: string;
  }
) => welfareRpc<void>(tenantId, "update_welfare_case", {
  p_case_id: input.caseId,
  p_status: input.status,
  p_assigned_officer_id: input.assignedOfficerId,
  p_hearing_scheduled_at: input.hearingScheduledAt,
  p_resolution_summary: input.resolutionSummary,
  p_note: input.note,
});

export const createWelfareReferral = (
  tenantId: string,
  input: {
    studentId: string;
    caseId: string | null;
    requestId: string | null;
    referralType: WelfareReferralRow["referral_type"];
    serviceProvider: string;
    reason: string;
    followUpOn: string | null;
    confidentialNotes: string;
  }
) => welfareId(tenantId, "create_welfare_referral", {
  p_student_id: input.studentId,
  p_case_id: input.caseId,
  p_request_id: input.requestId,
  p_referral_type: input.referralType,
  p_service_provider: input.serviceProvider,
  p_reason: input.reason,
  p_follow_up_on: input.followUpOn,
  p_confidential_notes: input.confidentialNotes,
});

export const updateWelfareReferral = (
  tenantId: string,
  input: {
    referralId: string;
    status: WelfareReferralRow["status"];
    followUpOn: string | null;
    note: string;
  }
) => welfareRpc<void>(tenantId, "update_welfare_referral", {
  p_referral_id: input.referralId,
  p_status: input.status,
  p_follow_up_on: input.followUpOn,
  p_note: input.note,
});

export const createStudentClub = (
  tenantId: string,
  input: {
    clubCode: string;
    name: string;
    category: string;
    description: string;
    meetingDetails: string;
    patronStaffId: string | null;
  }
) => welfareId(tenantId, "create_student_club", {
  p_club_code: input.clubCode,
  p_name: input.name,
  p_category: input.category,
  p_description: input.description,
  p_meeting_details: input.meetingDetails,
  p_patron_staff_id: input.patronStaffId,
});

export const updateStudentClub = (
  tenantId: string,
  input: {
    clubId: string;
    name: string;
    category: string;
    description: string;
    meetingDetails: string;
    patronStaffId: string | null;
    isActive: boolean;
  }
) => welfareRpc<void>(tenantId, "update_student_club", {
  p_club_id: input.clubId,
  p_name: input.name,
  p_category: input.category,
  p_description: input.description,
  p_meeting_details: input.meetingDetails,
  p_patron_staff_id: input.patronStaffId,
  p_is_active: input.isActive,
});

export const requestStudentClubMembership = (
  tenantId: string,
  input: { clubId: string; studentId: string }
) => welfareId(tenantId, "request_student_club_membership", {
  p_club_id: input.clubId,
  p_student_id: input.studentId,
});

export const leaveStudentClub = (
  tenantId: string,
  input: { membershipId: string; studentId: string }
) => welfareRpc<void>(tenantId, "leave_student_club", {
  p_membership_id: input.membershipId,
  p_student_id: input.studentId,
});

export const manageStudentClubMembership = (
  tenantId: string,
  input: {
    membershipId: string;
    status: StudentClubMembershipRow["status"];
    leadershipPosition: string;
    note: string;
  }
) => welfareRpc<void>(tenantId, "manage_student_club_membership", {
  p_membership_id: input.membershipId,
  p_status: input.status,
  p_leadership_position: input.leadershipPosition,
  p_note: input.note,
});
