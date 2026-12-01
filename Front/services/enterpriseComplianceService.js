import { getApiBaseUrl } from './shareService';

const LOCAL_BASELINES_KEY = 'checkmate_calibration_baselines_v1';
const LOCAL_AUDIT_KEY = 'checkmate_audit_logs_v1';

function getAuthHeaders(tenantId) {
  const headers = { 'Content-Type': 'application/json', 'x-tenant-id': tenantId || 'toss-payments' };
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('checkmate_auth_token');
    if (token && token.startsWith('chk_sso_')) headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function loadLocal(key) {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocal(key, data) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export async function fetchCalibrationBaselines(tenantId) {
  if (!tenantId) return [];
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/baselines`);
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        if (Array.isArray(body.baselines)) return body.baselines;
      }
    } catch {
      // fall through
    }
  }
  return loadLocal(LOCAL_BASELINES_KEY).filter((b) => b.tenantId === tenantId);
}

export async function createCalibrationBaseline({
  tenantId,
  title,
  jobId = 'all',
  targetScore = 88,
  excerpt,
  strengthNote = '',
  createdBy = '채용 담당자'
}) {
  const cleanTitle = String(title || '').trim();
  const cleanExcerpt = String(excerpt || '').trim();
  if (!cleanTitle) throw new Error('기준선 제목을 입력해 주세요.');
  if (cleanExcerpt.length < 30) throw new Error('합격자 자소서 발췌 내용을 30자 이상 입력해 주세요.');

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/baselines`, {
        method: 'POST',
        headers: getAuthHeaders(tenantId),
        body: JSON.stringify({ title: cleanTitle, jobId, targetScore, excerpt: cleanExcerpt, strengthNote, createdBy })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.baseline) return body.baseline;
      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(body.message || body.error || '기준선 등록에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) throw err;
    }
  }

  const baseline = {
    id: `base_${Date.now().toString(36)}`,
    tenantId,
    title: cleanTitle,
    jobId,
    targetScore: Number(targetScore) || 88,
    excerpt: cleanExcerpt,
    strengthNote,
    createdBy,
    createdAt: new Date().toISOString()
  };
  const all = loadLocal(LOCAL_BASELINES_KEY);
  all.unshift(baseline);
  saveLocal(LOCAL_BASELINES_KEY, all);
  return baseline;
}

export async function deleteCalibrationBaseline(tenantId, baselineId) {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(
        `${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/baselines/${encodeURIComponent(baselineId)}`,
        { method: 'DELETE', headers: getAuthHeaders(tenantId) }
      );
      if (res.ok) return true;
    } catch {
      // fall through
    }
  }
  const next = loadLocal(LOCAL_BASELINES_KEY).filter((b) => b.id !== baselineId);
  saveLocal(LOCAL_BASELINES_KEY, next);
  return true;
}

export async function fetchAuditLogs(tenantId) {
  if (!tenantId) return [];
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/audit-logs`);
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        if (Array.isArray(body.logs)) return body.logs;
      }
    } catch {
      // fall through
    }
  }
  return loadLocal(LOCAL_AUDIT_KEY).filter((l) => l.tenantId === tenantId);
}

export async function appendAuditLog({
  tenantId,
  actorName = '채용 담당자',
  actorRole = 'RECRUITER',
  action = 'SCORE_CALIBRATED',
  targetName = '',
  beforeScore = null,
  afterScore = null,
  reason = ''
}) {
  const entry = {
    id: `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    tenantId,
    actorName,
    actorRole,
    action,
    targetName,
    beforeScore,
    afterScore,
    reason,
    createdAt: new Date().toISOString()
  };

  const localAll = loadLocal(LOCAL_AUDIT_KEY);
  localAll.unshift(entry);
  saveLocal(LOCAL_AUDIT_KEY, localAll.slice(0, 500));

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/audit-logs`, {
        method: 'POST',
        headers: getAuthHeaders(tenantId),
        body: JSON.stringify(entry)
      });
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        return body.log || entry;
      }
    } catch {
      // keep local entry
    }
  }
  return entry;
}

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildAuditLogsCsvString(logs = []) {
  const header = ['시각', '회사ID', '담당자', '권한', '작업유형', '대상', '변경전점수', '변경후점수', '사유'];
  const rows = logs.map((l) =>
    [
      l.createdAt || '',
      l.tenantId || '',
      l.actorName || '',
      l.actorRole || '',
      l.action || '',
      l.targetName || '',
      l.beforeScore ?? '',
      l.afterScore ?? '',
      l.reason || ''
    ]
      .map(csvCell)
      .join(',')
  );
  return `\uFEFF${header.join(',')}\n${rows.join('\n')}`;
}

export function downloadAuditLogsCsv(tenantId, logs = []) {
  const csv = buildAuditLogsCsvString(logs);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `checkmate_audit_${tenantId || 'org'}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
