import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, ClipboardList, Upload } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { EmptyState, ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listCohorts, listUnits } from "../../academics/services/academicsService";
import {
  createTrainerAssignment,
  fetchTrainerAssignedUnits,
  gradeAssignmentSubmission,
  listAssignmentSubmissions,
  listTrainerAssignments,
  publishLearningMaterial,
} from "../services/trainerPortalService";

export function TrainerPortalPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [allocationId, setAllocationId] = useState("");
  const [title, setTitle] = useState("");
  const [materialType, setMaterialType] = useState<"notes" | "slides" | "manual" | "video_link">("notes");
  const [materialUrl, setMaterialUrl] = useState("");
  const [materialFile, setMaterialFile] = useState<File | null>(null);
  const [assignmentTitle, setAssignmentTitle] = useState("");
  const [assignmentInstructions, setAssignmentInstructions] = useState("");
  const [assignmentMaxScore, setAssignmentMaxScore] = useState("100");
  const [assignmentDueAt, setAssignmentDueAt] = useState("");
  const [submissionScores, setSubmissionScores] = useState<Record<string, string>>({});
  const [submissionFeedback, setSubmissionFeedback] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

  const allocQuery = useQuery({
    queryKey: ["trainer-allocations", tenantId, session?.userId],
    queryFn: () => fetchTrainerAssignedUnits(tenantId, session!.userId),
    enabled: Boolean(tenantId && session?.userId),
  });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });
  const cohortsQuery = useQuery({ queryKey: ["cohorts", tenantId], queryFn: () => listCohorts(tenantId), enabled: Boolean(tenantId) });
  const assignmentsQuery = useQuery({
    queryKey: ["trainer-assignments", tenantId],
    queryFn: () => listTrainerAssignments(tenantId),
    enabled: Boolean(tenantId),
  });
  const submissionsQuery = useQuery({
    queryKey: ["assignment-submissions", tenantId],
    queryFn: () => listAssignmentSubmissions(tenantId),
    enabled: Boolean(tenantId),
  });
  const allocation = (allocQuery.data ?? []).find((item) => item.id === allocationId);

  const publishMutation = useMutation({
    mutationFn: () =>
      publishLearningMaterial({
        tenantId,
        unitId: allocation?.unit_id ?? "",
        cohortId: allocation?.cohort_id,
        title,
        materialType,
        externalUrl: materialUrl.trim() || undefined,
        file: materialFile ?? undefined,
      }),
    onSuccess: () => {
      setFeedback("Learning material published to assigned unit students.");
      setTitle("");
      setMaterialUrl("");
      setMaterialFile(null);
      void queryClient.invalidateQueries({ queryKey: ["learning-materials", tenantId] });
    },
  });
  const assignmentMutation = useMutation({
    mutationFn: () => {
      if (!allocation) throw new Error("Select an assigned class and unit.");
      return createTrainerAssignment({
        tenantId,
        allocation,
        title: assignmentTitle,
        instructions: assignmentInstructions,
        maxScore: Number(assignmentMaxScore),
        dueAt: new Date(assignmentDueAt).toISOString(),
      });
    },
    onSuccess: () => {
      setFeedback("Assignment published to enrolled students.");
      setAssignmentTitle("");
      setAssignmentInstructions("");
      setAssignmentDueAt("");
      void queryClient.invalidateQueries({ queryKey: ["trainer-assignments", tenantId] });
    },
  });
  const gradeMutation = useMutation({
    mutationFn: ({ submissionId }: { submissionId: string }) =>
      gradeAssignmentSubmission({
        tenantId,
        submissionId,
        score: Number(submissionScores[submissionId]),
        feedback: submissionFeedback[submissionId] ?? "",
      }),
    onSuccess: () => {
      setFeedback("Assignment result recorded and added to the grading audit history.");
      void queryClient.invalidateQueries({ queryKey: ["assignment-submissions", tenantId] });
    },
  });

  const allocations = allocQuery.data ?? [];

  return (
    <ModuleGate moduleCode="trainer-portal" moduleTitle="Trainer & Lecturer Portal">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Trainer & Lecturer Portal</h1>
          <p className="text-xs text-slate-500">
            Access strictly scoped to your assigned units, class cohorts, attendance marking, CBET evaluations & learning materials.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {(publishMutation.error || assignmentMutation.error || gradeMutation.error || assignmentsQuery.error || submissionsQuery.error) && (
          <ErrorState error={(publishMutation.error ?? assignmentMutation.error ?? gradeMutation.error ?? assignmentsQuery.error ?? submissionsQuery.error)?.message ?? "Trainer action failed."} />
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Assigned Units" value={allocations.length} icon={<BookOpen className="h-4 w-4" />} />
          <KpiCard title="Weekly Contact Hours" value={allocations.reduce((s, a) => s + a.weekly_hours, 0)} />
          <KpiCard title="Access Scope" value="Assigned Only" />
        </div>

        {allocQuery.isLoading ? (
          <LoadingState />
        ) : allocations.length === 0 ? (
          <EmptyState
            title="No Assigned Units Found"
            description="Your HOD or Academic Registrar has not allocated teaching units to your profile for the active term yet."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>My Assigned Classes & Units</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                {allocations.map((a) => {
                  const u = unitsQuery.data?.find((un) => un.id === a.unit_id);
                  const c = cohortsQuery.data?.find((co) => co.id === a.cohort_id);
                  return (
                    <div key={a.id} className="flex items-center justify-between rounded border border-slate-200 p-3 text-xs dark:border-slate-800">
                      <div>
                        <p className="font-semibold">{u ? `${u.code} — ${u.name}` : a.unit_id}</p>
                        <p className="text-slate-500">Cohort: {c?.name ?? a.cohort_id}</p>
                      </div>
                      <Badge tone="info">{a.weekly_hours} hrs/wk</Badge>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Upload className="h-4 w-4" /> Publish Learning Material</CardTitle>
                <CardDescription>Share workshop manuals, lecture notes, or lab guides with enrolled learners.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <Label>Assigned Unit</Label>
                  <Select value={allocationId} onChange={(e) => setAllocationId(e.target.value)}>
                    <option value="">Select unit...</option>
                    {allocations.map((a) => {
                      const u = unitsQuery.data?.find((un) => un.id === a.unit_id);
                      const c = cohortsQuery.data?.find((co) => co.id === a.cohort_id);
                      return <option key={a.id} value={a.id}>{u?.code ?? a.unit_id} · {c?.name ?? a.cohort_id}</option>;
                    })}
                  </Select>
                </div>
                <div>
                  <Label>Material Type</Label>
                  <Select value={materialType} onChange={(e) => setMaterialType(e.target.value as "notes" | "slides" | "manual" | "video_link")}>
                    <option value="notes">Lecture / Theory Notes</option>
                    <option value="manual">Practical Workshop Manual</option>
                    <option value="slides">Presentation Slides</option>
                    <option value="video_link">Video link</option>
                  </Select>
                </div>
                <div>
                  <Label>Title</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Week 4: Three-Phase Motor Wiring Lab Manual" />
                </div>
                <div>
                  <Label>External resource URL (optional)</Label>
                  <Input
                    type="url"
                    value={materialUrl}
                    onChange={(e) => {
                      setMaterialUrl(e.target.value);
                      if (e.target.value) setMaterialFile(null);
                    }}
                    placeholder="https://..."
                    disabled={Boolean(materialFile)}
                  />
                </div>
                <div>
                  <Label>Or upload a private file (PDF, image, DOCX, PPTX, XLSX; max 20 MB)</Label>
                  <Input
                    key={materialFile?.name ?? "no-learning-material-file"}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.docx,.pptx,.xlsx"
                    onChange={(event) => {
                      setMaterialFile(event.target.files?.[0] ?? null);
                      if (event.target.files?.[0]) setMaterialUrl("");
                    }}
                    disabled={Boolean(materialUrl)}
                  />
                </div>
                <Button
                  onClick={() => publishMutation.mutate()}
                  disabled={
                    !allocation
                    || !title
                    || (!materialUrl.trim() && !materialFile)
                    || (materialType === "video_link" && !materialUrl.trim())
                    || publishMutation.isPending
                  }
                >
                  Publish Material
                </Button>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><ClipboardList className="h-4 w-4" /> Create assignment</CardTitle>
                <CardDescription>Create coursework for a specific allocated unit, class and academic term.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <Label>Assigned class and unit</Label>
                  <Select value={allocationId} onChange={(event) => setAllocationId(event.target.value)}>
                    <option value="">Select allocation...</option>
                    {allocations.map((item) => {
                      const unit = unitsQuery.data?.find((entry) => entry.id === item.unit_id);
                      const cohort = cohortsQuery.data?.find((entry) => entry.id === item.cohort_id);
                      return <option key={item.id} value={item.id}>{cohort?.name ?? item.cohort_id} · {unit?.code ?? item.unit_id}</option>;
                    })}
                  </Select>
                </div>
                <div><Label>Title</Label><Input value={assignmentTitle} onChange={(event) => setAssignmentTitle(event.target.value)} /></div>
                <div>
                  <Label>Instructions</Label>
                  <textarea
                    maxLength={5000}
                    rows={3}
                    className="flex w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    value={assignmentInstructions}
                    onChange={(event) => setAssignmentInstructions(event.target.value)}
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><Label>Maximum score</Label><Input type="number" min="1" value={assignmentMaxScore} onChange={(event) => setAssignmentMaxScore(event.target.value)} /></div>
                  <div><Label>Due date and time</Label><Input type="datetime-local" value={assignmentDueAt} onChange={(event) => setAssignmentDueAt(event.target.value)} /></div>
                </div>
                <Button
                  onClick={() => assignmentMutation.mutate()}
                  disabled={!allocation || !assignmentTitle.trim() || !assignmentInstructions.trim() || !assignmentDueAt || assignmentMutation.isPending}
                >
                  Publish assignment
                </Button>
              </CardContent>
            </Card>

            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle>Assignments and student submissions</CardTitle>
                <CardDescription>Review submitted work and record marks with feedback.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {(assignmentsQuery.data ?? []).map((assignment) => {
                  const unit = unitsQuery.data?.find((item) => item.id === assignment.unit_id);
                  const cohort = cohortsQuery.data?.find((item) => item.id === assignment.cohort_id);
                  const submissions = (submissionsQuery.data ?? []).filter((item) => item.assignment_id === assignment.id);
                  return (
                    <div key={assignment.id} className="rounded border border-slate-200 p-3 dark:border-slate-800">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">{assignment.title}</p>
                          <p className="text-xs text-slate-500">{cohort?.name ?? assignment.cohort_id} · {unit?.code ?? assignment.unit_id} · Due {new Date(assignment.due_at).toLocaleString()}</p>
                        </div>
                        <Badge tone="info">Max {assignment.max_score}</Badge>
                      </div>
                      <div className="mt-3 space-y-3">
                        {submissions.length === 0 ? <p className="text-xs text-slate-500">No submissions yet.</p> : submissions.map((submission) => (
                          <div key={submission.id} className="grid gap-2 border-t pt-3 text-xs sm:grid-cols-[1fr_auto_auto]">
                            <div>
                              <p className="font-mono text-slate-500">Student {submission.student_id}</p>
                              <p className="mt-1 whitespace-pre-wrap">{submission.submission_text}</p>
                              {submission.score !== null && <Badge tone="success">Graded {submission.score}/{assignment.max_score}</Badge>}
                            </div>
                            {submission.score === null && (
                              <>
                                <Input
                                  aria-label={`Score for submission ${submission.id}`}
                                  type="number"
                                  min="0"
                                  max={assignment.max_score}
                                  value={submissionScores[submission.id] ?? ""}
                                  onChange={(event) => setSubmissionScores((current) => ({ ...current, [submission.id]: event.target.value }))}
                                  placeholder="Score"
                                />
                                <Button
                                  size="sm"
                                  disabled={
                                    gradeMutation.isPending
                                    || submissionScores[submission.id] === undefined
                                    || submissionScores[submission.id] === ""
                                    || !Number.isFinite(Number(submissionScores[submission.id]))
                                    || Number(submissionScores[submission.id]) < 0
                                    || Number(submissionScores[submission.id]) > assignment.max_score
                                  }
                                  onClick={() => gradeMutation.mutate({ submissionId: submission.id })}
                                >
                                  Record mark
                                </Button>
                                <Input
                                  className="sm:col-span-3"
                                  aria-label={`Feedback for submission ${submission.id}`}
                                  value={submissionFeedback[submission.id] ?? ""}
                                  onChange={(event) => setSubmissionFeedback((current) => ({ ...current, [submission.id]: event.target.value }))}
                                  placeholder="Feedback for learner"
                                />
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {(assignmentsQuery.data ?? []).length === 0 && <p className="text-xs text-slate-500">No assignments have been published for your allocations.</p>}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
