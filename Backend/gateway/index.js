import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { executeMultiAgentEvaluation } from '../../Front/services/multiAgentEvaluator.js';
import { resolveClaudeModel, isClaudeConfigured } from '../../Front/services/agents/claudeClient.js';
import { formatCustomPromptAddendum } from '../../Front/services/promptStudioService.js';
import { JOB_TEMPLATES } from '../../Front/data/jobTemplates.js';
import { anonymizePII } from '../../Front/utils/piiAnonymizer.js';
import { isMailConfigured, validateMailRequest, sendMail } from './mailer.js';
import {
  isServerSupabaseEnabled,
  syncTenantToDb,
  syncUserToDb,
  syncOrderToDb,
  syncShareToDb,
  syncPortalLinkToDb,
  syncPortalSubmissionToDb,
  syncInviteToDb,
  syncCustomJobToDb,
  deductCreditAtomicDb,
  syncBatchJobToDb,
  syncInterviewScheduleToDb,
  syncBaselineToDb,
  deleteBaselineFromDb,
  appendAuditLogToDb,
  hydrateStoresFromSupabase
} from './supabaseStore.js';
import {
  createRoleGuard,
  buildBaselineFewShotAddendum,
  registerEnterpriseRoutes
} from './enterpriseFeatures.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const STORE_FILE = path.join(DATA_DIR, 'shared_evaluations.json');
const TENANTS_STORE_FILE = path.join(DATA_DIR, 'tenants.json');
const USERS_STORE_FILE = path.join(DATA_DIR, 'users.json');
const ORDERS_STORE_FILE = path.join(DATA_DIR, 'billing_orders.json');
const SSO_SECRET = process.env.SSO_TOKEN_SECRET || 'checkmate-enterprise-hmac-default-secret-2026';
const TOSS_SECRET_KEY = process.env.TOSS_PAYMENTS_SECRET_KEY || '';
const TOSS_CLIENT_KEY = process.env.TOSS_PAYMENTS_CLIENT_KEY || 'test_ck_checkmate_sandbox_key';

// Enable Trust Proxy for Load Balancers (Nginx / Cloud Run / K8s Ingress)
app.set('trust proxy', 1);

// Security & CORS Middleware
app.use(cors({
  origin: process.env.CORS_ALLOWED_ORIGINS ? process.env.CORS_ALLOWED_ORIGINS.split(',') : '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Enterprise-Client-Id', 'X-Tenant-Id']
}));

// 요청 본문 상한: 자기소개서 텍스트(최대 EVALUATE_LIMITS.rawTextChars자)와 설정값이 넉넉히 들어가는 크기.
// 상한이 크면 요청 한 번이 그만큼의 AI 입력 토큰(=비용)과 메모리를 쓰게 됩니다.
app.use(express.json({ limit: '1mb' }));

// Rate Limiter: Prevent DoS & Abuse (Max 200 requests per 15 mins per IP)
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests from this IP, please try again after 15 minutes.' }
});

app.use('/api/', apiLimiter);

// -------------------------------------------------------------
// Persistent + In-Memory Share Store
// Persists snapshots to server/data/shared_evaluations.json (except in unit tests)
// -------------------------------------------------------------
const sharedEvaluationsStore = new Map();

function loadPersistedShares() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const entries = JSON.parse(raw);
      if (Array.isArray(entries)) {
        for (const [k, v] of entries) {
          sharedEvaluationsStore.set(k, v);
        }
      }
    }
  } catch (err) {
    console.warn('[ShareStore] Failed to load persisted shares:', err.message);
  }
}

function persistShares() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const entries = Array.from(sharedEvaluationsStore.entries());
    fs.writeFileSync(STORE_FILE, JSON.stringify(entries, null, 2), 'utf8');
  } catch (err) {
    console.warn('[ShareStore] Failed to persist shares:', err.message);
  }
}

loadPersistedShares();

// -------------------------------------------------------------
// HMAC-SHA256 Signed Token Helpers
// -------------------------------------------------------------
export function signSsoToken(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto
    .createHmac('sha256', SSO_SECRET)
    .update(encoded)
    .digest('hex');
  return `chk_sso_${encoded}.${signature}`;
}

export function verifySsoToken(token) {
  if (!token || typeof token !== 'string' || !token.startsWith('chk_sso_')) {
    return null;
  }
  const body = token.slice('chk_sso_'.length);
  const dotIdx = body.lastIndexOf('.');
  if (dotIdx === -1) return null;

  const encoded = body.slice(0, dotIdx);
  const signature = body.slice(dotIdx + 1);
  const expectedSig = crypto
    .createHmac('sha256', SSO_SECRET)
    .update(encoded)
    .digest('hex');

  if (signature.length !== expectedSig.length) return null;
  const isValid = crypto.timingSafeEqual(
    Buffer.from(signature, 'utf8'),
    Buffer.from(expectedSig, 'utf8')
  );
  if (!isValid) return null;

  try {
    return JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

// Preset Tenant Database & FinOps Quota
const tenantsStore = new Map([
  ['toss-payments', {
    id: 'toss-payments',
    name: '토스페이먼츠',
    domain: 'tosspayments.com',
    plan: 'Enterprise Tier',
    totalCredit: 500000,
    usedCredit: 80000,
    industry: 'Fintech / Payment'
  }],
  ['daangn', {
    id: 'daangn',
    name: '당근',
    domain: 'daangn.com',
    plan: 'Growth Pro',
    totalCredit: 300000,
    usedCredit: 115000,
    industry: 'Hyperlocal Commerce / AI Feed'
  }],
  ['woowa', {
    id: 'woowa',
    name: '우아한형제들',
    domain: 'woowahan.com',
    plan: 'Enterprise Ultimate',
    totalCredit: 1000000,
    usedCredit: 250000,
    industry: 'Food Delivery / Mobility Tech'
  }]
]);

const PLAN_PRESETS = {
  Starter: { plan: 'Starter', totalCredit: 50 },
  Pro: { plan: 'Pro', totalCredit: 150 },
  'Season Credit': { plan: 'Season Credit', totalCredit: 20 }
};

function loadPersistedTenants() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (fs.existsSync(TENANTS_STORE_FILE)) {
      const raw = fs.readFileSync(TENANTS_STORE_FILE, 'utf8');
      const entries = JSON.parse(raw);
      if (Array.isArray(entries)) {
        for (const tenant of entries) {
          if (tenant?.id && tenant?.name) {
            tenantsStore.set(tenant.id, tenant);
          }
        }
      }
    }
  } catch (err) {
    console.warn('[TenantStore] Failed to load persisted tenants:', err.message);
  }
}

function persistTenants() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const customList = Array.from(tenantsStore.values()).filter((t) => t.isCustom);
    fs.writeFileSync(TENANTS_STORE_FILE, JSON.stringify(customList, null, 2), 'utf8');
  } catch (err) {
    console.warn('[TenantStore] Failed to persist tenants:', err.message);
  }
}

function buildTenantSlug(name) {
  const ascii = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const suffix = crypto.randomBytes(3).toString('hex');
  return ascii ? `${ascii}-${suffix}` : `org-${suffix}`;
}

loadPersistedTenants();

// Root Service Information Endpoint
app.get('/', (req, res) => {
  res.status(200).json({
    service: 'Check-Mate Enterprise HR API Gateway',
    version: 'v2.5.0',
    status: 'ONLINE',
    capabilities: [
      'Multi-Tenancy RLS Isolation',
      'Multi-Interviewer Live Sync Sharing (File-Backed Persistence)',
      'HMAC-SHA256 Signed SSO Authentication',
      '4-Agent Multi-Agent Claude (Anthropic) Evaluation BFF'
    ],
    models: [resolveClaudeModel()],
    endpoints: {
      health: '/health',
      evaluate: '/api/v1/evaluate (POST)',
      shares: '/api/v1/shares (POST, GET)',
      tenants: '/api/v1/tenants (GET)',
      ssoLogin: '/api/v1/auth/sso-login (POST)',
      ssoVerify: '/api/v1/auth/verify (GET)'
    },
    timestamp: new Date().toISOString()
  });
});

// Liveness & Readiness Healthcheck Endpoint
app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'UP',
    service: 'hr-evaluator-api-gateway',
    timestamp: new Date().toISOString()
  });
});

// -------------------------------------------------------------
// [1] Multi-Interviewer Share & Live Collaboration Endpoints
// -------------------------------------------------------------

/**
 * 이 게이트웨이에는 사용자 인증이 없고 저장소도 인스턴스 로컬 파일이라, 공유 API를 열어 두면
 * 링크 ID를 아는 누구나 스냅샷(지원자 정보 포함)을 읽고 덮어쓸 수 있습니다. 그래서 기본값은 꺼짐이며,
 * 서버가 토큰을 발급·검증하는 구조(Spring)로 옮기기 전까지 운영에서는 SHARE_API_ENABLED=true 로 켜지 마세요.
 */
export function isShareApiEnabled(env = process.env) {
  return env.SHARE_API_ENABLED === 'true';
}

export const SHARE_LIMITS = {
  idPattern: /^eval_[A-Za-z0-9_-]{8,64}$/,
  maxExpiresHours: 168,
  noteContent: 2000,
  noteAuthor: 64,
  scoreAdjustment: 20
};

app.use('/api/v1/shares', (req, res, next) => {
  if (!isShareApiEnabled()) {
    return res.status(503).json({
      error: 'SHARES_DISABLED',
      message: '면접관 공유 링크 기능이 일시적으로 중지되어 있습니다.'
    });
  }
  return next();
});

// Create/Upload a Shared Evaluation Snapshot
app.post('/api/v1/shares', (req, res) => {
  try {
    const { shareId, applicantSnapshot, tenantId, createdBy, expiresHours = 72, collaborativeNotes } = req.body;

    if (!shareId || !applicantSnapshot) {
      return res.status(400).json({ error: 'shareId와 applicantSnapshot은 필수 항목입니다.' });
    }
    if (typeof shareId !== 'string' || !SHARE_LIMITS.idPattern.test(shareId)) {
      return res.status(400).json({ error: 'INVALID_SHARE_ID', message: 'shareId 형식이 올바르지 않습니다.' });
    }
    // 이미 있는 링크는 덮어쓰지 않습니다 (링크 ID만 아는 사람이 내용을 바꾸지 못하게)
    if (sharedEvaluationsStore.has(shareId)) {
      return res.status(409).json({ error: 'SHARE_ID_TAKEN', message: '이미 존재하는 공유 링크입니다.' });
    }

    const requestedHours = Number(expiresHours);
    const ttlHours = Number.isFinite(requestedHours)
      ? Math.min(Math.max(requestedHours, 1), SHARE_LIMITS.maxExpiresHours)
      : 72;

    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000).toISOString();

    const record = {
      shareId,
      createdAt: now.toISOString(),
      expiresAt,
      tenantId: tenantId || 'toss-payments',
      createdBy: createdBy || { name: '채용담당자', role: 'RECRUITER' },
      applicantSnapshot,
      collaborativeNotes: collaborativeNotes || [
        {
          id: 'note_init',
          author: createdBy?.name || '채용담당자',
          role: createdBy?.role || 'RECRUITER',
          timestamp: now.toISOString(),
          content: '1차 AI 서류 심사가 완료되어 기술 면접관 공유 링크가 생성되었습니다. 면접 전 1:1 형광펜 원문과 역량 검증 질문을 확인해 주세요.'
        }
      ]
    };

    sharedEvaluationsStore.set(shareId, record);
    persistShares();
    syncShareToDb(record).catch(() => {});

    return res.status(201).json({
      success: true,
      shareId,
      expiresAt,
      message: '면접관 공유 스냅샷이 클라우드 저장소에 성공적으로 동기화되었습니다.'
    });
  } catch (error) {
    console.error('Save share error:', error);
    return res.status(500).json({ error: '공유 링크 저장 중 서버 오류가 발생했습니다.' });
  }
});

// Retrieve a Shared Evaluation Snapshot
app.get('/api/v1/shares/:shareId', (req, res) => {
  const { shareId } = req.params;
  const record = sharedEvaluationsStore.get(shareId);

  if (!record) {
    return res.status(404).json({ error: '해당 공유 평가서를 찾을 수 없습니다.' });
  }

  // Check TTL expiration
  if (record.expiresAt && new Date(record.expiresAt) < new Date()) {
    sharedEvaluationsStore.delete(shareId);
    persistShares();
    return res.status(410).json({ error: '해당 면접관 공유 링크의 유효 기간(TTL)이 만료되었습니다.' });
  }

  return res.status(200).json(record);
});

// Add Real-time Interviewer Collaborative Note / Score Adjustment
app.post('/api/v1/shares/:shareId/notes', (req, res) => {
  const { shareId } = req.params;
  const { author, role, content, scoreAdjustment = 0 } = req.body;

  if (!content || typeof content !== 'string') {
    return res.status(400).json({ error: '메모 내용은 필수입니다.' });
  }
  if (content.trim().length > SHARE_LIMITS.noteContent) {
    return res.status(400).json({ error: 'NOTE_TOO_LONG', message: `메모는 ${SHARE_LIMITS.noteContent}자 이하로 입력하세요.` });
  }

  const record = sharedEvaluationsStore.get(shareId);
  if (!record) {
    return res.status(404).json({ error: '해당 공유 평가서를 찾을 수 없습니다.' });
  }
  if (record.expiresAt && new Date(record.expiresAt) < new Date()) {
    return res.status(410).json({ error: '해당 면접관 공유 링크의 유효 기간(TTL)이 만료되었습니다.' });
  }

  const adjustment = Math.trunc(Number(scoreAdjustment)) || 0;
  const newNote = {
    id: `note_${crypto.randomUUID()}`,
    author: String(author || '기술면접관').slice(0, SHARE_LIMITS.noteAuthor),
    role: role === 'RECRUITER' ? 'RECRUITER' : 'INTERVIEWER',
    timestamp: new Date().toISOString(),
    content: content.trim(),
    scoreAdjustment: Math.min(Math.max(adjustment, -SHARE_LIMITS.scoreAdjustment), SHARE_LIMITS.scoreAdjustment)
  };

  record.collaborativeNotes.push(newNote);
  sharedEvaluationsStore.set(shareId, record);
  persistShares();
  syncShareToDb(record).catch(() => {});

  return res.status(200).json({
    success: true,
    note: newNote,
    collaborativeNotes: record.collaborativeNotes
  });
});

// -------------------------------------------------------------
// [2] Enterprise SSO & Multi-Tenancy Management Endpoints
// -------------------------------------------------------------

// Simulated SSO Login with HMAC-SHA256 Signed Token
app.post('/api/v1/auth/sso-login', (req, res) => {
  const { provider = 'Google Workspace', targetRole = 'RECRUITER', email, tenantId = 'toss-payments' } = req.body || {};

  const tenant = tenantsStore.get(tenantId) || tenantsStore.get('toss-payments');

  const tokenPayload = {
    sub: `usr_${Date.now()}`,
    tenantId: tenant.id,
    tenantName: tenant.name,
    role: targetRole,
    email: email || `user@${tenant.domain}`,
    provider,
    issuedAt: new Date().toISOString()
  };

  const token = signSsoToken(tokenPayload);

  return res.status(200).json({
    token,
    user: tokenPayload
  });
});

// Verify HMAC-SHA256 Signed SSO Token
app.get('/api/v1/auth/verify', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : req.query.token;
  const verified = verifySsoToken(String(rawToken || ''));

  if (!verified) {
    return res.status(401).json({ valid: false, error: '유효하지 않거나 위변조된 SSO 토큰입니다.' });
  }

  return res.status(200).json({ valid: true, user: verified });
});

// List Active Tenants (Multi-Tenancy Overview)
app.get('/api/v1/tenants', (req, res) => {
  const list = Array.from(tenantsStore.values());
  return res.status(200).json({ tenants: list });
});

// Register New Enterprise Workspace & Admin Account
app.post('/api/v1/tenants/register', (req, res) => {
  const {
    name,
    industry = '중소 · 벤처기업',
    plan = 'Starter',
    adminName,
    adminEmail,
    roleTitle = '대표 / 채용 총괄',
    domain
  } = req.body || {};

  const cleanName = String(name || '').trim().slice(0, 64);
  const cleanAdminName = String(adminName || '').trim().slice(0, 40);
  const cleanEmail = String(adminEmail || '').trim().toLowerCase().slice(0, 254);

  if (!cleanName) {
    return res.status(400).json({ error: '회사명을 입력해 주세요.' });
  }
  if (!cleanAdminName) {
    return res.status(400).json({ error: '담당자 이름을 입력해 주세요.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: '올바른 이메일 주소를 입력해 주세요.' });
  }

  let tenantId = buildTenantSlug(cleanName);
  while (tenantsStore.has(tenantId)) {
    tenantId = buildTenantSlug(cleanName);
  }

  const preset = PLAN_PRESETS[plan] || PLAN_PRESETS.Starter;
  const derivedDomain = String(domain || cleanEmail.split('@')[1] || `${tenantId}.local`)
    .trim()
    .toLowerCase()
    .slice(0, 128);

  const newTenant = {
    id: tenantId,
    name: cleanName,
    domain: derivedDomain,
    plan: preset.plan,
    totalCredit: preset.totalCredit,
    usedCredit: 0,
    industry: String(industry || '중소 · 벤처기업').trim().slice(0, 80),
    isCustom: true,
    createdAt: new Date().toISOString()
  };

  tenantsStore.set(tenantId, newTenant);
  persistTenants();

  const userPayload = {
    sub: `usr_${crypto.randomBytes(6).toString('hex')}`,
    tenantId: newTenant.id,
    tenantName: newTenant.name,
    role: 'ADMIN',
    name: cleanAdminName,
    roleTitle: String(roleTitle || '대표 / 채용 총괄').trim().slice(0, 40),
    email: cleanEmail,
    provider: 'Check-Mate Workspace',
    isDemo: false,
    issuedAt: new Date().toISOString()
  };

  const token = signSsoToken(userPayload);

  return res.status(201).json({
    tenant: newTenant,
    user: userPayload,
    token
  });
});

// Retrieve Tenant Credit Quota (FinOps Governance)
app.get('/api/v1/tenants/:tenantId/quota', (req, res) => {
  const { tenantId } = req.params;
  const tenant = tenantsStore.get(tenantId);

  if (!tenant) {
    return res.status(404).json({ error: '등록되지 않은 테넌트(기업)입니다.' });
  }

  const remaining = tenant.totalCredit - tenant.usedCredit;
  const usagePercentage = ((tenant.usedCredit / tenant.totalCredit) * 100).toFixed(1);

  return res.status(200).json({
    tenantId: tenant.id,
    name: tenant.name,
    totalCredit: tenant.totalCredit,
    usedCredit: tenant.usedCredit,
    remainingCredit: remaining,
    usagePercentage: `${usagePercentage}%`,
    isLocked: remaining <= 0,
    plan: tenant.plan
  });
});

// -------------------------------------------------------------
// [3] BFF AI Evaluation Handler (4-Agent Multi-Agent Pipeline)
// -------------------------------------------------------------
const MAX_PROMPT_LIST_ITEMS = 20;
const MAX_PROMPT_FIELD_CHARS = 500;

function sanitizePromptText(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_PROMPT_FIELD_CHARS);
}

function sanitizePromptList(value) {
  return (Array.isArray(value) ? value : [])
    .map(sanitizePromptText)
    .filter(Boolean)
    .slice(0, MAX_PROMPT_LIST_ITEMS);
}

/**
 * Prompt Studio settings arrive from the browser (the server has no localStorage).
 * Only known fields are accepted, each trimmed and length-capped, then formatted by the shared formatter.
 */
export function buildPromptAddendumFromSettings(promptSettings) {
  if (!promptSettings || typeof promptSettings !== 'object') return '';
  return formatCustomPromptAddendum({
    companyName: sanitizePromptText(promptSettings.companyName),
    coreValues: sanitizePromptList(promptSettings.coreValues),
    tabooWords: sanitizePromptList(promptSettings.tabooWords),
    customInstruction: sanitizePromptText(promptSettings.customInstruction)
  });
}

function upstreamHttpStatus(err) {
  if (err?.code === 'ANTHROPIC_API_KEY_MISSING') return 503;
  if (err?.code === 'ANTHROPIC_RATE_LIMITED') return 429;
  if (err?.code === 'ANTHROPIC_TIMEOUT') return 504;
  return 502;
}

/** 평가 1건이 쓸 수 있는 입력 상한 (AI 4회 호출의 입력 토큰과 최악의 원가를 묶어 둠) */
export const EVALUATE_LIMITS = {
  rawTextChars: 30_000,
  nameChars: 100
};

const handleEvaluation = async (req, res) => {
  try {
    const { name, applyJobId, rawText, promptSettings } = req.body || {};

    if (!rawText || !name) {
      return res.status(400).json({ error: 'Missing required parameters: name and rawText are required.' });
    }
    if (typeof rawText !== 'string' || typeof name !== 'string') {
      return res.status(400).json({ error: 'INVALID_PARAMETERS', message: 'name 과 rawText 는 문자열이어야 합니다.' });
    }
    if (rawText.length > EVALUATE_LIMITS.rawTextChars) {
      return res.status(413).json({
        error: 'RAW_TEXT_TOO_LONG',
        message: `자기소개서 본문은 ${EVALUATE_LIMITS.rawTextChars.toLocaleString()}자까지 평가할 수 있습니다. (현재 ${rawText.length.toLocaleString()}자)`
      });
    }
    if (name.length > EVALUATE_LIMITS.nameChars) {
      return res.status(400).json({ error: 'NAME_TOO_LONG', message: `이름은 ${EVALUATE_LIMITS.nameChars}자 이하로 입력하세요.` });
    }

    const requestedTenantId = String(req.headers['x-tenant-id'] || req.body?.tenantId || 'toss-payments').trim();

    // Token Auth & Cross-Tenant Isolation Check (enforced whenever Authorization header is provided)
    const authHeader = req.headers.authorization || '';
    if (authHeader.startsWith('Bearer ')) {
      const rawToken = authHeader.slice(7).trim();
      const verified = verifySsoToken(rawToken);
      if (!verified) {
        return res.status(401).json({
          error: 'UNAUTHORIZED',
          message: '로그인 세션이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요.'
        });
      }
      if (verified.tenantId && verified.tenantId !== requestedTenantId) {
        return res.status(403).json({
          error: 'TENANT_FORBIDDEN',
          message: '다른 기업의 워크스페이스에 대한 평가 권한이 없습니다.'
        });
      }
      if (String(verified.role || '').toUpperCase() === 'INTERVIEWER') {
        return res.status(403).json({
          error: 'ROLE_FORBIDDEN',
          message: '면접관(Interviewer) 권한은 조회 전용입니다. AI 서류 평가는 관리자 또는 채용 담당자만 실행할 수 있습니다.'
        });
      }
    }

    const tenantId = requestedTenantId;
    const tenant = tenantsStore.get(tenantId);
    if (tenant) {
      const remaining = (Number(tenant.totalCredit) || 0) - (Number(tenant.usedCredit) || 0);
      if (remaining < 1) {
        return res.status(402).json({
          error: 'CREDIT_EXHAUSTED',
          message: '잔여 평가 건수가 모두 소진되었습니다. 요금제를 충전한 뒤 다시 시도해 주세요.',
          remainingCredit: 0,
          plan: tenant.plan
        });
      }
    }

    if (!isClaudeConfigured()) {
      return res.status(503).json({
        error: 'SERVER_API_KEY_NOT_CONFIGURED',
        message: '서버에 ANTHROPIC_API_KEY가 설정되지 않았습니다. 게이트웨이 실행 환경(.env)에 키를 설정한 뒤 서버를 재시작하세요.'
      });
    }

    const jobTemplate = JOB_TEMPLATES.find(j => j.id === applyJobId) || JOB_TEMPLATES[0];

    // Server-side Defense-in-Depth PII Anonymization (in case caller bypassed client masking)
    const piiResult = anonymizePII(rawText, name);
    const cleanText = piiResult.anonymizedText;

    try {
      const baselineAddendum = buildBaselineFewShotAddendum(baselinesStore, tenantId, jobTemplate.id);
      const combinedAddendum = [buildPromptAddendumFromSettings(promptSettings), baselineAddendum]
        .filter(Boolean)
        .join('\n');

      // 4-Agent Orchestration Pipeline (Grounding -> Critic -> Supervisor + Interviewer) on Claude.
      // No single-prompt fallback and no fake scores: failures are reported honestly.
      const multiAgentResult = await executeMultiAgentEvaluation({
        name,
        jobTemplate,
        cleanText,
        originalRawText: cleanText,
        promptAddendum: combinedAddendum,
        tenantId
      });

      let remainingCredit = null;
      if (tenant) {
        const atomicDb = await deductCreditAtomicDb(tenantId, 1);
        if (atomicDb && atomicDb.success) {
          tenant.usedCredit = atomicDb.usedCredit;
          remainingCredit = atomicDb.remainingCredit;
        } else {
          tenant.usedCredit = Math.min(tenant.totalCredit, (Number(tenant.usedCredit) || 0) + 1);
          remainingCredit = Math.max(0, tenant.totalCredit - tenant.usedCredit);
          syncTenantToDb(tenant);
        }
        persistTenants();
      }

      return res.status(200).json({
        ...multiAgentResult,
        mode: 'BFF_MULTI_AGENT_GATEWAY',
        modelUsed: multiAgentResult.modelsUsed?.supervisor || resolveClaudeModel(),
        ...(remainingCredit !== null ? { remainingCredit } : {})
      });
    } catch (upstreamErr) {
      console.warn(`[BFF Gateway] Claude evaluation failed (${upstreamErr.code || 'ERROR'}): ${upstreamErr.message}`);
      return res.status(upstreamHttpStatus(upstreamErr)).json({
        error: upstreamErr.code || 'UPSTREAM_AI_FAILED',
        message: upstreamErr.message || 'Claude AI 평가 호출에 실패했습니다.'
      });
    }
  } catch (error) {
    console.error('API Gateway Error:', error.message);
    return res.status(500).json({
      error: 'GATEWAY_INTERNAL_ERROR',
      message: error.message || '서버 내부 오류가 발생했습니다.'
    });
  }
};

app.post('/api/v1/evaluate', handleEvaluation);
app.post('/api/v1/enterprise/vertex-evaluator', handleEvaluation);

// -------------------------------------------------------------
// [5] 지원자 결과 메일 발송 (Resend)
// -------------------------------------------------------------
// 스팸 중계 방지: 전체 API 제한(15분 200회)과 별도로 IP 당 1시간 30통
const mailLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'MAIL_RATE_LIMITED', message: '메일은 1시간에 30통까지 보낼 수 있습니다. 잠시 후 다시 시도하세요.' }
});

/**
 * 이 게이트웨이에는 사용자 인증이 없어서, 메일 API를 열어 두면 누구나 우리 인증 도메인 명의로
 * 아무 주소에나 메일을 보낼 수 있습니다(오픈 릴레이). 그래서 기본값은 꺼짐이며,
 * 인증과 수신자 제한이 있는 서버(Spring)로 옮기기 전까지는 MAIL_API_ENABLED=true 로도 운영에서 켜지 마세요.
 */
export function isMailApiEnabled(env = process.env) {
  return env.MAIL_API_ENABLED === 'true' && isMailConfigured(env);
}

app.get('/api/v1/notifications/status', (req, res) => {
  res.json({ emailEnabled: isMailApiEnabled() });
});

app.post('/api/v1/notifications/email', mailLimiter, async (req, res) => {
  if (!isMailApiEnabled()) {
    return res.status(503).json({
      error: 'MAIL_DISABLED',
      message: '메일 발송 기능이 일시적으로 꺼져 있습니다.'
    });
  }

  const { value, error } = validateMailRequest(req.body);
  if (error) return res.status(400).json({ error: 'INVALID_MAIL_REQUEST', message: error });

  try {
    const { id } = await sendMail(value);
    return res.status(201).json({ success: true, id });
  } catch (err) {
    console.warn('[메일 발송 실패]', err.message);
    return res.status(err.status || 500).json({ error: 'MAIL_SEND_FAILED', message: err.message });
  }
});

export const BATCH_MAIL_MAX = 50;

app.post('/api/v1/notifications/email/batch', mailLimiter, async (req, res) => {
  if (!isMailApiEnabled()) {
    return res.status(503).json({
      error: 'MAIL_DISABLED',
      message: '메일 발송 기능이 일시적으로 꺼져 있습니다.'
    });
  }

  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (items.length === 0) {
    return res.status(400).json({ error: 'EMPTY_BATCH', message: '발송할 대상자가 없습니다.' });
  }
  if (items.length > BATCH_MAIL_MAX) {
    return res.status(400).json({
      error: 'BATCH_TOO_LARGE',
      message: `한 번에 최대 ${BATCH_MAIL_MAX}명까지 일괄 발송할 수 있습니다.`
    });
  }

  const results = [];
  let sentCount = 0;
  let failedCount = 0;

  for (const item of items) {
    const applicantId = item?.applicantId || null;
    const { value, error } = validateMailRequest(item);
    if (error) {
      failedCount += 1;
      results.push({ applicantId, to: String(item?.to || ''), status: 'failed', error });
      continue;
    }
    try {
      const { id } = await sendMail(value);
      sentCount += 1;
      results.push({ applicantId, to: value.to, status: 'sent', id });
    } catch (err) {
      failedCount += 1;
      results.push({ applicantId, to: value.to, status: 'failed', error: err.message });
    }
  }

  return res.status(200).json({
    success: failedCount === 0,
    total: items.length,
    sentCount,
    failedCount,
    results
  });
});

// -------------------------------------------------------------
// [5] Candidate Direct-Submission Portal Endpoints (창업캠프 피드백)
// -------------------------------------------------------------
const portalLinksStore = new Map();
const portalSubmissionsStore = new Map(); // submissionId -> record
const PORTAL_ID_RE = /^portal_[A-Za-z0-9_-]{8,48}$/;
const PORTAL_EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

app.post('/api/v1/portal/links', apiLimiter, (req, res) => {
  const { tenantId = 'default', companyName = '채용 기업', jobId = 'tech_backend', jobTitle = '채용 공고', description = '', deadline = '' } = req.body || {};
  const cleanCompany = String(companyName || '').trim().slice(0, 80);
  const cleanTitle = String(jobTitle || '').trim().slice(0, 100);
  if (!cleanCompany || !cleanTitle) {
    return res.status(400).json({ error: 'INVALID_PORTAL_LINK', message: '회사명과 채용 공고명을 입력해 주세요.' });
  }
  const portalId = `portal_${crypto.randomBytes(6).toString('hex')}`;
  const link = {
    portalId,
    tenantId: String(tenantId || 'default').trim().slice(0, 80),
    companyName: cleanCompany,
    jobId: String(jobId || 'tech_backend').trim().slice(0, 80),
    jobTitle: cleanTitle,
    description: String(description || '').trim().slice(0, 500),
    deadline: String(deadline || '').trim().slice(0, 40),
    createdAt: new Date().toISOString()
  };
  portalLinksStore.set(portalId, link);
  syncPortalLinkToDb(link).catch(() => {});
  return res.status(201).json({ success: true, link });
});

app.get('/api/v1/portal/links/:portalId', (req, res) => {
  const { portalId } = req.params;
  if (!PORTAL_ID_RE.test(portalId)) {
    return res.status(400).json({ error: 'INVALID_PORTAL_ID', message: '올바른 접수 링크가 아닙니다.' });
  }
  const link = portalLinksStore.get(portalId);
  if (!link) {
    return res.status(404).json({ error: 'PORTAL_NOT_FOUND', message: '해당 채용 접수 링크를 찾을 수 없습니다.' });
  }
  return res.json({ success: true, link });
});

app.post('/api/v1/portal/links/:portalId/submissions', apiLimiter, (req, res) => {
  const { portalId } = req.params;
  const link = portalLinksStore.get(portalId);
  if (!link) {
    return res.status(404).json({ error: 'PORTAL_NOT_FOUND', message: '유효하지 않거나 만료된 채용 접수 링크입니다.' });
  }
  const name = String(req.body?.name || '').trim().slice(0, 60);
  const email = String(req.body?.email || '').trim().slice(0, 120);
  const rawText = String(req.body?.rawText || '').trim();
  const fileName = String(req.body?.fileName || '').trim().slice(0, 120);
  const consentAccepted = req.body?.consentAccepted !== false;

  if (!name) return res.status(400).json({ error: 'NAME_REQUIRED', message: '지원자 성함을 입력해 주세요.' });
  if (!PORTAL_EMAIL_RE.test(email)) return res.status(400).json({ error: 'INVALID_EMAIL', message: '올바른 이메일 주소를 입력해 주세요.' });
  if (!consentAccepted) {
    return res.status(400).json({ error: 'CONSENT_REQUIRED', message: '개인정보 수집·이용에 동의해 주세요.' });
  }
  if (rawText.length < 30 || rawText.length > 50000) {
    return res.status(400).json({ error: 'INVALID_TEXT', message: '자기소개서는 30자 이상 50,000자 이하로 입력해 주세요.' });
  }

  const tenant = tenantsStore.get(link.tenantId);
  const retentionDays = Number(tenant?.retentionDays) || 90;
  const nowIso = new Date().toISOString();
  const purgeAfterAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();

  const submissionId = `sub_${crypto.randomBytes(6).toString('hex')}`;
  const submission = {
    id: submissionId,
    portalId,
    tenantId: link.tenantId,
    jobId: link.jobId,
    jobTitle: link.jobTitle,
    name,
    email,
    rawText,
    fileName,
    consentAccepted: true,
    consentAcceptedAt: nowIso,
    purgeAfterAt,
    status: 'pending',
    submittedAt: nowIso
  };
  portalSubmissionsStore.set(submissionId, submission);
  syncPortalSubmissionToDb(submission);
  return res.status(201).json({ success: true, submissionId, submittedAt: submission.submittedAt, purgeAfterAt });
});

app.get('/api/v1/portal/submissions', (req, res) => {
  const tenantId = String(req.query.tenantId || '').trim();
  if (!tenantId) {
    return res.status(400).json({ error: 'TENANT_REQUIRED', message: '회사 ID가 필요합니다.' });
  }
  const list = Array.from(portalSubmissionsStore.values())
    .filter((s) => s.tenantId === tenantId)
    .sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt));
  return res.json({ success: true, submissions: list });
});

app.patch('/api/v1/portal/submissions/:submissionId', (req, res) => {
  const { submissionId } = req.params;
  const sub = portalSubmissionsStore.get(submissionId);
  if (!sub) return res.status(404).json({ error: 'NOT_FOUND', message: '접수 내역을 찾을 수 없습니다.' });
  const nextStatus = req.body?.status === 'imported' ? 'imported' : 'pending';
  sub.status = nextStatus;
  portalSubmissionsStore.set(submissionId, sub);
  return res.json({ success: true, submission: sub });
});

// -------------------------------------------------------------
// [5] Real Email/Password Auth (Signup, Login, Session, Logout)
// -------------------------------------------------------------
const usersStore = new Map(); // email (lowercase) -> user record with salted scrypt hash
const ordersStore = new Map(); // orderId -> billing order record

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !String(storedHash).includes(':')) return false;
  const [salt, keyHex] = String(storedHash).split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function loadPersistedUsers() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (fs.existsSync(USERS_STORE_FILE)) {
      const entries = JSON.parse(fs.readFileSync(USERS_STORE_FILE, 'utf8'));
      if (Array.isArray(entries)) {
        for (const u of entries) {
          if (u?.email && u?.passwordHash) usersStore.set(u.email.toLowerCase(), u);
        }
      }
    }
  } catch (err) {
    console.warn('[UserStore] Failed to load persisted users:', err.message);
  }
}

function persistUsers() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(USERS_STORE_FILE, JSON.stringify(Array.from(usersStore.values()), null, 2), 'utf8');
  } catch (err) {
    console.warn('[UserStore] Failed to persist users:', err.message);
  }
}

function loadPersistedOrders() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (fs.existsSync(ORDERS_STORE_FILE)) {
      const entries = JSON.parse(fs.readFileSync(ORDERS_STORE_FILE, 'utf8'));
      if (Array.isArray(entries)) {
        for (const o of entries) {
          if (o?.orderId) ordersStore.set(o.orderId, o);
        }
      }
    }
  } catch (err) {
    console.warn('[OrderStore] Failed to load persisted orders:', err.message);
  }
}

function persistOrders() {
  if (process.env.NODE_ENV === 'test') return;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(ORDERS_STORE_FILE, JSON.stringify(Array.from(ordersStore.values()), null, 2), 'utf8');
  } catch (err) {
    console.warn('[OrderStore] Failed to persist orders:', err.message);
  }
}

loadPersistedUsers();
loadPersistedOrders();

function toSafeUser(record) {
  return {
    id: record.id,
    sub: record.id,
    name: record.name,
    email: record.email,
    role: record.role,
    roleTitle: record.roleTitle,
    tenantId: record.tenantId,
    tenantName: record.tenantName,
    provider: 'Check-Mate Account',
    isDemo: false,
    createdAt: record.createdAt
  };
}

const AUTH_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

app.post('/api/v1/auth/signup', (req, res) => {
  const {
    companyName,
    name,
    email,
    password,
    industry = '중소 · 벤처기업',
    roleTitle = '대표 / 채용 총괄',
    plan = 'Free'
  } = req.body || {};

  const cleanCompany = String(companyName || '').trim().slice(0, 64);
  const cleanName = String(name || '').trim().slice(0, 40);
  const cleanEmail = String(email || '').trim().toLowerCase().slice(0, 254);
  const rawPassword = String(password || '');

  if (!cleanCompany) return res.status(400).json({ error: 'COMPANY_REQUIRED', message: '회사명을 입력해 주세요.' });
  if (!cleanName) return res.status(400).json({ error: 'NAME_REQUIRED', message: '담당자 이름을 입력해 주세요.' });
  if (!AUTH_EMAIL_RE.test(cleanEmail)) return res.status(400).json({ error: 'INVALID_EMAIL', message: '올바른 이메일 주소를 입력해 주세요.' });
  if (rawPassword.length < 8) return res.status(400).json({ error: 'WEAK_PASSWORD', message: '비밀번호는 8자 이상으로 설정해 주세요.' });
  if (req.body?.termsAccepted === false || req.body?.dpaAccepted === false) {
    return res.status(400).json({ error: 'CONSENT_REQUIRED', message: '이용약관 및 개인정보 처리 위탁 동의가 필요합니다.' });
  }
  if (usersStore.has(cleanEmail)) {
    return res.status(409).json({ error: 'EMAIL_EXISTS', message: '이미 가입된 이메일입니다. 로그인해 주세요.' });
  }

  let tenantId = buildTenantSlug(cleanCompany);
  while (tenantsStore.has(tenantId)) {
    tenantId = buildTenantSlug(cleanCompany);
  }

  const initialCredits = plan === 'Starter' ? 150 : plan === 'Pro' ? 500 : plan === 'Season Credit' ? 50 : 10;
  const newTenant = {
    id: tenantId,
    name: cleanCompany,
    domain: cleanEmail.split('@')[1] || `${tenantId}.local`,
    plan: plan || 'Free',
    totalCredit: initialCredits,
    usedCredit: 0,
    subscriptionStatus: plan === 'Starter' || plan === 'Pro' ? 'active' : 'free',
    industry: String(industry || '중소 · 벤처기업').trim().slice(0, 80),
    isCustom: true,
    createdAt: new Date().toISOString()
  };
  tenantsStore.set(tenantId, newTenant);
  persistTenants();
  syncTenantToDb(newTenant);

  const nowIso = new Date().toISOString();
  const userRecord = {
    id: `usr_${crypto.randomBytes(6).toString('hex')}`,
    name: cleanName,
    email: cleanEmail,
    passwordHash: hashPassword(rawPassword),
    role: 'ADMIN',
    roleTitle: String(roleTitle || '대표 / 채용 총괄').trim().slice(0, 40),
    tenantId: newTenant.id,
    tenantName: newTenant.name,
    termsAcceptedAt: nowIso,
    dpaAcceptedAt: nowIso,
    createdAt: nowIso
  };
  usersStore.set(cleanEmail, userRecord);
  persistUsers();
  syncUserToDb(userRecord);

  const safeUser = toSafeUser(userRecord);
  const token = signSsoToken({ ...safeUser, issuedAt: new Date().toISOString() });

  return res.status(201).json({
    success: true,
    token,
    user: safeUser,
    tenant: newTenant
  });
});

app.post('/api/v1/auth/login', (req, res) => {
  const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
  const rawPassword = String(req.body?.password || '');

  if (!AUTH_EMAIL_RE.test(cleanEmail) || !rawPassword) {
    return res.status(400).json({ error: 'INVALID_INPUT', message: '이메일과 비밀번호를 입력해 주세요.' });
  }

  const userRecord = usersStore.get(cleanEmail);
  if (!userRecord || !verifyPassword(rawPassword, userRecord.passwordHash)) {
    return res.status(401).json({ error: 'INVALID_CREDENTIALS', message: '이메일 또는 비밀번호가 올바르지 않습니다.' });
  }

  const tenant = tenantsStore.get(userRecord.tenantId) || null;
  const safeUser = toSafeUser(userRecord);
  const token = signSsoToken({ ...safeUser, issuedAt: new Date().toISOString() });

  return res.status(200).json({
    success: true,
    token,
    user: safeUser,
    tenant
  });
});

app.get('/api/v1/auth/me', (req, res) => {
  const authHeader = req.headers.authorization || '';
  const rawToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : String(req.query.token || '');
  const verified = verifySsoToken(rawToken);
  if (!verified) {
    return res.status(401).json({ authenticated: false, error: 'UNAUTHORIZED', message: '로그인이 필요합니다.' });
  }
  const latestTenant = verified.tenantId ? (tenantsStore.get(verified.tenantId) || null) : null;
  return res.status(200).json({
    authenticated: true,
    user: verified,
    tenant: latestTenant
  });
});

app.post('/api/v1/auth/logout', (req, res) => {
  return res.status(200).json({ success: true });
});

// -------------------------------------------------------------
// [6] Billing Plans & Payment Checkout / Confirm (TossPayments-Ready)
// -------------------------------------------------------------
export const BILLING_PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    label: '스타터 (월 구독)',
    billingType: 'subscription',
    priceKrw: 99000,
    credits: 150,
    badge: '중소기업 추천',
    summary: '월 150명 서류 AI 검증 · 채용 1회 기준 약 74만 원 절감',
    features: [
      '월 150건 4단계 AI 교차 검증',
      '개인정보 자동 가림 + 3색 원문 형광펜',
      '맞춤 면접 질문 · 서류·면접 15점 편차 경고',
      '합불 메일 원클릭 일괄 발송'
    ]
  },
  {
    id: 'pro',
    name: 'Pro',
    label: '프로 (월 구독)',
    billingType: 'subscription',
    priceKrw: 290000,
    credits: 500,
    badge: '성장 기업 인기',
    summary: '월 500명 대규모 채용 · 지원자 직접 접수 포털 & 수습 관리 포함',
    features: [
      '월 500건 4단계 AI 교차 검증',
      '지원자 전용 접수 링크 포털 무제한 생성',
      '수습기간·연계형 인턴·성과 고과 연계',
      '면접관 실시간 공유 링크 · 팀원 무제한'
    ]
  },
  {
    id: 'season',
    name: 'Season Credit',
    label: '비수기 이용권 (1회 충전)',
    billingType: 'one_time',
    priceKrw: 39000,
    credits: 50,
    badge: '정기 결제 부담 없음',
    summary: '채용이 드문 시기에 50건만 필요할 때 1회 결제 (6개월 유효)',
    features: [
      '50건 즉시 충전 (유효기간 6개월)',
      '자동 갱신 없음 · 필요할 때만 재충전',
      'Starter의 모든 AI 검증·면접 질문 기능 포함',
      '동아리·소규모 스타트업 수시 채용 최적화'
    ]
  }
];

const PAYMENT_METHOD_LABELS = {
  card: '신용/체크카드',
  tosspay: '토스페이',
  kakaopay: '카카오페이',
  transfer: '계좌이체'
};

app.get('/api/v1/billing/plans', (req, res) => {
  return res.status(200).json({
    plans: BILLING_PLANS,
    provider: 'tosspayments',
    mode: TOSS_SECRET_KEY ? 'live' : 'sandbox',
    clientKey: TOSS_CLIENT_KEY
  });
});

app.post('/api/v1/billing/checkout', (req, res) => {
  const {
    tenantId,
    planId,
    paymentMethod = 'card',
    buyerName = '',
    buyerEmail = '',
    cardLast4 = '',
    taxInfo = null
  } = req.body || {};

  const plan = BILLING_PLANS.find((p) => p.id === String(planId || '').toLowerCase());
  if (!plan) {
    return res.status(400).json({ error: 'INVALID_PLAN', message: '유효하지 않은 요금제입니다.' });
  }

  const cleanTenantId = String(tenantId || '').trim();
  if (!cleanTenantId) {
    return res.status(400).json({ error: 'TENANT_REQUIRED', message: '결제할 기업(회사) 정보가 필요합니다.' });
  }

  const cleanEmail = String(buyerEmail || '').trim();
  if (cleanEmail && !AUTH_EMAIL_RE.test(cleanEmail)) {
    return res.status(400).json({ error: 'INVALID_EMAIL', message: '영수증을 받을 올바른 이메일 주소를 입력해 주세요.' });
  }

  const methodKey = PAYMENT_METHOD_LABELS[paymentMethod] ? paymentMethod : 'card';
  const orderId = `ord_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const order = {
    orderId,
    tenantId: cleanTenantId,
    planId: plan.id,
    planName: plan.name,
    planLabel: plan.label,
    billingType: plan.billingType,
    amount: plan.priceKrw,
    credits: plan.credits,
    paymentMethod: methodKey,
    paymentMethodLabel: PAYMENT_METHOD_LABELS[methodKey],
    buyerName: String(buyerName || '채용 담당자').trim().slice(0, 40),
    buyerEmail: cleanEmail.slice(0, 254),
    cardLast4: String(cardLast4 || '').replace(/\D/g, '').slice(-4),
    taxInfo: taxInfo && taxInfo.businessNo
      ? {
          businessNo: String(taxInfo.businessNo || '').trim().slice(0, 32),
          companyName: String(taxInfo.companyName || '').trim().slice(0, 80),
          ceoName: String(taxInfo.ceoName || '').trim().slice(0, 40),
          taxEmail: String(taxInfo.taxEmail || cleanEmail).trim().slice(0, 254)
        }
      : null,
    status: 'PENDING',
    mode: TOSS_SECRET_KEY ? 'live' : 'sandbox',
    createdAt: new Date().toISOString()
  };

  ordersStore.set(orderId, order);
  persistOrders();

  return res.status(201).json({
    success: true,
    order,
    clientKey: TOSS_CLIENT_KEY,
    mode: order.mode
  });
});

app.post('/api/v1/billing/confirm', async (req, res) => {
  const { orderId, paymentKey, amount, tenantId } = req.body || {};
  const order = ordersStore.get(String(orderId || ''));

  if (!order) {
    return res.status(404).json({ error: 'ORDER_NOT_FOUND', message: '주문 정보를 찾을 수 없습니다.' });
  }
  if (order.status === 'PAID') {
    const existingTenant = tenantsStore.get(order.tenantId) || null;
    return res.status(200).json({ success: true, alreadyConfirmed: true, order, tenant: existingTenant });
  }
  if (Number(amount) !== order.amount) {
    return res.status(400).json({
      error: 'AMOUNT_MISMATCH',
      message: '결제 금액이 주문 금액과 일치하지 않아 승인이 차단되었습니다.'
    });
  }
  if (tenantId && String(tenantId) !== order.tenantId) {
    return res.status(403).json({ error: 'TENANT_MISMATCH', message: '주문한 기업 정보와 일치하지 않습니다.' });
  }

  let approvedPaymentKey = String(paymentKey || `pay_${crypto.randomBytes(8).toString('hex')}`);
  let receiptUrl = '';
  let approvalNumber = String(Math.floor(10000000 + Math.random() * 90000000));

  if (TOSS_SECRET_KEY) {
    try {
      const basicToken = Buffer.from(`${TOSS_SECRET_KEY}:`).toString('base64');
      const tossRes = await fetch('https://api.tosspayments.com/v1/payments/confirm', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          paymentKey: approvedPaymentKey,
          orderId: order.orderId,
          amount: order.amount
        })
      });
      const tossBody = await tossRes.json().catch(() => ({}));
      if (!tossRes.ok) {
        order.status = 'FAILED';
        order.failureReason = tossBody.message || 'PG 결제 승인에 실패했습니다.';
        ordersStore.set(order.orderId, order);
        persistOrders();
        return res.status(400).json({
          error: tossBody.code || 'PG_CONFIRM_FAILED',
          message: tossBody.message || '토스페이먼츠 결제 승인에 실패했습니다.'
        });
      }
      approvedPaymentKey = tossBody.paymentKey || approvedPaymentKey;
      receiptUrl = tossBody.receipt?.url || '';
      approvalNumber = tossBody.card?.approveNo || approvalNumber;
    } catch (err) {
      return res.status(502).json({ error: 'PG_NETWORK_ERROR', message: `결제 서버 연결 오류: ${err.message}` });
    }
  }

  const paidAt = new Date().toISOString();
  const nextBillingDate = order.billingType === 'subscription'
    ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    : new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();

  order.status = 'PAID';
  order.paymentKey = approvedPaymentKey;
  order.approvalNumber = approvalNumber;
  order.receiptUrl = receiptUrl;
  order.paidAt = paidAt;
  order.nextBillingDate = nextBillingDate;
  ordersStore.set(order.orderId, order);
  persistOrders();

  // Apply plan & credit top-up to tenant immediately
  let tenant = tenantsStore.get(order.tenantId);
  if (!tenant) {
    tenant = {
      id: order.tenantId,
      name: order.buyerName || order.tenantId,
      domain: `${order.tenantId}.local`,
      plan: order.planName,
      totalCredit: order.credits,
      usedCredit: 0,
      subscriptionStatus: order.billingType === 'subscription' ? 'active' : 'one_time',
      nextBillingDate,
      isCustom: true,
      createdAt: paidAt
    };
  } else {
    tenant.plan = order.planName;
    tenant.totalCredit = (Number(tenant.totalCredit) || 0) + order.credits;
    tenant.subscriptionStatus = order.billingType === 'subscription' ? 'active' : (tenant.subscriptionStatus || 'one_time');
    tenant.nextBillingDate = nextBillingDate;
    if (order.taxInfo) tenant.taxInfo = order.taxInfo;
  }
  if (order.taxInfo && !tenant.taxInfo) tenant.taxInfo = order.taxInfo;
  tenantsStore.set(order.tenantId, tenant);
  persistTenants();
  syncTenantToDb(tenant);
  syncOrderToDb(order);

  return res.status(200).json({
    success: true,
    order,
    tenant,
    receipt: {
      orderId: order.orderId,
      approvalNumber,
      amount: order.amount,
      creditsAdded: order.credits,
      planName: order.planName,
      paymentMethodLabel: order.paymentMethodLabel,
      paidAt,
      nextBillingDate,
      mode: order.mode,
      receiptUrl,
      taxInfo: order.taxInfo || null
    }
  });
});

app.get('/api/v1/billing/history/:tenantId', (req, res) => {
  const { tenantId } = req.params;
  const tenant = tenantsStore.get(tenantId) || null;
  const orders = Array.from(ordersStore.values())
    .filter((o) => o.tenantId === tenantId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

  return res.status(200).json({
    tenantId,
    plan: tenant?.plan || 'Free',
    subscriptionStatus: tenant?.subscriptionStatus || 'free',
    nextBillingDate: tenant?.nextBillingDate || null,
    totalCredit: tenant?.totalCredit ?? 0,
    usedCredit: tenant?.usedCredit ?? 0,
    remainingCredit: Math.max(0, (tenant?.totalCredit ?? 0) - (tenant?.usedCredit ?? 0)),
    orders
  });
});

const requireAdminGuard = createRoleGuard(verifySsoToken, ['ADMIN']);

app.post('/api/v1/billing/cancel', requireAdminGuard, (req, res) => {
  const tenantId = String(req.body?.tenantId || '').trim();
  const tenant = tenantsStore.get(tenantId);
  if (!tenant) {
    return res.status(404).json({ error: 'TENANT_NOT_FOUND', message: '기업 정보를 찾을 수 없습니다.' });
  }
  tenant.subscriptionStatus = 'canceled';
  tenant.canceledAt = new Date().toISOString();
  tenantsStore.set(tenantId, tenant);
  persistTenants();
  syncTenantToDb(tenant);

  return res.status(200).json({
    success: true,
    tenant,
    message: '정기 결제가 해지되었습니다. 남은 평가 건수는 유효기간까지 그대로 사용하실 수 있습니다.'
  });
});

// Register TossPayments Recurring Billing Key (자동 정기결제용 빌링키 발급)
app.post('/api/v1/billing/billing-key', async (req, res) => {
  const { tenantId, authKey, customerKey } = req.body || {};
  const cleanTenantId = String(tenantId || '').trim();
  const tenant = tenantsStore.get(cleanTenantId);
  if (!tenant) {
    return res.status(404).json({ error: 'TENANT_NOT_FOUND', message: '기업 정보를 찾을 수 없습니다.' });
  }

  let billingKey = `bkey_${crypto.randomBytes(8).toString('hex')}`;
  if (TOSS_SECRET_KEY && authKey && customerKey) {
    try {
      const basicToken = Buffer.from(`${TOSS_SECRET_KEY}:`).toString('base64');
      const tossRes = await fetch('https://api.tosspayments.com/v1/billing/authorizations/issue', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ authKey, customerKey })
      });
      const tossBody = await tossRes.json().catch(() => ({}));
      if (!tossRes.ok) {
        return res.status(400).json({
          error: tossBody.code || 'BILLING_KEY_FAILED',
          message: tossBody.message || '정기결제 빌링키 발급에 실패했습니다.'
        });
      }
      billingKey = tossBody.billingKey || billingKey;
    } catch (err) {
      return res.status(502).json({ error: 'PG_NETWORK_ERROR', message: err.message });
    }
  }

  tenant.billingKey = billingKey;
  tenantsStore.set(cleanTenantId, tenant);
  persistTenants();
  syncTenantToDb(tenant);

  return res.status(200).json({
    success: true,
    billingKeyRegistered: true,
    mode: TOSS_SECRET_KEY ? 'live' : 'sandbox'
  });
});

// -------------------------------------------------------------
// [7] Data Retention & Auto-Purge Compliance (채용절차법 30/90/180일 자동 파기)
// -------------------------------------------------------------
const ALLOWED_RETENTION_DAYS = new Set([30, 90, 180]);

app.get('/api/v1/tenants/:tenantId/retention', (req, res) => {
  const tenant = tenantsStore.get(req.params.tenantId);
  if (!tenant) return res.status(404).json({ error: 'TENANT_NOT_FOUND', message: '기업 정보를 찾을 수 없습니다.' });
  const retentionDays = Number(tenant.retentionDays) || 90;
  const now = Date.now();
  const expiredCount = Array.from(portalSubmissionsStore.values()).filter(
    (s) => s.tenantId === tenant.id && s.purgeAfterAt && new Date(s.purgeAfterAt).getTime() <= now
  ).length;
  return res.status(200).json({
    tenantId: tenant.id,
    retentionDays,
    expiredCount,
    legalBasis: '채용절차의 공정화에 관한 법률 제11조 · 개인정보보호법 제21조'
  });
});

app.patch('/api/v1/tenants/:tenantId/retention', requireAdminGuard, (req, res) => {
  const tenant = tenantsStore.get(req.params.tenantId);
  if (!tenant) return res.status(404).json({ error: 'TENANT_NOT_FOUND', message: '기업 정보를 찾을 수 없습니다.' });
  const days = Number(req.body?.retentionDays);
  if (!ALLOWED_RETENTION_DAYS.has(days)) {
    return res.status(400).json({ error: 'INVALID_RETENTION_DAYS', message: '보관 기간은 30일, 90일, 180일 중 선택해 주세요.' });
  }
  tenant.retentionDays = days;
  tenantsStore.set(tenant.id, tenant);
  persistTenants();
  syncTenantToDb(tenant);
  return res.status(200).json({ success: true, tenantId: tenant.id, retentionDays: days });
});

app.post('/api/v1/tenants/:tenantId/purge-expired', requireAdminGuard, (req, res) => {
  const tenant = tenantsStore.get(req.params.tenantId);
  if (!tenant) return res.status(404).json({ error: 'TENANT_NOT_FOUND', message: '기업 정보를 찾을 수 없습니다.' });
  const now = Date.now();
  let purgedCount = 0;
  for (const [id, sub] of portalSubmissionsStore.entries()) {
    if (sub.tenantId === tenant.id && sub.purgeAfterAt && new Date(sub.purgeAfterAt).getTime() <= now) {
      portalSubmissionsStore.delete(id);
      purgedCount += 1;
    }
  }
  return res.status(200).json({ success: true, tenantId: tenant.id, purgedCount });
});

// -------------------------------------------------------------
// [8] Custom Company JD -> 5-Competency Criteria Generator & Store
// -------------------------------------------------------------
const customJobsStore = new Map(); // `${tenantId}:${jobId}` -> job template

export function buildCriteriaFromJD(title, jdText) {
  const combined = `${title || ''} ${jdText || ''}`.toLowerCase();
  const isManufacturing = /설비|시공|제조|생산|공정|품질|안전|cad|현장|기계|전기|건축|플랜트/.test(combined);
  const isSales = /영업|b2b|수주|거래처|매출|계약|고객사|사업개발|제안서/.test(combined);
  const isMarketing = /마케팅|퍼포먼스|브랜드|콘텐츠|sns|광고|roas|그로스|캠페인/.test(combined);
  const isMedical = /간호|병원|의료|임상|환자|원무|보건|약국|재활/.test(combined);
  const isFinanceHr = /회계|재무|세무|인사|노무|총무|경영지원|급여|결산/.test(combined);

  let competencies;
  let focusTags;

  if (isManufacturing) {
    competencies = [
      { id: 'tech_skill', name: '현장 설비·기술 이해도', weight: 30, color: '#3B82F6' },
      { id: 'problem_solving', name: '공정 트러블슈팅·품질 개선', weight: 25, color: '#8B5CF6' },
      { id: 'ethics', name: '안전 규정 준수·책임감', weight: 20, color: '#EC4899' },
      { id: 'teamwork', name: '현장·협력사 소통 협업', weight: 15, color: '#10B981' },
      { id: 'growth', name: '신공법 학습·적응력', weight: 10, color: '#F59E0B' }
    ];
    focusTags = ['현장경험', '안전수칙', '품질개선', '납기준수'];
  } else if (isSales) {
    competencies = [
      { id: 'problem_solving', name: '고객 니즈 발굴·제안 역량', weight: 30, color: '#3B82F6' },
      { id: 'tech_skill', name: '매출·수주 정량 성과', weight: 25, color: '#8B5CF6' },
      { id: 'teamwork', name: '협상·커뮤니케이션', weight: 20, color: '#10B981' },
      { id: 'growth', name: '신규 거래처 개척 주도성', weight: 15, color: '#F59E0B' },
      { id: 'ethics', name: '계약 신뢰·사후 관리', weight: 10, color: '#EC4899' }
    ];
    focusTags = ['B2B수주', '매출지표', '고객협상', '장기유지'];
  } else if (isMarketing) {
    competencies = [
      { id: 'tech_skill', name: '데이터 분석·매체 운영력', weight: 30, color: '#8B5CF6' },
      { id: 'problem_solving', name: '캠페인 가설 검증·ROAS 개선', weight: 25, color: '#3B82F6' },
      { id: 'growth', name: '콘텐츠 기획·트렌드 감각', weight: 20, color: '#F59E0B' },
      { id: 'teamwork', name: '유관부서·대행사 협업', weight: 15, color: '#10B981' },
      { id: 'ethics', name: '목표 달성 집요함', weight: 10, color: '#EC4899' }
    ];
    focusTags = ['전환율개선', 'ROAS', '콘텐츠기획', '데이터분석'];
  } else if (isMedical) {
    competencies = [
      { id: 'tech_skill', name: '임상·의료 실무 전문성', weight: 30, color: '#3B82F6' },
      { id: 'ethics', name: '환자 안전·윤리 의식', weight: 25, color: '#EC4899' },
      { id: 'teamwork', name: '환자 공감·의료진 협업', weight: 20, color: '#10B981' },
      { id: 'problem_solving', name: '응급·돌발 상황 대처력', weight: 15, color: '#8B5CF6' },
      { id: 'growth', name: '지속적 직무 역량 개발', weight: 10, color: '#F59E0B' }
    ];
    focusTags = ['환자안전', '임상경험', '응급대응', '협업소통'];
  } else if (isFinanceHr) {
    competencies = [
      { id: 'tech_skill', name: '회계·노무·규정 실무 정확성', weight: 30, color: '#3B82F6' },
      { id: 'ethics', name: '보안 의식·윤리적 책임감', weight: 25, color: '#EC4899' },
      { id: 'problem_solving', name: '프로세스 개선·리스크 예방', weight: 20, color: '#8B5CF6' },
      { id: 'teamwork', name: '임직원·외부기관 소통', weight: 15, color: '#10B981' },
      { id: 'growth', name: '제도 변화 학습·적응력', weight: 10, color: '#F59E0B' }
    ];
    focusTags = ['정확성', '법규준수', '프로세스개선', '보안의식'];
  } else {
    competencies = [
      { id: 'problem_solving', name: '문제 해결력·논리적 사고', weight: 30, color: '#3B82F6' },
      { id: 'tech_skill', name: '직무 핵심 전문성', weight: 25, color: '#8B5CF6' },
      { id: 'teamwork', name: '협업·커뮤니케이션', weight: 20, color: '#10B981' },
      { id: 'growth', name: '주도성·성장 가능성', weight: 15, color: '#F59E0B' },
      { id: 'ethics', name: '책임감·조직 적합성', weight: 10, color: '#EC4899' }
    ];
    focusTags = ['정량성과', '본인기여도', '문제해결', '협업경험'];
  }

  // Extract up to 3 extra domain keywords from JD text (e.g., CAD, React, SQL, ISO, ERP)
  const techKeywords = (String(jdText || '').match(/\b[A-Za-z][A-Za-z0-9.+#-]{1,14}\b/g) || [])
    .filter((w) => !/^(the|and|for|with|from|this|that|http|https|www|com)$/i.test(w))
    .slice(0, 3);
  const mergedTags = Array.from(new Set([...focusTags, ...techKeywords])).slice(0, 6);

  return { competencies, focusTags: mergedTags };
}

app.post('/api/v1/jobs/generate-criteria', (req, res) => {
  const { tenantId = 'toss-payments', title, jdText = '', save = true } = req.body || {};
  const cleanTitle = String(title || '').trim().slice(0, 80);
  const cleanJd = String(jdText || '').trim().slice(0, 15000);

  if (!cleanTitle) {
    return res.status(400).json({ error: 'TITLE_REQUIRED', message: '채용 직무명을 입력해 주세요.' });
  }
  if (cleanJd.length < 20) {
    return res.status(400).json({ error: 'JD_TOO_SHORT', message: '채용 공고(JD) 내용을 20자 이상 입력해 주세요.' });
  }

  const { competencies, focusTags } = buildCriteriaFromJD(cleanTitle, cleanJd);
  const jobId = `custom_${crypto.randomBytes(4).toString('hex')}`;
  const jobTemplate = {
    id: jobId,
    tenantId: String(tenantId).trim(),
    title: cleanTitle,
    description: `${cleanTitle} 채용 공고 기반 맞춤 5대 평가 기준`,
    jdText: cleanJd,
    competencies,
    focusTags,
    isCustom: true,
    createdAt: new Date().toISOString()
  };

  if (save) {
    customJobsStore.set(`${jobTemplate.tenantId}:${jobId}`, jobTemplate);
    syncCustomJobToDb(jobTemplate);
  }

  return res.status(201).json({ success: true, jobTemplate });
});

app.get('/api/v1/jobs/:tenantId', (req, res) => {
  const tenantId = String(req.params.tenantId || '').trim();
  const list = Array.from(customJobsStore.values())
    .filter((j) => j.tenantId === tenantId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return res.status(200).json({ tenantId, jobs: list });
});

// -------------------------------------------------------------
// [9] Team Member Invites & Role Collaboration (팀원 초대)
// -------------------------------------------------------------
const invitesStore = new Map(); // inviteId -> invite record
const ALLOWED_INVITE_ROLES = new Set(['ADMIN', 'RECRUITER', 'INTERVIEWER']);

app.get('/api/v1/tenants/:tenantId/members', (req, res) => {
  const tenantId = String(req.params.tenantId || '').trim();
  const members = Array.from(usersStore.values())
    .filter((u) => u.tenantId === tenantId)
    .map(toSafeUser);
  const invites = Array.from(invitesStore.values())
    .filter((inv) => inv.tenantId === tenantId)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return res.status(200).json({ tenantId, members, invites });
});

app.post('/api/v1/tenants/:tenantId/invites', requireAdminGuard, async (req, res) => {
  const tenantId = String(req.params.tenantId || '').trim();
  const tenant = tenantsStore.get(tenantId);
  if (!tenant) return res.status(404).json({ error: 'TENANT_NOT_FOUND', message: '기업 정보를 찾을 수 없습니다.' });

  const email = String(req.body?.email || '').trim().toLowerCase();
  const role = ALLOWED_INVITE_ROLES.has(req.body?.role) ? req.body.role : 'INTERVIEWER';
  const roleTitle = String(req.body?.roleTitle || (role === 'RECRUITER' ? '채용 담당자' : '실무 면접관')).trim().slice(0, 40);
  const invitedBy = String(req.body?.invitedBy || '관리자').trim().slice(0, 40);

  if (!AUTH_EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'INVALID_EMAIL', message: '초대할 팀원의 올바른 이메일을 입력해 주세요.' });
  }

  const inviteId = `inv_${crypto.randomBytes(6).toString('hex')}`;
  const publicBase = (process.env.PUBLIC_APP_URL || 'https://hr-evaluator-frontend-pt3ki5ggua-du.a.run.app').replace(/\/+$/, '');
  const invite = {
    inviteId,
    tenantId,
    tenantName: tenant.name,
    email,
    role,
    roleTitle,
    invitedBy,
    inviteUrl: `${publicBase}/?invite=${inviteId}`,
    status: 'pending',
    expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    createdAt: new Date().toISOString()
  };
  invitesStore.set(inviteId, invite);
  syncInviteToDb(invite);

  // Best-effort invite email if Resend is configured
  let emailSent = false;
  if (isMailConfigured()) {
    try {
      await sendMail({
        to: email,
        subject: `[${tenant.name}] Check-Mate 채용 워크스페이스 초대`,
        text: `${invitedBy}님이 ${tenant.name}의 ${roleTitle} 역할로 초대했습니다.\n아래 링크에서 비밀번호를 설정하고 참여하세요:\n${invite.inviteUrl}`
      });
      emailSent = true;
    } catch {
      emailSent = false;
    }
  }

  return res.status(201).json({ success: true, invite, emailSent });
});

app.get('/api/v1/invites/:inviteId', (req, res) => {
  const invite = invitesStore.get(req.params.inviteId);
  if (!invite || invite.status !== 'pending') {
    return res.status(404).json({ error: 'INVITE_NOT_FOUND', message: '유효하지 않거나 만료된 초대 링크입니다.' });
  }
  return res.status(200).json({ success: true, invite });
});

app.post('/api/v1/invites/:inviteId/accept', (req, res) => {
  const invite = invitesStore.get(req.params.inviteId);
  if (!invite || invite.status !== 'pending') {
    return res.status(404).json({ error: 'INVITE_NOT_FOUND', message: '유효하지 않거나 이미 사용된 초대입니다.' });
  }
  const cleanName = String(req.body?.name || '').trim().slice(0, 40);
  const rawPassword = String(req.body?.password || '');
  if (!cleanName) return res.status(400).json({ error: 'NAME_REQUIRED', message: '이름을 입력해 주세요.' });
  if (rawPassword.length < 8) return res.status(400).json({ error: 'WEAK_PASSWORD', message: '비밀번호는 8자 이상으로 설정해 주세요.' });

  const userRecord = {
    id: `usr_${crypto.randomBytes(6).toString('hex')}`,
    name: cleanName,
    email: invite.email,
    passwordHash: hashPassword(rawPassword),
    role: invite.role,
    roleTitle: invite.roleTitle,
    tenantId: invite.tenantId,
    tenantName: invite.tenantName,
    termsAcceptedAt: new Date().toISOString(),
    dpaAcceptedAt: new Date().toISOString(),
    createdAt: new Date().toISOString()
  };
  usersStore.set(invite.email, userRecord);
  persistUsers();
  syncUserToDb(userRecord);

  invite.status = 'accepted';
  invite.acceptedAt = new Date().toISOString();
  invitesStore.set(invite.inviteId, invite);
  syncInviteToDb(invite);

  const safeUser = toSafeUser(userRecord);
  const token = signSsoToken({ ...safeUser, issuedAt: new Date().toISOString() });
  const tenant = tenantsStore.get(invite.tenantId) || null;
  return res.status(201).json({ success: true, token, user: safeUser, tenant });
});

app.delete('/api/v1/tenants/:tenantId/invites/:inviteId', (req, res) => {
  const invite = invitesStore.get(req.params.inviteId);
  if (!invite || invite.tenantId !== req.params.tenantId) {
    return res.status(404).json({ error: 'INVITE_NOT_FOUND', message: '초대 내역을 찾을 수 없습니다.' });
  }
  invite.status = 'revoked';
  invitesStore.set(invite.inviteId, invite);
  syncInviteToDb(invite);
  return res.status(200).json({ success: true, inviteId: invite.inviteId });
});

// -------------------------------------------------------------
// [10] Production SaaS Domain & SPF/DKIM Readiness Status
// -------------------------------------------------------------
app.get('/api/v1/system/domain-status', (req, res) => {
  const publicAppUrl = process.env.PUBLIC_APP_URL || '';
  const mailFrom = process.env.MAIL_FROM || '';
  const isCustomDomain = Boolean(publicAppUrl && !publicAppUrl.includes('.a.run.app') && !publicAppUrl.includes('localhost'));
  const isCustomMailDomain = Boolean(mailFrom && !mailFrom.includes('resend.dev'));

  return res.status(200).json({
    supabaseDbConnected: isServerSupabaseEnabled(),
    tossLiveMode: Boolean(TOSS_SECRET_KEY),
    mailProviderConfigured: isMailConfigured(),
    customAppDomainConfigured: isCustomDomain,
    customMailDomainConfigured: isCustomMailDomain,
    publicAppUrl: publicAppUrl || '기본 Cloud Run 도메인 사용 중',
    mailFromDomain: mailFrom ? (mailFrom.split('@')[1] || mailFrom) : '미설정 (Resend 도메인 인증 필요)'
  });
});

// -------------------------------------------------------------
// [11] Enterprise v2 Stores & Routes (Async Queue, Password Reset,
//      Interview Scheduler, Hired-Alumni Baselines, Audit Log CSV)
// -------------------------------------------------------------
const batchJobsStore = new Map();
const interviewSchedulesStore = new Map();
const baselinesStore = new Map();
const auditLogsStore = [];
const passwordResetStore = new Map();

function recordAudit({
  tenantId = 'toss-payments',
  actorName = '시스템',
  actorRole = 'SYSTEM',
  action = 'EVENT',
  targetName = '',
  beforeScore = null,
  afterScore = null,
  reason = '',
  metadata = {}
}) {
  const entry = {
    id: `aud_${crypto.randomBytes(6).toString('hex')}`,
    tenantId: String(tenantId || 'toss-payments').trim(),
    actorName: String(actorName || '시스템').slice(0, 50),
    actorRole: String(actorRole || 'SYSTEM').slice(0, 30),
    action: String(action || 'EVENT').slice(0, 60),
    targetName: String(targetName || '').slice(0, 120),
    beforeScore,
    afterScore,
    reason: String(reason || '').slice(0, 300),
    metadata,
    createdAt: new Date().toISOString()
  };
  auditLogsStore.unshift(entry);
  if (auditLogsStore.length > 2000) auditLogsStore.length = 2000;
  appendAuditLogToDb(entry).catch(() => {});
  return entry;
}

registerEnterpriseRoutes(app, {
  tenantsStore,
  usersStore,
  batchJobsStore,
  interviewSchedulesStore,
  baselinesStore,
  auditLogsStore,
  passwordResetStore,
  verifySsoToken,
  hashPassword,
  persistUsers,
  persistTenants,
  syncUserToDb,
  syncTenantToDb,
  syncBatchJobToDb,
  syncInterviewScheduleToDb,
  syncBaselineToDb,
  deleteBaselineFromDb,
  appendAuditLogToDb,
  deductCreditAtomicDb,
  executeMultiAgentEvaluation,
  isClaudeConfigured,
  anonymizePII,
  JOB_TEMPLATES,
  buildPromptAddendumFromSettings,
  isMailConfigured,
  sendMail,
  recordAudit
});

// Hydrate from Supabase on server startup when configured
if (isServerSupabaseEnabled()) {
  hydrateStoresFromSupabase({
    tenantsStore,
    usersStore,
    ordersStore,
    portalLinksStore,
    portalSubmissionsStore,
    sharedEvaluationsStore,
    invitesStore,
    customJobsStore,
    batchJobsStore,
    interviewSchedulesStore,
    baselinesStore,
    auditLogsStore
  }).then((res) => {
    if (res.hydrated) console.log('✅ Hydrated multi-tenant stores from Supabase PostgreSQL');
  });
}

// JSON 본문 오류를 HTML 이 아니라 JSON 으로 응답 (클라이언트가 한국어 메시지를 그대로 표시함)
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'PAYLOAD_TOO_LARGE', message: '요청 본문이 너무 큽니다. 문서를 줄여서 다시 시도하세요.' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'INVALID_JSON', message: '요청 본문 형식(JSON)이 올바르지 않습니다.' });
  }
  const status = err?.status || err?.statusCode;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    // body-parser 의 기타 4xx (지원하지 않는 charset/encoding 등)는 500 으로 바꾸지 않음
    return res.status(status).json({ error: 'BAD_REQUEST', message: '요청을 처리할 수 없습니다.' });
  }
  console.error('Unhandled gateway error:', err?.message);
  return res.status(500).json({ error: 'GATEWAY_INTERNAL_ERROR', message: '서버 내부 오류가 발생했습니다.' });
});

// Only start server if not in test environment
if (process.env.NODE_ENV !== 'test') {
  const server = app.listen(PORT, () => {
    console.log(`🚀 Enterprise HR API Gateway running on port ${PORT}`);
  });

  process.on('SIGTERM', () => {
    console.log('SIGTERM signal received: closing HTTP server');
    server.close(() => {
      console.log('HTTP server closed');
    });
  });
}

export default app;
