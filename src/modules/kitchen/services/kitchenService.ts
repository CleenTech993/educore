import { getSupabaseClient } from "../../../core/configuration/supabaseClient";
import { assertTenantContext } from "../../../shared/services/tenantQuery";

export interface KitchenMenuItem {
  id: string;
  name: string;
  category: string;
  dietary_notes: string | null;
  is_active: boolean;
}

export interface KitchenRecipeIngredient {
  id: string;
  inventory_item_id: string;
  item_name: string;
  item_code: string;
  unit_of_measure: string;
  quantity_per_yield: number;
  notes: string | null;
}

export interface KitchenRecipe {
  id: string;
  menu_item_id: string;
  menu_item_name: string;
  version: number;
  yield_servings: number;
  instructions: string;
  is_active: boolean;
  ingredients: KitchenRecipeIngredient[];
}

export interface KitchenPlanItem {
  id: string;
  menu_item_id: string;
  menu_item_name: string;
  recipe_id: string;
  planned_servings: number;
  notes: string | null;
}

export interface KitchenMenuPlan {
  id: string;
  service_date: string;
  meal_period: "breakfast" | "lunch" | "dinner" | "snack";
  status: "draft" | "published" | "closed" | "cancelled";
  notes: string | null;
  items: KitchenPlanItem[];
}

export interface KitchenProductionRun {
  id: string;
  menu_plan_item_id: string;
  menu_item_name: string;
  service_date: string;
  meal_period: string;
  planned_servings: number;
  actual_servings: number;
  wastage_servings: number;
  notes: string | null;
  produced_at: string;
}

export interface KitchenSafetyCheck {
  id: string;
  check_type: string;
  location: string;
  checked_at: string;
  temperature_celsius: number | null;
  acceptable_min_celsius: number | null;
  acceptable_max_celsius: number | null;
  passed: boolean;
  findings: string;
  corrective_action: string | null;
  corrective_action_status: "not_required" | "open" | "completed";
}

export interface KitchenMealService {
  id: string;
  service_date: string;
  servings: number;
  served_at: string;
  student_id: string | null;
  admission_number: string | null;
  student_name: string | null;
  menu_item_name: string;
  meal_period: string;
  entitlement_reference: string | null;
}

export interface KitchenInventoryItem {
  id: string;
  item_code: string;
  name: string;
  unit_of_measure: string;
  quantity_on_hand: number;
}

export interface KitchenDashboard {
  menu_items: KitchenMenuItem[];
  recipes: KitchenRecipe[];
  plans: KitchenMenuPlan[];
  production: KitchenProductionRun[];
  checks: KitchenSafetyCheck[];
  services: KitchenMealService[];
  inventory_items: KitchenInventoryItem[];
}

async function kitchenRpc<T>(
  tenantId: string,
  functionName: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  assertTenantContext(tenantId);
  const { data, error } = await getSupabaseClient().rpc(functionName, {
    p_tenant_id: tenantId,
    ...params,
  });
  if (error) throw new Error(error.message);
  return data as T;
}

export function getKitchenDashboard(tenantId: string): Promise<KitchenDashboard> {
  return kitchenRpc<KitchenDashboard>(tenantId, "get_kitchen_dashboard");
}

export function createKitchenMenuItem(
  tenantId: string,
  params: { name: string; category: string; dietaryNotes?: string }
): Promise<string> {
  return kitchenRpc<string>(tenantId, "create_kitchen_menu_item", {
    p_name: params.name,
    p_category: params.category,
    p_dietary_notes: params.dietaryNotes || null,
  });
}

export function createKitchenRecipe(
  tenantId: string,
  params: {
    menuItemId: string;
    yieldServings: number;
    instructions: string;
    ingredients: Array<{ inventory_item_id: string; quantity_per_yield: number; notes?: string }>;
  }
): Promise<string> {
  return kitchenRpc<string>(tenantId, "create_kitchen_recipe", {
    p_menu_item_id: params.menuItemId,
    p_yield_servings: params.yieldServings,
    p_instructions: params.instructions,
    p_ingredients: params.ingredients,
  });
}

export function createKitchenMenuPlan(
  tenantId: string,
  params: { serviceDate: string; mealPeriod: string; notes?: string }
): Promise<string> {
  return kitchenRpc<string>(tenantId, "create_kitchen_menu_plan", {
    p_service_date: params.serviceDate,
    p_meal_period: params.mealPeriod,
    p_notes: params.notes || null,
  });
}

export function addKitchenMenuPlanItem(
  tenantId: string,
  params: { menuPlanId: string; menuItemId: string; recipeId: string; plannedServings: number }
): Promise<string> {
  return kitchenRpc<string>(tenantId, "add_kitchen_menu_plan_item", {
    p_menu_plan_id: params.menuPlanId,
    p_menu_item_id: params.menuItemId,
    p_recipe_id: params.recipeId,
    p_planned_servings: params.plannedServings,
  });
}

export function publishKitchenMenuPlan(tenantId: string, menuPlanId: string): Promise<string> {
  return kitchenRpc<string>(tenantId, "publish_kitchen_menu_plan", { p_menu_plan_id: menuPlanId });
}

export function recordKitchenProduction(
  tenantId: string,
  params: { menuPlanItemId: string; actualServings: number; wastageServings: number; notes?: string }
): Promise<string> {
  return kitchenRpc<string>(tenantId, "record_kitchen_production", {
    p_menu_plan_item_id: params.menuPlanItemId,
    p_actual_servings: params.actualServings,
    p_wastage_servings: params.wastageServings,
    p_notes: params.notes || null,
  });
}

export function recordKitchenSafetyCheck(
  tenantId: string,
  params: {
    checkType: string;
    location: string;
    passed: boolean;
    temperatureCelsius?: number;
    acceptableMinCelsius?: number;
    acceptableMaxCelsius?: number;
    findings?: string;
    correctiveAction?: string;
  }
): Promise<string> {
  return kitchenRpc<string>(tenantId, "record_kitchen_safety_check", {
    p_check_type: params.checkType,
    p_location: params.location,
    p_passed: params.passed,
    p_temperature_celsius: params.temperatureCelsius ?? null,
    p_acceptable_min_celsius: params.acceptableMinCelsius ?? null,
    p_acceptable_max_celsius: params.acceptableMaxCelsius ?? null,
    p_findings: params.findings || "",
    p_corrective_action: params.correctiveAction || null,
  });
}

export function completeKitchenCorrectiveAction(tenantId: string, checkId: string): Promise<string> {
  return kitchenRpc<string>(tenantId, "complete_kitchen_corrective_action", { p_check_id: checkId });
}

export function createKitchenMealEntitlement(
  tenantId: string,
  params: {
    studentId: string;
    validFrom: string;
    validUntil: string;
    mealPeriod: string;
    dailyServingLimit: number;
    reference: string;
  }
): Promise<string> {
  return kitchenRpc<string>(tenantId, "create_kitchen_meal_entitlement", {
    p_student_id: params.studentId,
    p_valid_from: params.validFrom,
    p_valid_until: params.validUntil,
    p_meal_period: params.mealPeriod,
    p_daily_serving_limit: params.dailyServingLimit,
    p_reference: params.reference,
  });
}

export function recordKitchenMealService(
  tenantId: string,
  params: { menuPlanItemId: string; studentId?: string; serviceDate: string; servings: number }
): Promise<string> {
  return kitchenRpc<string>(tenantId, "record_kitchen_meal_service", {
    p_menu_plan_item_id: params.menuPlanItemId,
    p_student_id: params.studentId || null,
    p_service_date: params.serviceDate,
    p_servings: params.servings,
  });
}
