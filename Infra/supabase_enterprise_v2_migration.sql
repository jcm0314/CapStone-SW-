-- ============================================================================
-- Check-Mate Enterprise v2 Migration (Multi-Instance Consistency, Async Queue,
-- Interview Scheduling, Hired-Alumni Few-Shot Calibration, Immutable Audit Log)
-- Run in Supabase SQL Editor after Infra/supabase_saas_migration.sql
-- ============================================================================

-- 1. Atomic Credit Deduction RPC (prevents race conditions across Cloud Run instances)
CREATE OR REPLACE FUNCTION public.deduct_tenant_credit_atomic(
  p_tenant_id TEXT,
  p_amount INT DEFAULT 1
)
RETURNS TABLE(success BOOLEAN, remaining_credit INT, used_credit INT, total_credit INT)
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_total INT;
  v_used INT;
BEGIN
  UPDATE public.tenants t
  SET used_credit = t.used_credit + p_amount,
      updated_at = NOW()
  WHERE t.id = p_tenant_id
    AND (t.total_credit - t.used_credit) >= p_amount
  RETURNING t.total_credit, t.used_credit INTO v_total, v_used;

  IF FOUND THEN
    RETURN QUERY SELECT TRUE, GREATEST(0, v_total - v_used), v_used, v_total;
  ELSE
    SELECT t.total_credit, t.used_credit INTO v_total, v_used
    FROM public.tenants t
    WHERE t.id = p_tenant_id;
    RETURN QUERY SELECT FALSE, COALESCE(GREATEST(0, v_total - v_used), 0), COALESCE(v_used, 0), COALESCE(v_total, 0);
  END IF;
END;
$$;

-- 2. Async Batch Evaluation Job Queue (50~150 candidates parallel processing)
CREATE TABLE IF NOT EXISTS public.batch_evaluation_jobs (
  job_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  job_template_id TEXT NOT NULL DEFAULT 'tech_backend',
  status TEXT NOT NULL DEFAULT 'queued', -- queued | processing | completed | failed
  total_count INT NOT NULL DEFAULT 0,
  completed_count INT NOT NULL DEFAULT 0,
  failed_count INT NOT NULL DEFAULT 0,
  notify_email TEXT,
  notification_sent BOOLEAN NOT NULL DEFAULT FALSE,
  results JSONB NOT NULL DEFAULT '[]'::jsonb,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_batch_jobs_tenant ON public.batch_evaluation_jobs(tenant_id, created_at DESC);

-- 3. Password Reset Tokens
CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  token TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Interview Scheduling Links & Candidate Bookings (Google Calendar Integration)
CREATE TABLE IF NOT EXISTS public.interview_schedule_links (
  schedule_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  company_name TEXT NOT NULL,
  candidate_name TEXT NOT NULL,
  candidate_email TEXT,
  job_title TEXT NOT NULL,
  duration_minutes INT NOT NULL DEFAULT 45,
  location TEXT,
  slots JSONB NOT NULL DEFAULT '[]'::jsonb, -- [{ id, date, startTime, endTime }]
  booked_slot JSONB,
  status TEXT NOT NULL DEFAULT 'open', -- open | booked
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  booked_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_interview_schedule_tenant ON public.interview_schedule_links(tenant_id, created_at DESC);

-- 5. Company Hired-Alumni Few-Shot Calibration Baselines
CREATE TABLE IF NOT EXISTS public.calibration_baselines (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  title TEXT NOT NULL,
  job_id TEXT NOT NULL DEFAULT 'all',
  target_score INT NOT NULL DEFAULT 88,
  excerpt TEXT NOT NULL,
  strength_note TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_baselines_tenant ON public.calibration_baselines(tenant_id, created_at DESC);

-- 6. Immutable Compliance Audit Logs (Score Calibration / Billing / Purge / RBAC)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  target_name TEXT,
  before_score INT,
  after_score INT,
  reason TEXT,
  metadata JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_tenant ON public.audit_logs(tenant_id, created_at DESC);

-- 7. Enable Row Level Security on all new tables
ALTER TABLE public.batch_evaluation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interview_schedule_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.calibration_baselines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
