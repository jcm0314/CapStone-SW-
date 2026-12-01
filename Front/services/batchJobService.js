import { getApiBaseUrl } from './shareService';

function getAuthHeaders(tenantId) {
  const headers = {
    'Content-Type': 'application/json',
    'x-tenant-id': tenantId || 'toss-payments'
  };
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('checkmate_auth_token');
    if (token && token.startsWith('chk_sso_')) {
      headers.Authorization = `Bearer ${token}`;
    }
  }
  return headers;
}

/**
 * Enqueues up to 150 candidates into the server-side 4-worker async parallel queue.
 * Continues running even if the user navigates away or closes the browser tab,
 * and sends a completion email when notifyEmail is provided.
 */
export async function submitAsyncBatchJob({
  tenantId,
  applyJobId,
  candidates,
  notifyEmail = '',
  promptSettings = null,
  createdBy = '채용 담당자'
}) {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl) {
    throw new Error('NO_GATEWAY_URL');
  }
  const res = await fetch(`${baseUrl}/api/v1/batch-jobs`, {
    method: 'POST',
    headers: getAuthHeaders(tenantId),
    body: JSON.stringify({
      tenantId,
      applyJobId,
      candidates,
      notifyEmail,
      promptSettings,
      createdBy
    })
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.message || body.error || '비동기 일괄 큐 등록에 실패했습니다.');
    err.code = body.error;
    err.status = res.status;
    throw err;
  }
  return body;
}

export async function fetchBatchJobStatus(jobId) {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl || !jobId) return null;
  const res = await fetch(`${baseUrl}/api/v1/batch-jobs/${encodeURIComponent(jobId)}`);
  if (!res.ok) return null;
  const body = await res.json().catch(() => ({}));
  return body.job || null;
}

export async function fetchTenantBatchJobs(tenantId) {
  const baseUrl = getApiBaseUrl();
  if (!baseUrl || !tenantId) return [];
  try {
    const res = await fetch(`${baseUrl}/api/v1/tenants/${encodeURIComponent(tenantId)}/batch-jobs`);
    if (!res.ok) return [];
    const body = await res.json().catch(() => ({}));
    return body.jobs || [];
  } catch {
    return [];
  }
}
