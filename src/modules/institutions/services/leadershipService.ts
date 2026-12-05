import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext, fetchTenantRows } from "../../../shared/services/tenantQuery";

export interface LeadershipDashboardMetrics {
  total_students: number;
  total_staff: number;
  active_programmes: number;
  active_departments: number;
  pending_admissions: number;
  pending_procurement_requisitions: number;
  pending_approvals: number;
  total_billed_kes: number;
  total_collected_kes: number;
  cbet_competent_rate_pct: number;
  open_directives: number;
  overdue_directives: number;
  upcoming_meetings: number;
  open_welfare_cases: number;
  pending_welfare_requests: number;
  active_student_clubs: number;
}

export interface LeadershipOfficeAssignment {
  office_id: string;
  office_name: string;
  membership_id: string | null;
  member_name: string | null;
  role_name: string | null;
}

export interface MyInstitutionOfficeAssignment {
  tenant_id: string;
  membership_id: string;
  office_id: string | null;
}

export interface InstitutionalMeetingRow {
  id: string;
  tenant_id: string;
  reference_number: string;
  meeting_type: string;
  title: string;
  scheduled_at: string;
  venue: string | null;
  chair_membership_id: string | null;
  secretary_membership_id: string | null;
  agenda: string;
  minutes: string | null;
  status: "scheduled" | "minutes_draft" | "submitted" | "approved" | "cancelled";
  created_by: string;
}

export interface InstitutionalMeetingAttendeeRow {
  tenant_id: string;
  meeting_id: string;
  membership_id: string;
  attendance_status: "invited" | "present" | "absent" | "apology";
  note: string | null;
}

export interface InstitutionalDirectiveRow {
  id: string;
  tenant_id: string;
  reference_number: string;
  title: string;
  directive: string;
  priority: "low" | "normal" | "high" | "urgent";
  assigned_office_id: string | null;
  assigned_membership_id: string | null;
  due_date: string | null;
  status: string;
  progress_summary: string;
  issued_by: string;
}

export interface InstitutionalResolutionRow {
  id: string;
  tenant_id: string;
  meeting_id: string;
  reference_number: string;
  resolution: string;
  assigned_office_id: string | null;
  assigned_membership_id: string | null;
  due_date: string | null;
  status: string;
  progress_summary: string;
}

export interface InstitutionalDecisionRow {
  id: string;
  tenant_id: string;
  reference_number: string;
  title: string;
  recommendation: string;
  financial_implications_kes: number;
  outcome: string;
  outcome_notes: string;
  recorded_at: string;
}

async function callLeadershipRpc<T>(
  functionName: string,
  parameters: Record<string, unknown>
): Promise<T> {
  const { data, error } = await getSupabaseClient().rpc(functionName, parameters);
  if (error) throw new Error(error.message);
  return data as T;
}

export async function getLeadershipDashboard(tenantId: string): Promise<LeadershipDashboardMetrics> {
  assertTenantContext(tenantId);
  const rows = await callLeadershipRpc<LeadershipDashboardMetrics[]>("get_leadership_dashboard", {
    p_tenant_id: tenantId,
  });
  if (!rows[0]) throw new Error("The leadership dashboard returned no metrics.");
  return rows[0];
}

export async function listLeadershipOfficeAssignments(tenantId: string): Promise<LeadershipOfficeAssignment[]> {
  assertTenantContext(tenantId);
  return callLeadershipRpc<LeadershipOfficeAssignment[]>("list_leadership_office_assignments", {
    p_tenant_id: tenantId,
  });
}

export const listMyInstitutionOfficeAssignments = (tenantId: string) =>
  fetchTenantRows<MyInstitutionOfficeAssignment>(tenantId, "tenant_membership_org_assignments");

export const listInstitutionalMeetings = (tenantId: string) =>
  fetchTenantRows<InstitutionalMeetingRow>(tenantId, "institutional_meetings");

export const listInstitutionalMeetingAttendees = (tenantId: string) =>
  fetchTenantRows<InstitutionalMeetingAttendeeRow>(tenantId, "institutional_meeting_attendees");

export const listInstitutionalDirectives = (tenantId: string) =>
  fetchTenantRows<InstitutionalDirectiveRow>(tenantId, "institutional_directives");

export const listInstitutionalResolutions = (tenantId: string) =>
  fetchTenantRows<InstitutionalResolutionRow>(tenantId, "institutional_meeting_resolutions");

export const listInstitutionalDecisions = (tenantId: string) =>
  fetchTenantRows<InstitutionalDecisionRow>(tenantId, "institutional_decisions");

export function createInstitutionalMeeting(params: {
  tenantId: string;
  meetingType: string;
  title: string;
  scheduledAt: string;
  venue: string;
  chairMembershipId: string | null;
  secretaryMembershipId: string | null;
  agenda: string;
  attendeeMembershipIds: string[];
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<string>("create_institutional_meeting", {
    p_tenant_id: params.tenantId,
    p_meeting_type: params.meetingType,
    p_title: params.title,
    p_scheduled_at: params.scheduledAt,
    p_venue: params.venue || null,
    p_chair_membership_id: params.chairMembershipId,
    p_secretary_membership_id: params.secretaryMembershipId,
    p_agenda: params.agenda,
    p_attendee_membership_ids: params.attendeeMembershipIds,
  });
}

export function saveInstitutionalMeetingMinutes(params: {
  tenantId: string;
  meetingId: string;
  minutes: string;
  action: "draft" | "submit" | "approve";
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<null>("save_institutional_meeting_minutes", {
    p_tenant_id: params.tenantId,
    p_meeting_id: params.meetingId,
    p_minutes: params.minutes,
    p_action: params.action,
  });
}

export function recordInstitutionalMeetingAttendance(params: {
  tenantId: string;
  meetingId: string;
  membershipId: string;
  attendanceStatus: "invited" | "present" | "absent" | "apology";
  note: string;
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<null>("record_institutional_meeting_attendance", {
    p_tenant_id: params.tenantId,
    p_meeting_id: params.meetingId,
    p_membership_id: params.membershipId,
    p_attendance_status: params.attendanceStatus,
    p_note: params.note,
  });
}

export function cancelInstitutionalMeeting(params: { tenantId: string; meetingId: string; reason: string }) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<null>("cancel_institutional_meeting", {
    p_tenant_id: params.tenantId,
    p_meeting_id: params.meetingId,
    p_reason: params.reason,
  });
}

export function createInstitutionalDirective(params: {
  tenantId: string;
  title: string;
  directive: string;
  priority: InstitutionalDirectiveRow["priority"];
  assignedOfficeId: string | null;
  assignedMembershipId: string | null;
  dueDate: string | null;
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<string>("create_institutional_directive", {
    p_tenant_id: params.tenantId,
    p_title: params.title,
    p_directive: params.directive,
    p_priority: params.priority,
    p_assigned_office_id: params.assignedOfficeId,
    p_assigned_membership_id: params.assignedMembershipId,
    p_due_date: params.dueDate,
  });
}

export function updateInstitutionalDirectiveProgress(params: {
  tenantId: string;
  directiveId: string;
  newStatus: "acknowledged" | "in_progress" | "submitted_for_review";
  progressSummary: string;
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<null>("update_institutional_directive_progress", {
    p_tenant_id: params.tenantId,
    p_directive_id: params.directiveId,
    p_new_status: params.newStatus,
    p_progress_summary: params.progressSummary,
  });
}

export function verifyInstitutionalDirective(params: {
  tenantId: string;
  directiveId: string;
  complete: boolean;
  reviewNote: string;
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<null>("verify_institutional_directive", {
    p_tenant_id: params.tenantId,
    p_directive_id: params.directiveId,
    p_complete: params.complete,
    p_review_note: params.reviewNote,
  });
}

export function createInstitutionalMeetingResolution(params: {
  tenantId: string;
  meetingId: string;
  resolution: string;
  assignedOfficeId: string | null;
  assignedMembershipId: string | null;
  dueDate: string | null;
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<string>("create_institutional_meeting_resolution", {
    p_tenant_id: params.tenantId,
    p_meeting_id: params.meetingId,
    p_resolution: params.resolution,
    p_assigned_office_id: params.assignedOfficeId,
    p_assigned_membership_id: params.assignedMembershipId,
    p_due_date: params.dueDate,
  });
}

export function updateInstitutionalResolutionProgress(params: {
  tenantId: string;
  resolutionId: string;
  newStatus: "in_progress" | "submitted_for_review";
  progressSummary: string;
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<null>("update_institutional_resolution_progress", {
    p_tenant_id: params.tenantId,
    p_resolution_id: params.resolutionId,
    p_new_status: params.newStatus,
    p_progress_summary: params.progressSummary,
  });
}

export function verifyInstitutionalMeetingResolution(params: {
  tenantId: string;
  resolutionId: string;
  complete: boolean;
  reviewNote: string;
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<null>("verify_institutional_meeting_resolution", {
    p_tenant_id: params.tenantId,
    p_resolution_id: params.resolutionId,
    p_complete: params.complete,
    p_review_note: params.reviewNote,
  });
}

export function createInstitutionalDecision(params: {
  tenantId: string;
  title: string;
  recommendation: string;
  financialImplicationsKes: number;
  outcome: "recommendation" | "approved" | "rejected" | "referred" | "noted";
  outcomeNotes: string;
  meetingId: string | null;
  workflowRequestId: string | null;
}) {
  assertTenantContext(params.tenantId);
  return callLeadershipRpc<string>("create_institutional_decision", {
    p_tenant_id: params.tenantId,
    p_title: params.title,
    p_recommendation: params.recommendation,
    p_financial_implications_kes: params.financialImplicationsKes,
    p_outcome: params.outcome,
    p_outcome_notes: params.outcomeNotes,
    p_meeting_id: params.meetingId,
    p_workflow_request_id: params.workflowRequestId,
    p_source_entity_type: null,
    p_source_entity_id: null,
  });
}
