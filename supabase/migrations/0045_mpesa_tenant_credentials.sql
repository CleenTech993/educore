CREATE EXTENSION IF NOT EXISTS supabase_vault WITH SCHEMA vault;

ALTER TABLE public.payment_provider_configs
  ADD COLUMN payment_method VARCHAR(20) NOT NULL DEFAULT 'paybill'
    CHECK (payment_method IN ('paybill', 'buygoods'));

ALTER TABLE public.payment_provider_configs
  DROP CONSTRAINT IF EXISTS payment_provider_configs_tenant_id_provider_business_shortcode_key;

CREATE INDEX payment_provider_configs_active_method_idx
  ON public.payment_provider_configs (tenant_id, provider, payment_method, is_active);

CREATE OR REPLACE FUNCTION public.has_permission_check(
  p_tenant_id UUID,
  p_user_id UUID,
  p_permission TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.tenant_memberships tm
    JOIN public.tenant_role_permissions trp
      ON trp.tenant_id = tm.tenant_id
      AND (
        trp.role_id = tm.role_id
        OR EXISTS (
          SELECT 1
          FROM public.tenant_membership_roles tmr
          WHERE tmr.tenant_id = tm.tenant_id
            AND tmr.membership_id = tm.id
            AND tmr.role_id = trp.role_id
        )
      )
    JOIN public.permissions p ON p.id = trp.permission_id
    JOIN public.institutions i ON i.id = tm.tenant_id
    WHERE tm.tenant_id = p_tenant_id
      AND tm.user_id = p_user_id
      AND tm.status = 'active'
      AND i.status IN ('onboarding', 'active')
      AND (p.code = p_permission OR p.code = '*')
  );
$$;

REVOKE ALL ON FUNCTION public.has_permission_check(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission_check(UUID, UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.store_mpesa_provider_config(
  p_tenant_id UUID,
  p_actor_user_id UUID,
  p_payment_method TEXT,
  p_environment TEXT,
  p_business_shortcode TEXT,
  p_consumer_key TEXT,
  p_consumer_secret TEXT,
  p_passkey TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, vault
AS $$
DECLARE
  v_config_id UUID;
  v_previous_secret_ref TEXT;
  v_new_secret_ref UUID;
BEGIN
  IF p_payment_method NOT IN ('paybill', 'buygoods') THEN
    RAISE EXCEPTION 'Unsupported M-Pesa payment method.';
  END IF;
  IF p_environment NOT IN ('sandbox', 'production') THEN
    RAISE EXCEPTION 'Unsupported M-Pesa environment.';
  END IF;
  IF length(trim(COALESCE(p_business_shortcode, ''))) NOT BETWEEN 1 AND 32
    OR trim(COALESCE(p_business_shortcode, '')) !~ '^[0-9]{1,32}$'
    OR length(trim(COALESCE(p_consumer_key, ''))) = 0
    OR length(trim(COALESCE(p_consumer_key, ''))) > 1024
    OR length(trim(COALESCE(p_consumer_secret, ''))) = 0
    OR length(trim(COALESCE(p_consumer_secret, ''))) > 4096
    OR length(trim(COALESCE(p_passkey, ''))) = 0
    OR length(trim(COALESCE(p_passkey, ''))) > 4096 THEN
    RAISE EXCEPTION 'All M-Pesa credential fields are required.';
  END IF;
  IF NOT public.has_permission_check(p_tenant_id, p_actor_user_id, 'institution.settings.update') THEN
    RAISE EXCEPTION 'Forbidden: institution settings permission required.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_tenant_id::TEXT), hashtext(p_payment_method));

  SELECT id, vault_secret_ref
    INTO v_config_id, v_previous_secret_ref
  FROM public.payment_provider_configs
  WHERE tenant_id = p_tenant_id
    AND provider = 'mpesa_daraja'
    AND payment_method = p_payment_method
  ORDER BY is_active DESC, id
  LIMIT 1
  FOR UPDATE;

  v_new_secret_ref := vault.create_secret(
    jsonb_build_object(
      'consumer_key', trim(p_consumer_key),
      'consumer_secret', trim(p_consumer_secret),
      'passkey', trim(p_passkey)
    )::TEXT,
    NULL,
    'EduCore institution M-Pesa ' || p_payment_method || ' credentials'
  );

  UPDATE public.payment_provider_configs
  SET is_active = false
  WHERE tenant_id = p_tenant_id
    AND provider = 'mpesa_daraja'
    AND payment_method = p_payment_method;

  IF v_config_id IS NULL THEN
    INSERT INTO public.payment_provider_configs (
      tenant_id,
      provider,
      payment_method,
      environment,
      business_shortcode,
      vault_secret_ref,
      is_active
    )
    VALUES (
      p_tenant_id,
      'mpesa_daraja',
      p_payment_method,
      p_environment,
      trim(p_business_shortcode),
      v_new_secret_ref::TEXT,
      true
    );
  ELSE
    UPDATE public.payment_provider_configs
    SET environment = p_environment,
        business_shortcode = trim(p_business_shortcode),
        vault_secret_ref = v_new_secret_ref::TEXT,
        is_active = true
    WHERE id = v_config_id;
  END IF;

  IF v_previous_secret_ref IS NOT NULL
    AND v_previous_secret_ref <> v_new_secret_ref::TEXT
    AND NOT EXISTS (
      SELECT 1 FROM public.payment_provider_configs
      WHERE vault_secret_ref = v_previous_secret_ref
    ) THEN
    DELETE FROM vault.secrets
    WHERE id::TEXT = v_previous_secret_ref;
  END IF;

  INSERT INTO public.audit_logs (
    tenant_id,
    actor_user_id,
    action,
    module_code,
    entity_type,
    reason,
    new_values,
    is_sensitive_access
  )
  VALUES (
    p_tenant_id,
    p_actor_user_id,
    'mpesa.provider_configured',
    'finance',
    'payment_provider_config',
    'Institution M-Pesa credentials updated.',
    jsonb_build_object(
      'payment_method', p_payment_method,
      'environment', p_environment,
      'business_shortcode', trim(p_business_shortcode)
    ),
    true
  );
END;
$$;

REVOKE ALL ON FUNCTION public.store_mpesa_provider_config(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.store_mpesa_provider_config(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT)
  TO service_role;

CREATE OR REPLACE FUNCTION public.get_mpesa_provider_config(
  p_tenant_id UUID,
  p_payment_method TEXT
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, vault
AS $$
  SELECT jsonb_build_object(
    'payment_method', config.payment_method,
    'environment', config.environment,
    'business_shortcode', config.business_shortcode,
    'consumer_key', decrypted.decrypted_secret::JSONB ->> 'consumer_key',
    'consumer_secret', decrypted.decrypted_secret::JSONB ->> 'consumer_secret',
    'passkey', decrypted.decrypted_secret::JSONB ->> 'passkey'
  )
  FROM public.payment_provider_configs config
  JOIN vault.decrypted_secrets decrypted
    ON decrypted.id::TEXT = config.vault_secret_ref
  WHERE config.tenant_id = p_tenant_id
    AND config.provider = 'mpesa_daraja'
    AND config.payment_method = p_payment_method
    AND config.is_active = true
  ORDER BY config.id
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_mpesa_provider_config(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_mpesa_provider_config(UUID, TEXT) TO service_role;
