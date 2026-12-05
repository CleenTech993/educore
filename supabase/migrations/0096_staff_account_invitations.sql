CREATE TABLE public.staff_account_invitations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  email VARCHAR(180) NOT NULL,
  full_name VARCHAR(180) NOT NULL,
  primary_role_id UUID NOT NULL,
  staff_profile_id UUID,
  requested_by UUID NOT NULL REFERENCES public.user_profiles(id),
  requested_by_role TEXT NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'accepted', 'failed', 'expired', 'revoked')),
  failure_reason TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  invited_at TIMESTAMPTZ,
  accepted_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + INTERVAL '7 days',
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, primary_role_id)
    REFERENCES public.tenant_roles(tenant_id, id),
  FOREIGN KEY (tenant_id, staff_profile_id)
    REFERENCES public.staff_profiles(tenant_id, id)
);

CREATE TABLE public.staff_account_invitation_roles (
  tenant_id UUID NOT NULL,
  invitation_id UUID NOT NULL,
  role_id UUID NOT NULL,
  PRIMARY KEY (tenant_id, invitation_id, role_id),
  FOREIGN KEY (tenant_id, invitation_id)
    REFERENCES public.staff_account_invitations(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, role_id)
    REFERENCES public.tenant_roles(tenant_id, id)
);

CREATE UNIQUE INDEX idx_staff_account_invitations_pending_email
  ON public.staff_account_invitations(tenant_id, LOWER(email))
  WHERE status IN ('pending', 'sent');
CREATE INDEX idx_staff_account_invitations_user
  ON public.staff_account_invitations(user_id, status);

ALTER TABLE public.staff_account_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_account_invitation_roles ENABLE ROW LEVEL SECURITY;

CREATE POLICY staff_account_invitations_read_admin
  ON public.staff_account_invitations
  FOR SELECT
  USING (app_security.has_permission(tenant_id, 'rbac.members.read'));

CREATE POLICY staff_account_invitation_roles_read_admin
  ON public.staff_account_invitation_roles
  FOR SELECT
  USING (app_security.has_permission(tenant_id, 'rbac.members.read'));

GRANT SELECT ON public.staff_account_invitations, public.staff_account_invitation_roles TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.staff_account_invitations, public.staff_account_invitation_roles
  FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.list_unlinked_staff_profiles(p_tenant_id UUID)
RETURNS TABLE (
  id UUID,
  staff_number TEXT,
  full_name TEXT,
  email TEXT,
  job_title TEXT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT app_security.has_permission(p_tenant_id, 'rbac.members.manage') THEN
    RAISE EXCEPTION 'Forbidden: rbac.members.manage permission required.';
  END IF;

  RETURN QUERY
  SELECT staff.id, staff.staff_number::TEXT,
    CONCAT_WS(' ', staff.first_name, staff.last_name)::TEXT,
    staff.email::TEXT, staff.job_title::TEXT
  FROM public.staff_profiles staff
  WHERE staff.tenant_id = p_tenant_id
    AND staff.user_id IS NULL
    AND staff.status IN ('active', 'on_leave')
  ORDER BY staff.first_name, staff.last_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.prepare_staff_account_invitation(
  p_tenant_id UUID,
  p_email TEXT,
  p_full_name TEXT,
  p_primary_role_id UUID,
  p_additional_role_ids UUID[] DEFAULT ARRAY[]::UUID[],
  p_staff_profile_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_email TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_full_name TEXT := TRIM(COALESCE(p_full_name, ''));
  v_actor_email TEXT;
  v_actor_level INTEGER;
  v_actor_role TEXT;
  v_role_ids UUID[];
  v_role_count INTEGER;
  v_invitation_id UUID;
BEGIN
  IF v_actor IS NULL OR NOT app_security.has_permission(p_tenant_id, 'rbac.members.manage') THEN
    RAISE EXCEPTION 'Forbidden: rbac.members.manage permission required.';
  END IF;
  IF v_email !~ '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$' THEN
    RAISE EXCEPTION 'Enter a valid staff email address.';
  END IF;
  IF v_full_name = '' OR LENGTH(v_full_name) > 180 THEN
    RAISE EXCEPTION 'Staff name must contain between 1 and 180 characters.';
  END IF;
  IF p_primary_role_id IS NULL THEN
    RAISE EXCEPTION 'Select a primary staff role.';
  END IF;
  IF p_primary_role_id = ANY(COALESCE(p_additional_role_ids, ARRAY[]::UUID[]))
    OR CARDINALITY(COALESCE(p_additional_role_ids, ARRAY[]::UUID[])) <> (
      SELECT COUNT(DISTINCT selected.role_id)
      FROM UNNEST(COALESCE(p_additional_role_ids, ARRAY[]::UUID[])) AS selected(role_id)
    ) THEN
    RAISE EXCEPTION 'A role cannot be selected more than once.';
  END IF;

  SELECT up.email INTO v_actor_email
  FROM public.user_profiles up
  WHERE up.id = v_actor;
  IF LOWER(COALESCE(v_actor_email, '')) = v_email THEN
    RAISE EXCEPTION 'You cannot invite yourself as staff.';
  END IF;
  UPDATE public.staff_account_invitations
  SET status = 'expired'
  WHERE tenant_id = p_tenant_id
    AND LOWER(email) = v_email
    AND status IN ('pending', 'sent')
    AND expires_at <= now();
  IF EXISTS (SELECT 1 FROM auth.users user_account WHERE LOWER(user_account.email) = v_email) THEN
    RAISE EXCEPTION 'An account already exists for this email. Assign roles from the existing staff account form.';
  END IF;

  SELECT MAX(role.hierarchy_level), (ARRAY_AGG(role.code ORDER BY role.hierarchy_level DESC))[1]
  INTO v_actor_level, v_actor_role
  FROM (
    SELECT role.id, role.hierarchy_level, role.code
    FROM public.tenant_memberships membership
    JOIN public.tenant_roles role
      ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
    UNION
    SELECT role.id, role.hierarchy_level, role.code
    FROM public.tenant_memberships membership
    JOIN public.tenant_membership_roles extra
      ON extra.tenant_id = membership.tenant_id AND extra.membership_id = membership.id
    JOIN public.tenant_roles role
      ON role.tenant_id = extra.tenant_id AND role.id = extra.role_id
    WHERE membership.tenant_id = p_tenant_id
      AND membership.user_id = v_actor
      AND membership.status = 'active'
  ) role;
  IF v_actor_level IS NULL THEN
    RAISE EXCEPTION 'An active institution role is required.';
  END IF;

  v_role_ids := ARRAY[p_primary_role_id] || COALESCE(p_additional_role_ids, ARRAY[]::UUID[]);
  SELECT COUNT(*) INTO v_role_count
  FROM public.tenant_roles role
  WHERE role.tenant_id = p_tenant_id
    AND role.id = ANY(v_role_ids)
    AND role.code NOT IN (
      'institution_administrator', 'principal', 'deputy_principal', 'student', 'guardian'
    )
    AND role.hierarchy_level < v_actor_level;
  IF v_role_count <> CARDINALITY(v_role_ids) THEN
    RAISE EXCEPTION 'Each selected role must be assignable and have lower authority than yours.';
  END IF;

  IF p_staff_profile_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.staff_profiles staff
    WHERE staff.tenant_id = p_tenant_id
      AND staff.id = p_staff_profile_id
      AND LOWER(staff.email) = v_email
      AND staff.user_id IS NULL
  ) THEN
    RAISE EXCEPTION 'The selected HR staff record must belong to this institution, match the email, and have no linked account.';
  END IF;

  INSERT INTO public.staff_account_invitations (
    tenant_id, email, full_name, primary_role_id, staff_profile_id,
    requested_by, requested_by_role
  ) VALUES (
    p_tenant_id, v_email, v_full_name, p_primary_role_id, p_staff_profile_id,
    v_actor, v_actor_role
  )
  RETURNING id INTO v_invitation_id;

  INSERT INTO public.staff_account_invitation_roles (tenant_id, invitation_id, role_id)
  SELECT p_tenant_id, v_invitation_id, selected.role_id
  FROM UNNEST(COALESCE(p_additional_role_ids, ARRAY[]::UUID[])) AS selected(role_id);

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    p_tenant_id, v_actor, v_actor_role, 'admin.staff_invitation_requested', 'core',
    'staff_account_invitation', v_invitation_id,
    jsonb_build_object(
      'email', v_email,
      'full_name', v_full_name,
      'primary_role_id', p_primary_role_id,
      'additional_role_ids', COALESCE(p_additional_role_ids, ARRAY[]::UUID[])
    ),
    true
  );
  RETURN v_invitation_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_staff_account_invitation(
  p_invitation_id UUID,
  p_user_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invitation public.staff_account_invitations%ROWTYPE;
  v_confirmed BOOLEAN;
  v_membership_id UUID;
  v_actor_level INTEGER;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required.';
  END IF;

  SELECT invitation.* INTO v_invitation
  FROM public.staff_account_invitations invitation
  WHERE invitation.id = p_invitation_id
  FOR UPDATE;
  IF NOT FOUND OR v_invitation.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending staff invitation not found.';
  END IF;

  SELECT user_account.email_confirmed_at IS NOT NULL INTO v_confirmed
  FROM auth.users user_account
  WHERE user_account.id = p_user_id
    AND LOWER(user_account.email) = LOWER(v_invitation.email);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The invited authentication account does not match the requested email.';
  END IF;

  SELECT MAX(role.hierarchy_level) INTO v_actor_level
  FROM (
    SELECT role.hierarchy_level
    FROM public.tenant_memberships membership
    JOIN public.tenant_roles role
      ON role.tenant_id = membership.tenant_id AND role.id = membership.role_id
    WHERE membership.tenant_id = v_invitation.tenant_id
      AND membership.user_id = v_invitation.requested_by
      AND membership.status = 'active'
    UNION
    SELECT role.hierarchy_level
    FROM public.tenant_memberships membership
    JOIN public.tenant_membership_roles extra
      ON extra.tenant_id = membership.tenant_id AND extra.membership_id = membership.id
    JOIN public.tenant_roles role
      ON role.tenant_id = extra.tenant_id AND role.id = extra.role_id
    WHERE membership.tenant_id = v_invitation.tenant_id
      AND membership.user_id = v_invitation.requested_by
      AND membership.status = 'active'
  ) role;

  IF v_actor_level IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.tenant_memberships membership
    JOIN public.tenant_role_permissions role_permission
      ON role_permission.tenant_id = membership.tenant_id
     AND (
       role_permission.role_id = membership.role_id
       OR EXISTS (
         SELECT 1 FROM public.tenant_membership_roles extra
         WHERE extra.tenant_id = membership.tenant_id
           AND extra.membership_id = membership.id
           AND extra.role_id = role_permission.role_id
       )
     )
    JOIN public.permissions permission ON permission.id = role_permission.permission_id
    WHERE membership.tenant_id = v_invitation.tenant_id
      AND membership.user_id = v_invitation.requested_by
      AND membership.status = 'active'
      AND permission.code = 'rbac.members.manage'
  ) OR EXISTS (
    SELECT 1
    FROM (
      SELECT v_invitation.primary_role_id AS role_id
      UNION
      SELECT assigned.role_id
      FROM public.staff_account_invitation_roles assigned
      WHERE assigned.tenant_id = v_invitation.tenant_id
        AND assigned.invitation_id = v_invitation.id
    ) selected
    LEFT JOIN public.tenant_roles role
      ON role.tenant_id = v_invitation.tenant_id AND role.id = selected.role_id
    WHERE role.id IS NULL
      OR role.code IN ('institution_administrator', 'principal', 'deputy_principal', 'student', 'guardian')
      OR role.hierarchy_level >= v_actor_level
  ) THEN
    RAISE EXCEPTION 'The inviting administrator or selected roles are no longer authorized.';
  END IF;

  SELECT membership.id INTO v_membership_id
  FROM public.tenant_memberships membership
  WHERE membership.tenant_id = v_invitation.tenant_id
    AND membership.user_id = p_user_id;
  IF v_membership_id IS NOT NULL THEN
    RAISE EXCEPTION 'The invited account already has an institution membership.';
  END IF;

  INSERT INTO public.tenant_memberships (
    tenant_id, user_id, role_id, status, is_default, invited_by
  ) VALUES (
    v_invitation.tenant_id,
    p_user_id,
    v_invitation.primary_role_id,
    CASE WHEN v_confirmed THEN 'active'::membership_status ELSE 'invited'::membership_status END,
    false,
    v_invitation.requested_by
  )
  RETURNING id INTO v_membership_id;

  INSERT INTO public.tenant_membership_roles (
    tenant_id, membership_id, role_id, assigned_by
  )
  SELECT v_invitation.tenant_id, v_membership_id, assigned.role_id, v_invitation.requested_by
  FROM public.staff_account_invitation_roles assigned
  WHERE assigned.tenant_id = v_invitation.tenant_id
    AND assigned.invitation_id = v_invitation.id;

  IF v_invitation.staff_profile_id IS NOT NULL THEN
    UPDATE public.staff_profiles
    SET user_id = p_user_id
    WHERE tenant_id = v_invitation.tenant_id
      AND id = v_invitation.staff_profile_id
      AND LOWER(email) = LOWER(v_invitation.email)
      AND user_id IS NULL;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'The HR staff record could not be linked to the invited account.';
    END IF;
  END IF;

  UPDATE public.staff_account_invitations
  SET user_id = p_user_id,
      status = CASE WHEN v_confirmed THEN 'accepted' ELSE 'sent' END,
      invited_at = now(),
      accepted_at = CASE WHEN v_confirmed THEN now() ELSE NULL END
  WHERE id = p_invitation_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, actor_role, action, module_code,
    entity_type, entity_id, new_values, is_sensitive_access
  ) VALUES (
    v_invitation.tenant_id, v_invitation.requested_by, v_invitation.requested_by_role,
    CASE WHEN v_confirmed THEN 'admin.staff_invitation_accepted' ELSE 'admin.staff_invitation_sent' END,
    'core', 'tenant_membership', v_membership_id,
    jsonb_build_object(
      'user_id', p_user_id,
      'email', v_invitation.email,
      'invitation_id', p_invitation_id
    ),
    true
  );

  RETURN jsonb_build_object(
    'invitation_id', p_invitation_id,
    'membership_id', v_membership_id,
    'status', CASE WHEN v_confirmed THEN 'accepted' ELSE 'sent' END
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_staff_account_invitation(
  p_invitation_id UUID,
  p_failure_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Service role required.';
  END IF;
  UPDATE public.staff_account_invitations
  SET status = 'failed',
      failure_reason = LEFT(COALESCE(p_failure_reason, 'Invitation could not be sent.'), 500)
  WHERE id = p_invitation_id
    AND status = 'pending';
END;
$$;

CREATE OR REPLACE FUNCTION app_security.activate_staff_invitation_after_confirmation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_invitation public.staff_account_invitations%ROWTYPE;
  v_membership_id UUID;
BEGIN
  IF OLD.email_confirmed_at IS NOT NULL OR NEW.email_confirmed_at IS NULL THEN
    RETURN NEW;
  END IF;

  FOR v_invitation IN
    SELECT invitation.*
    FROM public.staff_account_invitations invitation
    WHERE invitation.user_id = NEW.id
      AND LOWER(invitation.email) = LOWER(NEW.email)
      AND invitation.status = 'sent'
    FOR UPDATE
  LOOP
    IF v_invitation.expires_at <= now() THEN
      UPDATE public.staff_account_invitations
      SET status = 'expired'
      WHERE id = v_invitation.id;
      UPDATE public.tenant_memberships
      SET status = 'revoked',
          updated_at = now()
      WHERE tenant_id = v_invitation.tenant_id
        AND user_id = NEW.id
        AND status = 'invited';
      CONTINUE;
    END IF;

    UPDATE public.tenant_memberships
    SET status = 'active',
        updated_at = now()
    WHERE tenant_id = v_invitation.tenant_id
      AND user_id = NEW.id
      AND status = 'invited'
    RETURNING id INTO v_membership_id;
    IF v_membership_id IS NULL THEN
      UPDATE public.staff_account_invitations
      SET status = 'failed',
          failure_reason = 'No pending institution membership was found during activation.'
      WHERE id = v_invitation.id;
      CONTINUE;
    END IF;

    UPDATE public.staff_account_invitations
    SET status = 'accepted',
        accepted_at = now()
    WHERE id = v_invitation.id;

    INSERT INTO public.audit_logs (
      tenant_id, actor_user_id, actor_role, action, module_code,
      entity_type, entity_id, new_values, is_sensitive_access
    ) VALUES (
      v_invitation.tenant_id, NEW.id, 'staff', 'admin.staff_account_activated',
      'core', 'tenant_membership', v_membership_id,
      jsonb_build_object('email', v_invitation.email, 'invitation_id', v_invitation.id),
      true
    );
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER activate_staff_invitation_after_confirmation
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  WHEN (OLD.email_confirmed_at IS NULL AND NEW.email_confirmed_at IS NOT NULL)
  EXECUTE FUNCTION app_security.activate_staff_invitation_after_confirmation();

CREATE OR REPLACE FUNCTION app_security.protect_institution_administrator_additional_assignment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.tenant_roles role
    WHERE role.tenant_id = NEW.tenant_id
      AND role.id = NEW.role_id
      AND role.code = 'institution_administrator'
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.tenant_memberships membership
    JOIN public.initial_institution_admin_approvals approval
      ON approval.tenant_id = membership.tenant_id
     AND approval.membership_id = membership.id
     AND approval.user_id = membership.user_id
     AND approval.status = 'approved'
    WHERE membership.tenant_id = NEW.tenant_id
      AND membership.id = NEW.membership_id
  ) THEN
    RAISE EXCEPTION 'Institution Administrator access requires Platform Super Admin approval.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER protect_institution_administrator_additional_assignment
  BEFORE INSERT OR UPDATE OF role_id ON public.tenant_membership_roles
  FOR EACH ROW
  EXECUTE FUNCTION app_security.protect_institution_administrator_additional_assignment();

REVOKE ALL ON FUNCTION public.prepare_staff_account_invitation(UUID, TEXT, TEXT, UUID, UUID[], UUID)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_unlinked_staff_profiles(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.complete_staff_account_invitation(UUID, UUID)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_staff_account_invitation(UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.activate_staff_invitation_after_confirmation()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_security.protect_institution_administrator_additional_assignment()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prepare_staff_account_invitation(UUID, TEXT, TEXT, UUID, UUID[], UUID)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_unlinked_staff_profiles(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.complete_staff_account_invitation(UUID, UUID)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_staff_account_invitation(UUID, TEXT)
  TO service_role;
