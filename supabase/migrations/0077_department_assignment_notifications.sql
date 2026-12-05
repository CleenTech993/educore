CREATE OR REPLACE FUNCTION app_security.notify_department_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient UUID;
  v_subject TEXT;
  v_entity TEXT;
  v_due_date DATE;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.assigned_assignment_id IS NOT DISTINCT FROM OLD.assigned_assignment_id
       AND NEW.due_date IS NOT DISTINCT FROM OLD.due_date THEN
      RETURN NEW;
    END IF;
  END IF;

  IF NEW.assigned_assignment_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT staff.user_id
  INTO v_recipient
  FROM public.department_staff_assignments assignment
  JOIN public.staff_profiles staff
    ON staff.tenant_id = assignment.tenant_id AND staff.id = assignment.staff_id
  WHERE assignment.tenant_id = NEW.tenant_id
    AND assignment.department_id = NEW.department_id
    AND assignment.id = NEW.assigned_assignment_id
    AND assignment.ends_on IS NULL
    AND staff.user_id IS NOT NULL;
  IF v_recipient IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'department_work_plan_tasks' THEN
    v_subject := 'Department work-plan task assigned';
    v_entity := 'work-plan task';
  ELSE
    v_subject := 'Department meeting action assigned';
    v_entity := 'meeting action';
  END IF;
  v_due_date := NEW.due_date;

  INSERT INTO public.notifications_queue (
    tenant_id, recipient_user_id, channel, subject, body
  ) VALUES (
    NEW.tenant_id,
    v_recipient,
    'in_app',
    v_subject,
    'You have been assigned a departmental ' || v_entity || ': ' || NEW.title
      || CASE WHEN v_due_date IS NULL THEN '.' ELSE '. Due date: ' || v_due_date::TEXT || '.' END
  );
  RETURN NEW;
END;
$$;

CREATE TRIGGER department_meeting_action_assignment_notification
  AFTER INSERT OR UPDATE OF assigned_assignment_id, due_date
  ON public.department_meeting_actions
  FOR EACH ROW
  EXECUTE FUNCTION app_security.notify_department_assignment();

CREATE TRIGGER department_work_plan_task_assignment_notification
  AFTER INSERT OR UPDATE OF assigned_assignment_id, due_date
  ON public.department_work_plan_tasks
  FOR EACH ROW
  EXECUTE FUNCTION app_security.notify_department_assignment();

REVOKE ALL ON FUNCTION app_security.notify_department_assignment() FROM PUBLIC, anon, authenticated;
