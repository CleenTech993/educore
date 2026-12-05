CREATE OR REPLACE FUNCTION public.list_department_workspaces(p_tenant_id UUID)
RETURNS TABLE (
  department_id UUID,
  tenant_id UUID,
  code VARCHAR,
  name VARCHAR,
  description TEXT,
  logo_url TEXT,
  location TEXT,
  official_email VARCHAR,
  telephone VARCHAR,
  established_on DATE,
  mission TEXT,
  objectives JSONB,
  responsibilities TEXT,
  is_active BOOLEAN,
  category_id UUID,
  category_name VARCHAR,
  campus_id UUID,
  campus_name VARCHAR,
  hod_user_id UUID,
  total_students BIGINT,
  active_students BIGINT,
  new_students_30_days BIGINT,
  total_programmes BIGINT,
  active_classes BIGINT,
  staff_count BIGINT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions') THEN
    RAISE EXCEPTION 'Active institution membership is required.';
  END IF;

  RETURN QUERY
  SELECT department.id,
         department.tenant_id,
         department.code,
         department.name,
         department.description,
         department.logo_url,
         department.location,
         department.official_email,
         department.telephone,
         department.established_on,
         department.mission,
         department.objectives,
         department.responsibilities,
         department.is_active,
         department.category_id,
         category.name,
         department.campus_id,
         campus.name,
         department.hod_user_id,
         (SELECT count(*) FROM public.students student
          WHERE student.tenant_id = department.tenant_id
            AND student.department_id = department.id),
         (SELECT count(*) FROM public.students student
          WHERE student.tenant_id = department.tenant_id
            AND student.department_id = department.id
            AND student.status = 'active'),
         (SELECT count(*) FROM public.students student
          WHERE student.tenant_id = department.tenant_id
            AND student.department_id = department.id
            AND student.admission_date >= CURRENT_DATE - 30),
         (SELECT count(*) FROM public.programmes programme
          WHERE programme.tenant_id = department.tenant_id
            AND programme.department_id = department.id
            AND programme.is_active),
         (SELECT count(*) FROM public.class_cohorts cohort
          JOIN public.programmes programme
            ON programme.tenant_id = cohort.tenant_id AND programme.id = cohort.programme_id
          WHERE cohort.tenant_id = department.tenant_id
            AND programme.department_id = department.id
            AND cohort.is_active),
         (SELECT count(DISTINCT staff.id)
          FROM public.staff_profiles staff
          LEFT JOIN public.department_staff_assignments assignment
            ON assignment.tenant_id = staff.tenant_id
           AND assignment.staff_id = staff.id
           AND assignment.department_id = department.id
           AND assignment.ends_on IS NULL
          WHERE staff.tenant_id = department.tenant_id
            AND staff.status = 'active'
            AND (staff.department_id = department.id OR assignment.id IS NOT NULL))
  FROM public.departments department
  LEFT JOIN public.department_categories category
    ON category.tenant_id = department.tenant_id AND category.id = department.category_id
  LEFT JOIN public.campuses campus
    ON campus.tenant_id = department.tenant_id AND campus.id = department.campus_id
  WHERE department.tenant_id = p_tenant_id
    AND (
      app_security.has_department_access(p_tenant_id, department.id, 'departments.view')
      OR app_security.has_department_access(p_tenant_id, department.id, 'departments.manage_reports')
      OR app_security.is_hod_for_department(p_tenant_id, department.id)
    )
  ORDER BY department.name;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_department_report_workspace(
  p_tenant_id UUID,
  p_department_id UUID,
  p_from_date DATE,
  p_to_date DATE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_department RECORD;
  v_can_budget BOOLEAN;
  v_can_procurement BOOLEAN;
  v_can_assets BOOLEAN;
  v_allocation_total NUMERIC(14, 2) := 0;
  v_actual_spend NUMERIC(14, 2) := 0;
  v_committed_total NUMERIC(14, 2) := 0;
BEGIN
  IF NOT app_security.is_tenant_member(p_tenant_id)
     OR NOT app_security.is_module_enabled(p_tenant_id, 'institutions')
     OR NOT app_security.has_department_access(p_tenant_id, p_department_id, 'departments.manage_reports') THEN
    RAISE EXCEPTION 'Authorized department report access is required.';
  END IF;
  IF p_from_date IS NULL OR p_to_date IS NULL OR p_from_date > p_to_date THEN
    RAISE EXCEPTION 'Choose a valid report date range.';
  END IF;

  SELECT department.code, department.name
  INTO v_department
  FROM public.departments department
  WHERE department.tenant_id = p_tenant_id
    AND department.id = p_department_id
    AND department.is_active;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The active department is unavailable.';
  END IF;

  v_can_budget :=
    app_security.has_department_access(p_tenant_id, p_department_id, 'departments.view_budget')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'departments.submit_budget')
    OR app_security.has_permission(p_tenant_id, 'finance.accounting.manage');
  v_can_procurement :=
    app_security.has_department_access(p_tenant_id, p_department_id, 'departments.submit_requisitions')
    OR app_security.has_permission(p_tenant_id, 'inventory.manage');
  v_can_assets :=
    app_security.has_department_access(p_tenant_id, p_department_id, 'departments.view_assets')
    OR app_security.has_department_access(p_tenant_id, p_department_id, 'departments.request_asset_transfer')
    OR app_security.has_permission(p_tenant_id, 'inventory.manage');

  IF v_can_budget AND app_security.is_module_enabled(p_tenant_id, 'finance') THEN
    SELECT COALESCE(sum(budget.allocated_amount_kes), 0)
    INTO v_allocation_total
    FROM public.finance_budget_lines budget
    JOIN public.financial_years year
      ON year.tenant_id = budget.tenant_id AND year.id = budget.financial_year_id
    WHERE budget.tenant_id = p_tenant_id
      AND budget.department_id = p_department_id
      AND year.starts_on <= p_to_date
      AND year.ends_on >= p_from_date;

    SELECT COALESCE(sum(line.debit_kes - line.credit_kes), 0)
    INTO v_actual_spend
    FROM public.journal_lines line
    JOIN public.journal_entries entry
      ON entry.tenant_id = line.tenant_id AND entry.id = line.journal_entry_id
    JOIN public.finance_budget_lines budget
      ON budget.tenant_id = line.tenant_id
     AND budget.department_id = p_department_id
     AND budget.account_id = line.account_id
    JOIN public.financial_years year
      ON year.tenant_id = budget.tenant_id AND year.id = budget.financial_year_id
    WHERE line.tenant_id = p_tenant_id
      AND line.department_id = p_department_id
      AND entry.is_posted
      AND entry.entry_date <= p_to_date
      AND entry.entry_date BETWEEN year.starts_on AND year.ends_on;

    SELECT COALESCE(sum(commitment.amount_kes), 0)
    INTO v_committed_total
    FROM public.finance_budget_commitments commitment
    JOIN public.finance_budget_lines budget
      ON budget.tenant_id = commitment.tenant_id
     AND budget.id = commitment.budget_line_id
    JOIN public.financial_years year
      ON year.tenant_id = budget.tenant_id AND year.id = budget.financial_year_id
    WHERE commitment.tenant_id = p_tenant_id
      AND budget.department_id = p_department_id
      AND commitment.status IN ('pending', 'approved')
      AND year.starts_on <= p_to_date
      AND year.ends_on >= p_from_date;
  END IF;

  RETURN jsonb_build_object(
    'department', jsonb_build_object('code', v_department.code, 'name', v_department.name),
    'from_date', p_from_date,
    'to_date', p_to_date,
    'operations', jsonb_build_object(
      'meetings_total', (
        SELECT count(*) FROM public.department_meetings meeting
        WHERE meeting.tenant_id = p_tenant_id AND meeting.department_id = p_department_id
          AND meeting.scheduled_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'meetings_completed', (
        SELECT count(*) FROM public.department_meetings meeting
        WHERE meeting.tenant_id = p_tenant_id AND meeting.department_id = p_department_id
          AND meeting.status = 'completed'
          AND meeting.scheduled_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'actions_open', (
        SELECT count(*) FROM public.department_meeting_actions action
        WHERE action.tenant_id = p_tenant_id AND action.department_id = p_department_id
          AND action.created_at::DATE BETWEEN p_from_date AND p_to_date
          AND action.status IN ('open', 'in_progress')
      ),
      'actions_overdue', (
        SELECT count(*) FROM public.department_meeting_actions action
        WHERE action.tenant_id = p_tenant_id AND action.department_id = p_department_id
          AND action.due_date < CURRENT_DATE AND action.status IN ('open', 'in_progress')
      ),
      'work_plans_total', (
        SELECT count(*) FROM public.department_work_plans plan
        WHERE plan.tenant_id = p_tenant_id AND plan.department_id = p_department_id
          AND plan.created_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'work_plans_active', (
        SELECT count(*) FROM public.department_work_plans plan
        WHERE plan.tenant_id = p_tenant_id AND plan.department_id = p_department_id
          AND plan.status IN ('approved', 'in_progress')
          AND plan.starts_on <= p_to_date AND plan.ends_on >= p_from_date
      ),
      'tasks_total', (
        SELECT count(*) FROM public.department_work_plan_tasks task
        WHERE task.tenant_id = p_tenant_id AND task.department_id = p_department_id
          AND task.created_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'tasks_completed', (
        SELECT count(*) FROM public.department_work_plan_tasks task
        WHERE task.tenant_id = p_tenant_id AND task.department_id = p_department_id
          AND task.status = 'completed'
          AND task.created_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'quality_reviews', (
        SELECT count(*) FROM public.department_quality_reviews review
        WHERE review.tenant_id = p_tenant_id AND review.department_id = p_department_id
          AND review.review_date BETWEEN p_from_date AND p_to_date
      ),
      'quality_findings_open', (
        SELECT count(*) FROM public.department_quality_findings finding
        WHERE finding.tenant_id = p_tenant_id AND finding.department_id = p_department_id
          AND finding.created_at::DATE BETWEEN p_from_date AND p_to_date
          AND finding.status IN ('open', 'in_progress')
      ),
      'quality_findings_overdue', (
        SELECT count(*) FROM public.department_quality_findings finding
        WHERE finding.tenant_id = p_tenant_id AND finding.department_id = p_department_id
          AND finding.due_date < CURRENT_DATE
          AND finding.status IN ('open', 'in_progress')
      ),
      'documents_uploaded', (
        SELECT count(*) FROM public.department_documents document
        WHERE document.tenant_id = p_tenant_id AND document.department_id = p_department_id
          AND document.is_current
          AND document.uploaded_at::DATE BETWEEN p_from_date AND p_to_date
      )
    ),
    'finance', CASE WHEN v_can_budget AND app_security.is_module_enabled(p_tenant_id, 'finance') THEN jsonb_build_object(
      'allocation_total_kes', v_allocation_total,
      'actual_spend_kes', v_actual_spend,
      'committed_total_kes', v_committed_total,
      'available_budget_kes', v_allocation_total - v_actual_spend - v_committed_total,
      'budget_requests', (
        SELECT count(*) FROM public.department_budget_requests request
        WHERE request.tenant_id = p_tenant_id AND request.department_id = p_department_id
          AND request.created_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'budget_requests_pending', (
        SELECT count(*) FROM public.department_budget_requests request
        WHERE request.tenant_id = p_tenant_id AND request.department_id = p_department_id
          AND request.status = 'pending'
          AND request.created_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'budget_requests_amount_kes', COALESCE((
        SELECT sum(request.proposed_amount_kes)
        FROM public.department_budget_requests request
        WHERE request.tenant_id = p_tenant_id AND request.department_id = p_department_id
          AND request.created_at::DATE BETWEEN p_from_date AND p_to_date
      ), 0)
    ) ELSE NULL END,
    'procurement', CASE WHEN v_can_procurement AND app_security.is_module_enabled(p_tenant_id, 'inventory') THEN jsonb_build_object(
      'requisitions_total', (
        SELECT count(*) FROM public.purchase_requisitions requisition
        WHERE requisition.tenant_id = p_tenant_id AND requisition.department_id = p_department_id
          AND requisition.created_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'requisitions_pending', (
        SELECT count(*) FROM public.purchase_requisitions requisition
        WHERE requisition.tenant_id = p_tenant_id AND requisition.department_id = p_department_id
          AND requisition.status = 'pending'
          AND requisition.created_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'requisition_value_kes', COALESCE((
        SELECT sum(requisition.estimated_total_kes)
        FROM public.purchase_requisitions requisition
        WHERE requisition.tenant_id = p_tenant_id AND requisition.department_id = p_department_id
          AND requisition.created_at::DATE BETWEEN p_from_date AND p_to_date
      ), 0)
    ) ELSE NULL END,
    'assets', CASE WHEN v_can_assets AND app_security.is_module_enabled(p_tenant_id, 'inventory') THEN jsonb_build_object(
      'assigned_inventory_items', (
        SELECT count(*) FROM public.inventory_items item
        JOIN public.facilities facility
          ON facility.tenant_id = item.tenant_id AND facility.id = item.facility_id
        WHERE item.tenant_id = p_tenant_id AND facility.department_id = p_department_id
      ),
      'asset_requests_total', (
        SELECT count(*) FROM public.department_asset_requests request
        WHERE request.tenant_id = p_tenant_id AND request.department_id = p_department_id
          AND request.created_at::DATE BETWEEN p_from_date AND p_to_date
      ),
      'asset_requests_open', (
        SELECT count(*) FROM public.department_asset_requests request
        WHERE request.tenant_id = p_tenant_id AND request.department_id = p_department_id
          AND request.status IN ('pending', 'approved', 'in_progress')
          AND request.created_at::DATE BETWEEN p_from_date AND p_to_date
      )
    ) ELSE NULL END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_department_report_workspace(UUID, UUID, DATE, DATE) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_department_report_workspace(UUID, UUID, DATE, DATE) TO authenticated;
