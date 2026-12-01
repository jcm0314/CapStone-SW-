import { getApiBaseUrl } from './shareService';

const LOCAL_INVITES_KEY = 'checkmate_team_invites_v1';
const LOCAL_RETENTION_PREFIX = 'checkmate_retention_days_';

function loadLocalInvites() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_INVITES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalInvites(list) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_INVITES_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export async function fetchTeamMembers(tenantId) {
  if (!tenantId) return { members: [], invites: [] };
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/members`);
      if (res.ok) return await res.json();
    } catch {
      // fall through
    }
  }
  const invites = loadLocalInvites().filter((i) => i.tenantId === tenantId);
  return { tenantId, members: [], invites };
}

export async function createTeamInvite({ tenantId, tenantName, email, role = 'INTERVIEWER', roleTitle = '', invitedBy = '관리자' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('초대할 팀원의 올바른 이메일 주소를 입력해 주세요.');
  }

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, role, roleTitle, invitedBy })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.invite) return body;
      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(body.message || body.error || '팀원 초대에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) throw err;
    }
  }

  const inviteId = `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://checkmate-hr.kr';
  const invite = {
    inviteId,
    tenantId,
    tenantName: tenantName || tenantId,
    email: cleanEmail,
    role,
    roleTitle: roleTitle || (role === 'RECRUITER' ? '채용 담당자' : '실무 면접관'),
    invitedBy,
    inviteUrl: `${origin}/?invite=${inviteId}`,
    status: 'pending',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: new Date().toISOString()
  };
  const all = loadLocalInvites();
  all.unshift(invite);
  saveLocalInvites(all);
  return { success: true, invite, emailSent: false };
}

export async function revokeTeamInvite(tenantId, inviteId) {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/invites/${encodeURIComponent(inviteId)}`, {
        method: 'DELETE'
      });
      if (res.ok) return await res.json();
    } catch {
      // fall through
    }
  }
  const updated = loadLocalInvites().map((i) => (i.inviteId === inviteId ? { ...i, status: 'revoked' } : i));
  saveLocalInvites(updated);
  return { success: true, inviteId };
}

export async function fetchRetentionPolicy(tenantId) {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/retention`);
      if (res.ok) return await res.json();
    } catch {
      // fall through
    }
  }
  const saved = typeof window !== 'undefined' ? Number(localStorage.getItem(`${LOCAL_RETENTION_PREFIX}${tenantId}`)) : 0;
  return {
    tenantId,
    retentionDays: [30, 90, 180].includes(saved) ? saved : 90,
    expiredCount: 0,
    legalBasis: '채용절차의 공정화에 관한 법률 제11조 · 개인정보보호법 제21조'
  };
}

export async function updateRetentionPolicy(tenantId, retentionDays) {
  const days = Number(retentionDays);
  if (![30, 90, 180].includes(days)) {
    throw new Error('보관 기간은 30일, 90일, 180일 중 선택해 주세요.');
  }
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/retention`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays: days })
      });
      if (res.ok) return await res.json();
    } catch {
      // fall through
    }
  }
  if (typeof window !== 'undefined') {
    localStorage.setItem(`${LOCAL_RETENTION_PREFIX}${tenantId}`, String(days));
  }
  return { success: true, tenantId, retentionDays: days };
}

export async function purgeExpiredSubmissions(tenantId) {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/purge-expired`, {
        method: 'POST'
      });
      if (res.ok) return await res.json();
    } catch {
      // fall through
    }
  }
  return { success: true, tenantId, purgedCount: 0 };
}

export async function fetchDomainReadiness() {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/system/domain-status`);
      if (res.ok) return await res.json();
    } catch {
      // fall through
    }
  }
  return {
    supabaseDbConnected: false,
    tossLiveMode: false,
    mailProviderConfigured: false,
    customAppDomainConfigured: false,
    customMailDomainConfigured: false,
    publicAppUrl: typeof window !== 'undefined' ? window.location.origin : '',
    mailFromDomain: '미설정 (Resend 도메인 인증 필요)'
  };
}
