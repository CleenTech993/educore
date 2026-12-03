-- ============================================================================
-- EduCore IMS — Migration 0017: First Institution Admin Approval & Staff Roles
-- ============================================================================

CREATE TABLE public.initial_institution_admin_approvals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.user_profiles(id) ON DELETE CASCADE,
  membership_id UUID NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by UUID REFERENCES public.user_profiles(id),
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  UNIQUE (tenant_id, user_id),
  UNIQUE (tenant_id, membership_id),
  FOREIGN KEY (tenant_id, membership_id)
    REFERENCES public.tenant_memberships(tenant_id, id) ON DELETE CASCADE
);

ALTER TABLE public.initial_institution_admin_approvals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "initial_admin_approval_read_candidate_or_platform"
  ON public.initial_institution_admin_approvals
  FOR SELECT USING (user_id = auth.uid() OR app_security.is_platform_admin());

CREATE POLICY "initial_admin_approval_platform_manage"
  ON public.initial_institution_admin_approvals
  FOR ALL USING (app_security.is_platform_admin())
  WITH CHECK (app_security.is_platform_admin());

GRANT SELECT ON public.initial_institution_admin_approvals TO authenticated;

CREATE OR REPLACE FUNCTION app_security.hold_first_principal_for_platform_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role_code TEXT;
  v_approval_status TEXT;
BEGIN
  IF NEW.status <> 'active' THEN
    RETURN NEW;
  END IF;

  SELECT code INTO v_role_code
  FROM public.tenant_roles
  WHERE tenant_id = NEW.tenant_id AND id = NEW.role_id;

  IF v_role_code <> 'principal' THEN
    RETURN NEW;
  END IF;

  SELECT status INTO v_approval_status
  FROM public.initial_institution_admin_approvals
  WHERE tenant_id = NEW.tenant_id AND user_id = NEW.user_id;

  IF v_approval_status = 'approved' OR EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenant_roles tr
      ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
    WHERE tm.tenant_id = NEW.tenant_id
      AND tm.status = 'active'
      AND tr.code = 'principal'
      AND tm.id <> NEW.id
  ) THEN
    RETURN NEW;
  END IF;

  NEW.status := 'invited';
  NEW.is_default := false;
  RETURN NEW;
END;
$$;

CREATE TRIGGER require_platform_approval_for_first_principal
  BEFORE INSERT OR UPDATE OF status ON public.tenant_memberships
  FOR EACH ROW
  EXECUTE FUNCTION app_security.hold_first_principal_for_platform_approval();

CREATE OR REPLACE FUNCTION app_security.queue_first_institution_admin()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_contact_user_id UUID;
  v_principal_role_id UUID;
BEGIN
  IF OLD.status = 'approved'
    OR NEW.status <> 'approved'
    OR NEW.provisioned_institution_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_contact_user_id
  FROM public.user_profiles
  WHERE LOWER(email) = LOWER(NEW.contact_email)
  LIMIT 1;

  IF v_contact_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_principal_role_id
  FROM public.tenant_roles
  WHERE tenant_id = NEW.provisioned_institution_id
    AND code = 'principal'
  LIMIT 1;

  IF v_principal_role_id IS NULL THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.tenant_memberships (
    tenant_id, user_id, role_id, status, is_default, invited_by
  ) VALUES (
    NEW.provisioned_institution_id, v_contact_user_id, v_principal_role_id,
    'invited', false, NEW.reviewed_by
  )
  ON CONFLICT (tenant_id, user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

CREATE TRIGGER queue_first_institution_admin_after_approval
  AFTER UPDATE OF status ON public.institution_applications
  FOR EACH ROW
  EXECUTE FUNCTION app_security.queue_first_institution_admin();

CREATE OR REPLACE FUNCTION public.bootstrap_super_admin_session()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_allowlisted RECORD;
  v_pending RECORD;
  v_is_admin BOOLEAN := false;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('is_platform_super_admin', false);
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  IF v_email IS NOT NULL THEN
    INSERT INTO public.user_profiles (id, email, full_name)
    VALUES (v_uid, LOWER(v_email), SPLIT_PART(v_email, '@', 1))
    ON CONFLICT (id) DO NOTHING;

    SELECT * INTO v_allowlisted
    FROM public.platform_super_admin_allowlist
    WHERE LOWER(email) = LOWER(v_email);

    IF FOUND THEN
      INSERT INTO public.platform_admins (
        user_id, role_title, can_provision_tenants, can_manage_billing, is_active
      ) VALUES (
        v_uid, v_allowlisted.role_title, true, true, true
      )
      ON CONFLICT (user_id) DO UPDATE
        SET is_active = true,
            can_provision_tenants = true,
            can_manage_billing = true;
    END IF;

    FOR v_pending IN
      SELECT * FROM public.pending_institution_principals
      WHERE LOWER(email) = LOWER(v_email) AND assigned_at IS NULL
    LOOP
      INSERT INTO public.tenant_memberships (tenant_id, user_id, role_id, status, is_default)
      VALUES (v_pending.tenant_id, v_uid, v_pending.role_id, 'active', true)
      ON CONFLICT (tenant_id, user_id) DO NOTHING;

      UPDATE public.pending_institution_principals
      SET assigned_at = now()
      WHERE id = v_pending.id;
    END LOOP;

    INSERT INTO public.initial_institution_admin_approvals (
      tenant_id, user_id, membership_id
    )
    SELECT tm.tenant_id, tm.user_id, tm.id
    FROM public.tenant_memberships tm
    JOIN public.tenant_roles tr
      ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
    WHERE tm.user_id = v_uid
      AND tm.status = 'invited'
      AND tr.code = 'principal'
      AND NOT EXISTS (
        SELECT 1
        FROM public.tenant_memberships active_tm
        JOIN public.tenant_roles active_tr
          ON active_tr.tenant_id = active_tm.tenant_id AND active_tr.id = active_tm.role_id
        WHERE active_tm.tenant_id = tm.tenant_id
          AND active_tm.status = 'active'
          AND active_tr.code = 'principal'
      )
    ON CONFLICT (tenant_id, user_id) DO NOTHING;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.platform_admins
    WHERE user_id = v_uid AND is_active = true
  ) INTO v_is_admin;

  RETURN jsonb_build_object(
    'is_platform_super_admin', v_is_admin,
    'email', v_email
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.bootstrap_super_admin_session() TO authenticated;

CREATE OR REPLACE FUNCTION public.approve_initial_institution_admin(p_approval_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_approval public.initial_institution_admin_approvals%ROWTYPE;
BEGIN
  IF NOT app_security.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Active Platform Super Admin privilege required.';
  END IF;

  SELECT * INTO v_approval
  FROM public.initial_institution_admin_approvals
  WHERE id = p_approval_id
  FOR UPDATE;

  IF NOT FOUND OR v_approval.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending initial administrator approval not found.';
  END IF;

  UPDATE public.initial_institution_admin_approvals
  SET status = 'approved', reviewed_by = v_actor, reviewed_at = now(), rejection_reason = NULL
  WHERE id = p_approval_id;

  UPDATE public.tenant_memberships
  SET status = 'active', is_default = true, updated_at = now()
  WHERE tenant_id = v_approval.tenant_id
    AND id = v_approval.membership_id
    AND user_id = v_approval.user_id
    AND status = 'invited';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The initial administrator membership is no longer pending.';
  END IF;

  UPDATE public.pending_institution_principals pip
  SET assigned_at = COALESCE(pip.assigned_at, now())
  FROM public.user_profiles up
  WHERE pip.tenant_id = v_approval.tenant_id
    AND LOWER(pip.email) = LOWER(up.email)
    AND up.id = v_approval.user_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code, entity_type, entity_id, new_values
  ) VALUES (
    NULL, v_actor, 'platform_super_admin', 'platform.initial_admin_approved',
    'platform', 'initial_institution_admin_approval', p_approval_id,
    jsonb_build_object('tenant_id', v_approval.tenant_id, 'user_id', v_approval.user_id)
  );

  RETURN jsonb_build_object('approved', true, 'tenant_id', v_approval.tenant_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.reject_initial_institution_admin(
  p_approval_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_approval public.initial_institution_admin_approvals%ROWTYPE;
BEGIN
  IF NOT app_security.is_platform_admin() THEN
    RAISE EXCEPTION 'Forbidden: Active Platform Super Admin privilege required.';
  END IF;

  SELECT * INTO v_approval
  FROM public.initial_institution_admin_approvals
  WHERE id = p_approval_id
  FOR UPDATE;

  IF NOT FOUND OR v_approval.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending initial administrator approval not found.';
  END IF;

  UPDATE public.initial_institution_admin_approvals
  SET status = 'rejected',
      reviewed_by = v_actor,
      reviewed_at = now(),
      rejection_reason = NULLIF(TRIM(p_reason), '')
  WHERE id = p_approval_id;

  UPDATE public.tenant_memberships
  SET status = 'revoked', updated_at = now()
  WHERE tenant_id = v_approval.tenant_id
    AND id = v_approval.membership_id
    AND user_id = v_approval.user_id
    AND status = 'invited';

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code, entity_type, entity_id, new_values, reason
  ) VALUES (
    NULL, v_actor, 'platform_super_admin', 'platform.initial_admin_rejected',
    'platform', 'initial_institution_admin_approval', p_approval_id,
    jsonb_build_object('tenant_id', v_approval.tenant_id, 'user_id', v_approval.user_id),
    NULLIF(TRIM(p_reason), '')
  );

  RETURN jsonb_build_object('rejected', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.approve_initial_institution_admin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reject_initial_institution_admin(UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_tenant_staff_for_admin(p_tenant_id UUID)
RETURNS TABLE (
  membership_id UUID,
  user_id UUID,
  email VARCHAR,
  full_name VARCHAR,
  role_id UUID,
  role_code VARCHAR,
  role_name VARCHAR,
  status membership_status
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.members.read')
    AND NOT app_security.has_permission(p_tenant_id, 'rbac.members.manage') THEN
    RAISE EXCEPTION 'Forbidden: Membership read permission required.';
  END IF;

  RETURN QUERY
  SELECT tm.id, tm.user_id, up.email, up.full_name, tm.role_id, tr.code, tr.name, tm.status
  FROM public.tenant_memberships tm
  JOIN public.user_profiles up ON up.id = tm.user_id
  JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  WHERE tm.tenant_id = p_tenant_id
    AND tm.status IN ('active', 'invited')
    AND tr.code <> 'principal'
  ORDER BY tr.hierarchy_level DESC, up.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_existing_staff_role(
  p_tenant_id UUID,
  p_email TEXT,
  p_role_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_actor_level INTEGER;
  v_actor_role TEXT;
  v_user_id UUID;
  v_selected_role_id UUID;
  v_role_code TEXT;
  v_role_name TEXT;
  v_role_level INTEGER;
  v_membership_id UUID;
  v_email TEXT := LOWER(TRIM(p_email));
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.members.manage') THEN
    RAISE EXCEPTION 'Forbidden: Membership management permission required.';
  END IF;

  SELECT tr.hierarchy_level, tr.code INTO v_actor_level, v_actor_role
  FROM public.tenant_memberships tm
  JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
  WHERE tm.tenant_id = p_tenant_id AND tm.user_id = v_actor AND tm.status = 'active'
  LIMIT 1;

  SELECT id, code, name, hierarchy_level INTO v_selected_role_id, v_role_code, v_role_name, v_role_level
  FROM public.tenant_roles
  WHERE tenant_id = p_tenant_id AND id = p_role_id;

  IF v_selected_role_id IS NULL THEN
    RAISE EXCEPTION 'The selected role does not belong to this institution.';
  END IF;

  IF v_role_code IN ('principal', 'student', 'guardian') THEN
    RAISE EXCEPTION 'This role cannot be assigned from staff management.';
  END IF;

  IF v_actor_level IS NULL OR v_role_level >= v_actor_level THEN
    RAISE EXCEPTION 'You can only assign roles below your own authority level.';
  END IF;

  SELECT up.id INTO v_user_id
  FROM public.user_profiles up
  JOIN auth.users au ON au.id = up.id
  WHERE LOWER(up.email) = v_email
    AND au.email_confirmed_at IS NOT NULL
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'No verified account exists for this email. Ask the staff member to create and confirm an account first.';
  END IF;

  IF v_user_id = v_actor THEN
    RAISE EXCEPTION 'You cannot change your own institution role.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenant_roles tr ON tr.tenant_id = tm.tenant_id AND tr.id = tm.role_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = v_user_id
      AND tm.status IN ('active', 'invited')
      AND tr.code IN ('student', 'guardian')
  ) THEN
    RAISE EXCEPTION 'Student and guardian memberships cannot be reassigned as staff.';
  END IF;

  INSERT INTO public.tenant_memberships (
    tenant_id, user_id, role_id, status, is_default, invited_by
  ) VALUES (
    p_tenant_id, v_user_id, p_role_id, 'active', false, v_actor
  )
  ON CONFLICT (tenant_id, user_id) DO UPDATE
    SET role_id = EXCLUDED.role_id,
        status = 'active',
        is_default = false,
        invited_by = EXCLUDED.invited_by,
        updated_at = now()
    WHERE public.tenant_memberships.status IN ('active', 'invited')
  RETURNING id INTO v_membership_id;

  IF v_membership_id IS NULL THEN
    RAISE EXCEPTION 'This staff account is suspended or revoked and cannot be reassigned.';
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code, entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, v_actor_role, 'rbac.staff_role_assigned',
    'core', 'tenant_membership', v_membership_id,
    jsonb_build_object('user_id', v_user_id, 'email', v_email, 'role_code', v_role_code, 'role_name', v_role_name),
    true
  );

  RETURN jsonb_build_object('membership_id', v_membership_id, 'email', v_email, 'role_code', v_role_code);
END;
$$;

GRANT EXECUTE ON FUNCTION public.list_tenant_staff_for_admin(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_existing_staff_role(UUID, TEXT, UUID) TO authenticated;
