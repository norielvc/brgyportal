-- Create businesses table for Business Monitoring (auto-synced from Business Permit requests + manual entries)
CREATE TABLE IF NOT EXISTS public.businesses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL,
  resident_id UUID REFERENCES public.residents(id) ON DELETE SET NULL,
  source_request_id UUID,
  business_number TEXT,
  reference_number TEXT,
  business_name TEXT NOT NULL,
  business_type TEXT,
  owner_name TEXT,
  contact_number TEXT,
  business_address TEXT,
  permit_status TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  application_date DATE DEFAULT CURRENT_DATE,
  remarks TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.businesses
  ADD COLUMN IF NOT EXISTS business_number TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_businesses_tenant_business_number
  ON public.businesses (tenant_id, business_number)
  WHERE business_number IS NOT NULL;

-- Backfill Business IDs (BIZ-YYYY-NNNNN) for any existing businesses missing one
WITH numbered AS (
  SELECT
    id,
    tenant_id,
    EXTRACT(YEAR FROM COALESCE(created_at, NOW()))::INT AS yr,
    ROW_NUMBER() OVER (PARTITION BY tenant_id ORDER BY created_at ASC, id ASC) AS seq
  FROM public.businesses
  WHERE business_number IS NULL
)
UPDATE public.businesses b
SET business_number = 'BIZ-' || n.yr || '-' || LPAD(n.seq::TEXT, 5, '0')
FROM numbered n
WHERE b.id = n.id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_businesses_tenant_source_request
  ON public.businesses (tenant_id, source_request_id)
  WHERE source_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_businesses_tenant_status
  ON public.businesses (tenant_id, status);

CREATE INDEX IF NOT EXISTS idx_businesses_tenant_created
  ON public.businesses (tenant_id, created_at DESC);

-- Create business_fines table for Active (Unpaid) and Paid fines per business
CREATE TABLE IF NOT EXISTS public.business_fines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id TEXT NOT NULL,
  business_id UUID NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  violation_type TEXT NOT NULL,
  description TEXT,
  amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  date_issued DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  paid_at TIMESTAMPTZ,
  or_number TEXT,
  recorded_by UUID,
  collected_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_fines_tenant_business
  ON public.business_fines (tenant_id, business_id);

CREATE INDEX IF NOT EXISTS idx_business_fines_tenant_status
  ON public.business_fines (tenant_id, status);
