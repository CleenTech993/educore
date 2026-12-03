-- Backfill first-admin approval requests for application contacts whose
-- Principal memberships were provisioned before migration 0017.
WITH eligible_memberships AS (
  SELECT DISTINCT ON (tm.tenant_id, tm.user_id)
    tm.id AS membership_id,
    tm.tenant_id,
    tm.user_id
  FROM public.tenant_memberships tm
  JOIN public.tenant_roles tr
    ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  JOIN public.user_profiles up
    ON up.id = tm.user_id
  JOIN public.institution_applications ia
    ON ia.provisioned_institution_id = tm.tenant_id
   AND LOWER(TRIM(ia.contact_email)) = LOWER(TRIM(up.email))
  WHERE ia.status = 'approved'
    AND tm.status = 'active'
    AND tr.code = 'principal'
    AND NOT EXISTS (
      SELECT 1
      FROM public.initial_institution_admin_approvals existing
      WHERE existing.tenant_id = tm.tenant_id
        AND existing.user_id = tm.user_id
    )
  ORDER BY tm.tenant_id, tm.user_id, ia.reviewed_at DESC NULLS LAST, ia.created_at DESC
),
held_memberships AS (
  UPDATE public.tenant_memberships tm
  SET status = 'invited',
      is_default = false,
      updated_at = now()
  FROM eligible_memberships eligible
  WHERE tm.id = eligible.membership_id
  RETURNING tm.id AS membership_id, tm.tenant_id, tm.user_id
)
INSERT INTO public.initial_institution_admin_approvals (
  tenant_id,
  user_id,
  membership_id
)
SELECT tenant_id, user_id, membership_id
FROM held_memberships
ON CONFLICT (tenant_id, user_id) DO NOTHING;
