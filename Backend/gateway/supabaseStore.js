/**
 * Backend Supabase PostgreSQL Persistence Adapter for Cloud Run Stateless Containers
 * Automatically uses Supabase when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set;
 * gracefully no-ops in unit tests or local file-backed dev mode.
 */
import { createClient } from '@supabase/supabase-js';

let cachedSupabase = null;

export function isServerSupabaseEnabled() {
  if (process.env.NODE_ENV === 'test') return false;
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || '';
  return Boolean(url && key && url.startsWith('http'));
}

export function getServerSupabase() {
  if (!isServerSupabaseEnabled()) return null;
  if (!cachedSupabase) {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
    cachedSupabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  }
  return cachedSupabase;
}

export async function syncTenantToDb(tenant) {
  const sb = getServerSupabase();
  if (!sb || !tenant?.id) return false;
  try {
    const { error } = await sb.from('tenants').upsert({
      id: tenant.id,
      name: tenant.name,
      domain: tenant.domain || `${tenant.id}.local`,
      plan: tenant.plan || 'Free',
      total_credit: Number(tenant.totalCredit) || 0,
      used_credit: Number(tenant.usedCredit) || 0,
      industry: tenant.industry || '',
      subscription_status: tenant.subscriptionStatus || 'free',
      next_billing_date: tenant.nextBillingDate || null,
      billing_key: tenant.billingKey || null,
      retention_days: Number(tenant.retentionDays) || 90,
      tax_business_no: tenant.taxInfo?.businessNo || null,
      tax_company_name: tenant.taxInfo?.companyName || null,
      tax_ceo_name: tenant.taxInfo?.ceoName || null,
      tax_email: tenant.taxInfo?.taxEmail || null,
      updated_at: new Date().toISOString()
    }, { onConflict: 'id' });
    if (error) console.warn('[SupabaseStore] syncTenantToDb:', error.message);
    return !error;
  } catch (err) {
    console.warn('[SupabaseStore] syncTenantToDb error:', err.message);
    return false;
  }
}

export async function syncUserToDb(userRecord) {
  const sb = getServerSupabase();
  if (!sb || !userRecord?.email) return false;
  try {
    const { error } = await sb.from('users').upsert({
      email: userRecord.email,
      tenant_id: userRecord.tenantId,
      name: userRecord.name,
      role: userRecord.role || 'ADMIN',
      role_title: userRecord.roleTitle || '대표 / 채용 총괄',
      provider: 'Check-Mate Account',
      password_hash: userRecord.passwordHash,
      terms_accepted_at: userRecord.termsAcceptedAt || new Date().toISOString(),
      dpa_accepted_at: userRecord.dpaAcceptedAt || new Date().toISOString()
    }, { onConflict: 'email' });
    if (error) console.warn('[SupabaseStore] syncUserToDb:', error.message);
    return !error;
  } catch (err) {
    console.warn('[SupabaseStore] syncUserToDb error:', err.message);
    return false;
  }
}

export async function syncOrderToDb(order) {
  const sb = getServerSupabase();
  if (!sb || !order?.orderId) return false;
  try {
    const { error } = await sb.from('billing_orders').upsert({
      order_id: order.orderId,
      tenant_id: order.tenantId,
      plan_id: order.planId,
      plan_name: order.planName,
      billing_type: order.billingType || 'subscription',
      amount: Number(order.amount) || 0,
      credits: Number(order.credits) || 0,
      payment_method: order.paymentMethod || 'card',
      payment_key: order.paymentKey || null,
      approval_number: order.approvalNumber || null,
      receipt_url: order.receiptUrl || null,
      buyer_name: order.buyerName || null,
      buyer_email: order.buyerEmail || null,
      tax_invoice_info: order.taxInfo || null,
      status: order.status || 'PENDING',
      mode: order.mode || 'sandbox',
      paid_at: order.paidAt || null,
      next_billing_date: order.nextBillingDate || null
    }, { onConflict: 'order_id' });
    if (error) console.warn('[SupabaseStore] syncOrderToDb:', error.message);
    return !error;
  } catch (err) {
    console.warn('[SupabaseStore] syncOrderToDb error:', err.message);
    return false;
  }
}

export async function syncShareToDb(shareId, payload) {
  const sb = getServerSupabase();
  if (!sb || !shareId) return false;
  try {
    const { error } = await sb.from('shared_evaluation_snapshots').upsert({
      share_id: shareId,
      tenant_id: payload?.tenantId || 'default',
      payload,
      expires_at: payload?.expiresAt || new Date(Date.now() + 72 * 3600 * 1000).toISOString()
    }, { onConflict: 'share_id' });
    return !error;
  } catch {
    return false;
  }
}

export async function syncPortalLinkToDb(link) {
  const sb = getServerSupabase();
  if (!sb || !link?.portalId) return false;
  try {
    const { error } = await sb.from('portal_links').upsert({
      portal_id: link.portalId,
      tenant_id: link.tenantId,
      company_name: link.companyName,
      job_id: link.jobId,
      job_title: link.jobTitle,
      intro_message: link.introMessage || '',
      is_active: true
    }, { onConflict: 'portal_id' });
    return !error;
  } catch {
    return false;
  }
}

export async function syncPortalSubmissionToDb(sub) {
  const sb = getServerSupabase();
  if (!sb || !sub?.id) return false;
  try {
    const { error } = await sb.from('portal_submissions').upsert({
      id: sub.id,
      portal_id: sub.portalId,
      tenant_id: sub.tenantId,
      job_id: sub.jobId,
      job_title: sub.jobTitle,
      name: sub.name,
      email: sub.email,
      raw_text: sub.rawText,
      file_name: sub.fileName || '',
      consent_accepted: Boolean(sub.consentAccepted ?? true),
      consent_accepted_at: sub.consentAcceptedAt || sub.submittedAt,
      status: sub.status || 'pending',
      purge_after_at: sub.purgeAfterAt || null,
      submitted_at: sub.submittedAt
    }, { onConflict: 'id' });
    return !error;
  } catch {
    return false;
  }
}

export async function syncInviteToDb(invite) {
  const sb = getServerSupabase();
  if (!sb || !invite?.inviteId) return false;
  try {
    const { error } = await sb.from('team_invites').upsert({
      invite_id: invite.inviteId,
      tenant_id: invite.tenantId,
      email: invite.email,
      role: invite.role,
      role_title: invite.roleTitle || '',
      invited_by: invite.invitedBy || '',
      status: invite.status || 'pending',
      expires_at: invite.expiresAt,
      accepted_at: invite.acceptedAt || null
    }, { onConflict: 'invite_id' });
    return !error;
  } catch {
    return false;
  }
}

export async function syncCustomJobToDb(job) {
  const sb = getServerSupabase();
  if (!sb || !job?.id || !job?.tenantId) return false;
  try {
    const { error } = await sb.from('custom_job_templates').upsert({
      id: job.id,
      tenant_id: job.tenantId,
      title: job.title,
      description: job.description || '',
      jd_text: job.jdText || '',
      competencies: job.competencies || [],
      focus_tags: job.focusTags || []
    }, { onConflict: 'id,tenant_id' });
    return !error;
  } catch {
    return false;
  }
}

export async function hydrateStoresFromSupabase({
  tenantsStore,
  usersStore,
  ordersStore,
  portalLinksStore,
  portalSubmissionsStore,
  sharedEvaluationsStore,
  invitesStore,
  customJobsStore
}) {
  const sb = getServerSupabase();
  if (!sb) return { hydrated: false };
  try {
    const [tenantsRes, usersRes, ordersRes, linksRes, subsRes, sharesRes, invitesRes, jobsRes] =
      await Promise.all([
        sb.from('tenants').select('*'),
        sb.from('users').select('*'),
        sb.from('billing_orders').select('*'),
        sb.from('portal_links').select('*'),
        sb.from('portal_submissions').select('*'),
        sb.from('shared_evaluation_snapshots').select('*'),
        sb.from('team_invites').select('*'),
        sb.from('custom_job_templates').select('*')
      ]);

    for (const row of tenantsRes.data || []) {
      tenantsStore.set(row.id, {
        id: row.id,
        name: row.name,
        domain: row.domain,
        plan: row.plan,
        totalCredit: row.total_credit,
        usedCredit: row.used_credit,
        industry: row.industry,
        subscriptionStatus: row.subscription_status,
        nextBillingDate: row.next_billing_date,
        billingKey: row.billing_key,
        retentionDays: row.retention_days || 90,
        taxInfo: row.tax_business_no
          ? {
              businessNo: row.tax_business_no,
              companyName: row.tax_company_name,
              ceoName: row.tax_ceo_name,
              taxEmail: row.tax_email
            }
          : null,
        isCustom: true,
        createdAt: row.created_at
      });
    }
    for (const row of usersRes.data || []) {
      if (row.email && row.password_hash) {
        usersStore.set(row.email.toLowerCase(), {
          id: row.id,
          name: row.name,
          email: row.email.toLowerCase(),
          passwordHash: row.password_hash,
          role: row.role,
          roleTitle: row.role_title,
          tenantId: row.tenant_id,
          tenantName: tenantsStore.get(row.tenant_id)?.name || row.tenant_id,
          termsAcceptedAt: row.terms_accepted_at,
          dpaAcceptedAt: row.dpa_accepted_at,
          createdAt: row.created_at
        });
      }
    }
    for (const row of ordersRes.data || []) {
      ordersStore.set(row.order_id, {
        orderId: row.order_id,
        tenantId: row.tenant_id,
        planId: row.plan_id,
        planName: row.plan_name,
        billingType: row.billing_type,
        amount: row.amount,
        credits: row.credits,
        paymentMethod: row.payment_method,
        paymentKey: row.payment_key,
        approvalNumber: row.approval_number,
        receiptUrl: row.receipt_url,
        buyerName: row.buyer_name,
        buyerEmail: row.buyer_email,
        taxInfo: row.tax_invoice_info,
        status: row.status,
        mode: row.mode,
        paidAt: row.paid_at,
        nextBillingDate: row.next_billing_date,
        createdAt: row.created_at
      });
    }
    for (const row of linksRes.data || []) {
      portalLinksStore.set(row.portal_id, {
        portalId: row.portal_id,
        tenantId: row.tenant_id,
        companyName: row.company_name,
        jobId: row.job_id,
        jobTitle: row.job_title,
        introMessage: row.intro_message,
        createdAt: row.created_at
      });
    }
    for (const row of subsRes.data || []) {
      portalSubmissionsStore.set(row.id, {
        id: row.id,
        portalId: row.portal_id,
        tenantId: row.tenant_id,
        jobId: row.job_id,
        jobTitle: row.job_title,
        name: row.name,
        email: row.email,
        rawText: row.raw_text,
        fileName: row.file_name,
        consentAccepted: row.consent_accepted,
        consentAcceptedAt: row.consent_accepted_at,
        status: row.status,
        purgeAfterAt: row.purge_after_at,
        submittedAt: row.submitted_at
      });
    }
    for (const row of sharesRes.data || []) {
      sharedEvaluationsStore.set(row.share_id, row.payload);
    }
    for (const row of invitesRes.data || []) {
      invitesStore.set(row.invite_id, {
        inviteId: row.invite_id,
        tenantId: row.tenant_id,
        email: row.email,
        role: row.role,
        roleTitle: row.role_title,
        invitedBy: row.invited_by,
        status: row.status,
        expiresAt: row.expires_at,
        acceptedAt: row.accepted_at,
        createdAt: row.created_at
      });
    }
    for (const row of jobsRes.data || []) {
      customJobsStore.set(`${row.tenant_id}:${row.id}`, {
        id: row.id,
        tenantId: row.tenant_id,
        title: row.title,
        description: row.description,
        jdText: row.jd_text,
        competencies: row.competencies,
        focusTags: row.focus_tags || [],
        createdAt: row.created_at
      });
    }
    return { hydrated: true };
  } catch (err) {
    console.warn('[SupabaseStore] hydrate error:', err.message);
    return { hydrated: false };
  }
}
