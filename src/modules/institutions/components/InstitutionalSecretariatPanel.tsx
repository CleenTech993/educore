import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../core/auth/AuthContext";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  createInstitutionalCorrespondence,
  getInstitutionalDocumentUrl,
  listInstitutionalCorrespondence,
  listInstitutionalDocuments,
  updateInstitutionalCorrespondence,
  uploadInstitutionalDocument,
  type InstitutionalClassification,
  type InstitutionalCorrespondenceRow,
  type InstitutionalDocumentCategory,
  type InstitutionalDocumentRow,
} from "../services/institutionalSecretariatService";
import type { LeadershipOfficeAssignment } from "../services/leadershipService";

interface InstitutionalSecretariatPanelProps {
  tenantId: string;
  officeAssignments: LeadershipOfficeAssignment[];
  myOfficeIds: Set<string>;
  canManage: boolean;
}

const today = () => new Date().toISOString().slice(0, 10);
const areaClass = "min-h-20 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950";
export function InstitutionalSecretariatPanel({
  tenantId,
  officeAssignments,
  myOfficeIds,
  canManage,
}: InstitutionalSecretariatPanelProps) {
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const queryKey = ["institutional-secretariat", tenantId];
  const [feedback, setFeedback] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [documentDraft, setDocumentDraft] = useState({
    officeId: "",
    currentVersionId: "",
    title: "",
    category: "correspondence" as InstitutionalDocumentCategory,
    description: "",
    classification: "internal" as InstitutionalClassification,
    documentDate: today(),
    file: null as File | null,
  });
  const [correspondenceDraft, setCorrespondenceDraft] = useState({
    officeId: "",
    direction: "incoming" as InstitutionalCorrespondenceRow["direction"],
    subject: "",
    counterparty: "",
    classification: "internal" as InstitutionalClassification,
    correspondenceDate: today(),
    responseDueDate: "",
    assignedOfficeId: "",
    assignedMembershipId: "",
    summary: "",
    linkedDocumentId: "",
  });
  const [responses, setResponses] = useState<Record<string, { status: InstitutionalCorrespondenceRow["status"]; summary: string }>>({});

  const documentsQuery = useQuery({
    queryKey: [...queryKey, "documents"],
    queryFn: () => listInstitutionalDocuments(tenantId),
    enabled: Boolean(tenantId),
  });
  const correspondenceQuery = useQuery({
    queryKey: [...queryKey, "correspondence"],
    queryFn: () => listInstitutionalCorrespondence(tenantId),
    enabled: Boolean(tenantId),
  });
  const documents = documentsQuery.data ?? [];
  const correspondence = correspondenceQuery.data ?? [];
  const offices = useMemo(
    () => Array.from(new Map(officeAssignments.map((assignment) => [assignment.office_id, assignment])).values()),
    [officeAssignments]
  );
  const currentDocuments = documents.filter((document) => document.is_current && document.upload_status === "active");

  const refresh = async (message: string) => {
    setErrorMessage("");
    setFeedback(message);
    await queryClient.invalidateQueries({ queryKey });
    await queryClient.invalidateQueries({ queryKey: ["leadership", tenantId] });
  };
  const uploadMutation = useMutation({
    mutationFn: () => {
      if (!documentDraft.file) throw new Error("Choose a file before uploading.");
      const currentVersion = currentDocuments.find((document) => document.id === documentDraft.currentVersionId) ?? null;
      return uploadInstitutionalDocument({
        tenantId,
        officeId: documentDraft.officeId || null,
        currentVersion,
        title: documentDraft.title,
        category: documentDraft.category,
        description: documentDraft.description,
        classification: documentDraft.classification,
        documentDate: documentDraft.documentDate,
        file: documentDraft.file,
      });
    },
    onSuccess: () => {
      setDocumentDraft({
        officeId: "",
        currentVersionId: "",
        title: "",
        category: "correspondence",
        description: "",
        classification: "internal",
        documentDate: today(),
        file: null,
      });
      return refresh("Institutional document uploaded and registered.");
    },
    onError: (error: Error) => {
      setFeedback("");
      setErrorMessage(error.message);
    },
  });
  const createCorrespondenceMutation = useMutation({
    mutationFn: () => createInstitutionalCorrespondence({
      tenantId,
      officeId: correspondenceDraft.officeId || null,
      direction: correspondenceDraft.direction,
      subject: correspondenceDraft.subject,
      counterparty: correspondenceDraft.counterparty,
      classification: correspondenceDraft.classification,
      correspondenceDate: correspondenceDraft.correspondenceDate,
      responseDueDate: correspondenceDraft.responseDueDate || null,
      assignedOfficeId: correspondenceDraft.assignedOfficeId || null,
      assignedMembershipId: correspondenceDraft.assignedMembershipId || null,
      summary: correspondenceDraft.summary,
      linkedDocumentId: correspondenceDraft.linkedDocumentId || null,
    }),
    onSuccess: () => {
      setCorrespondenceDraft({
        officeId: "",
        direction: "incoming",
        subject: "",
        counterparty: "",
        classification: "internal",
        correspondenceDate: today(),
        responseDueDate: "",
        assignedOfficeId: "",
        assignedMembershipId: "",
        summary: "",
        linkedDocumentId: "",
      });
      return refresh("Correspondence registered.");
    },
    onError: (error: Error) => {
      setFeedback("");
      setErrorMessage(error.message);
    },
  });
  const updateCorrespondenceMutation = useMutation({
    mutationFn: (record: InstitutionalCorrespondenceRow) => {
      const response = responses[record.id] ?? {
        status: record.status,
        summary: record.response_summary ?? "",
      };
      return updateInstitutionalCorrespondence({
        tenantId,
        correspondenceId: record.id,
        status: response.status,
        responseSummary: response.summary,
      });
    },
    onSuccess: () => refresh("Correspondence response and status updated."),
    onError: (error: Error) => {
      setFeedback("");
      setErrorMessage(error.message);
    },
  });
  const documentUrlMutation = useMutation({
    mutationFn: (document: InstitutionalDocumentRow) => getInstitutionalDocumentUrl(tenantId, document),
    onSuccess: (url) => window.open(url, "_blank", "noopener,noreferrer"),
    onError: (error: Error) => {
      setFeedback("");
      setErrorMessage(error.message);
    },
  });

  const errors = [documentsQuery.error, correspondenceQuery.error].filter((error): error is Error => error instanceof Error);
  if (!canManage && correspondence.length === 0 && documents.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Institutional secretariat and correspondence</CardTitle>
        <CardDescription>Office-scoped registry for incoming, outgoing and internal correspondence, controlled documents and response tracking.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {feedback && <SuccessBanner message={feedback} />}
        {errorMessage && <ErrorState title="Secretariat operation failed" error={errorMessage} />}
        {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} title="Secretariat records unavailable" error={error.message} />)}
        {(documentsQuery.isLoading || correspondenceQuery.isLoading) && <LoadingState message="Loading secretariat registers..." />}

        {canManage && (
          <section className="space-y-3 rounded-md border border-slate-200 p-4 dark:border-slate-800">
            <div>
              <h3 className="font-semibold">Upload a controlled document</h3>
              <p className="text-xs text-slate-500">Private storage, office-scoped access, 25 MB maximum, version history retained.</p>
            </div>
            <form className="grid gap-3 md:grid-cols-2" onSubmit={(event) => {
              event.preventDefault();
              uploadMutation.mutate();
            }}>
              <Input required minLength={3} maxLength={200} placeholder="Document title" value={documentDraft.title} onChange={(event) => setDocumentDraft({ ...documentDraft, title: event.target.value })} />
              <Select value={documentDraft.category} onChange={(event) => setDocumentDraft({ ...documentDraft, category: event.target.value as InstitutionalDocumentCategory })}>
                <option value="correspondence">Correspondence</option><option value="minutes">Meeting minutes</option><option value="directive">Directive</option><option value="decision">Decision</option><option value="policy">Policy</option><option value="report">Report</option><option value="committee">Committee record</option><option value="other">Other</option>
              </Select>
              <Select value={documentDraft.officeId} onChange={(event) => setDocumentDraft({ ...documentDraft, officeId: event.target.value, currentVersionId: "" })}>
                <option value="">Central executive office</option>
                {offices.map((office) => <option key={office.office_id} value={office.office_id}>{office.office_name}</option>)}
              </Select>
              <Select value={documentDraft.classification} onChange={(event) => setDocumentDraft({ ...documentDraft, classification: event.target.value as InstitutionalClassification })}>
                <option value="internal">Internal</option><option value="confidential">Confidential</option><option value="restricted">Restricted</option>
              </Select>
              <Select value={documentDraft.currentVersionId} onChange={(event) => {
                const current = currentDocuments.find((document) => document.id === event.target.value);
                setDocumentDraft({
                  ...documentDraft,
                  currentVersionId: event.target.value,
                  officeId: current?.office_id ?? "",
                  title: current?.title ?? documentDraft.title,
                  category: current?.category ?? documentDraft.category,
                  classification: current?.classification ?? documentDraft.classification,
                });
              }}>
                <option value="">Create new document record</option>
                {currentDocuments
                  .filter((document) => document.office_id === (documentDraft.officeId || null))
                  .map((document) => <option key={document.id} value={document.id}>New version: {document.title} (v{document.version_number})</option>)}
              </Select>
              <Input required type="date" value={documentDraft.documentDate} onChange={(event) => setDocumentDraft({ ...documentDraft, documentDate: event.target.value })} />
              <Input type="file" required accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.jpg,.jpeg,.png" onChange={(event) => setDocumentDraft({ ...documentDraft, file: event.target.files?.[0] ?? null })} />
              <textarea maxLength={2000} className={areaClass} placeholder="Document description" value={documentDraft.description} onChange={(event) => setDocumentDraft({ ...documentDraft, description: event.target.value })} />
              <Button type="submit" disabled={uploadMutation.isPending || !documentDraft.file}>Upload document</Button>
            </form>
          </section>
        )}

        {canManage && (
          <section className="space-y-3 rounded-md border border-slate-200 p-4 dark:border-slate-800">
            <div>
              <h3 className="font-semibold">Register correspondence</h3>
              <p className="text-xs text-slate-500">Records receive an institution-configured sequential reference and can be routed to an office or staff member.</p>
            </div>
            <form className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" onSubmit={(event) => {
              event.preventDefault();
              createCorrespondenceMutation.mutate();
            }}>
              <Select value={correspondenceDraft.officeId} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, officeId: event.target.value, linkedDocumentId: "" })}>
                <option value="">Central executive office</option>
                {offices.map((office) => <option key={office.office_id} value={office.office_id}>{office.office_name}</option>)}
              </Select>
              <Select value={correspondenceDraft.direction} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, direction: event.target.value as InstitutionalCorrespondenceRow["direction"] })}>
                <option value="incoming">Incoming</option><option value="outgoing">Outgoing</option><option value="internal">Internal</option>
              </Select>
              <Select value={correspondenceDraft.classification} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, classification: event.target.value as InstitutionalClassification })}>
                <option value="internal">Internal</option><option value="confidential">Confidential</option><option value="restricted">Restricted</option>
              </Select>
              <Input required minLength={3} maxLength={240} placeholder="Subject" value={correspondenceDraft.subject} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, subject: event.target.value })} />
              <Input required minLength={2} maxLength={180} placeholder="Sender / recipient" value={correspondenceDraft.counterparty} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, counterparty: event.target.value })} />
              <Input required type="date" value={correspondenceDraft.correspondenceDate} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, correspondenceDate: event.target.value })} />
              <Input type="date" min={correspondenceDraft.correspondenceDate} value={correspondenceDraft.responseDueDate} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, responseDueDate: event.target.value })} />
              <Select value={correspondenceDraft.assignedOfficeId} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, assignedOfficeId: event.target.value, assignedMembershipId: "" })}>
                <option value="">Do not route to another office</option>
                {offices.map((office) => <option key={office.office_id} value={office.office_id}>{office.office_name}</option>)}
              </Select>
              <Select value={correspondenceDraft.assignedMembershipId} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, assignedMembershipId: event.target.value })}>
                <option value="">Optional named assignee</option>
                {officeAssignments
                  .filter((assignment) => assignment.membership_id && (!correspondenceDraft.assignedOfficeId || assignment.office_id === correspondenceDraft.assignedOfficeId))
                  .map((assignment) => <option key={assignment.membership_id} value={assignment.membership_id!}>{assignment.member_name} · {assignment.role_name}</option>)}
              </Select>
              <Select value={correspondenceDraft.linkedDocumentId} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, linkedDocumentId: event.target.value })}>
                <option value="">No linked document</option>
                {currentDocuments.filter((document) => document.office_id === (correspondenceDraft.officeId || null)).map((document) => <option key={document.id} value={document.id}>{document.title} · v{document.version_number}</option>)}
              </Select>
              <textarea required minLength={5} maxLength={4000} className={`${areaClass} md:col-span-2 xl:col-span-3`} placeholder="Summary and required action" value={correspondenceDraft.summary} onChange={(event) => setCorrespondenceDraft({ ...correspondenceDraft, summary: event.target.value })} />
              <Button type="submit" disabled={createCorrespondenceMutation.isPending || correspondenceDraft.summary.trim().length < 5}>Register correspondence</Button>
            </form>
          </section>
        )}

        <section>
          <h3 className="mb-2 font-semibold">Correspondence register</h3>
          {correspondence.length === 0 && !correspondenceQuery.isLoading ? (
            <p className="text-sm text-slate-500">No correspondence records are available to this account.</p>
          ) : (
            <div className="space-y-3">
              {correspondence.map((record) => {
                const response = responses[record.id] ?? { status: record.status, summary: record.response_summary ?? "" };
                const canUpdate = canManage ||
                  record.assigned_membership_id === session?.activeMembership?.id ||
                  myOfficeIds.has(record.assigned_office_id ?? "");
                return (
                  <article key={record.id} className="rounded-md border border-slate-200 p-4 dark:border-slate-800">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{record.reference_number} · {record.subject}</p>
                        <p className="text-xs text-slate-500">{record.direction} · {record.counterparty} · {record.correspondence_date} · {record.classification}{record.response_due_date ? ` · response due ${record.response_due_date}` : ""}</p>
                        <p className="mt-2 whitespace-pre-wrap text-sm">{record.summary}</p>
                        {record.response_summary && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600 dark:text-slate-300"><strong>Response:</strong> {record.response_summary}</p>}
                      </div>
                      <Badge tone={record.status === "closed" ? "success" : record.status === "responded" ? "info" : "warning"}>{record.status}</Badge>
                    </div>
                    {record.linked_document_id && (
                      <div className="mt-2">
                        {documents.filter((document) => document.id === record.linked_document_id).map((document) => (
                          <Button key={document.id} variant="outline" size="sm" onClick={() => documentUrlMutation.mutate(document)} disabled={documentUrlMutation.isPending}>Open linked document · v{document.version_number}</Button>
                        ))}
                      </div>
                    )}
                    {canUpdate && record.status !== "closed" && (
                      <form className="mt-3 grid gap-2 md:grid-cols-[1fr_auto_auto]" onSubmit={(event) => {
                        event.preventDefault();
                        updateCorrespondenceMutation.mutate(record);
                      }}>
                        <textarea maxLength={4000} required={response.status !== "open"} className={areaClass} placeholder="Response or follow-up note" value={response.summary} onChange={(event) => setResponses({ ...responses, [record.id]: { ...response, summary: event.target.value } })} />
                        <Select value={response.status} onChange={(event) => setResponses({ ...responses, [record.id]: { ...response, status: event.target.value as InstitutionalCorrespondenceRow["status"] } })}>
                          <option value="open">Open</option><option value="responded">Responded</option><option value="closed">Closed</option>
                        </Select>
                        <Button type="submit" size="sm" disabled={updateCorrespondenceMutation.isPending || (response.status !== "open" && response.summary.trim().length < 5)}>Save update</Button>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section>
          <h3 className="mb-2 font-semibold">Controlled documents</h3>
          {documents.length === 0 && !documentsQuery.isLoading ? <p className="text-sm text-slate-500">No controlled documents are available to this account.</p> : (
            <div className="space-y-2">
              {documents.filter((document) => document.upload_status === "active").map((document) => (
                <div key={document.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 p-3 text-sm dark:border-slate-800">
                  <div>
                    <p className="font-medium">{document.title} · v{document.version_number}</p>
                    <p className="text-xs text-slate-500">{document.category} · {document.classification} · {document.document_date} · {document.file_name}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {document.is_current ? <Badge tone="success">Current</Badge> : <Badge>Archived version</Badge>}
                    <Button size="sm" variant="outline" onClick={() => documentUrlMutation.mutate(document)} disabled={documentUrlMutation.isPending}>Open</Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </CardContent>
    </Card>
  );
}
