import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  createDepartmentCorrespondence,
  listDepartmentCorrespondence,
  listDepartmentDocuments,
  updateDepartmentCorrespondence,
} from "../services/departmentOperationsService";

interface DepartmentCorrespondencePanelProps {
  tenantId: string;
  departmentId: string;
  canView: boolean;
  canManage: boolean;
}

const today = () => new Date().toISOString().slice(0, 10);
const emptyDraft = () => ({
  referenceNumber: "",
  direction: "incoming" as const,
  subject: "",
  counterparty: "",
  classification: "internal" as const,
  correspondenceDate: today(),
  responseDueDate: "",
  summary: "",
  linkedDocumentId: "",
});

export function DepartmentCorrespondencePanel({
  tenantId,
  departmentId,
  canView,
  canManage,
}: DepartmentCorrespondencePanelProps) {
  const queryClient = useQueryClient();
  const queryKey = ["department-correspondence", tenantId, departmentId];
  const [draft, setDraft] = useState(emptyDraft);
  const [responses, setResponses] = useState<Record<string, { status: "open" | "responded" | "closed"; responseSummary: string }>>({});
  const [feedback, setFeedback] = useState("");
  const correspondenceQuery = useQuery({
    queryKey,
    queryFn: () => listDepartmentCorrespondence(tenantId, departmentId),
    enabled: Boolean(tenantId && departmentId && (canView || canManage)),
  });
  const documentsQuery = useQuery({
    queryKey: ["department-documents", tenantId, departmentId],
    queryFn: () => listDepartmentDocuments(tenantId, departmentId),
    enabled: Boolean(tenantId && departmentId && canManage),
  });
  const createMutation = useMutation({
    mutationFn: () => createDepartmentCorrespondence({
      tenantId,
      departmentId,
      ...draft,
      responseDueDate: draft.responseDueDate || null,
      linkedDocumentId: draft.linkedDocumentId || null,
    }),
    onSuccess: async () => {
      setDraft(emptyDraft());
      setFeedback("Department correspondence recorded.");
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const updateMutation = useMutation({
    mutationFn: (id: string) => {
      const response = responses[id] ?? { status: "open" as const, responseSummary: "" };
      return updateDepartmentCorrespondence({
        tenantId,
        departmentId,
        correspondenceId: id,
        status: response.status,
        responseSummary: response.responseSummary,
      });
    },
    onSuccess: async (_data, id) => {
      setResponses((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
      setFeedback("Correspondence response and status updated.");
      await queryClient.invalidateQueries({ queryKey });
    },
  });
  const errors = [correspondenceQuery.error, documentsQuery.error, createMutation.error, updateMutation.error]
    .filter((error): error is Error => error instanceof Error);

  if (!canView && !canManage) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Department correspondence register</CardTitle>
        <CardDescription>Track incoming, outgoing and internal correspondence, response due dates and linked departmental documents.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {feedback && <SuccessBanner message={feedback} />}
        {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} title="Correspondence operation failed" error={error.message} />)}
        {correspondenceQuery.isLoading && <LoadingState message="Loading correspondence register..." />}
        {canManage && (
          <form
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
            onSubmit={(event) => {
              event.preventDefault();
              createMutation.mutate();
            }}
          >
            <div><Label>Reference number</Label><Input required maxLength={60} value={draft.referenceNumber} onChange={(event) => setDraft((current) => ({ ...current, referenceNumber: event.target.value }))} /></div>
            <div><Label>Direction</Label><Select value={draft.direction} onChange={(event) => setDraft((current) => ({ ...current, direction: event.target.value as typeof current.direction }))}><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option><option value="internal">Internal</option></Select></div>
            <div><Label>Subject</Label><Input required maxLength={240} value={draft.subject} onChange={(event) => setDraft((current) => ({ ...current, subject: event.target.value }))} /></div>
            <div><Label>Sender / recipient</Label><Input required maxLength={180} value={draft.counterparty} onChange={(event) => setDraft((current) => ({ ...current, counterparty: event.target.value }))} /></div>
            <div><Label>Classification</Label><Select value={draft.classification} onChange={(event) => setDraft((current) => ({ ...current, classification: event.target.value as typeof current.classification }))}><option value="internal">Internal</option><option value="restricted">Restricted</option></Select></div>
            <div><Label>Correspondence date</Label><Input type="date" required value={draft.correspondenceDate} onChange={(event) => setDraft((current) => ({ ...current, correspondenceDate: event.target.value }))} /></div>
            <div><Label>Response due date (optional)</Label><Input type="date" min={draft.correspondenceDate} value={draft.responseDueDate} onChange={(event) => setDraft((current) => ({ ...current, responseDueDate: event.target.value }))} /></div>
            <div><Label>Link a document version (optional)</Label><Select value={draft.linkedDocumentId} onChange={(event) => setDraft((current) => ({ ...current, linkedDocumentId: event.target.value }))}><option value="">No linked document</option>{(documentsQuery.data ?? []).map((document) => <option key={document.id} value={document.id}>{document.title} · v{document.version_number}</option>)}</Select></div>
            <div className="sm:col-span-2 xl:col-span-4"><Label>Summary</Label><textarea required minLength={5} maxLength={4000} rows={2} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" value={draft.summary} onChange={(event) => setDraft((current) => ({ ...current, summary: event.target.value }))} /></div>
            <div className="sm:col-span-2 xl:col-span-4"><Button type="submit" disabled={createMutation.isPending || draft.summary.trim().length < 5}>Record correspondence</Button></div>
          </form>
        )}
        {correspondenceQuery.data?.length ? (
          <div className="space-y-3">
            {correspondenceQuery.data.map((record) => {
              const response = responses[record.id] ?? {
                status: record.status,
                responseSummary: record.response_summary ?? "",
              };
              return (
                <article key={record.id} className="rounded-lg border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-medium">{record.reference_number} · {record.subject}</h3>
                      <p className="text-sm text-slate-500">{record.direction} · {record.counterparty} · {record.correspondence_date} · {record.classification}{record.response_due_date ? ` · response due ${record.response_due_date}` : ""}</p>
                      <p className="mt-2 whitespace-pre-wrap text-sm">{record.summary}</p>
                      {record.linked_document_id && <p className="mt-1 text-xs text-slate-500">Linked document record {record.linked_document_id}</p>}
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-1 text-xs capitalize dark:bg-slate-800">{record.status}</span>
                  </div>
                  {canManage && (
                    <form
                      className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]"
                      onSubmit={(event) => {
                        event.preventDefault();
                        updateMutation.mutate(record.id);
                      }}
                    >
                      <div><Label>Response / action</Label><textarea maxLength={4000} rows={2} required={response.status !== "open"} className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950" value={response.responseSummary} onChange={(event) => setResponses((current) => ({ ...current, [record.id]: { ...response, responseSummary: event.target.value } }))} /></div>
                      <div><Label>Status</Label><Select value={response.status} onChange={(event) => setResponses((current) => ({ ...current, [record.id]: { ...response, status: event.target.value as typeof response.status } }))}><option value="open">Open</option><option value="responded">Responded</option><option value="closed">Closed</option></Select></div>
                      <div className="flex items-end"><Button type="submit" size="sm" disabled={updateMutation.isPending || (response.status !== "open" && response.responseSummary.trim().length < 5)}>Save update</Button></div>
                    </form>
                  )}
                  {record.response_summary && !canManage && <p className="mt-3 whitespace-pre-wrap text-sm text-slate-500"><strong>Response:</strong> {record.response_summary}</p>}
                </article>
              );
            })}
          </div>
        ) : !correspondenceQuery.isLoading ? <p className="text-sm text-slate-500">No correspondence has been recorded for this department.</p> : null}
      </CardContent>
    </Card>
  );
}
