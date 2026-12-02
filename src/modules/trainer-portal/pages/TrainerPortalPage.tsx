import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BookOpen, Upload } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { EmptyState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listCohorts, listUnits } from "../../academics/services/academicsService";
import { fetchTrainerAssignedUnits, publishLearningMaterial } from "../services/trainerPortalService";

export function TrainerPortalPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const [unitId, setUnitId] = useState("");
  const [title, setTitle] = useState("");
  const [materialType, setMaterialType] = useState<"notes" | "slides" | "manual">("notes");
  const [feedback, setFeedback] = useState<string | null>(null);

  const allocQuery = useQuery({
    queryKey: ["trainer-allocations", tenantId, session?.userId],
    queryFn: () => fetchTrainerAssignedUnits(tenantId, session!.userId),
    enabled: Boolean(tenantId && session?.userId),
  });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });
  const cohortsQuery = useQuery({ queryKey: ["cohorts", tenantId], queryFn: () => listCohorts(tenantId), enabled: Boolean(tenantId) });

  const publishMutation = useMutation({
    mutationFn: () =>
      publishLearningMaterial({
        tenantId,
        unitId,
        trainerUserId: session!.userId,
        title,
        materialType,
      }),
    onSuccess: () => {
      setFeedback("Learning material published to assigned unit students.");
      setTitle("");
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
                  <Select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
                    <option value="">Select unit...</option>
                    {allocations.map((a) => {
                      const u = unitsQuery.data?.find((un) => un.id === a.unit_id);
                      return <option key={a.id} value={a.unit_id}>{u?.code ?? a.unit_id}</option>;
                    })}
                  </Select>
                </div>
                <div>
                  <Label>Material Type</Label>
                  <Select value={materialType} onChange={(e) => setMaterialType(e.target.value as "notes" | "slides" | "manual")}>
                    <option value="notes">Lecture / Theory Notes</option>
                    <option value="manual">Practical Workshop Manual</option>
                    <option value="slides">Presentation Slides</option>
                  </Select>
                </div>
                <div>
                  <Label>Title</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Week 4: Three-Phase Motor Wiring Lab Manual" />
                </div>
                <Button onClick={() => publishMutation.mutate()} disabled={!unitId || !title || publishMutation.isPending}>
                  Publish Material
                </Button>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
