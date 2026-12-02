import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, Select } from "../../../shared/components/ui";
import { DataTable } from "../../../shared/components/DataTable";
import { LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listDepartments } from "../../institutions/services/institutionService";
import {
  createCurriculumVersion,
  createProgramme,
  createUnit,
  listCurriculumVersions,
  listProgrammes,
  listUnits,
  type ProgrammeRow,
  type UnitRow,
} from "../services/academicsService";

const progSchema = z.object({
  department_id: z.string().uuid(),
  code: z.string().min(2).max(24),
  name: z.string().min(4).max(160),
  level: z.enum(["artisan", "craft", "certificate", "diploma", "higher_diploma", "undergraduate", "secondary_cbc", "primary_cbc"]),
  duration_months: z.coerce.number().int().min(3).max(72),
  min_kcse_grade: z.string().optional(),
  is_cbet: z.boolean().default(true),
});

const unitSchema = z.object({
  department_id: z.string().uuid(),
  code: z.string().min(2).max(24),
  name: z.string().min(3).max(160),
  unit_type: z.enum(["theory", "practical", "both", "attachment", "project"]),
  theory_hours: z.coerce.number().int().min(0),
  practical_hours: z.coerce.number().int().min(0),
});

export function AcademicsPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);

  const deptsQuery = useQuery({ queryKey: ["departments", tenantId], queryFn: () => listDepartments(tenantId), enabled: Boolean(tenantId) });
  const progsQuery = useQuery({ queryKey: ["programmes", tenantId], queryFn: () => listProgrammes(tenantId), enabled: Boolean(tenantId) });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });
  const currQuery = useQuery({ queryKey: ["curricula", tenantId], queryFn: () => listCurriculumVersions(tenantId), enabled: Boolean(tenantId) });

  const progForm = useForm<z.infer<typeof progSchema>>({
    resolver: zodResolver(progSchema),
    defaultValues: { level: "diploma", duration_months: 24, is_cbet: true },
  });
  const unitForm = useForm<z.infer<typeof unitSchema>>({
    resolver: zodResolver(unitSchema),
    defaultValues: { unit_type: "both", theory_hours: 30, practical_hours: 45 },
  });

  const addProg = useMutation({
    mutationFn: async (vals: z.infer<typeof progSchema>) => {
      const created = await createProgramme(tenantId, vals);
      await createCurriculumVersion(tenantId, {
        programme_id: created.id,
        version_code: "V1.0-CDACC",
        effective_from: new Date().toISOString().slice(0, 10),
        notes: "Initial active curriculum version",
      });
      return created;
    },
    onSuccess: () => {
      setFeedback("Programme and initial versioned curriculum created.");
      progForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["programmes", tenantId] });
      void queryClient.invalidateQueries({ queryKey: ["curricula", tenantId] });
    },
  });

  const addUnit = useMutation({
    mutationFn: (vals: z.infer<typeof unitSchema>) => createUnit(tenantId, vals),
    onSuccess: () => {
      setFeedback("Training unit added to institutional catalogue.");
      unitForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["units", tenantId] });
    },
  });

  return (
    <ModuleGate moduleCode="academics" moduleTitle="Academic & Curriculum Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Academics, Programmes & Versioned Curricula</h1>
          <p className="text-xs text-slate-500">
            Configure Artisan, Craft, Certificate, Diploma & CBC/Degree programmes with immutable historical curriculum versions.
          </p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}

        {(progsQuery.isLoading || unitsQuery.isLoading) ? (
          <LoadingState />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Academic Programmes</CardTitle>
                <CardDescription>{(currQuery.data ?? []).length} active curriculum versions maintained.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={progForm.handleSubmit((v) => addProg.mutate(v))} className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <Label>Department</Label>
                    <Select {...progForm.register("department_id")}>
                      <option value="">Select department...</option>
                      {(deptsQuery.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Level</Label>
                    <Select {...progForm.register("level")}>
                      <option value="artisan">Artisan (Level 3)</option>
                      <option value="craft">Craft Certificate (Level 4/5)</option>
                      <option value="certificate">Certificate</option>
                      <option value="diploma">Diploma (Level 6)</option>
                      <option value="higher_diploma">Higher Diploma</option>
                      <option value="undergraduate">Undergraduate</option>
                      <option value="secondary_cbc">Secondary CBC</option>
                      <option value="primary_cbc">Primary CBC</option>
                    </Select>
                  </div>
                  <div><Label>Programme Code</Label><Input {...progForm.register("code")} placeholder="DICT-6" /></div>
                  <div><Label>Duration (Months)</Label><Input type="number" {...progForm.register("duration_months")} /></div>
                  <div className="sm:col-span-2"><Label>Programme Title</Label><Input {...progForm.register("name")} placeholder="Diploma in Information Communication Technology" /></div>
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm" disabled={addProg.isPending}>Create Programme & Curriculum</Button>
                  </div>
                </form>

                <DataTable<ProgrammeRow>
                  data={progsQuery.data ?? []}
                  columns={[
                    { key: "code", header: "Code", render: (p) => <span className="font-mono font-semibold">{p.code}</span> },
                    { key: "name", header: "Programme", render: (p) => p.name },
                    { key: "level", header: "Level", render: (p) => <Badge tone="info">{p.level}</Badge> },
                    { key: "cbet", header: "Mode", render: (p) => <Badge tone={p.is_cbet ? "success" : "neutral"}>{p.is_cbet ? "CBET" : "Standard"}</Badge> },
                  ]}
                  pageSize={6}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Units & Modules Catalogue</CardTitle>
                <CardDescription>Theory, practical workshop hours, and industrial attachment modules.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={unitForm.handleSubmit((v) => addUnit.mutate(v))} className="grid gap-2.5 sm:grid-cols-2">
                  <div>
                    <Label>Department</Label>
                    <Select {...unitForm.register("department_id")}>
                      <option value="">Select department...</option>
                      {(deptsQuery.data ?? []).map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Unit Type</Label>
                    <Select {...unitForm.register("unit_type")}>
                      <option value="both">Theory + Practical</option>
                      <option value="practical">Workshop Practical</option>
                      <option value="theory">Theory</option>
                      <option value="attachment">Industrial Attachment</option>
                      <option value="project">Trade Project</option>
                    </Select>
                  </div>
                  <div><Label>Unit Code</Label><Input {...unitForm.register("code")} placeholder="ICT-MOD-04" /></div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><Label>Theory Hrs</Label><Input type="number" {...unitForm.register("theory_hours")} /></div>
                    <div><Label>Practical Hrs</Label><Input type="number" {...unitForm.register("practical_hours")} /></div>
                  </div>
                  <div className="sm:col-span-2"><Label>Unit Name</Label><Input {...unitForm.register("name")} placeholder="Computer Networking & Troubleshooting" /></div>
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm" disabled={addUnit.isPending}>Add Unit</Button>
                  </div>
                </form>

                <DataTable<UnitRow>
                  data={unitsQuery.data ?? []}
                  columns={[
                    { key: "code", header: "Code", render: (u) => <span className="font-mono">{u.code}</span> },
                    { key: "name", header: "Unit Title", render: (u) => u.name },
                    { key: "hrs", header: "T / P Hrs", render: (u) => `${u.theory_hours}h / ${u.practical_hours}h` },
                  ]}
                  pageSize={6}
                />
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
