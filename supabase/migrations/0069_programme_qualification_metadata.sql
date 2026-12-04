ALTER TABLE public.programmes
  ADD COLUMN qualification_title VARCHAR(180),
  ADD COLUMN qualification_framework VARCHAR(120),
  ADD COLUMN awarding_body VARCHAR(150),
  ADD COLUMN programme_description TEXT,
  ADD COLUMN delivery_mode VARCHAR(24) NOT NULL DEFAULT 'in_person'
    CHECK (delivery_mode IN ('in_person', 'online', 'hybrid', 'distance', 'other')),
  ADD COLUMN programme_capacity INTEGER CHECK (programme_capacity IS NULL OR programme_capacity > 0),
  ADD COLUMN accreditation_reference VARCHAR(120),
  ADD COLUMN coordinator_user_id UUID REFERENCES public.user_profiles(id) ON DELETE SET NULL;

CREATE INDEX programmes_tenant_coordinator
  ON public.programmes (tenant_id, coordinator_user_id)
  WHERE coordinator_user_id IS NOT NULL;
