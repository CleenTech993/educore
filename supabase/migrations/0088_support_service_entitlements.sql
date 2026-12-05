-- Enable the new operational modules for professional and enterprise plans.
UPDATE public.subscription_plans plan
SET included_modules = (
  SELECT array_agg(module_code ORDER BY module_code)
  FROM (
    SELECT DISTINCT unnest(
      plan.included_modules || ARRAY['kitchen', 'events', 'utilities', 'printing', 'sports', 'farm']::TEXT[]
    ) AS module_code
  ) modules
)
WHERE plan.code IN ('professional', 'enterprise');

INSERT INTO public.tenant_module_entitlements (tenant_id, module_code, is_enabled)
SELECT DISTINCT subscription.tenant_id, module_code, true
FROM public.tenant_subscriptions subscription
JOIN public.subscription_plans plan ON plan.id = subscription.plan_id
CROSS JOIN LATERAL unnest(plan.included_modules) AS module_code
WHERE subscription.status IN ('active', 'trial', 'grace_period')
  AND module_code IN ('kitchen', 'events', 'utilities', 'printing', 'sports', 'farm')
ON CONFLICT (tenant_id, module_code) DO NOTHING;

INSERT INTO public.tenant_roles (tenant_id, code, name, is_system, hierarchy_level)
SELECT institution.id, role.code, role.name, true, role.hierarchy_level
FROM public.institutions institution
CROSS JOIN (VALUES
  ('kitchen_manager', 'Kitchen & Catering Manager', 50),
  ('cleaning_supervisor', 'Cleaning Supervisor', 45),
  ('laundry_manager', 'Laundry Manager', 45),
  ('security_officer', 'Security Operations Officer', 45),
  ('health_unit_officer', 'Health Unit Officer', 45),
  ('events_coordinator', 'Events & Conference Coordinator', 55),
  ('utilities_manager', 'Utilities Manager', 55),
  ('printing_officer', 'Printing & Reprographics Officer', 50)
) AS role(code, name, hierarchy_level)
ON CONFLICT (tenant_id, code) DO NOTHING;

WITH role_permission_map(role_code, permission_code) AS (
  VALUES
    ('kitchen_manager', 'kitchen.view'),
    ('kitchen_manager', 'kitchen.manage'),
    ('kitchen_manager', 'inventory.manage'),
    ('cleaning_supervisor', 'cleaning.manage'),
    ('laundry_manager', 'laundry.manage'),
    ('security_officer', 'security.operations.manage'),
    ('health_unit_officer', 'health.records.manage'),
    ('events_coordinator', 'events.view'),
    ('events_coordinator', 'events.proposals.submit'),
    ('events_coordinator', 'events.venues.manage'),
    ('events_coordinator', 'events.operations.manage'),
    ('events_coordinator', 'events.reports.view'),
    ('utilities_manager', 'utilities.view'),
    ('utilities_manager', 'utilities.manage'),
    ('utilities_manager', 'utilities.readings.record'),
    ('utilities_manager', 'utilities.reports.view'),
    ('printing_officer', 'printing.view'),
    ('printing_officer', 'printing.jobs.manage'),
    ('printing_officer', 'printing.reports.view')
)
INSERT INTO public.tenant_role_permissions (tenant_id, role_id, permission_id)
SELECT role.tenant_id, role.id, permission.id
FROM public.tenant_roles role
JOIN role_permission_map mapped ON mapped.role_code = role.code
JOIN public.permissions permission ON permission.code = mapped.permission_code
ON CONFLICT (tenant_id, role_id, permission_id) DO NOTHING;
