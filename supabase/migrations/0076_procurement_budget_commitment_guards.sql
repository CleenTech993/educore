CREATE OR REPLACE FUNCTION app_security.validate_procurement_budget_commitment_transition()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_requisition_status VARCHAR(24);
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  SELECT requisition.status
  INTO v_requisition_status
  FROM public.purchase_requisitions requisition
  WHERE requisition.tenant_id = NEW.tenant_id
    AND requisition.budget_commitment_id = NEW.id
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF NEW.status IN ('approved', 'rejected')
     AND v_requisition_status IS DISTINCT FROM NEW.status THEN
    RAISE EXCEPTION 'A requisition budget commitment can only be approved or rejected by its procurement workflow.';
  END IF;
  IF NEW.status = 'spent' THEN
    RAISE EXCEPTION 'A procurement requisition commitment cannot be fulfilled as a journal; use Accounts Payable and release it after bill payment.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_procurement_budget_commitment_transition
  BEFORE UPDATE OF status ON public.finance_budget_commitments
  FOR EACH ROW
  EXECUTE FUNCTION app_security.validate_procurement_budget_commitment_transition();

REVOKE ALL ON FUNCTION app_security.validate_procurement_budget_commitment_transition() FROM PUBLIC, anon, authenticated;
