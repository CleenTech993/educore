-- Academic calendar events supplement academic_years and academic_terms
-- without duplicating the existing academic-period model.
CREATE TABLE public.academic_calendar_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id UUID NOT NULL REFERENCES public.institutions(id) ON DELETE CASCADE,
  academic_year_id UUID NOT NULL,
  academic_term_id UUID,
  title VARCHAR(180) NOT NULL,
  event_type VARCHAR(32) NOT NULL CHECK (
    event_type IN (
      'registration',
      'teaching',
      'assessment',
      'examination',
      'holiday',
      'industrial_attachment',
      'graduation',
      'reporting',
      'other'
    )
  ),
  starts_at DATE NOT NULL,
  ends_at DATE NOT NULL,
  department_id UUID,
  programme_id UUID,
  description TEXT,
  created_by UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, academic_year_id)
    REFERENCES public.academic_years(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, academic_term_id)
    REFERENCES public.academic_terms(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, department_id)
    REFERENCES public.departments(tenant_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (tenant_id, programme_id)
    REFERENCES public.programmes(tenant_id, id) ON DELETE RESTRICT,
  CONSTRAINT chk_academic_calendar_event_dates CHECK (ends_at >= starts_at)
);

CREATE INDEX idx_academic_calendar_events_tenant_dates
  ON public.academic_calendar_events (tenant_id, starts_at, ends_at);

ALTER TABLE public.academic_calendar_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY academic_calendar_events_read
  ON public.academic_calendar_events
  FOR SELECT
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
  );

CREATE POLICY academic_calendar_events_manage
  ON public.academic_calendar_events
  FOR ALL
  USING (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.configure')
  )
  WITH CHECK (
    app_security.is_tenant_member(tenant_id)
    AND app_security.is_module_enabled(tenant_id, 'academics')
    AND app_security.has_permission(tenant_id, 'academics.configure')
  );
