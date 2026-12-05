import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  addKitchenMenuPlanItem,
  completeKitchenCorrectiveAction,
  createKitchenMealEntitlement,
  createKitchenMenuItem,
  createKitchenMenuPlan,
  createKitchenRecipe,
  getKitchenDashboard,
  publishKitchenMenuPlan,
  recordKitchenMealService,
  recordKitchenProduction,
  recordKitchenSafetyCheck,
  type KitchenDashboard,
} from "../services/kitchenService";

interface KitchenOperationsPanelProps {
  tenantId: string;
  canManage: boolean;
}

const today = new Date().toISOString().slice(0, 10);

function csvCell(value: unknown): string {
  return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function downloadReport(dashboard: KitchenDashboard): void {
  const rows: unknown[][] = [
    ["record_type", "date", "meal_or_check", "menu_or_location", "planned", "actual", "wastage", "status_or_notes"],
    ...dashboard.production.map((run) => [
      "production", run.service_date, run.meal_period, run.menu_item_name,
      run.planned_servings, run.actual_servings, run.wastage_servings, run.notes,
    ]),
    ...dashboard.checks.map((check) => [
      "safety_check", check.checked_at, check.check_type, check.location, "", check.temperature_celsius,
      "", `${check.passed ? "passed" : "failed"}; ${check.corrective_action_status}; ${check.findings}`,
    ]),
    ...dashboard.services.map((service) => [
      "meal_service", service.service_date, service.meal_period, service.menu_item_name,
      "", service.servings, "", service.student_name ?? "guest",
    ]),
  ];
  const content = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  link.download = `kitchen-operations-${today}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function KitchenOperationsPanel({ tenantId, canManage }: KitchenOperationsPanelProps) {
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const dashboardQuery = useQuery({
    queryKey: ["kitchen-operations", tenantId],
    queryFn: () => getKitchenDashboard(tenantId),
    enabled: Boolean(tenantId),
  });
  const dashboard = dashboardQuery.data;

  async function runAction(action: () => Promise<unknown>, message: string): Promise<void> {
    setFeedback("");
    setActionError("");
    try {
      await action();
      await dashboardQuery.refetch();
      setFeedback(message);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "The kitchen operation failed.");
    }
  }

  function onSubmit(
    event: FormEvent<HTMLFormElement>,
    action: (form: FormData) => Promise<unknown>,
    message: string
  ): void {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void runAction(() => action(form), message);
    event.currentTarget.reset();
  }

  if (!tenantId) return <p role="alert">An active institution is required.</p>;
  if (dashboardQuery.isLoading) return <p role="status">Loading kitchen operations…</p>;
  if (dashboardQuery.error) {
    return <p role="alert">{dashboardQuery.error instanceof Error ? dashboardQuery.error.message : "Kitchen records could not be loaded."}</p>;
  }
  if (!dashboard) return <p role="status">No kitchen records are available.</p>;

  const plans = dashboard.plans;
  const menuItems = dashboard.menu_items.filter((item) => item.is_active);
  const recipes = dashboard.recipes.filter((recipe) => recipe.is_active);
  const draftPlans = plans.filter((plan) => plan.status === "draft");
  const publishedPlanItems = plans
    .filter((plan) => plan.status === "published" || plan.status === "closed")
    .flatMap((plan) => plan.items.map((item) => ({ ...item, plan })));

  return (
    <main className="space-y-6 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-slate-900">Kitchen &amp; Catering Operations</h1>
          <p className="mt-1 text-sm text-slate-600">Menu planning, recipe-controlled stock issues, production, food safety and meal service.</p>
        </div>
        <button
          type="button"
          className="rounded border border-slate-300 px-3 py-2 text-sm"
          onClick={() => downloadReport(dashboard)}
        >
          Export operations CSV
        </button>
      </header>

      {feedback && <p role="status" className="rounded bg-emerald-50 p-3 text-sm text-emerald-800">{feedback}</p>}
      {actionError && <p role="alert" className="rounded bg-rose-50 p-3 text-sm text-rose-800">{actionError}</p>}

      <section aria-label="Kitchen overview" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Menu plans" value={plans.length} />
        <Metric label="Production runs" value={dashboard.production.length} />
        <Metric label="Open corrective actions" value={dashboard.checks.filter((check) => check.corrective_action_status === "open").length} />
        <Metric label="Meals served" value={dashboard.services.reduce((sum, service) => sum + Number(service.servings), 0)} />
      </section>

      {canManage && (
        <section className="grid gap-5 lg:grid-cols-2">
          <Panel title="Create menu item">
            <form className="space-y-2" onSubmit={(event) => onSubmit(event, (form) => createKitchenMenuItem(tenantId, {
              name: String(form.get("name") ?? ""),
              category: String(form.get("category") ?? ""),
              dietaryNotes: String(form.get("dietary") ?? ""),
            }), "Menu item created.")}>
              <Field name="name" label="Dish name" required />
              <Field name="category" label="Category" defaultValue="main" required />
              <Field name="dietary" label="Dietary/allergen notes" />
              <Submit>Create menu item</Submit>
            </form>
          </Panel>

          <Panel title="Create recipe version">
            {dashboard.inventory_items.length === 0 ? (
              <p className="text-sm text-amber-800">
                Recipe ingredients require an enabled Inventory module and `inventory.manage` permission. No inventory items are available to link.
              </p>
            ) : menuItems.length === 0 ? <p className="text-sm text-slate-600">Create an active menu item first.</p> : (
              <form className="space-y-2" onSubmit={(event) => onSubmit(event, (form) => createKitchenRecipe(tenantId, {
                menuItemId: String(form.get("menu_item_id") ?? ""),
                yieldServings: Number(form.get("yield_servings")),
                instructions: String(form.get("instructions") ?? ""),
                ingredients: [{
                  inventory_item_id: String(form.get("inventory_item_id") ?? ""),
                  quantity_per_yield: Number(form.get("quantity_per_yield")),
                }],
              }), "Recipe version created.")}>
                <SelectField name="menu_item_id" label="Menu item" items={menuItems.map((item) => [item.id, item.name])} />
                <Field name="yield_servings" label="Recipe yield (servings)" type="number" min="0.01" step="0.01" required />
                <SelectField name="inventory_item_id" label="Inventory ingredient" items={dashboard.inventory_items.map((item) => [item.id, `${item.name} (${item.unit_of_measure})`])} />
                <Field name="quantity_per_yield" label="Ingredient quantity for recipe yield" type="number" min="0.0001" step="0.0001" required />
                <Field name="instructions" label="Preparation instructions" />
                <Submit>Create recipe</Submit>
              </form>
            )}
          </Panel>

          <Panel title="Plan a meal">
            <form className="space-y-2" onSubmit={(event) => onSubmit(event, (form) => createKitchenMenuPlan(tenantId, {
              serviceDate: String(form.get("service_date") ?? ""),
              mealPeriod: String(form.get("meal_period") ?? ""),
              notes: String(form.get("notes") ?? ""),
            }), "Draft menu plan created.")}>
              <Field name="service_date" label="Service date" type="date" defaultValue={today} required />
              <SelectField name="meal_period" label="Meal period" items={mealPeriods} />
              <Field name="notes" label="Plan notes" />
              <Submit>Create draft plan</Submit>
            </form>
            <form className="mt-4 space-y-2 border-t pt-4" onSubmit={(event) => onSubmit(event, (form) => addKitchenMenuPlanItem(tenantId, {
              menuPlanId: String(form.get("menu_plan_id") ?? ""),
              menuItemId: String(form.get("menu_item_id") ?? ""),
              recipeId: String(form.get("recipe_id") ?? ""),
              plannedServings: Number(form.get("planned_servings")),
            }), "Dish added to the draft plan.")}>
              <SelectField name="menu_plan_id" label="Draft plan" items={draftPlans.map((plan) => [plan.id, `${plan.service_date} · ${plan.meal_period}`])} />
              <SelectField name="menu_item_id" label="Menu item" items={menuItems.map((item) => [item.id, item.name])} />
              <SelectField name="recipe_id" label="Recipe version" items={recipes.map((recipe) => [recipe.id, `${recipe.menu_item_name} · v${recipe.version}`])} />
              <Field name="planned_servings" label="Planned servings" type="number" min="1" step="1" required />
              <Submit disabled={!draftPlans.length || !recipes.length}>Add dish</Submit>
            </form>
            {draftPlans.map((plan) => (
              <div key={plan.id} className="mt-3 flex items-center justify-between gap-2 text-sm">
                <span>{plan.service_date} · {plan.meal_period} ({plan.items.length} dishes)</span>
                <button
                  type="button"
                  disabled={!plan.items.length}
                  className="rounded border px-2 py-1 disabled:opacity-50"
                  onClick={() => void runAction(() => publishKitchenMenuPlan(tenantId, plan.id), "Menu plan published.")}
                >Publish</button>
              </div>
            ))}
          </Panel>

          <Panel title="Record production">
            {publishedPlanItems.length === 0 ? <p className="text-sm text-slate-600">Publish a menu plan before recording production.</p> : (
              publishedPlanItems.map(({ id, menu_item_name, planned_servings, plan }) => (
                <form key={id} className="mb-3 grid gap-2 border-b pb-3 sm:grid-cols-2"
                  onSubmit={(event) => onSubmit(event, (form) => recordKitchenProduction(tenantId, {
                    menuPlanItemId: id,
                    actualServings: Number(form.get("actual_servings")),
                    wastageServings: Number(form.get("wastage_servings")),
                    notes: String(form.get("notes") ?? ""),
                  }), "Production recorded; linked stock issues were submitted to Inventory approval.")}>
                  <p className="text-sm font-medium sm:col-span-2">{plan.service_date} · {menu_item_name} · planned {planned_servings}</p>
                  <Field name="actual_servings" label="Actual servings" type="number" min="0" step="1" required />
                  <Field name="wastage_servings" label="Wastage servings" type="number" min="0" step="1" defaultValue="0" required />
                  <Field name="notes" label="Production notes" />
                  <Submit>Record production</Submit>
                </form>
              ))
            )}
            {dashboard.inventory_items.length === 0 && <p className="text-sm text-amber-800">Production stock issues require `inventory.manage` and an enabled Inventory module.</p>}
          </Panel>

          <Panel title="Hygiene & temperature check">
            <form className="space-y-2" onSubmit={(event) => onSubmit(event, (form) => recordKitchenSafetyCheck(tenantId, {
              checkType: String(form.get("check_type") ?? ""),
              location: String(form.get("location") ?? ""),
              passed: String(form.get("passed")) === "true",
              temperatureCelsius: optionalNumber(form.get("temperature")),
              acceptableMinCelsius: optionalNumber(form.get("min_temperature")),
              acceptableMaxCelsius: optionalNumber(form.get("max_temperature")),
              findings: String(form.get("findings") ?? ""),
              correctiveAction: String(form.get("corrective_action") ?? ""),
            }), "Food safety check recorded.")}>
              <SelectField name="check_type" label="Check type" items={checkTypes} />
              <Field name="location" label="Location/equipment" required />
              <SelectField name="passed" label="Result" items={[["true", "Passed"], ["false", "Failed"]]} />
              <Field name="temperature" label="Temperature °C (if applicable)" type="number" step="0.01" />
              <div className="grid grid-cols-2 gap-2">
                <Field name="min_temperature" label="Acceptable min °C" type="number" step="0.01" />
                <Field name="max_temperature" label="Acceptable max °C" type="number" step="0.01" />
              </div>
              <Field name="findings" label="Findings" />
              <Field name="corrective_action" label="Corrective action (required for failed check)" />
              <Submit>Save safety check</Submit>
            </form>
          </Panel>

          <Panel title="Meal entitlement & service">
            <form className="space-y-2" onSubmit={(event) => onSubmit(event, (form) => createKitchenMealEntitlement(tenantId, {
              studentId: String(form.get("student_id") ?? ""),
              validFrom: String(form.get("valid_from") ?? ""),
              validUntil: String(form.get("valid_until") ?? ""),
              mealPeriod: String(form.get("entitlement_period") ?? ""),
              dailyServingLimit: Number(form.get("daily_limit")),
              reference: String(form.get("entitlement_reference") ?? ""),
            }), "Student meal entitlement registered.")}>
              <Field name="student_id" label="Student ID" required />
              <div className="grid grid-cols-2 gap-2">
                <Field name="valid_from" label="Valid from" type="date" defaultValue={today} required />
                <Field name="valid_until" label="Valid until" type="date" defaultValue={today} required />
              </div>
              <SelectField name="entitlement_period" label="Entitled meal" items={[["all", "All meals"], ...mealPeriods]} />
              <Field name="daily_limit" label="Daily serving limit" type="number" min="1" max="10" defaultValue="1" required />
              <Field name="entitlement_reference" label="Source/reference" required />
              <Submit>Register entitlement</Submit>
            </form>
            <form className="mt-4 space-y-2 border-t pt-4" onSubmit={(event) => onSubmit(event, (form) => recordKitchenMealService(tenantId, {
              menuPlanItemId: String(form.get("service_item_id") ?? ""),
              studentId: String(form.get("service_student_id") ?? ""),
              serviceDate: String(form.get("service_date") ?? ""),
              servings: Number(form.get("service_servings")),
            }), "Meal service recorded after entitlement verification.")}>
              <SelectField name="service_item_id" label="Published menu item" items={publishedPlanItems.map(({ id, menu_item_name, plan }) => [id, `${plan.service_date} · ${menu_item_name}`])} />
              <Field name="service_date" label="Service date" type="date" defaultValue={today} required />
              <Field name="service_student_id" label="Student ID (blank for guest service)" />
              <Field name="service_servings" label="Servings" type="number" min="0.01" max="100" step="0.01" defaultValue="1" required />
              <Submit disabled={!publishedPlanItems.length}>Record meal service</Submit>
            </form>
          </Panel>
        </section>
      )}

      <section className="grid gap-5 xl:grid-cols-2">
        <Panel title="Menu plans">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr><th className="py-2">Date / meal</th><th>Status</th><th>Dishes</th></tr></thead>
              <tbody>{plans.map((plan) => <tr key={plan.id} className="border-t">
                <td className="py-2">{plan.service_date} · {plan.meal_period}</td><td>{plan.status}</td>
                <td>{plan.items.map((item) => `${item.menu_item_name} (${item.planned_servings})`).join(", ") || "—"}</td>
              </tr>)}</tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Recent production & wastage">
          <DataRows headers={["Date", "Meal/item", "Planned", "Actual", "Wastage"]} rows={dashboard.production.map((run) => [
            run.service_date, `${run.meal_period} · ${run.menu_item_name}`, run.planned_servings, run.actual_servings, run.wastage_servings,
          ])} />
        </Panel>
        <Panel title="Food safety checks">
          <DataRows headers={["Checked", "Type/location", "Temperature", "Result/action"]} rows={dashboard.checks.map((check) => [
            new Date(check.checked_at).toLocaleString(), `${check.check_type} · ${check.location}`,
            check.temperature_celsius == null ? "—" : `${check.temperature_celsius} °C`,
            `${check.passed ? "Passed" : "Failed"} · ${check.corrective_action_status}`,
          ])} />
          {canManage && dashboard.checks.filter((check) => check.corrective_action_status === "open").map((check) => (
            <div key={check.id} className="mt-2 flex items-center justify-between gap-2 rounded bg-amber-50 p-2 text-sm">
              <span>{check.location}: {check.corrective_action}</span>
              <button type="button" className="rounded border px-2 py-1"
                onClick={() => void runAction(() => completeKitchenCorrectiveAction(tenantId, check.id), "Corrective action marked complete.")}>
                Complete
              </button>
            </div>
          ))}
        </Panel>
        <Panel title="Meal service & entitlement audit">
          <DataRows headers={["Date", "Meal/item", "Person", "Servings", "Entitlement"]} rows={dashboard.services.map((service) => [
            service.service_date, `${service.meal_period} · ${service.menu_item_name}`,
            service.student_name ? `${service.student_name} (${service.admission_number ?? ""})` : "Guest",
            service.servings, service.entitlement_reference ?? "Guest",
          ])} />
        </Panel>
      </section>
    </main>
  );
}

function optionalNumber(value: FormDataEntryValue | null): number | undefined {
  if (value === null || String(value).trim() === "") return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

const mealPeriods = [
  ["breakfast", "Breakfast"], ["lunch", "Lunch"], ["dinner", "Dinner"], ["snack", "Snack"],
];
const checkTypes = [
  ["hygiene", "Hygiene"], ["receiving", "Receiving"], ["cold_storage", "Cold storage"],
  ["hot_holding", "Hot holding"], ["cooking", "Cooking"], ["other", "Other"],
];

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
    <h2 className="mb-3 text-lg font-semibold text-slate-900">{title}</h2>
    {children}
  </section>;
}

function Field({
  name, label, type = "text", required = false, defaultValue, min, max, step,
}: {
  name: string; label: string; type?: string; required?: boolean; defaultValue?: string;
  min?: string; max?: string; step?: string;
}) {
  return <label className="block text-sm text-slate-700">
    <span className="mb-1 block">{label}</span>
    <input className="w-full rounded border border-slate-300 px-2 py-2" name={name}
      type={type} required={required} defaultValue={defaultValue} min={min} max={max} step={step} />
  </label>;
}

function SelectField({ name, label, items }: { name: string; label: string; items: string[][] }) {
  return <label className="block text-sm text-slate-700">
    <span className="mb-1 block">{label}</span>
    <select className="w-full rounded border border-slate-300 px-2 py-2" name={name} required>
      {items.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      {!items.length && <option value="">No options available</option>}
    </select>
  </label>;
}

function Submit({ children, disabled = false }: { children: React.ReactNode; disabled?: boolean }) {
  return <button type="submit" disabled={disabled}
    className="rounded bg-slate-900 px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">
    {children}
  </button>;
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="rounded-lg border bg-white p-4">
    <p className="text-sm text-slate-600">{label}</p><p className="mt-1 text-2xl font-semibold">{value}</p>
  </div>;
}

function DataRows({ headers, rows }: { headers: string[]; rows: unknown[][] }) {
  if (!rows.length) return <p className="text-sm text-slate-500">No records yet.</p>;
  return <div className="overflow-x-auto"><table className="w-full text-left text-sm">
    <thead><tr>{headers.map((header) => <th key={header} className="py-2 pr-3">{header}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index} className="border-t">
      {row.map((cell, cellIndex) => <td key={cellIndex} className="py-2 pr-3">{String(cell ?? "—")}</td>)}
    </tr>)}</tbody>
  </table></div>;
}

