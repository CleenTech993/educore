import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from "../../../shared/components/ui";
import { DataTable, type ColumnDef } from "../../../shared/components/DataTable";
import { ErrorState, LoadingState, SuccessBanner } from "../../../shared/components/PageStates";
import {
  createFarmCropCycle,
  createFarmPlot,
  getFarmOperationsDashboard,
  recordFarmActivity,
  type FarmActivity,
  type FarmCropCycle,
  type FarmPlot,
} from "../services/supportOperationsService";

export interface InstitutionalFarmPageProps {
  tenantId: string;
  canManage: boolean;
}

const today = new Date().toISOString().slice(0, 10);

export function InstitutionalFarmPage({ tenantId, canManage }: InstitutionalFarmPageProps) {
  const queryClient = useQueryClient();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [plotCode, setPlotCode] = useState("");
  const [plotName, setPlotName] = useState("");
  const [plotArea, setPlotArea] = useState("");
  const [plotUnit, setPlotUnit] = useState("acre");
  const [plotLocation, setPlotLocation] = useState("");
  const [cyclePlotId, setCyclePlotId] = useState("");
  const [cropName, setCropName] = useState("");
  const [variety, setVariety] = useState("");
  const [plantedOn, setPlantedOn] = useState(today);
  const [expectedHarvest, setExpectedHarvest] = useState("");
  const [activityCycleId, setActivityCycleId] = useState("");
  const [activityType, setActivityType] = useState("irrigation");
  const [activityDate, setActivityDate] = useState(today);
  const [activityNotes, setActivityNotes] = useState("");
  const [quantity, setQuantity] = useState("");
  const [quantityUnit, setQuantityUnit] = useState("");
  const [cost, setCost] = useState("");

  const query = useQuery({
    queryKey: ["farm-operations-dashboard", tenantId],
    queryFn: () => getFarmOperationsDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const refresh = async () => queryClient.invalidateQueries({ queryKey: ["farm-operations-dashboard", tenantId] });
  const plotMutation = useMutation({
    mutationFn: () => createFarmPlot(tenantId, {
      plotCode, name: plotName, areaSize: Number(plotArea), areaUnit: plotUnit, location: plotLocation,
    }),
    onSuccess: async () => {
      setFeedback("Farm plot registered.");
      setPlotCode("");
      setPlotName("");
      setPlotArea("");
      setPlotLocation("");
      await refresh();
    },
  });
  const cycleMutation = useMutation({
    mutationFn: () => createFarmCropCycle(tenantId, {
      plotId: cyclePlotId,
      cropName,
      variety,
      plantedOn,
      expectedHarvestOn: expectedHarvest || null,
    }),
    onSuccess: async () => {
      setFeedback("Crop cycle recorded for the selected plot.");
      setCropName("");
      setVariety("");
      await refresh();
    },
  });
  const activityMutation = useMutation({
    mutationFn: () => recordFarmActivity(tenantId, {
      cropCycleId: activityCycleId,
      activityType,
      activityDate,
      notes: activityNotes,
      quantity: quantity ? Number(quantity) : null,
      quantityUnit,
      recordedCostKes: cost ? Number(cost) : null,
    }),
    onSuccess: async () => {
      setFeedback("Farm activity recorded. Recorded costs are operational figures only and do not post to finance.");
      setActivityNotes("");
      setQuantity("");
      setCost("");
      await refresh();
    },
  });
  const dashboard = query.data;
  const errors = [query.error, plotMutation.error, cycleMutation.error, activityMutation.error]
    .filter((error): error is Error => error instanceof Error);
  const plotColumns: ColumnDef<FarmPlot>[] = [
    { key: "code", header: "Plot", render: (plot) => `${plot.plot_code} · ${plot.name}` },
    { key: "area", header: "Area", render: (plot) => `${plot.area_size} ${plot.area_unit}` },
    { key: "location", header: "Location", render: (plot) => plot.location || "—" },
  ];
  const cycleColumns: ColumnDef<FarmCropCycle>[] = [
    { key: "crop", header: "Crop cycle", render: (cycle) => <div>{cycle.crop_name}{cycle.variety ? ` · ${cycle.variety}` : ""}<p className="text-xs text-slate-500">{cycle.plot_name}</p></div> },
    { key: "dates", header: "Plant / expected harvest", render: (cycle) => `${cycle.planted_on} / ${cycle.expected_harvest_on ?? "Not set"}` },
    { key: "status", header: "Status", render: (cycle) => <Badge tone={cycle.status === "harvested" || cycle.status === "closed" ? "success" : cycle.status === "cancelled" ? "danger" : "warning"}>{cycle.status}</Badge> },
  ];
  const activityColumns: ColumnDef<FarmActivity>[] = [
    { key: "date", header: "Date", render: (activity) => activity.activity_date },
    { key: "crop", header: "Crop", render: (activity) => activity.crop_name },
    { key: "activity", header: "Activity", render: (activity) => activity.activity_type },
    { key: "note", header: "Notes", render: (activity) => activity.notes || "—" },
    { key: "quantity", header: "Yield / quantity", render: (activity) => activity.quantity === null ? "—" : `${activity.quantity} ${activity.quantity_unit ?? ""}` },
    { key: "cost", header: "Recorded cost", render: (activity) => activity.recorded_cost_kes === null ? "—" : `KES ${Number(activity.recorded_cost_kes).toLocaleString()}` },
  ];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-bold">Institutional Farm</h1>
        <p className="text-sm text-slate-600">Track plots, crop cycles, activities, harvest quantities and operational costs. Records do not create finance postings or inventory issues.</p>
      </header>
      {feedback && <SuccessBanner message={feedback} />}
      {errors.map((error, index) => <ErrorState key={`${error.message}-${index}`} error={error.message} />)}
      {query.isLoading ? <LoadingState /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">Plots</p><p className="text-2xl font-semibold">{dashboard?.plots.length ?? 0}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">Active cycles</p><p className="text-2xl font-semibold">{dashboard?.cycles.filter((cycle) => ["planned", "planted", "growing"].includes(cycle.status)).length ?? 0}</p></CardContent></Card>
            <Card><CardContent className="p-4"><p className="text-xs text-slate-500">Activities logged</p><p className="text-2xl font-semibold">{dashboard?.activities.length ?? 0}</p></CardContent></Card>
          </div>
          {canManage && (
            <div className="grid gap-5 xl:grid-cols-3">
              <Card>
                <CardHeader><CardTitle>Register a plot</CardTitle></CardHeader>
                <CardContent>
                  <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); plotMutation.mutate(); }}>
                    <label className="grid gap-1 text-sm">Plot code<Input required maxLength={32} value={plotCode} onChange={(event) => setPlotCode(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Plot name<Input required maxLength={120} value={plotName} onChange={(event) => setPlotName(event.target.value)} /></label>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="grid gap-1 text-sm">Area<Input required type="number" min="0.01" step="0.01" value={plotArea} onChange={(event) => setPlotArea(event.target.value)} /></label>
                      <label className="grid gap-1 text-sm">Unit<Input required maxLength={20} value={plotUnit} onChange={(event) => setPlotUnit(event.target.value)} /></label>
                    </div>
                    <label className="grid gap-1 text-sm">Location<Input maxLength={2000} value={plotLocation} onChange={(event) => setPlotLocation(event.target.value)} /></label>
                    <Button type="submit" disabled={plotMutation.isPending}>Add plot</Button>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Start a crop cycle</CardTitle><CardDescription>Only one planned or active cycle may occupy a plot at a time.</CardDescription></CardHeader>
                <CardContent>
                  <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); cycleMutation.mutate(); }}>
                    <label className="grid gap-1 text-sm">Plot<select className="rounded border px-3 py-2" required value={cyclePlotId} onChange={(event) => setCyclePlotId(event.target.value)}><option value="">Select plot</option>{dashboard?.plots.filter((plot) => plot.is_active).map((plot) => <option key={plot.id} value={plot.id}>{plot.plot_code} · {plot.name}</option>)}</select></label>
                    <label className="grid gap-1 text-sm">Crop<Input required maxLength={120} value={cropName} onChange={(event) => setCropName(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Variety (optional)<Input maxLength={100} value={variety} onChange={(event) => setVariety(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Planting date<Input type="date" required value={plantedOn} onChange={(event) => setPlantedOn(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Expected harvest<Input type="date" min={plantedOn} value={expectedHarvest} onChange={(event) => setExpectedHarvest(event.target.value)} /></label>
                    <Button type="submit" disabled={cycleMutation.isPending || !cyclePlotId}>Create cycle</Button>
                  </form>
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle>Log farm activity</CardTitle></CardHeader>
                <CardContent>
                  <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); activityMutation.mutate(); }}>
                    <label className="grid gap-1 text-sm">Active crop cycle<select className="rounded border px-3 py-2" required value={activityCycleId} onChange={(event) => setActivityCycleId(event.target.value)}><option value="">Select cycle</option>{dashboard?.cycles.filter((cycle) => ["planned", "planted", "growing"].includes(cycle.status)).map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.crop_name} · {cycle.plot_name}</option>)}</select></label>
                    <label className="grid gap-1 text-sm">Activity<select className="rounded border px-3 py-2" value={activityType} onChange={(event) => setActivityType(event.target.value)}>{["planting", "irrigation", "fertilizing", "weeding", "pest_control", "harvest", "other"].map((type) => <option key={type} value={type}>{type.replace("_", " ")}</option>)}</select></label>
                    <label className="grid gap-1 text-sm">Date<Input type="date" max={today} required value={activityDate} onChange={(event) => setActivityDate(event.target.value)} /></label>
                    {activityType === "harvest" && <div className="grid grid-cols-2 gap-2"><label className="grid gap-1 text-sm">Harvest quantity<Input type="number" min="0" step="0.01" required value={quantity} onChange={(event) => setQuantity(event.target.value)} /></label><label className="grid gap-1 text-sm">Unit<Input required maxLength={24} value={quantityUnit} onChange={(event) => setQuantityUnit(event.target.value)} /></label></div>}
                    <label className="grid gap-1 text-sm">Recorded cost (KES, optional)<Input type="number" min="0" step="0.01" value={cost} onChange={(event) => setCost(event.target.value)} /></label>
                    <label className="grid gap-1 text-sm">Notes<textarea className="min-h-20 rounded border px-3 py-2" maxLength={4000} value={activityNotes} onChange={(event) => setActivityNotes(event.target.value)} /></label>
                    <Button type="submit" disabled={activityMutation.isPending || !activityCycleId}>Save activity</Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          )}
          <Card><CardHeader><CardTitle>Farm plots</CardTitle></CardHeader><CardContent><DataTable data={dashboard?.plots ?? []} columns={plotColumns} emptyMessage="No farm plots registered." /></CardContent></Card>
          <Card><CardHeader><CardTitle>Crop cycles</CardTitle></CardHeader><CardContent><DataTable data={dashboard?.cycles ?? []} columns={cycleColumns} emptyMessage="No crop cycles recorded." /></CardContent></Card>
          <Card><CardHeader><CardTitle>Activity & harvest register</CardTitle></CardHeader><CardContent><DataTable data={dashboard?.activities ?? []} columns={activityColumns} emptyMessage="No farm activities recorded." /></CardContent></Card>
        </>
      )}
    </div>
  );
}
