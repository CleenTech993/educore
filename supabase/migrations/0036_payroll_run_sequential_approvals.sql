ALTER TABLE public.payroll_runs
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE OR REPLACE FUNCTION app_security.calculate_kenya_payroll_components(
  p_basic_salary NUMERIC,
  p_allowances NUMERIC,
  p_other_deductions NUMERIC
)
RETURNS TABLE (
  gross_kes NUMERIC,
  paye_tax_kes NUMERIC,
  nssf_kes NUMERIC,
  sha_kes NUMERIC,
  housing_levy_kes NUMERIC,
  net_pay_kes NUMERIC
)
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_gross NUMERIC;
  v_nssf NUMERIC;
  v_sha NUMERIC;
  v_housing_levy NUMERIC;
  v_taxable NUMERIC;
  v_paye_raw NUMERIC;
  v_paye NUMERIC;
  v_net NUMERIC;
BEGIN
  IF p_basic_salary IS NULL
     OR p_allowances IS NULL
     OR p_other_deductions IS NULL
     OR p_basic_salary < 0
     OR p_allowances < 0
     OR p_other_deductions < 0 THEN
    RAISE EXCEPTION 'Payroll salary, allowances, and other deductions must be non-negative amounts.';
  END IF;

  v_gross := round(p_basic_salary + p_allowances, 2);
  v_nssf := least(v_gross * 0.06, 2160);
  v_sha := round(v_gross * 0.0275, 2);
  v_housing_levy := round(v_gross * 0.015, 2);
  v_taxable := greatest(v_gross - v_nssf, 0);

  IF v_taxable <= 24000 THEN
    v_paye_raw := v_taxable * 0.1;
  ELSIF v_taxable <= 32333 THEN
    v_paye_raw := 24000 * 0.1 + (v_taxable - 24000) * 0.25;
  ELSE
    v_paye_raw := 24000 * 0.1 + 8333 * 0.25 + (v_taxable - 32333) * 0.3;
  END IF;

  v_paye := greatest(round(v_paye_raw - 2400, 2), 0);
  v_net := round(v_gross - v_paye - v_nssf - v_sha - v_housing_levy - p_other_deductions, 2);

  IF v_net < 0 THEN
    RAISE EXCEPTION 'Other deductions cannot exceed the calculated net pay.';
  END IF;

  RETURN QUERY SELECT v_gross, v_paye, v_nssf, v_sha, v_housing_levy, v_net;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_hr_staff_profiles(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  user_id UUID,
  staff_number VARCHAR,
  department_id UUID,
  first_name VARCHAR,
  last_name VARCHAR,
  email VARCHAR,
  phone VARCHAR,
  job_title VARCHAR,
  employment_type VARCHAR,
  is_trainer BOOLEAN,
  basic_salary_kes NUMERIC,
  status VARCHAR
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.staff.read') THEN
    RAISE EXCEPTION 'Active hr.staff.read access is required.';
  END IF;

  IF app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    INSERT INTO public.audit_logs (
      tenant_id, actor_user_id, action, module_code, entity_type, new_values, is_sensitive_access
    ) VALUES (
      p_tenant_id,
      auth.uid(),
      'payroll.salary_records_viewed',
      'hr',
      'staff_profiles',
      jsonb_build_object('salary_included', true),
      true
    );
  END IF;

  RETURN QUERY
  SELECT
    staff.id,
    staff.tenant_id,
    staff.user_id,
    staff.staff_number,
    staff.department_id,
    staff.first_name,
    staff.last_name,
    staff.email,
    staff.phone,
    staff.job_title,
    staff.employment_type,
    staff.is_trainer,
    CASE
      WHEN app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN staff.basic_salary_kes
      ELSE NULL::NUMERIC
    END,
    staff.status
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
  ORDER BY staff.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_payroll_run(
  p_tenant_id UUID,
  p_payroll_month DATE
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_run_id UUID;
  v_staff RECORD;
  v_components RECORD;
  v_staff_count INTEGER := 0;
  v_total_gross NUMERIC(14, 2);
  v_total_net NUMERIC(14, 2);
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;
  IF p_payroll_month IS NULL
     OR date_trunc('month', p_payroll_month)::DATE <> p_payroll_month THEN
    RAISE EXCEPTION 'Select the first day of a payroll month.';
  END IF;

  INSERT INTO public.payroll_runs (tenant_id, payroll_month, status)
  VALUES (p_tenant_id, p_payroll_month, 'draft')
  RETURNING id INTO v_run_id;

  FOR v_staff IN
    SELECT staff.id, staff.basic_salary_kes
    FROM public.staff_profiles staff
    WHERE staff.tenant_id = p_tenant_id
      AND staff.status IN ('active', 'on_leave')
    ORDER BY staff.staff_number
  LOOP
    SELECT components.*
    INTO v_components
    FROM app_security.calculate_kenya_payroll_components(v_staff.basic_salary_kes, 0, 0) components;

    INSERT INTO public.payslips (
      tenant_id,
      payroll_run_id,
      staff_id,
      basic_salary_kes,
      allowances_kes,
      paye_tax_kes,
      nssf_kes,
      sha_kes,
      housing_levy_kes,
      other_deductions_kes,
      net_pay_kes
    ) VALUES (
      p_tenant_id,
      v_run_id,
      v_staff.id,
      v_staff.basic_salary_kes,
      0,
      v_components.paye_tax_kes,
      v_components.nssf_kes,
      v_components.sha_kes,
      v_components.housing_levy_kes,
      0,
      v_components.net_pay_kes
    );

    v_staff_count := v_staff_count + 1;
  END LOOP;

  IF v_staff_count = 0 THEN
    RAISE EXCEPTION 'No active or on-leave staff are available for this payroll run.';
  END IF;

  SELECT coalesce(sum(slip.basic_salary_kes + slip.allowances_kes), 0),
         coalesce(sum(slip.net_pay_kes), 0)
  INTO v_total_gross, v_total_net
  FROM public.payslips slip
  WHERE slip.tenant_id = p_tenant_id
    AND slip.payroll_run_id = v_run_id;

  UPDATE public.payroll_runs
  SET total_gross_kes = v_total_gross,
      total_net_kes = v_total_net,
      updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND id = v_run_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    'payroll.run_created',
    'hr',
    'payroll_run',
    v_run_id,
    jsonb_build_object(
      'payroll_month', p_payroll_month,
      'payslip_count', v_staff_count,
      'total_gross_kes', v_total_gross,
      'total_net_kes', v_total_net
    ),
    true
  );

  RETURN v_run_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_payroll_runs(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  payroll_month DATE,
  status VARCHAR,
  total_gross_kes NUMERIC,
  total_net_kes NUMERIC,
  approved_by UUID,
  created_at TIMESTAMPTZ,
  payslip_count BIGINT,
  workflow_request_status VARCHAR,
  current_step_name TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    auth.uid(),
    'payroll.runs_viewed',
    'hr',
    'payroll_runs',
    jsonb_build_object('tenant_id', p_tenant_id),
    true
  );

  RETURN QUERY
  SELECT
    run.id,
    run.tenant_id,
    run.payroll_month,
    run.status,
    run.total_gross_kes,
    run.total_net_kes,
    run.approved_by,
    run.created_at,
    (
      SELECT count(*)
      FROM public.payslips slip
      WHERE slip.tenant_id = run.tenant_id
        AND slip.payroll_run_id = run.id
    ),
    workflow_request.status,
    workflow_request.current_step_name
  FROM public.payroll_runs run
  LEFT JOIN LATERAL (
    SELECT
      request.status::VARCHAR AS status,
      (
        SELECT step.value->>'step_name'
        FROM jsonb_array_elements(request.step_snapshot) AS step(value)
        WHERE (step.value->>'step_order')::INTEGER = request.current_step_order
      ) AS current_step_name
    FROM public.institution_workflow_requests request
    JOIN public.institution_workflow_definitions workflow
      ON workflow.tenant_id = request.tenant_id
      AND workflow.id = request.workflow_id
      AND workflow.code = 'payroll_run_approval'
    WHERE request.tenant_id = run.tenant_id
      AND request.entity_type = 'payroll_run'
      AND request.entity_id = run.id
    ORDER BY request.submitted_at DESC, request.id DESC
    LIMIT 1
  ) workflow_request ON true
  WHERE run.tenant_id = p_tenant_id
  ORDER BY run.payroll_month DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.list_payroll_run_payslips(
  p_tenant_id UUID,
  p_payroll_run_id UUID
)
RETURNS TABLE (
  id UUID,
  payroll_run_id UUID,
  staff_id UUID,
  staff_number VARCHAR,
  first_name VARCHAR,
  last_name VARCHAR,
  basic_salary_kes NUMERIC,
  allowances_kes NUMERIC,
  paye_tax_kes NUMERIC,
  nssf_kes NUMERIC,
  sha_kes NUMERIC,
  housing_levy_kes NUMERIC,
  other_deductions_kes NUMERIC,
  net_pay_kes NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.payroll_runs run
    WHERE run.tenant_id = p_tenant_id
      AND run.id = p_payroll_run_id
  ) THEN
    RAISE EXCEPTION 'Payroll run not found in this institution.';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id, new_values,
    is_sensitive_access
  ) VALUES (
    p_tenant_id,
    auth.uid(),
    'payroll.payslips_viewed',
    'hr',
    'payroll_run',
    p_payroll_run_id,
    jsonb_build_object('access_type', 'payslip_list'),
    true
  );

  RETURN QUERY
  SELECT
    slip.id,
    slip.payroll_run_id,
    slip.staff_id,
    staff.staff_number,
    staff.first_name,
    staff.last_name,
    slip.basic_salary_kes,
    slip.allowances_kes,
    slip.paye_tax_kes,
    slip.nssf_kes,
    slip.sha_kes,
    slip.housing_levy_kes,
    slip.other_deductions_kes,
    slip.net_pay_kes
  FROM public.payslips slip
  JOIN public.staff_profiles staff
    ON staff.tenant_id = slip.tenant_id
    AND staff.id = slip.staff_id
  WHERE slip.tenant_id = p_tenant_id
    AND slip.payroll_run_id = p_payroll_run_id
  ORDER BY staff.staff_number;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_payroll_payslip_adjustments(
  p_tenant_id UUID,
  p_payslip_id UUID,
  p_allowances_kes NUMERIC,
  p_other_deductions_kes NUMERIC,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_slip public.payslips%ROWTYPE;
  v_run public.payroll_runs%ROWTYPE;
  v_components RECORD;
  v_reason TEXT := trim(coalesce(p_reason, ''));
  v_total_gross NUMERIC(14, 2);
  v_total_net NUMERIC(14, 2);
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;
  IF p_allowances_kes IS NULL OR p_other_deductions_kes IS NULL
     OR p_allowances_kes < 0 OR p_other_deductions_kes < 0
     OR p_allowances_kes > 9999999999.99 OR p_other_deductions_kes > 9999999999.99
     OR length(v_reason) < 3 OR length(v_reason) > 2000 THEN
    RAISE EXCEPTION 'Enter non-negative allowance/deduction amounts and a change reason between 3 and 2000 characters.';
  END IF;

  SELECT slip.*
  INTO v_slip
  FROM public.payslips slip
  WHERE slip.tenant_id = p_tenant_id
    AND slip.id = p_payslip_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payslip not found in this institution.';
  END IF;

  SELECT run.*
  INTO v_run
  FROM public.payroll_runs run
  WHERE run.tenant_id = p_tenant_id
    AND run.id = v_slip.payroll_run_id
  FOR UPDATE;

  IF NOT FOUND OR v_run.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft payroll runs can be adjusted.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = p_tenant_id
      AND request.entity_type = 'payroll_run'
      AND request.entity_id = v_run.id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Payslip adjustments are blocked while the payroll run is awaiting approval.';
  END IF;

  SELECT components.*
  INTO v_components
  FROM app_security.calculate_kenya_payroll_components(
    v_slip.basic_salary_kes,
    p_allowances_kes,
    p_other_deductions_kes
  ) components;

  UPDATE public.payslips
  SET allowances_kes = p_allowances_kes,
      paye_tax_kes = v_components.paye_tax_kes,
      nssf_kes = v_components.nssf_kes,
      sha_kes = v_components.sha_kes,
      housing_levy_kes = v_components.housing_levy_kes,
      other_deductions_kes = p_other_deductions_kes,
      net_pay_kes = v_components.net_pay_kes
  WHERE tenant_id = p_tenant_id
    AND id = v_slip.id;

  SELECT coalesce(sum(slip.basic_salary_kes + slip.allowances_kes), 0),
         coalesce(sum(slip.net_pay_kes), 0)
  INTO v_total_gross, v_total_net
  FROM public.payslips slip
  WHERE slip.tenant_id = p_tenant_id
    AND slip.payroll_run_id = v_run.id;

  UPDATE public.payroll_runs
  SET total_gross_kes = v_total_gross,
      total_net_kes = v_total_net,
      updated_at = now()
  WHERE tenant_id = p_tenant_id
    AND id = v_run.id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    p_tenant_id,
    v_actor,
    'payroll.payslip_adjusted',
    'hr',
    'payslip',
    v_slip.id,
    jsonb_build_object(
      'allowances_kes', v_slip.allowances_kes,
      'other_deductions_kes', v_slip.other_deductions_kes,
      'net_pay_kes', v_slip.net_pay_kes
    ),
    jsonb_build_object(
      'allowances_kes', p_allowances_kes,
      'other_deductions_kes', p_other_deductions_kes,
      'net_pay_kes', v_components.net_pay_kes
    ),
    v_reason,
    true
  );
END;
$$;

CREATE OR REPLACE FUNCTION app_security.validate_payroll_run_workflow_link()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workflow_code TEXT;
  v_request_permission_code TEXT;
  v_final_step_permission TEXT;
  v_run public.payroll_runs%ROWTYPE;
BEGIN
  IF NEW.entity_type <> 'payroll_run' THEN
    RETURN NEW;
  END IF;
  IF NEW.entity_id IS NULL THEN
    RAISE EXCEPTION 'A payroll approval workflow must reference a payroll run.';
  END IF;

  SELECT
    workflow.code,
    workflow.request_permission_code,
    (
      SELECT step.value->>'permission_code'
      FROM jsonb_array_elements(workflow.steps) AS step(value)
      ORDER BY (step.value->>'step_order')::INTEGER DESC
      LIMIT 1
    )
  INTO v_workflow_code, v_request_permission_code, v_final_step_permission
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = NEW.tenant_id
    AND workflow.id = NEW.workflow_id
    AND workflow.is_active;

  IF v_workflow_code IS DISTINCT FROM 'payroll_run_approval'
     OR v_request_permission_code IS DISTINCT FROM 'hr.payroll.manage'
     OR v_final_step_permission IS DISTINCT FROM 'hr.payroll.manage' THEN
    RAISE EXCEPTION 'Payroll approval requires a payroll_run_approval workflow with hr.payroll.manage submission and final-step permissions.';
  END IF;

  SELECT run.*
  INTO v_run
  FROM public.payroll_runs run
  WHERE run.tenant_id = NEW.tenant_id
    AND run.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND OR v_run.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft payroll runs can be submitted for approval.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.payslips slip
    WHERE slip.tenant_id = NEW.tenant_id
      AND slip.payroll_run_id = NEW.entity_id
  ) THEN
    RAISE EXCEPTION 'A payroll run must contain payslips before approval.';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.institution_workflow_requests request
    WHERE request.tenant_id = NEW.tenant_id
      AND request.entity_type = 'payroll_run'
      AND request.entity_id = NEW.entity_id
      AND request.status = 'pending'
  ) THEN
    RAISE EXCEPTION 'This payroll run already has an approval request in progress.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_payroll_run_workflow_link
  BEFORE INSERT ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_payroll_run_workflow_link();

CREATE OR REPLACE FUNCTION app_security.apply_payroll_run_workflow_decision()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_decider UUID;
  v_comment TEXT;
  v_run public.payroll_runs%ROWTYPE;
  v_new_status VARCHAR(24);
BEGIN
  IF NEW.entity_type <> 'payroll_run'
     OR OLD.status <> 'pending'
     OR NEW.status NOT IN ('approved', 'rejected') THEN
    RETURN NEW;
  END IF;

  SELECT workflow_action.actor_user_id, workflow_action.comment
  INTO v_decider, v_comment
  FROM public.institution_workflow_actions workflow_action
  WHERE workflow_action.tenant_id = NEW.tenant_id
    AND workflow_action.request_id = NEW.id
    AND workflow_action.decision = NEW.status
  ORDER BY workflow_action.step_order DESC, workflow_action.acted_at DESC
  LIMIT 1;

  IF v_decider IS NULL THEN
    RAISE EXCEPTION 'A completed payroll workflow must have a matching final decision.';
  END IF;

  SELECT run.*
  INTO v_run
  FROM public.payroll_runs run
  WHERE run.tenant_id = NEW.tenant_id
    AND run.id = NEW.entity_id
  FOR UPDATE;

  IF NOT FOUND OR v_run.status <> 'draft' THEN
    RAISE EXCEPTION 'The linked payroll run is no longer awaiting approval.';
  END IF;

  v_new_status := CASE WHEN NEW.status = 'approved' THEN 'approved' ELSE 'draft' END;

  UPDATE public.payroll_runs
  SET status = v_new_status,
      approved_by = CASE WHEN NEW.status = 'approved' THEN v_decider ELSE NULL END,
      updated_at = now()
  WHERE tenant_id = NEW.tenant_id
    AND id = NEW.entity_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, action, module_code, entity_type, entity_id,
    old_values, new_values, reason, is_sensitive_access
  ) VALUES (
    NEW.tenant_id,
    v_decider,
    CASE WHEN NEW.status = 'approved' THEN 'payroll.run_approved' ELSE 'payroll.run_returned' END,
    'hr',
    'payroll_run',
    NEW.entity_id,
    jsonb_build_object(
      'status', v_run.status,
      'total_gross_kes', v_run.total_gross_kes,
      'total_net_kes', v_run.total_net_kes
    ),
    jsonb_build_object(
      'status', v_new_status,
      'workflow_request_id', NEW.id
    ),
    v_comment,
    true
  );

  RETURN NEW;
END;
$$;

CREATE TRIGGER apply_payroll_run_workflow_decision
  AFTER UPDATE OF status ON public.institution_workflow_requests
  FOR EACH ROW
  EXECUTE FUNCTION app_security.apply_payroll_run_workflow_decision();

CREATE OR REPLACE FUNCTION public.submit_payroll_run_for_approval(
  p_tenant_id UUID,
  p_payroll_run_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_run public.payroll_runs%ROWTYPE;
  v_workflow public.institution_workflow_definitions%ROWTYPE;
  v_final_step_permission TEXT;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentication is required.';
  END IF;
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'hr')
     OR NOT app_security.has_permission(p_tenant_id, 'hr.payroll.manage') THEN
    RAISE EXCEPTION 'Active hr.payroll.manage access is required.';
  END IF;

  SELECT run.*
  INTO v_run
  FROM public.payroll_runs run
  WHERE run.tenant_id = p_tenant_id
    AND run.id = p_payroll_run_id
  FOR UPDATE;

  IF NOT FOUND OR v_run.status <> 'draft' THEN
    RAISE EXCEPTION 'Only draft payroll runs can be submitted for approval.';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.payslips slip
    WHERE slip.tenant_id = p_tenant_id
      AND slip.payroll_run_id = p_payroll_run_id
  ) THEN
    RAISE EXCEPTION 'A payroll run must contain payslips before approval.';
  END IF;

  SELECT workflow.*
  INTO v_workflow
  FROM public.institution_workflow_definitions workflow
  WHERE workflow.tenant_id = p_tenant_id
    AND workflow.code = 'payroll_run_approval'
    AND workflow.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Configure an active workflow with code payroll_run_approval before submitting payroll runs.';
  END IF;
  IF v_workflow.request_permission_code <> 'hr.payroll.manage' THEN
    RAISE EXCEPTION 'The payroll_run_approval workflow must use hr.payroll.manage as its submission permission.';
  END IF;

  SELECT step.value->>'permission_code'
  INTO v_final_step_permission
  FROM jsonb_array_elements(v_workflow.steps) AS step(value)
  ORDER BY (step.value->>'step_order')::INTEGER DESC
  LIMIT 1;

  IF v_final_step_permission <> 'hr.payroll.manage' THEN
    RAISE EXCEPTION 'The final payroll approval step must require hr.payroll.manage.';
  END IF;

  RETURN public.create_institution_workflow_request(
    p_tenant_id,
    v_workflow.id,
    format('Payroll approval - %s', to_char(v_run.payroll_month, 'YYYY-MM')),
    format('Review the payroll run for %s. Payslip and salary amounts are not included in this request.', to_char(v_run.payroll_month, 'YYYY-MM')),
    'payroll_run',
    v_run.id
  );
END;
$$;

REVOKE SELECT ON TABLE public.staff_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT (
  id, tenant_id, user_id, staff_number, department_id, campus_id,
  first_name, last_name, email, phone, photo_url, job_title, employment_type,
  hire_date, national_id, kra_pin, nssf_number, sha_nhif_number, qualifications,
  is_trainer, status, created_at
) ON TABLE public.staff_profiles TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.payroll_runs, public.payslips
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION app_security.calculate_kenya_payroll_components(NUMERIC, NUMERIC, NUMERIC)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.validate_payroll_run_workflow_link()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.apply_payroll_run_workflow_decision()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.list_hr_staff_profiles(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_payroll_run(UUID, DATE) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_payroll_runs(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_payroll_run_payslips(UUID, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_payroll_payslip_adjustments(UUID, UUID, NUMERIC, NUMERIC, TEXT)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.submit_payroll_run_for_approval(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_hr_staff_profiles(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_payroll_run(UUID, DATE) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_payroll_runs(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_payroll_run_payslips(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_payroll_payslip_adjustments(UUID, UUID, NUMERIC, NUMERIC, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_payroll_run_for_approval(UUID, UUID) TO authenticated;
