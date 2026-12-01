-- ====================================================================
-- Check-Mate Multi-Company B2B SaaS Production Migration (Supabase PostgreSQL)
-- Covers: Auth Users, Billing Orders & Tax Invoices, Portal Links/Submissions,
--         Team Invites, Custom Company JD Templates, and Auto-Purge Retention
-- ====================================================================

-- 1. Extend tenants for SaaS billing, retention policy, and B2B tax invoice info
ALTER TABLE IF EXISTS tenants
  ADD COLUMN IF NOT EXISTS subscription_status VARCHAR(32) DEFAULT 'free',
  ADD COLUMN IF NOT EXISTS next_billing_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS billing_key TEXT,
  ADD COLUMN IF NOT EXISTS retention_days INTEGER DEFAULT 90 CHECK (retention_days IN (30, 90, 180)),
  ADD COLUMN IF NOT EXISTS tax_business_no VARCHAR(32),
  ADD COLUMN IF NOT EXISTS tax_company_name VARCHAR(128),
  ADD COLUMN IF NOT EXISTS tax_ceo_name VARCHAR(64),
  ADD COLUMN IF NOT EXISTS tax_email VARCHAR(255);

-- 2. Extend users for scrypt password auth & legal consent timestamps
ALTER TABLE IF EXISTS users
  ADD COLUMN IF NOT EXISTS password_hash TEXT,
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS dpa_accepted_at TIMESTAMPTZ;

-- 3. Billing Orders & Receipts Table
CREATE TABLE IF NOT EXISTS billing_orders (
  order_id VARCHAR(80) PRIMARY KEY,
  tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  plan_id VARCHAR(32) NOT NULL,
  plan_name VARCHAR(64) NOT NULL,
  billing_type VARCHAR(32) NOT NULL DEFAULT 'subscription',
  amount INTEGER NOT NULL CHECK (amount >= 0),
  credits INTEGER NOT NULL CHECK (credits >= 0),
  payment_method VARCHAR(32) NOT NULL DEFAULT 'card',
  payment_key TEXT,
  approval_number VARCHAR(64),
  receipt_url TEXT,
  buyer_name VARCHAR(128),
  buyer_email VARCHAR(255),
  tax_invoice_info JSONB,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'CANCELED')),
  mode VARCHAR(16) NOT NULL DEFAULT 'sandbox',
  paid_at TIMESTAMPTZ,
  next_billing_date TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Candidate Direct-Submission Portal Links & Submissions
CREATE TABLE IF NOT EXISTS portal_links (
  portal_id VARCHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  company_name VARCHAR(128) NOT NULL,
  job_id VARCHAR(64) NOT NULL,
  job_title VARCHAR(128) NOT NULL,
  intro_message TEXT,
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS portal_submissions (
  id VARCHAR(64) PRIMARY KEY,
  portal_id VARCHAR(64) NOT NULL REFERENCES portal_links(portal_id) ON DELETE CASCADE,
  tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  job_id VARCHAR(64) NOT NULL,
  job_title VARCHAR(128) NOT NULL,
  name VARCHAR(128) NOT NULL,
  email VARCHAR(255) NOT NULL,
  raw_text TEXT NOT NULL,
  file_name VARCHAR(255),
  consent_accepted BOOLEAN NOT NULL DEFAULT TRUE,
  consent_accepted_at TIMESTAMPTZ DEFAULT NOW(),
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  purge_after_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '90 days'),
  submitted_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Team Member Invites Table
CREATE TABLE IF NOT EXISTS team_invites (
  invite_id VARCHAR(64) PRIMARY KEY,
  tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  role VARCHAR(32) NOT NULL CHECK (role IN ('ADMIN', 'RECRUITER', 'INTERVIEWER')),
  role_title VARCHAR(128),
  invited_by VARCHAR(128),
  status VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'revoked', 'expired')),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. Custom Company JD Templates Table
CREATE TABLE IF NOT EXISTS custom_job_templates (
  id VARCHAR(64) NOT NULL,
  tenant_id VARCHAR(64) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  title VARCHAR(128) NOT NULL,
  description TEXT,
  jd_text TEXT,
  competencies JSONB NOT NULL,
  focus_tags JSONB DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (id, tenant_id)
);

-- 7. Shared Evaluation Snapshots (for Cloud Run stateless persistence)
CREATE TABLE IF NOT EXISTS shared_evaluation_snapshots (
  share_id VARCHAR(80) PRIMARY KEY,
  tenant_id VARCHAR(64) NOT NULL,
  payload JSONB NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Enable Row-Level Security (RLS) on all new tables
ALTER TABLE billing_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE portal_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE team_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE custom_job_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE shared_evaluation_snapshots ENABLE ROW LEVEL SECURITY;

-- 9. Tenant isolation RLS policies (compatible with existing current_tenant_id() helper)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'tenant_isolation_billing_orders') THEN
    CREATE POLICY tenant_isolation_billing_orders ON billing_orders
      USING (tenant_id = current_tenant_id())
      WITH CHECK (tenant_id = current_tenant_id());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'tenant_isolation_portal_links') THEN
    CREATE POLICY tenant_isolation_portal_links ON portal_links
      USING (tenant_id = current_tenant_id())
      WITH CHECK (tenant_id = current_tenant_id());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'tenant_isolation_portal_submissions') THEN
    CREATE POLICY tenant_isolation_portal_submissions ON portal_submissions
      USING (tenant_id = current_tenant_id())
      WITH CHECK (tenant_id = current_tenant_id());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'tenant_isolation_team_invites') THEN
    CREATE POLICY tenant_isolation_team_invites ON team_invites
      USING (tenant_id = current_tenant_id())
      WITH CHECK (tenant_id = current_tenant_id());
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE policyname = 'tenant_isolation_custom_job_templates') THEN
    CREATE POLICY tenant_isolation_custom_job_templates ON custom_job_templates
      USING (tenant_id = current_tenant_id())
      WITH CHECK (tenant_id = current_tenant_id());
  END IF;
END $$;

-- 10. Automatic Candidate Purge Function (채용절차법 보관 기간 만료 서류 자동 파기)
CREATE OR REPLACE FUNCTION purge_expired_applicants()
RETURNS INTEGER AS $$
DECLARE
  deleted_count INTEGER := 0;
  sub_deleted INTEGER := 0;
BEGIN
  DELETE FROM portal_submissions
  WHERE purge_after_at IS NOT NULL AND purge_after_at < NOW();
  GET DIAGNOSTICS sub_deleted = ROW_COUNT;

  DELETE FROM applicants a
  USING tenants t
  WHERE a.tenant_id = t.id
    AND a.applied_at < NOW() - make_interval(days => COALESCE(t.retention_days, 90));
  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  RETURN deleted_count + sub_deleted;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 11. Helpful Indexes
CREATE INDEX IF NOT EXISTS idx_billing_orders_tenant ON billing_orders(tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_portal_submissions_tenant ON portal_submissions(tenant_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_team_invites_tenant ON team_invites(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_custom_jobs_tenant ON custom_job_templates(tenant_id);
