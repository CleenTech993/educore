import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock } from "lucide-react";
import { useAuth } from "../../../core/auth/AuthContext";
import { ModuleGate } from "../../../shared/components/ModuleGate";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, KpiCard, Label, Select } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import { listAcademicTerms, listCohorts, listCurriculumUnits, listUnits } from "../../academics/services/academicsService";
import { listFacilities } from "../../institutions/services/institutionService";
import {
  listTimetableSlots,
  listTimetableTrainers,
  listTrainerUnitAllocations,
  saveTrainerUnitAllocation,
  scheduleTimetableSlot,
  type TimetableSlotRow,
} from "../services/timetableService";

const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

interface AllocationDraft {
  academicTermId: string;
  staffId: string;
  cohortId: string;
  unitId: string;
  weeklyHours: string;
  reason: string;
}

interface SlotDraft {
  allocationId: string;
  facilityId: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  sessionType: TimetableSlotRow["session_type"];
  isPublished: boolean;
  overrideReason: string;
}

const emptyAllocation: AllocationDraft = {
  academicTermId: "",
  staffId: "",
  cohortId: "",
  unitId: "",
  weeklyHours: "4",
  reason: "",
};

const emptySlot: SlotDraft = {
  allocationId: "",
  facilityId: "",
  dayOfWeek: "1",
  startTime: "08:00",
  endTime: "10:00",
  sessionType: "theory",
  isPublished: false,
  overrideReason: "",
};

export function TimetablePage() {
  const { session, can } = useAuth();
  const tenantId = session?.activeTenantId ?? "";
  const queryClient = useQueryClient();
  const [allocationDraft, setAllocationDraft] = useState<AllocationDraft>(emptyAllocation);
  const [slotDraft, setSlotDraft] = useState<SlotDraft>(emptySlot);
  const [editingSlot, setEditingSlot] = useState<TimetableSlotRow | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const slotsQuery = useQuery({ queryKey: ["timetable", tenantId], queryFn: () => listTimetableSlots(tenantId), enabled: Boolean(tenantId) });
  const termsQuery = useQuery({ queryKey: ["academic-terms", tenantId], queryFn: () => listAcademicTerms(tenantId), enabled: Boolean(tenantId) });
  const cohortsQuery = useQuery({ queryKey: ["cohorts", tenantId], queryFn: () => listCohorts(tenantId), enabled: Boolean(tenantId) });
  const unitsQuery = useQuery({ queryKey: ["units", tenantId], queryFn: () => listUnits(tenantId), enabled: Boolean(tenantId) });
  const allocationTerm = termsQuery.data?.find((term) => term.id === allocationDraft.academicTermId);
  const allocationCohort = cohortsQuery.data?.find((cohort) => cohort.id === allocationDraft.cohortId);
  const allocationCurriculumQuery = useQuery({
    queryKey: ["curriculum-units", tenantId, allocationCohort?.curriculum_version_id],
    queryFn: () => listCurriculumUnits(tenantId, allocationCohort!.curriculum_version_id),
    enabled: Boolean(tenantId && allocationCohort?.curriculum_version_id),
  });
  const facilitiesQuery = useQuery({ queryKey: ["facilities", tenantId], queryFn: () => listFacilities(tenantId), enabled: Boolean(tenantId) });
  const trainersQuery = useQuery({ queryKey: ["timetable-trainers", tenantId], queryFn: () => listTimetableTrainers(tenantId), enabled: Boolean(tenantId && can("timetable.manage")) });
  const allocationsQuery = useQuery({ queryKey: ["trainer-unit-allocations", tenantId], queryFn: () => listTrainerUnitAllocations(tenantId), enabled: Boolean(tenantId && can("timetable.manage")) });

  const allocationMutation = useMutation({
    mutationFn: () => saveTrainerUnitAllocation({
      tenantId,
      academicTermId: allocationDraft.academicTermId,
      staffId: allocationDraft.staffId,
      cohortId: allocationDraft.cohortId,
      unitId: allocationDraft.unitId,
      weeklyHours: Number(allocationDraft.weeklyHours),
      reason: allocationDraft.reason,
    }),
    onSuccess: async () => {
      setFeedback("Trainer workload allocation saved and recorded.");
      setAllocationDraft(emptyAllocation);
      await queryClient.invalidateQueries({ queryKey: ["trainer-unit-allocations", tenantId] });
    },
  });

  const slotMutation = useMutation({
    mutationFn: () => {
      const allocation = (allocationsQuery.data ?? []).find((row) => row.id === slotDraft.allocationId);
      if (!allocation) throw new Error("Select an active trainer, class and unit allocation before scheduling.");
      return scheduleTimetableSlot({
        tenantId,
        slotId: editingSlot?.id,
        expectedRevision: editingSlot?.revision_number,
        academicTermId: allocation.academic_term_id,
        cohortId: allocation.cohort_id,
        unitId: allocation.unit_id,
        trainerStaffId: allocation.staff_id,
        facilityId: slotDraft.facilityId,
        dayOfWeek: Number(slotDraft.dayOfWeek),
        startTime: slotDraft.startTime,
        endTime: slotDraft.endTime,
        sessionType: slotDraft.sessionType,
        isPublished: slotDraft.isPublished,
        overrideReason: slotDraft.overrideReason,
      });
    },
    onSuccess: async () => {
      setFeedback(editingSlot ? "Timetable slot updated." : "Timetable slot scheduled.");
      setSlotDraft(emptySlot);
      setEditingSlot(null);
      await queryClient.invalidateQueries({ queryKey: ["timetable", tenantId] });
    },
  });

  const slots = slotsQuery.data ?? [];
  const columns: ColumnDef<TimetableSlotRow>[] = [
    { key: "day", header: "Day", render: (slot) => DAYS[slot.day_of_week] ?? String(slot.day_of_week) },
    { key: "time", header: "Time", render: (slot) => `${slot.start_time.slice(0, 5)} – ${slot.end_time.slice(0, 5)}` },
    { key: "unit", header: "Unit", render: (slot) => unitsQuery.data?.find((unit) => unit.id === slot.unit_id)?.code ?? slot.unit_id },
    { key: "cohort", header: "Class", render: (slot) => cohortsQuery.data?.find((cohort) => cohort.id === slot.cohort_id)?.code ?? slot.cohort_id },
    {
      key: "trainer",
      header: "Trainer",
      render: (slot) => {
        const trainer = trainersQuery.data?.find((row) => row.staff_id === slot.trainer_staff_id);
        return trainer ? `${trainer.first_name} ${trainer.last_name}` : slot.trainer_staff_id;
      },
    },
    { key: "room", header: "Room / Workshop", render: (slot) => facilitiesQuery.data?.find((facility) => facility.id === slot.facility_id)?.name ?? slot.facility_id },
    { key: "type", header: "Session", render: (slot) => <Badge tone="info">{slot.session_type}</Badge> },
    { key: "pub", header: "Publication", render: (slot) => <Badge tone={slot.is_published ? "success" : "neutral"}>{slot.is_published ? "Published" : "Draft"}</Badge> },
    {
      key: "actions",
      header: "Actions",
      render: (slot) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            const allocation = (allocationsQuery.data ?? []).find((row) =>
              row.academic_term_id === slot.academic_term_id
              && row.cohort_id === slot.cohort_id
              && row.unit_id === slot.unit_id
              && row.staff_id === slot.trainer_staff_id
            );
            if (!allocation) {
              setFeedback("Create or restore the matching trainer workload allocation before editing this slot.");
              return;
            }
            setEditingSlot(slot);
            setSlotDraft({
              allocationId: allocation.id,
              facilityId: slot.facility_id,
              dayOfWeek: String(slot.day_of_week),
              startTime: slot.start_time.slice(0, 5),
              endTime: slot.end_time.slice(0, 5),
              sessionType: slot.session_type,
              isPublished: slot.is_published,
              overrideReason: "",
            });
          }}
        >
          Edit
        </Button>
      ),
    },
  ];

  const eligibleUnitIds = new Set((allocationCurriculumQuery.data ?? [])
    .filter((curriculumUnit) =>
      allocationTerm
      && allocationCohort
      && curriculumUnit.stage_number === allocationCohort.stage_number
      && curriculumUnit.term_sequence === allocationTerm.sequence_number
    )
    .map((curriculumUnit) => curriculumUnit.unit_id));
  const eligibleUnits = (unitsQuery.data ?? []).filter((unit) =>
    !allocationTerm || !allocationCohort || eligibleUnitIds.has(unit.id)
  );
  const unitName = (unitId: string) => unitsQuery.data?.find((unit) => unit.id === unitId)?.code ?? unitId;

  return (
    <ModuleGate moduleCode="timetable" requiredPermission="timetable.manage" moduleTitle="Timetable Management">
      <div className="space-y-6">
        <div>
          <h1 className="text-xl font-bold">Academic &amp; Workshop Timetable</h1>
          <p className="text-xs text-slate-500">Allocate trainers to curriculum units, schedule sessions, and publish conflict-checked timetables.</p>
        </div>
        {feedback && <SuccessBanner message={feedback} />}
        {slotsQuery.error && <ErrorState error={slotsQuery.error instanceof Error ? slotsQuery.error.message : "Could not load timetable slots."} />}
        {termsQuery.error && <ErrorState error={termsQuery.error instanceof Error ? termsQuery.error.message : "Could not load academic terms."} />}
        {cohortsQuery.error && <ErrorState error={cohortsQuery.error instanceof Error ? cohortsQuery.error.message : "Could not load class cohorts."} />}
        {unitsQuery.error && <ErrorState error={unitsQuery.error instanceof Error ? unitsQuery.error.message : "Could not load curriculum units."} />}
        {facilitiesQuery.error && <ErrorState error={facilitiesQuery.error instanceof Error ? facilitiesQuery.error.message : "Could not load teaching facilities."} />}
        {allocationCurriculumQuery.error && <ErrorState error={allocationCurriculumQuery.error instanceof Error ? allocationCurriculumQuery.error.message : "Could not load the selected cohort curriculum."} />}
        {trainersQuery.error && <ErrorState error={trainersQuery.error instanceof Error ? trainersQuery.error.message : "Could not load active trainers."} />}
        {allocationsQuery.error && <ErrorState error={allocationsQuery.error instanceof Error ? allocationsQuery.error.message : "Could not load trainer allocations."} />}
        {allocationMutation.error && <ErrorState title="Trainer Allocation Failed" error={allocationMutation.error.message} />}
        {slotMutation.error && <ErrorState title="Timetable Save Failed" error={slotMutation.error.message} />}

        <div className="grid gap-4 sm:grid-cols-3">
          <KpiCard title="Scheduled Sessions" value={slots.length} icon={<CalendarClock className="h-4 w-4" />} />
          <KpiCard title="Practical / Workshop" value={slots.filter((slot) => slot.session_type !== "theory").length} />
          <KpiCard title="Conflict Overrides" value={slots.filter((slot) => Boolean(slot.conflict_override_reason)).length} />
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Trainer workload allocation</CardTitle>
            <CardDescription>Each timetable assignment must match an active trainer, term, class, and curriculum unit.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <Label htmlFor="allocation-term">Academic term</Label>
                <Select id="allocation-term" value={allocationDraft.academicTermId} onChange={(event) => setAllocationDraft((draft) => ({ ...draft, academicTermId: event.target.value, unitId: "" }))}>
                  <option value="">Select term...</option>
                  {(termsQuery.data ?? []).map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="allocation-cohort">Class / cohort</Label>
                <Select id="allocation-cohort" value={allocationDraft.cohortId} onChange={(event) => setAllocationDraft((draft) => ({ ...draft, cohortId: event.target.value, unitId: "" }))}>
                  <option value="">Select class...</option>
                  {(cohortsQuery.data ?? []).map((cohort) => <option key={cohort.id} value={cohort.id}>{cohort.code} — {cohort.name}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="allocation-unit">Curriculum unit</Label>
                <Select id="allocation-unit" value={allocationDraft.unitId} onChange={(event) => setAllocationDraft((draft) => ({ ...draft, unitId: event.target.value }))}>
                  <option value="">Select unit...</option>
                  {eligibleUnits.map((unit) => <option key={unit.id} value={unit.id}>{unit.code} — {unit.name}</option>)}
                </Select>
                {allocationTerm && allocationCohort && <span className="text-[11px] text-slate-500">Stage {allocationCohort.stage_number} · Term sequence {allocationTerm.sequence_number}</span>}
              </div>
              <div>
                <Label htmlFor="allocation-trainer">Active trainer</Label>
                <Select id="allocation-trainer" value={allocationDraft.staffId} onChange={(event) => setAllocationDraft((draft) => ({ ...draft, staffId: event.target.value }))}>
                  <option value="">Select trainer...</option>
                  {(trainersQuery.data ?? []).map((trainer) => <option key={trainer.staff_id} value={trainer.staff_id}>{trainer.staff_number} — {trainer.first_name} {trainer.last_name}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="allocation-hours">Weekly hours</Label>
                <Input id="allocation-hours" type="number" min={1} max={60} value={allocationDraft.weeklyHours} onChange={(event) => setAllocationDraft((draft) => ({ ...draft, weeklyHours: event.target.value }))} />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="allocation-reason">Reason for assignment / change</Label>
                <Input id="allocation-reason" value={allocationDraft.reason} onChange={(event) => setAllocationDraft((draft) => ({ ...draft, reason: event.target.value }))} maxLength={500} />
              </div>
              <Button
                type="button"
                className="self-end"
                disabled={
                  allocationMutation.isPending
                  || !allocationDraft.academicTermId
                  || !allocationDraft.staffId
                  || !allocationDraft.cohortId
                  || !allocationDraft.unitId
                  || Number(allocationDraft.weeklyHours) < 1
                  || allocationDraft.reason.trim().length < 5
                }
                onClick={() => allocationMutation.mutate()}
              >
                {allocationMutation.isPending ? "Saving..." : "Save allocation"}
              </Button>
            </div>
            <div className="space-y-1">
              <h3 className="text-xs font-semibold">Current teaching allocations</h3>
              {(allocationsQuery.data ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No trainer unit allocations recorded.</p>
              ) : (
                (allocationsQuery.data ?? []).map((allocation) => (
                  <div key={allocation.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-2 text-xs dark:border-slate-800">
                    <span>{allocation.trainer_name} · {cohortsQuery.data?.find((cohort) => cohort.id === allocation.cohort_id)?.code ?? "Class"} · {unitName(allocation.unit_id)}</span>
                    <Badge tone="info">{allocation.weekly_hours} hrs/week</Badge>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>{editingSlot ? "Edit timetable slot" : "Schedule a teaching session"}</CardTitle>
                <CardDescription>Conflict checks are enforced transactionally when the slot is saved.</CardDescription>
              </div>
              {editingSlot && <Button type="button" size="sm" variant="outline" onClick={() => { setEditingSlot(null); setSlotDraft(emptySlot); }}>Cancel edit</Button>}
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <Label htmlFor="slot-allocation">Trainer / class / unit allocation</Label>
                <Select id="slot-allocation" value={slotDraft.allocationId} onChange={(event) => setSlotDraft((draft) => ({ ...draft, allocationId: event.target.value }))}>
                  <option value="">Select allocation...</option>
                  {(allocationsQuery.data ?? []).map((allocation) => (
                    <option key={allocation.id} value={allocation.id}>
                      {allocation.trainer_name} · {cohortsQuery.data?.find((cohort) => cohort.id === allocation.cohort_id)?.code ?? "Class"} · {unitName(allocation.unit_id)}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="slot-facility">Room / workshop</Label>
                <Select id="slot-facility" value={slotDraft.facilityId} onChange={(event) => setSlotDraft((draft) => ({ ...draft, facilityId: event.target.value }))}>
                  <option value="">Select room...</option>
                  {(facilitiesQuery.data ?? []).map((facility) => <option key={facility.id} value={facility.id}>{facility.code} — {facility.name}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="slot-day">Day</Label>
                <Select id="slot-day" value={slotDraft.dayOfWeek} onChange={(event) => setSlotDraft((draft) => ({ ...draft, dayOfWeek: event.target.value }))}>
                  {DAYS.slice(1).map((day, index) => <option key={day} value={index + 1}>{day}</option>)}
                </Select>
              </div>
              <div>
                <Label htmlFor="slot-type">Session type</Label>
                <Select id="slot-type" value={slotDraft.sessionType} onChange={(event) => setSlotDraft((draft) => ({ ...draft, sessionType: event.target.value as TimetableSlotRow["session_type"] }))}>
                  <option value="theory">Theory</option>
                  <option value="practical">Practical</option>
                  <option value="workshop">Workshop</option>
                  <option value="tutorial">Tutorial</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="slot-start">Start time</Label>
                <Input id="slot-start" type="time" value={slotDraft.startTime} onChange={(event) => setSlotDraft((draft) => ({ ...draft, startTime: event.target.value }))} />
              </div>
              <div>
                <Label htmlFor="slot-end">End time</Label>
                <Input id="slot-end" type="time" value={slotDraft.endTime} onChange={(event) => setSlotDraft((draft) => ({ ...draft, endTime: event.target.value }))} />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="slot-override">Conflict override reason (required only if conflict exists)</Label>
                <Input id="slot-override" value={slotDraft.overrideReason} onChange={(event) => setSlotDraft((draft) => ({ ...draft, overrideReason: event.target.value }))} maxLength={500} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={slotDraft.isPublished} onChange={(event) => setSlotDraft((draft) => ({ ...draft, isPublished: event.target.checked }))} />
              Publish this slot to student and trainer portals
            </label>
            <Button
              type="button"
              disabled={
                slotMutation.isPending
                || !slotDraft.allocationId
                || !slotDraft.facilityId
                || !slotDraft.dayOfWeek
                || !slotDraft.startTime
                || !slotDraft.endTime
              }
              onClick={() => slotMutation.mutate()}
            >
              {slotMutation.isPending ? "Saving..." : editingSlot ? "Save timetable changes" : "Schedule session"}
            </Button>
          </CardContent>
        </Card>

        {slotsQuery.isLoading ? (
          <LoadingState />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Timetable slots</CardTitle>
              <CardDescription>Draft, published and conflict-overridden sessions. Changes use revision checks and an audit history.</CardDescription>
            </CardHeader>
            <CardContent>
              <DataTable data={slots} columns={columns} exportFilename="timetable.csv" />
            </CardContent>
          </Card>
        )}
      </div>
    </ModuleGate>
  );
}
