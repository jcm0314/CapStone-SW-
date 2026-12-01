import { getApiBaseUrl } from './aiEvaluator';

const LINKS_STORAGE_KEY = 'checkmate_portal_links_v1';
const SUBMISSIONS_STORAGE_KEY = 'checkmate_portal_submissions_v1';

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore quota errors
  }
}

function randomPortalId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = 'portal_';
  for (let i = 0; i < 12; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function buildPortalUrl(portalId) {
  if (typeof window === 'undefined') return `?portal=${portalId}`;
  const url = new URL(window.location.href);
  url.search = `?portal=${encodeURIComponent(portalId)}`;
  url.hash = '';
  return url.toString();
}

export function listPortalLinks(tenantId) {
  const all = readJson(LINKS_STORAGE_KEY, []);
  return all.filter((item) => item.tenantId === tenantId);
}

export async function createPortalLink({ tenantId, companyName, jobId, jobTitle, description = '', deadline = '' }) {
  let link = null;
  try {
    const resp = await fetch(`${getApiBaseUrl()}/api/v1/portal/links`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tenantId, companyName, jobId, jobTitle, description, deadline })
    });
    if (resp.ok) {
      const body = await resp.json();
      link = body.link || null;
    }
  } catch {
    // offline fallback below
  }

  if (!link) {
    link = {
      portalId: randomPortalId(),
      tenantId: tenantId || 'default',
      companyName: companyName || '채용 기업',
      jobId: jobId || 'tech_backend',
      jobTitle: jobTitle || '채용 공고',
      description: description || '',
      deadline: deadline || '',
      createdAt: new Date().toISOString()
    };
  }

  const existing = readJson(LINKS_STORAGE_KEY, []);
  writeJson(LINKS_STORAGE_KEY, [link, ...existing.filter((x) => x.portalId !== link.portalId)]);
  return link;
}

export async function getPortalLink(portalId) {
  if (!portalId) return null;
  try {
    const resp = await fetch(`${getApiBaseUrl()}/api/v1/portal/links/${encodeURIComponent(portalId)}`);
    if (resp.ok) {
      const body = await resp.json();
      if (body.link) return body.link;
    }
  } catch {
    // fallback to localStorage
  }
  const all = readJson(LINKS_STORAGE_KEY, []);
  return all.find((item) => item.portalId === portalId) || null;
}

export async function submitCandidateApplication(portalId, { name, email, rawText, fileName = '', portalInfo = null }) {
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim();
  const cleanText = String(rawText || '').trim();
  if (!cleanName) throw new Error('성함을 입력해 주세요.');
  if (!/^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(cleanEmail)) {
    throw new Error('올바른 이메일 주소를 입력해 주세요.');
  }
  if (cleanText.length < 30) {
    throw new Error('자기소개서를 30자 이상 입력하거나 PDF/텍스트 파일을 올려 주세요.');
  }

  let submissionId = `sub_${Date.now().toString(36)}`;
  let submittedAt = new Date().toISOString();

  try {
    const resp = await fetch(`${getApiBaseUrl()}/api/v1/portal/links/${encodeURIComponent(portalId)}/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: cleanName, email: cleanEmail, rawText: cleanText, fileName })
    });
    if (resp.ok) {
      const body = await resp.json();
      if (body.submissionId) submissionId = body.submissionId;
      if (body.submittedAt) submittedAt = body.submittedAt;
    }
  } catch {
    // localStorage fallback keeps demo working smoothly
  }

  const link = portalInfo || (await getPortalLink(portalId));
  const record = {
    id: submissionId,
    portalId,
    tenantId: link?.tenantId || 'default',
    jobId: link?.jobId || 'tech_backend',
    jobTitle: link?.jobTitle || '채용 공고',
    name: cleanName,
    email: cleanEmail,
    rawText: cleanText,
    fileName,
    status: 'pending',
    submittedAt
  };
  const prev = readJson(SUBMISSIONS_STORAGE_KEY, []);
  writeJson(SUBMISSIONS_STORAGE_KEY, [record, ...prev.filter((x) => x.id !== record.id)]);
  return record;
}

export async function listPortalSubmissions(tenantId) {
  const local = readJson(SUBMISSIONS_STORAGE_KEY, []).filter((x) => x.tenantId === tenantId);
  try {
    const resp = await fetch(`${getApiBaseUrl()}/api/v1/portal/submissions?tenantId=${encodeURIComponent(tenantId)}`);
    if (resp.ok) {
      const body = await resp.json();
      const remote = Array.isArray(body.submissions) ? body.submissions : [];
      const mergedMap = new Map();
      [...remote, ...local].forEach((item) => {
        if (!mergedMap.has(item.id)) mergedMap.set(item.id, item);
      });
      return Array.from(mergedMap.values()).sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
    }
  } catch {
    // offline fallback
  }
  return local.sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
}

export async function markSubmissionImported(submissionId) {
  const all = readJson(SUBMISSIONS_STORAGE_KEY, []);
  const updated = all.map((x) => (x.id === submissionId ? { ...x, status: 'imported' } : x));
  writeJson(SUBMISSIONS_STORAGE_KEY, updated);
  try {
    await fetch(`${getApiBaseUrl()}/api/v1/portal/submissions/${encodeURIComponent(submissionId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'imported' })
    });
  } catch {
    // ignore offline
  }
}
