import { getApiBaseUrl } from './shareService';

const LOCAL_ACCOUNTS_KEY = 'checkmate_local_accounts_v1';
const AUTH_TOKEN_KEY = 'checkmate_auth_token';

async function hashLocalPassword(password, salt) {
  const input = `${salt}:${password}`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback for non-secure test contexts
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function loadLocalAccounts() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_ACCOUNTS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalAccounts(map) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_ACCOUNTS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

export function validatePassword(password) {
  return String(password || '').length >= 8;
}

export async function signupAccount({
  companyName,
  name,
  email,
  password,
  industry = '중소 · 벤처기업',
  roleTitle = '대표 / 채용 총괄',
  plan = 'Free'
}) {
  const cleanCompany = String(companyName || '').trim();
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = String(password || '');

  if (!cleanCompany) throw new Error('회사명을 입력해 주세요.');
  if (!cleanName) throw new Error('담당자 이름을 입력해 주세요.');
  if (!validateEmail(cleanEmail)) throw new Error('올바른 이메일 주소를 입력해 주세요.');
  if (!validatePassword(rawPassword)) throw new Error('비밀번호는 8자 이상으로 설정해 주세요.');

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: cleanCompany,
          name: cleanName,
          email: cleanEmail,
          password: rawPassword,
          industry,
          roleTitle,
          plan
        })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.user && body.tenant) {
        return { ...body, source: 'gateway' };
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(body.message || body.error || '회원가입에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) {
        throw err;
      }
    }
  }

  // Offline / static preview fallback
  const accounts = loadLocalAccounts();
  if (accounts[cleanEmail]) {
    throw new Error('이미 가입된 이메일입니다. 로그인해 주세요.');
  }
  const salt = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const passwordHash = await hashLocalPassword(rawPassword, salt);
  const slug = cleanCompany
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20) || 'org';
  const tenantId = `${slug}-${Math.random().toString(36).slice(2, 7)}`;
  const credits = plan === 'Starter' ? 150 : plan === 'Pro' ? 500 : plan === 'Season Credit' ? 50 : 10;

  const tenant = {
    id: tenantId,
    name: cleanCompany,
    domain: cleanEmail.split('@')[1] || `${tenantId}.local`,
    plan,
    totalCredit: credits,
    usedCredit: 0,
    subscriptionStatus: plan === 'Starter' || plan === 'Pro' ? 'active' : 'free',
    industry,
    isCustom: true,
    createdAt: new Date().toISOString()
  };
  const user = {
    id: `usr_${Date.now().toString(36)}`,
    name: cleanName,
    email: cleanEmail,
    role: 'ADMIN',
    roleTitle,
    tenantId: tenant.id,
    tenantName: tenant.name,
    provider: 'Check-Mate Account',
    isDemo: false
  };
  const token = `chk_local_${btoa(unescape(encodeURIComponent(JSON.stringify({ email: cleanEmail, tenantId }))))}`;

  accounts[cleanEmail] = { salt, passwordHash, user, tenant };
  saveLocalAccounts(accounts);
  return { success: true, user, tenant, token, source: 'local' };
}

export async function loginAccount({ email, password }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const rawPassword = String(password || '');

  if (!validateEmail(cleanEmail) || !rawPassword) {
    throw new Error('이메일과 비밀번호를 입력해 주세요.');
  }

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password: rawPassword })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.user) {
        return { ...body, source: 'gateway' };
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(body.message || body.error || '이메일 또는 비밀번호가 올바르지 않습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) {
        throw err;
      }
    }
  }

  const accounts = loadLocalAccounts();
  const record = accounts[cleanEmail];
  if (!record) {
    throw new Error('이메일 또는 비밀번호가 올바르지 않습니다.');
  }
  const hashed = await hashLocalPassword(rawPassword, record.salt);
  if (hashed !== record.passwordHash) {
    throw new Error('이메일 또는 비밀번호가 올바르지 않습니다.');
  }
  const token = `chk_local_${btoa(unescape(encodeURIComponent(JSON.stringify({ email: cleanEmail, tenantId: record.tenant.id }))))}`;
  return { success: true, user: record.user, tenant: record.tenant, token, source: 'local' };
}

export async function fetchCurrentSession(token) {
  if (!token) return null;
  const baseUrl = getApiBaseUrl();
  if (baseUrl && token.startsWith('chk_sso_')) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        return await res.json();
      }
      if (res.status === 401) return null;
    } catch {
      // fall through
    }
  }
  return null;
}

export async function logoutSession(token) {
  const baseUrl = getApiBaseUrl();
  if (baseUrl && token) {
    try {
      await fetch(`${baseUrl}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch {
      // ignore offline logout
    }
  }
  if (typeof window !== 'undefined') {
    localStorage.removeItem(AUTH_TOKEN_KEY);
  }
  return { success: true };
}

export async function requestPasswordReset(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!validateEmail(cleanEmail)) {
    throw new Error('올바른 이메일 주소를 입력해 주세요.');
  }
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/auth/password-reset/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body;
      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(body.message || body.error || '비밀번호 재설정 요청에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) {
        throw err;
      }
    }
  }
  // Local fallback reset token
  const token = `rst_local_${Date.now().toString(36)}`;
  if (typeof window !== 'undefined') {
    localStorage.setItem('checkmate_local_reset_token', JSON.stringify({ token, email: cleanEmail }));
  }
  return {
    success: true,
    emailSent: false,
    resetToken: token,
    message: '로컬 재설정 코드가 발급되었습니다. 아래 코드로 새 비밀번호를 설정해 주세요.'
  };
}

export async function confirmPasswordReset({ token, newPassword }) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) throw new Error('재설정 인증 코드를 입력해 주세요.');
  const pwCheck = validatePassword(newPassword);
  if (!pwCheck.valid) throw new Error(pwCheck.message);

  const baseUrl = getApiBaseUrl();
  if (baseUrl && !cleanToken.startsWith('rst_local_')) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/auth/password-reset/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: cleanToken, newPassword })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body;
      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(body.message || body.error || '비밀번호 재설정에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) {
        throw err;
      }
    }
  }

  const raw = typeof window !== 'undefined' ? localStorage.getItem('checkmate_local_reset_token') : null;
  const saved = raw ? JSON.parse(raw) : null;
  if (!saved || saved.token !== cleanToken) {
    throw new Error('유효하지 않거나 만료된 재설정 코드입니다.');
  }
  const accounts = loadLocalAccounts();
  if (accounts[saved.email]) {
    const salt = createRandomSalt();
    accounts[saved.email].salt = salt;
    accounts[saved.email].passwordHash = await hashLocalPassword(newPassword, salt);
    saveLocalAccounts(accounts);
  }
  localStorage.removeItem('checkmate_local_reset_token');
  return { success: true, message: '비밀번호가 성공적으로 변경되었습니다. 새 비밀번호로 로그인해 주세요.' };
}
