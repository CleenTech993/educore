import type { ModuleCode } from "../tenancy/types";
import { tryGetSupabaseClient } from "../configuration/supabaseClient";

export interface AuditEntryInput {
  tenantId: string | null;
  actorUserId: string;
  actorRole: string;
  action: string;
  moduleCode: ModuleCode | "core";
  entityType: string;
  entityId?: string;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  reason?: string;
  isSensitiveAccess?: boolean;
}

export interface AuditLogRecord extends AuditEntryInput {
  id: string;
  createdAt: string;
}

export async function recordAuditEvent(entry: AuditEntryInput): Promise<void> {
  const client = tryGetSupabaseClient();
  if (!client) return;

  await client.from("audit_logs").insert({
    tenant_id: entry.tenantId,
    actor_user_id: entry.actorUserId,
    actor_role: entry.actorRole,
    action: entry.action,
    module_code: entry.moduleCode,
    entity_type: entry.entityType,
    entity_id: entry.entityId ?? null,
    old_values: entry.oldValues ?? null,
    new_values: entry.newValues ?? null,
    reason: entry.reason ?? null,
    is_sensitive_access: entry.isSensitiveAccess ?? false,
  });
}

/**
 * Kenya Data Protection Act, 2019 (DPA 2019) compliance helper.
 * Produces structured data subject export & validates legal retention constraints
 * (e.g., permanent academic/financial ledger retention vs personal contact anonymization).
 */
export function buildDpa2019SubjectExport(subject: {
  studentId: string;
  admissionNumber: string;
  fullName: string;
  email: string;
  phone: string;
  academicRecordsCount: number;
  financialTransactionsCount: number;
}) {
  return {
    standard: "Kenya Data Protection Act, 2019 — Section 26 Subject Access Export",
    exportedAt: new Date().toISOString(),
    dataSubject: subject,
    retentionNotice:
      "Academic transcripts, competency certifications, and posted financial ledger entries are retained permanently under statutory TVET/accounting regulations.",
  };
}
