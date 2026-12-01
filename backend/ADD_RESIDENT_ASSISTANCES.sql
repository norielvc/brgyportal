-- Create assistance_events table for staff-created barangay assistance events/distributions
CREATE TABLE IF NOT EXISTS public.assistance_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL,
  event_name TEXT NOT NULL,
  assistance_type TEXT NOT NULL,
  amount NUMERIC(12, 2),
  item_details TEXT,
  event_date DATE NOT NULL DEFAULT CURRENT_DATE,
  remarks TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assistance_events_tenant_date
  ON public.assistance_events (tenant_id, event_date DESC);

-- Create resident_assistances table for staff-recorded barangay assistance per resident
CREATE TABLE IF NOT EXISTS public.resident_assistances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL,
  event_id UUID REFERENCES public.assistance_events(id) ON DELETE CASCADE,
  resident_id UUID NOT NULL REFERENCES public.residents(id) ON DELETE CASCADE,
  assistance_type TEXT NOT NULL,
  program_name TEXT,
  amount NUMERIC(12, 2),
  item_details TEXT,
  date_received DATE NOT NULL DEFAULT CURRENT_DATE,
  voucher_or_ref_no TEXT,
  remarks TEXT,
  recorded_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.resident_assistances
  ADD COLUMN IF NOT EXISTS event_id UUID REFERENCES public.assistance_events(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_resident_assistances_tenant_resident
  ON public.resident_assistances (tenant_id, resident_id);

CREATE INDEX IF NOT EXISTS idx_resident_assistances_tenant_date
  ON public.resident_assistances (tenant_id, date_received DESC);

CREATE INDEX IF NOT EXISTS idx_resident_assistances_event
  ON public.resident_assistances (event_id);
