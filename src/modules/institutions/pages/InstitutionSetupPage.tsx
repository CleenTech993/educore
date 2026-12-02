import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
} from "../../../shared/components/ui";
import { DataTable } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  createDepartment,
  createFacility,
  listCampuses,
  listDepartments,
  listFacilities,
  type DepartmentRow,
  type FacilityRow,
} from "../services/institutionService";

const deptSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(3).max(120),
  description: z.string().optional(),
});

const facilitySchema = z.object({
  code: z.string().min(2).max(24),
  name: z.string().min(3).max(120),
  campus_id: z.string().uuid(),
  facility_type: z.enum(["classroom", "workshop", "laboratory", "lecture_hall", "exam_room", "computer_lab"]),
  capacity: z.coerce.number().int().min(1).max(1000),
});

export function InstitutionSetupPage() {
  const { session } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);

  const campusesQuery = useQuery({ queryKey: ["campuses", tenantId], queryFn: () => listCampuses(tenantId), enabled: Boolean(tenantId) });
  const deptsQuery = useQuery({ queryKey: ["departments", tenantId], queryFn: () => listDepartments(tenantId), enabled: Boolean(tenantId) });
  const facilitiesQuery = useQuery({ queryKey: ["facilities", tenantId], queryFn: () => listFacilities(tenantId), enabled: Boolean(tenantId) });

  const deptForm = useForm<z.infer<typeof deptSchema>>({ resolver: zodResolver(deptSchema) });
  const facForm = useForm<z.infer<typeof facilitySchema>>({ resolver: zodResolver(facilitySchema), defaultValues: { facility_type: "workshop", capacity: 30 } });

  const addDept = useMutation({
    mutationFn: (vals: z.infer<typeof deptSchema>) => createDepartment(tenantId, vals),
    onSuccess: () => {
      setFeedback("Department created.");
      deptForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["departments", tenantId] });
    },
  });

  const addFacility = useMutation({
    mutationFn: (vals: z.infer<typeof facilitySchema>) => createFacility(tenantId, vals),
    onSuccess: () => {
      setFeedback("Classroom / Workshop / Lab registered.");
      facForm.reset();
      void queryClient.invalidateQueries({ queryKey: ["facilities", tenantId] });
    },
  });

  return (
    <ModuleGate moduleCode="institutions" requiredPermission="institution.structure.manage" moduleTitle="Institution Setup">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Institution Structure & Facilities</h1>
          <p className="text-xs text-slate-500">Manage campuses, academic departments, workshops, laboratories, and classrooms.</p>
        </div>

        {feedback && <SuccessBanner message={feedback} />}
        {(campusesQuery.error || deptsQuery.error || facilitiesQuery.error) && (
          <ErrorState error="Failed to load institutional structure records." />
        )}

        {(campusesQuery.isLoading || deptsQuery.isLoading) ? (
          <LoadingState />
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Departments</CardTitle>
                <CardDescription>Academic and technical training departments.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={deptForm.handleSubmit((v) => addDept.mutate(v))} className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <Label>Dept Code</Label>
                    <Input {...deptForm.register("code")} placeholder="ICT" />
                  </div>
                  <div className="sm:col-span-2">
                    <Label>Department Name</Label>
                    <Input {...deptForm.register("name")} placeholder="Computing & Informatics" />
                  </div>
                  <div className="sm:col-span-3">
                    <Button type="submit" size="sm" disabled={addDept.isPending}>Add Department</Button>
                  </div>
                </form>

                <DataTable<DepartmentRow>
                  data={deptsQuery.data ?? []}
                  columns={[
                    { key: "code", header: "Code", render: (d) => <span className="font-mono font-semibold">{d.code}</span> },
                    { key: "name", header: "Name", render: (d) => d.name },
                  ]}
                  pageSize={5}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Classrooms, Workshops & Laboratories</CardTitle>
                <CardDescription>Physical rooms used for timetabling and examinations.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={facForm.handleSubmit((v) => addFacility.mutate(v))} className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <Label>Campus</Label>
                    <Select {...facForm.register("campus_id")}>
                      <option value="">Select campus...</option>
                      {(campusesQuery.data ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label>Room Type</Label>
                    <Select {...facForm.register("facility_type")}>
                      <option value="workshop">Workshop</option>
                      <option value="laboratory">Laboratory</option>
                      <option value="computer_lab">Computer Lab</option>
                      <option value="classroom">Classroom</option>
                      <option value="lecture_hall">Lecture Hall</option>
                      <option value="exam_room">Exam Room</option>
                    </Select>
                  </div>
                  <div>
                    <Label>Code</Label>
                    <Input {...facForm.register("code")} placeholder="WKS-ELEC-1" />
                  </div>
                  <div>
                    <Label>Name & Capacity</Label>
                    <div className="flex gap-2">
                      <Input {...facForm.register("name")} placeholder="Electrical Workshop 1" />
                      <Input type="number" className="w-20" {...facForm.register("capacity")} />
                    </div>
                  </div>
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm" disabled={addFacility.isPending}>Register Facility</Button>
                  </div>
                </form>

                <DataTable<FacilityRow>
                  data={facilitiesQuery.data ?? []}
                  columns={[
                    { key: "code", header: "Code", render: (f) => <span className="font-mono">{f.code}</span> },
                    { key: "name", header: "Name", render: (f) => f.name },
                    { key: "type", header: "Type", render: (f) => <Badge tone="info">{f.facility_type}</Badge> },
                    { key: "cap", header: "Cap", render: (f) => f.capacity },
                  ]}
                  pageSize={5}
                />
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
