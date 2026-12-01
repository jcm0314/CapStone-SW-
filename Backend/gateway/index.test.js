// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import http from 'http';
import app, { buildPromptAddendumFromSettings, EVALUATE_LIMITS, isMailApiEnabled, isShareApiEnabled } from './index.js';
import { __setClaudeClientForTests, createClaudeClient } from '../../Front/services/agents/claudeClient.js';

let server;
let baseUrl;

beforeAll(async () => {
  await new Promise((resolve) => {
    // Listen on dynamic available port
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

afterAll(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

describe('Check-Mate Express API Gateway Endpoints', () => {
  it('GET /health: 서버 헬스체크가 정상(UP)이어야 한다', async () => {
    const res = await fetch(`${baseUrl}/health`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('UP');
    expect(body.service).toBe('hr-evaluator-api-gateway');
  });

  describe('Share API 기본값 꺼짐 (무인증 공유 저장소 노출 방지)', () => {
    it('SHARE_API_ENABLED 가 없으면 생성·조회·메모가 모두 503 SHARES_DISABLED 여야 한다', async () => {
      const saved = process.env.SHARE_API_ENABLED;
      delete process.env.SHARE_API_ENABLED;
      try {
        const responses = await Promise.all([
          fetch(`${baseUrl}/api/v1/shares`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ shareId: 'eval_disabled_check', applicantSnapshot: {} })
          }),
          fetch(`${baseUrl}/api/v1/shares/eval_disabled_check`),
          fetch(`${baseUrl}/api/v1/shares/eval_disabled_check/notes`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ content: 'x' })
          })
        ]);
        for (const res of responses) {
          expect(res.status).toBe(503);
          expect((await res.json()).error).toBe('SHARES_DISABLED');
        }
      } finally {
        if (saved === undefined) delete process.env.SHARE_API_ENABLED;
        else process.env.SHARE_API_ENABLED = saved;
      }
    });

    it('isShareApiEnabled: 명시적으로 true 일 때만 켜져야 한다', () => {
      expect(isShareApiEnabled({})).toBe(false);
      expect(isShareApiEnabled({ SHARE_API_ENABLED: 'false' })).toBe(false);
      expect(isShareApiEnabled({ SHARE_API_ENABLED: 'true' })).toBe(true);
    });
  });

  describe('Multi-Interviewer Share & Collaboration API (SHARE_API_ENABLED=true)', () => {
    let savedShareFlag;
    beforeAll(() => {
      savedShareFlag = process.env.SHARE_API_ENABLED;
      process.env.SHARE_API_ENABLED = 'true';
    });
    afterAll(() => {
      if (savedShareFlag === undefined) delete process.env.SHARE_API_ENABLED;
      else process.env.SHARE_API_ENABLED = savedShareFlag;
    });

    const sampleSharePayload = {
      shareId: 'eval_unit_test_999',
      tenantId: 'toss-payments',
      createdBy: { name: '김서아 수석', role: 'RECRUITER' },
      expiresHours: 24,
      applicantSnapshot: {
        id: 'app_unit_01',
        name: '정지훈',
        rawText: '대규모 트래픽 분산 시스템 개발 경험',
        analysis: {
          summary: { totalScore: 92, decision: 'STRONG_PASS' }
        }
      }
    };

    it('POST /api/v1/shares: 스냅샷을 성공적으로 저장해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/shares`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sampleSharePayload)
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.shareId).toBe('eval_unit_test_999');
    });

    it('GET /api/v1/shares/:shareId: 저장된 스냅샷을 정상 조회해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/shares/eval_unit_test_999`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.applicantSnapshot.name).toBe('정지훈');
      expect(body.tenantId).toBe('toss-payments');
      expect(body.collaborativeNotes.length).toBeGreaterThan(0);
    });

    it('POST /api/v1/shares/:shareId/notes: 면접관 실시간 협업 코멘트를 추가해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/shares/eval_unit_test_999/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          author: '박도현 팀장',
          role: 'INTERVIEWER',
          content: '분산 락 구현 질문에 명확하게 답변함.',
          scoreAdjustment: 5
        })
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.success).toBe(true);
      expect(body.note.author).toBe('박도현 팀장');
      expect(body.note.scoreAdjustment).toBe(5);
      expect(body.collaborativeNotes.length).toBeGreaterThan(1);
    });

    it('GET /api/v1/shares/:shareId: 존재하지 않는 shareId는 404를 반환해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/shares/eval_non_existent`);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.error).toContain('찾을 수 없습니다');
    });

    const postShare = (body) => fetch(`${baseUrl}/api/v1/shares`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    it('POST /api/v1/shares: 이미 있는 shareId 는 덮어쓰지 않고 409 여야 한다', async () => {
      const res = await postShare({
        ...sampleSharePayload,
        applicantSnapshot: { ...sampleSharePayload.applicantSnapshot, name: '덮어쓰기 시도' }
      });
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe('SHARE_ID_TAKEN');

      const stored = await (await fetch(`${baseUrl}/api/v1/shares/eval_unit_test_999`)).json();
      expect(stored.applicantSnapshot.name).toBe('정지훈');
    });

    it('POST /api/v1/shares: 형식이 잘못된 shareId 는 400 이어야 한다', async () => {
      const res = await postShare({ ...sampleSharePayload, shareId: '../etc/passwd' });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('INVALID_SHARE_ID');
    });

    it('POST /api/v1/shares: 만료 시간은 최대 168시간으로 제한돼야 한다', async () => {
      const before = Date.now();
      const res = await postShare({ ...sampleSharePayload, shareId: 'eval_ttl_cap_check', expiresHours: 24 * 365 * 100 });
      expect(res.status).toBe(201);
      const { expiresAt } = await res.json();
      const hours = (new Date(expiresAt).getTime() - before) / 3_600_000;
      expect(hours).toBeLessThanOrEqual(168.01);
      expect(hours).toBeGreaterThan(167.9);
    });

    it('POST /api/v1/shares/:shareId/notes: 점수 보정은 ±20, 메모 길이는 2000자로 제한돼야 한다', async () => {
      const clamped = await fetch(`${baseUrl}/api/v1/shares/eval_unit_test_999/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: '과도한 보정 시도', scoreAdjustment: 999, role: 'ADMIN' })
      });
      expect(clamped.status).toBe(200);
      const { note } = await clamped.json();
      expect(note.scoreAdjustment).toBe(20);
      expect(note.role).toBe('INTERVIEWER');

      const tooLong = await fetch(`${baseUrl}/api/v1/shares/eval_unit_test_999/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'a'.repeat(2001) })
      });
      expect(tooLong.status).toBe(400);
      expect((await tooLong.json()).error).toBe('NOTE_TOO_LONG');
    });
  });

  describe('Enterprise SSO & Multi-Tenancy API', () => {
    it('POST /api/v1/auth/sso-login & GET /api/v1/auth/verify: HMAC-SHA256 서명된 SSO 토큰을 발급하고 검증해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/auth/sso-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider: 'Google Workspace',
          targetRole: 'ADMIN',
          tenantId: 'toss-payments'
        })
      });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.token).toBeDefined();
      expect(body.token).toContain('.');
      expect(body.user.role).toBe('ADMIN');
      expect(body.user.tenantId).toBe('toss-payments');

      // 정상 서명 토큰 검증
      const verifyRes = await fetch(`${baseUrl}/api/v1/auth/verify`, {
        headers: { Authorization: `Bearer ${body.token}` }
      });
      expect(verifyRes.status).toBe(200);
      const verifyBody = await verifyRes.json();
      expect(verifyBody.valid).toBe(true);
      expect(verifyBody.user.tenantId).toBe('toss-payments');

      // 위변조 토큰 검증 거부
      const tamperedRes = await fetch(`${baseUrl}/api/v1/auth/verify`, {
        headers: { Authorization: `Bearer ${body.token}tampered` }
      });
      expect(tamperedRes.status).toBe(401);
    });

    it('GET /api/v1/tenants: 등록된 기업(테넌트) 목록을 반환해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/tenants`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.tenants.length).toBe(3);
      expect(body.tenants.map(t => t.id)).toContain('toss-payments');
      expect(body.tenants.map(t => t.id)).toContain('daangn');
    });

    it('GET /api/v1/tenants/:tenantId/quota: 테넌트 크레딧 쿼터를 계산해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/quota`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.tenantId).toBe('toss-payments');
      expect(body.remainingCredit).toBe(420000); // 500k - 80k
      expect(body.isLocked).toBe(false);
    });
  });

  describe('POST /api/v1/evaluate (Claude 4-Agent, SDK 모킹 — 네트워크 없음)', () => {
    const savedKey = process.env.ANTHROPIC_API_KEY;
    const sampleBody = {
      name: '김민준',
      applyJobId: 'tech_backend',
      rawText: '연락처 minjun@test.com. Redis 캐싱을 도입하여 응답 시간을 3초에서 0.4초로 단축했습니다.'
    };

    afterEach(() => {
      __setClaudeClientForTests(null);
      if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY;
      else process.env.ANTHROPIC_API_KEY = savedKey;
    });

    const post = (body, headers = {}) => fetch(`${baseUrl}/api/v1/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body)
    });

    it('ANTHROPIC_API_KEY가 없으면 503과 한국어 안내 메시지를 반환해야 한다 (가짜 점수 없음)', async () => {
      delete process.env.ANTHROPIC_API_KEY;
      const res = await post(sampleBody);
      expect(res.status).toBe(503);
      const body = await res.json();
      expect(body.error).toBe('SERVER_API_KEY_NOT_CONFIGURED');
      expect(body.message).toContain('ANTHROPIC_API_KEY가 설정되지 않았습니다');
      expect(body.analysis).toBeUndefined();
    });

    it('4개 에이전트를 Claude로 실행하고, PII가 마스킹된 본문 + Prompt Studio 설정만 전송해야 한다', async () => {
      process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
      const create = vi.fn(async (params) => {
        const prompt = params.messages[0].content;
        let data;
        if (prompt.includes('Grounding Agent"입니다')) {
          data = { groundingEvidences: [{ quote: 'Redis 캐싱을 도입하여 응답 시간을 3초에서 0.4초로 단축했습니다.', type: 'positive', competencyId: 'tech_skill', scoreImpact: 12, title: '정량 성과', explanation: 'e' }], agentSummary: 'ok' };
        } else if (prompt.includes('Critic Agent (비판적 검증관)')) {
          data = { aiTextProbability: 8, exaggerationRisk: 'LOW', critiqueNotes: 'ok', flaggedQuotes: [], recommendedPenalty: 0 };
        } else if (prompt.includes('Supervisor Agent (최종 의사결정')) {
          data = { summary: { totalScore: 86, decision: 'STRONG_PASS', decisionReason: 'r', aiTextProbability: 8 }, competencyScores: { problem_solving: 85, tech_skill: 90, teamwork: 80, growth: 82, ethics: 84 }, executiveComments: 'c' };
        } else {
          data = { interviewQuestions: [{ basedQuote: 'Redis 캐싱을 도입하여', category: '기술적 사실 검증', question: 'q', intent: 'i', checklist: ['a'] }] };
        }
        return { model: 'claude-opus-5-5', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(data) }], usage: {} };
      });
      __setClaudeClientForTests({ beta: { messages: { create } } });

      const res = await post({
        ...sampleBody,
        promptSettings: { companyName: '테스트전자', coreValues: ['고객 집착'], tabooWords: ['열정페이'], customInstruction: '정직성 검증', injected: 'ignored' }
      }, { 'X-Tenant-Id': 'daangn' });

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.mode).toBe('BFF_MULTI_AGENT_GATEWAY');
      expect(body.modelUsed).toBe('claude-opus-5-5');
      expect(body.analysis.summary.totalScore).toBe(86);
      expect(body.analysis.groundingEvidences[0].startIndex).toBeGreaterThanOrEqual(0);
      expect(create).toHaveBeenCalledTimes(4);
      for (const [params] of create.mock.calls) {
        const prompt = params.messages[0].content;
        expect(prompt).not.toContain('minjun@test.com');
        expect(prompt).not.toContain('김민준');
        expect(prompt).toContain('테스트전자');
        expect(prompt).not.toContain('ignored');
        expect(params.output_config.format.type).toBe('json_schema');
      }
    });

    it('Claude 인증 실패 시 단일 프롬프트 재시도/가짜 점수 없이 502와 한국어 메시지를 반환해야 한다', async () => {
      process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
      const fetchMock = vi.fn(async () => new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401, headers: { 'content-type': 'application/json' } }));
      __setClaudeClientForTests(createClaudeClient({ apiKey: 'bad', fetch: fetchMock }));

      const res = await post(sampleBody);
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body.error).toBe('ANTHROPIC_AUTH_FAILED');
      expect(body.message).toContain('인증에 실패');
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    describe('입력 상한 (AI 호출 비용 상한)', () => {
      it(`본문이 ${EVALUATE_LIMITS.rawTextChars}자를 넘으면 Claude 를 호출하지 않고 413 RAW_TEXT_TOO_LONG 이어야 한다`, async () => {
        process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
        const create = vi.fn();
        __setClaudeClientForTests({ beta: { messages: { create } } });

        const res = await post({ ...sampleBody, rawText: '가'.repeat(EVALUATE_LIMITS.rawTextChars + 1) });
        expect(res.status).toBe(413);
        expect((await res.json()).error).toBe('RAW_TEXT_TOO_LONG');
        expect(create).not.toHaveBeenCalled();
      });

      it('문자열이 아닌 본문은 400 INVALID_PARAMETERS 여야 한다', async () => {
        process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
        const res = await post({ ...sampleBody, rawText: { injected: true } });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('INVALID_PARAMETERS');
      });

      it('1MB 를 넘는 요청 본문은 HTML 이 아니라 JSON 413 PAYLOAD_TOO_LARGE 여야 한다', async () => {
        const res = await post({ ...sampleBody, rawText: 'a'.repeat(1_100_000) });
        expect(res.status).toBe(413);
        expect(res.headers.get('content-type')).toContain('application/json');
        expect((await res.json()).error).toBe('PAYLOAD_TOO_LARGE');
      });

      it('깨진 JSON 은 400 INVALID_JSON 이어야 한다', async () => {
        const res = await fetch(`${baseUrl}/api/v1/evaluate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{"name": "a", "rawText": '
        });
        expect(res.status).toBe(400);
        expect((await res.json()).error).toBe('INVALID_JSON');
      });
    });
  });

  describe('Mail API (기본값 꺼짐: 무인증 오픈 릴레이 방지)', () => {
    const MAIL_ENV_KEYS = ['MAIL_API_ENABLED', 'RESEND_API_KEY', 'RESEND_FROM'];
    let savedEnv;

    beforeEach(() => {
      savedEnv = Object.fromEntries(MAIL_ENV_KEYS.map((k) => [k, process.env[k]]));
    });

    afterEach(() => {
      for (const k of MAIL_ENV_KEYS) {
        if (savedEnv[k] === undefined) delete process.env[k];
        else process.env[k] = savedEnv[k];
      }
    });

    const mailBody = { to: 'someone@example.com', subject: '안내', text: '본문' };
    const sendMailRequest = () => fetch(`${baseUrl}/api/v1/notifications/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(mailBody)
    });

    it('Resend 키가 설정돼 있어도 MAIL_API_ENABLED 가 없으면 상태는 꺼짐이어야 한다', async () => {
      process.env.RESEND_API_KEY = 'test-key';
      process.env.RESEND_FROM = 'Check-Mate <noreply@example.com>';
      delete process.env.MAIL_API_ENABLED;

      const res = await fetch(`${baseUrl}/api/v1/notifications/status`);
      expect(res.status).toBe(200);
      expect((await res.json()).emailEnabled).toBe(false);
    });

    it('Resend 키가 설정돼 있어도 MAIL_API_ENABLED 가 없으면 발송 요청은 503 MAIL_DISABLED 여야 한다', async () => {
      process.env.RESEND_API_KEY = 'test-key';
      process.env.RESEND_FROM = 'Check-Mate <noreply@example.com>';
      delete process.env.MAIL_API_ENABLED;

      const res = await sendMailRequest();
      expect(res.status).toBe(503);
      expect((await res.json()).error).toBe('MAIL_DISABLED');
    });

    it('isMailApiEnabled: 명시적으로 켜고 Resend 설정이 있을 때만 true 여야 한다', () => {
      const configured = { RESEND_API_KEY: 'k', RESEND_FROM: 'f' };
      expect(isMailApiEnabled({ ...configured })).toBe(false);
      expect(isMailApiEnabled({ ...configured, MAIL_API_ENABLED: 'false' })).toBe(false);
      expect(isMailApiEnabled({ MAIL_API_ENABLED: 'true' })).toBe(false);
      expect(isMailApiEnabled({ ...configured, MAIL_API_ENABLED: 'true' })).toBe(true);
    });
  });

  describe('buildPromptAddendumFromSettings', () => {
    it('알려진 필드만 허용하고 길이/개수를 제한해야 한다', () => {
      const addendum = buildPromptAddendumFromSettings({
        companyName: 'A'.repeat(2000),
        coreValues: Array.from({ length: 50 }, (_, i) => `v${i}`),
        tabooWords: ['x'],
        customInstruction: 'ok'
      });
      expect(addendum).toContain('A'.repeat(500));
      expect(addendum).not.toContain('A'.repeat(501));
      expect(addendum).toContain('v19');
      expect(addendum).not.toContain('v20');
      expect(buildPromptAddendumFromSettings(null)).toBe('');
    });
  });

  describe('POST /api/v1/tenants/register (실제 기업 워크스페이스 가입)', () => {
    it('회사명·담당자·이메일로 새 워크스페이스를 생성하고 서명된 토큰과 쿼터를 반환해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/tenants/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '(주)성운이엔지',
          industry: '엔지니어링 · 제조',
          plan: 'Starter',
          adminName: '한상혁',
          adminEmail: 'hr@sungwoon.co.kr'
        })
      });

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.tenant.name).toBe('(주)성운이엔지');
      expect(body.tenant.plan).toBe('Starter');
      expect(body.tenant.totalCredit).toBe(50);
      expect(body.user.role).toBe('ADMIN');
      expect(body.user.isDemo).toBe(false);
      expect(body.token).toMatch(/^chk_sso_/);

      const listRes = await fetch(`${baseUrl}/api/v1/tenants`);
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();
      expect(listBody.tenants.some((t) => t.id === body.tenant.id)).toBe(true);

      const verifyRes = await fetch(`${baseUrl}/api/v1/auth/verify`, {
        headers: { Authorization: `Bearer ${body.token}` }
      });
      expect(verifyRes.status).toBe(200);
      const verifyBody = await verifyRes.json();
      expect(verifyBody.valid).toBe(true);
      expect(verifyBody.user.tenantId).toBe(body.tenant.id);
    });

    it('이메일 형식이 올바르지 않으면 400을 반환해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/tenants/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '아이보테크',
          adminName: '최승천',
          adminEmail: 'invalid-email'
        })
      });
      expect(res.status).toBe(400);
    });
  });

  describe('실제 이메일/비밀번호 회원가입 · 로그인 · 세션 검증 (/api/v1/auth/*)', () => {
    it('회원가입 → 중복 이메일 차단(409) → 로그인 성공 → 비밀번호 오류 차단(401) → /auth/me 검증까지 동작해야 한다', async () => {
      const uniqueEmail = `hr_${Date.now()}@sungwoon.co.kr`;
      const signupRes = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: '(주)성운이엔지',
          name: '김대표',
          email: uniqueEmail,
          password: 'Password1234!',
          industry: '제조·설비'
        })
      });
      expect(signupRes.status).toBe(201);
      const signupBody = await signupRes.json();
      expect(signupBody.success).toBe(true);
      expect(signupBody.user.email).toBe(uniqueEmail);
      expect(signupBody.user.passwordHash).toBeUndefined();
      expect(signupBody.tenant.name).toBe('(주)성운이엔지');
      expect(signupBody.token).toMatch(/^chk_sso_/);

      // Duplicate email must be rejected with 409
      const dupRes = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: '중복회사',
          name: '홍길동',
          email: uniqueEmail,
          password: 'Password1234!'
        })
      });
      expect(dupRes.status).toBe(409);

      // Wrong password must fail with 401
      const wrongPwRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: uniqueEmail, password: 'WrongPassword!' })
      });
      expect(wrongPwRes.status).toBe(401);

      // Valid login must succeed
      const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: uniqueEmail, password: 'Password1234!' })
      });
      expect(loginRes.status).toBe(200);
      const loginBody = await loginRes.json();
      expect(loginBody.token).toMatch(/^chk_sso_/);
      expect(loginBody.tenant.id).toBe(signupBody.tenant.id);

      // /api/v1/auth/me with Bearer token
      const meRes = await fetch(`${baseUrl}/api/v1/auth/me`, {
        headers: { Authorization: `Bearer ${loginBody.token}` }
      });
      expect(meRes.status).toBe(200);
      const meBody = await meRes.json();
      expect(meBody.authenticated).toBe(true);
      expect(meBody.user.email).toBe(uniqueEmail);
    });
  });

  describe('요금제 선택 · 결제 승인 · 금액 위변조 차단 · 구독 해지 (/api/v1/billing/*)', () => {
    it('요금제 목록 조회 → 주문 생성 → 금액 위변조 차단(400) → 정상 승인 & 크레딧 즉시 충전 → 내역 조회 → 해지까지 동작해야 한다', async () => {
      const plansRes = await fetch(`${baseUrl}/api/v1/billing/plans`);
      expect(plansRes.status).toBe(200);
      const plansBody = await plansRes.json();
      expect(plansBody.plans).toHaveLength(3);
      expect(plansBody.plans.some((p) => p.id === 'starter' && p.priceKrw === 99000)).toBe(true);

      // Create checkout order for Starter (99,000 KRW, +150 credits)
      const checkoutRes = await fetch(`${baseUrl}/api/v1/billing/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'billing-test-org',
          planId: 'starter',
          paymentMethod: 'card',
          buyerName: '김대표',
          buyerEmail: 'ceo@testorg.co.kr',
          cardLast4: '4242'
        })
      });
      expect(checkoutRes.status).toBe(201);
      const checkoutBody = await checkoutRes.json();
      expect(checkoutBody.order.amount).toBe(99000);
      expect(checkoutBody.order.credits).toBe(150);

      // Tampered amount must be rejected with 400
      const tamperRes = await fetch(`${baseUrl}/api/v1/billing/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: checkoutBody.order.orderId,
          paymentKey: 'pay_tamper_test',
          amount: 100,
          tenantId: 'billing-test-org'
        })
      });
      expect(tamperRes.status).toBe(400);

      // Valid confirmation succeeds and tops up credits immediately
      const confirmRes = await fetch(`${baseUrl}/api/v1/billing/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: checkoutBody.order.orderId,
          paymentKey: 'pay_valid_test',
          amount: 99000,
          tenantId: 'billing-test-org'
        })
      });
      expect(confirmRes.status).toBe(200);
      const confirmBody = await confirmRes.json();
      expect(confirmBody.success).toBe(true);
      expect(confirmBody.order.status).toBe('PAID');
      expect(confirmBody.tenant.plan).toBe('Starter');
      expect(confirmBody.tenant.totalCredit).toBe(150);
      expect(confirmBody.receipt.approvalNumber).toBeTruthy();

      // History returns paid order
      const histRes = await fetch(`${baseUrl}/api/v1/billing/history/billing-test-org`);
      expect(histRes.status).toBe(200);
      const histBody = await histRes.json();
      expect(histBody.orders).toHaveLength(1);
      expect(histBody.orders[0].status).toBe('PAID');

      // Cancel recurring subscription
      const cancelRes = await fetch(`${baseUrl}/api/v1/billing/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: 'billing-test-org' })
      });
      expect(cancelRes.status).toBe(200);
      const cancelBody = await cancelRes.json();
      expect(cancelBody.tenant.subscriptionStatus).toBe('canceled');
    });

    it('B2B 세금계산서 정보 저장 및 정기결제 빌링키 발급 API가 정상 동작해야 한다', async () => {
      const checkoutRes = await fetch(`${baseUrl}/api/v1/billing/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'billing-b2b-org',
          planId: 'pro',
          paymentMethod: 'card',
          buyerName: '박재무',
          buyerEmail: 'finance@b2borg.co.kr',
          taxInfo: {
            requested: true,
            businessNo: '123-45-67890',
            companyName: '(주)비투비테스트',
            ceoName: '박대표'
          }
        })
      });
      expect(checkoutRes.status).toBe(201);
      const { order } = await checkoutRes.json();
      expect(order.taxInfo.businessNo).toBe('123-45-67890');

      const confirmRes = await fetch(`${baseUrl}/api/v1/billing/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.orderId,
          paymentKey: 'pay_b2b_ok',
          amount: 290000,
          tenantId: 'billing-b2b-org'
        })
      });
      expect(confirmRes.status).toBe(200);
      const confirmBody = await confirmRes.json();
      expect(confirmBody.receipt.taxInfo.companyName).toBe('(주)비투비테스트');

      const bkRes = await fetch(`${baseUrl}/api/v1/billing/billing-key`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'billing-b2b-org',
          customerKey: 'cust_b2b_01',
          authKey: 'auth_test_key_123'
        })
      });
      expect(bkRes.status).toBe(200);
      const bkBody = await bkRes.json();
      expect(bkBody.success).toBe(true);
      expect(bkBody.billingKeyRegistered).toBe(true);
    });
  });

  describe('1~3순위 멀티 기업 SaaS API (권한/크레딧 검사, 자동 파기, 맞춤 JD, 팀원 초대, 도메인 점검)', () => {
    it('약관 미동의 회원가입(400), 평가 시 타사 토큰 차단(403) 및 잘못된 토큰 차단(401)이 동작해야 한다', async () => {
      const noConsentRes = await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: '동의미체크사',
          name: '김미체크',
          email: `noconsent_${Date.now()}@test.co.kr`,
          password: 'Password1234!',
          termsAccepted: false,
          dpaAccepted: true
        })
      });
      expect(noConsentRes.status).toBe(400);

      // Register Company A to get a real signed Bearer token
      const regRes = await fetch(`${baseUrl}/api/v1/tenants/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: '권한검증기업A',
          adminName: '대표A',
          adminEmail: `adminA_${Date.now()}@companya.co.kr`
        })
      });
      const regBody = await regRes.json();

      // Invalid Bearer token -> 401
      const badTokRes = await fetch(`${baseUrl}/api/v1/evaluate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': regBody.tenant.id,
          Authorization: 'Bearer chk_sso_tampered.invalid'
        },
        body: JSON.stringify({
          name: '홍길동',
          applyJobId: 'tech_backend',
          rawText: '백엔드 개발 경력 5년 Spring Boot Kafka 운영 경험이 있습니다.'
        })
      });
      expect(badTokRes.status).toBe(401);

      // Cross-tenant Bearer token -> 403
      const crossRes = await fetch(`${baseUrl}/api/v1/evaluate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': 'toss-payments',
          Authorization: `Bearer ${regBody.token}`
        },
        body: JSON.stringify({
          name: '홍길동',
          applyJobId: 'tech_backend',
          rawText: '백엔드 개발 경력 5년 Spring Boot Kafka 운영 경험이 있습니다.'
        })
      });
      expect(crossRes.status).toBe(403);
    });

    it('채용절차법 보관 기간 설정(30/90/180일) 및 만료 파기가 동작해야 한다', async () => {
      const patchRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/retention`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays: 30 })
      });
      expect(patchRes.status).toBe(200);
      const patchBody = await patchRes.json();
      expect(patchBody.retentionDays).toBe(30);

      const badPatch = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/retention`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays: 77 })
      });
      expect(badPatch.status).toBe(400);

      const purgeRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/purge-expired`, {
        method: 'POST'
      });
      expect(purgeRes.status).toBe(200);
      const purgeBody = await purgeRes.json();
      expect(typeof purgeBody.purgedCount).toBe('number');
    });

    it('회사별 맞춤 채용 공고(JD)로 5대 평가 기준(가중치 합 100%)을 자동 생성·조회해야 한다', async () => {
      const genRes = await fetch(`${baseUrl}/api/v1/jobs/generate-criteria`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'sungwoon-jd-test',
          title: 'PLC 설비 공정 엔지니어',
          jdText: '자동화 설비 설계, PLC 제어, CAD 도면 해석, 현장 안전 및 품질(QA/QC) 관리 담당자를 모집합니다.'
        })
      });
      expect(genRes.status).toBe(201);
      const genBody = await genRes.json();
      expect(genBody.jobTemplate.title).toBe('PLC 설비 공정 엔지니어');
      expect(genBody.jobTemplate.competencies).toHaveLength(5);
      const weightSum = genBody.jobTemplate.competencies.reduce((s, c) => s + c.weight, 0);
      expect(weightSum).toBe(100);

      const listRes = await fetch(`${baseUrl}/api/v1/jobs/sungwoon-jd-test`);
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();
      expect(listBody.jobs.some((j) => j.id === genBody.jobTemplate.id)).toBe(true);
    });

    it('팀원 초대 링크 생성 → 초대 조회 → 초대 수락(가입) → 멤버 목록 조회 → 초대 취소가 동작해야 한다', async () => {
      const inviteEmail = `interviewer_${Date.now()}@sungwoon.co.kr`;
      const createRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: inviteEmail,
          role: 'INTERVIEWER',
          roleTitle: '기술팀장 (면접관)',
          invitedBy: '대표이사'
        })
      });
      expect(createRes.status).toBe(201);
      const { invite } = await createRes.json();
      expect(invite.inviteId).toMatch(/^inv_/);

      const getRes = await fetch(`${baseUrl}/api/v1/invites/${invite.inviteId}`);
      expect(getRes.status).toBe(200);
      const getBody = await getRes.json();
      expect(getBody.invite.email).toBe(inviteEmail);

      const acceptRes = await fetch(`${baseUrl}/api/v1/invites/${invite.inviteId}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '김면접', password: 'Password1234!' })
      });
      expect(acceptRes.status).toBe(201);
      const acceptBody = await acceptRes.json();
      expect(acceptBody.user.role).toBe('INTERVIEWER');
      expect(acceptBody.token).toMatch(/^chk_sso_/);

      const membersRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/members`);
      expect(membersRes.status).toBe(200);
      const membersBody = await membersRes.json();
      expect(membersBody.members.some((m) => m.email === inviteEmail)).toBe(true);

      // Create a second invite and revoke it
      const create2 = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `revoke_${Date.now()}@sungwoon.co.kr`, role: 'RECRUITER' })
      });
      const inv2 = (await create2.json()).invite;
      const delRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/invites/${inv2.inviteId}`, {
        method: 'DELETE'
      });
      expect(delRes.status).toBe(200);
    });

    it('도메인 · SPF/DKIM · DB · PG 상용 준비 상태 점검 API가 정상 응답해야 한다', async () => {
      const res = await fetch(`${baseUrl}/api/v1/system/domain-status`);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(typeof body.supabaseDbConnected).toBe('boolean');
      expect(typeof body.tossLiveMode).toBe('boolean');
      expect(typeof body.customAppDomainConfigured).toBe('boolean');
      expect(typeof body.customMailDomainConfigured).toBe('boolean');
    });
  });

  describe('Enterprise v2 (RBAC, 비밀번호 재설정, 비동기 대량 큐, 면접 일정/구글캘린더, 합격자 기준선, 감사로그 CSV)', () => {
    it('면접관(INTERVIEWER) 토큰은 평가 실행·보관기간 변경에서 403 ROLE_FORBIDDEN으로 차단되어야 한다', async () => {
      const email = `rbac_iv_${Date.now()}@sungwoon.co.kr`;
      const invRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/invites`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role: 'INTERVIEWER', roleTitle: '실무 면접관' })
      });
      const { invite } = await invRes.json();
      const accRes = await fetch(`${baseUrl}/api/v1/invites/${invite.inviteId}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '이면접', password: 'Password1234!' })
      });
      const { token } = await accRes.json();

      const evalRes = await fetch(`${baseUrl}/api/v1/evaluate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-tenant-id': 'toss-payments',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name: '지원자',
          applyJobId: 'tech_backend',
          rawText: 'Spring Boot 백엔드 5년 경력입니다.'
        })
      });
      expect(evalRes.status).toBe(403);

      const retRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/retention`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ retentionDays: 30 })
      });
      expect(retRes.status).toBe(403);
    });

    it('비밀번호 재설정 토큰 발급 → 변경 확정 → 새 비밀번호로 로그인 성공해야 한다', async () => {
      const email = `pwreset_${Date.now()}@sungwoon.co.kr`;
      await fetch(`${baseUrl}/api/v1/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          companyName: '비밀번호테스트사',
          name: '김비번',
          email,
          password: 'OldPassword123!'
        })
      });

      const reqRes = await fetch(`${baseUrl}/api/v1/auth/password-reset/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      expect(reqRes.status).toBe(200);
      const { resetToken } = await reqRes.json();
      expect(resetToken).toMatch(/^rst_/);

      const confRes = await fetch(`${baseUrl}/api/v1/auth/password-reset/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword: 'NewPassword999!' })
      });
      expect(confRes.status).toBe(200);

      const oldLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'OldPassword123!' })
      });
      expect(oldLogin.status).toBe(401);

      const newLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'NewPassword999!' })
      });
      expect(newLogin.status).toBe(200);
    });

    it('비동기 대량 큐는 빈 목록(400)·150명 초과(400)를 차단하고 작업 목록을 조회해야 한다', async () => {
      const emptyRes = await fetch(`${baseUrl}/api/v1/batch-jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId: 'toss-payments', candidates: [] })
      });
      expect(emptyRes.status).toBe(400);

      const overRes = await fetch(`${baseUrl}/api/v1/batch-jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'toss-payments',
          candidates: Array.from({ length: 151 }, (_, i) => ({ name: `지원자${i}`, rawText: '테스트 본문' }))
        })
      });
      expect(overRes.status).toBe(400);

      const listRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/batch-jobs`);
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();
      expect(Array.isArray(listBody.jobs)).toBe(true);
    });

    it('면접 일정 링크 생성 → 지원자 시간 확정 → Google 캘린더 URL 및 .ics 생성이 동작해야 한다', async () => {
      const createRes = await fetch(`${baseUrl}/api/v1/interviews/links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: 'toss-payments',
          companyName: '(주)성운이엔지',
          candidateName: '김지우',
          jobTitle: 'PLC 설비 엔지니어',
          slots: [
            { id: 'slot_a', date: '2026-12-10', startTime: '14:00', endTime: '14:45' },
            { id: 'slot_b', date: '2026-12-11', startTime: '10:00', endTime: '10:45' }
          ]
        })
      });
      expect(createRes.status).toBe(201);
      const { schedule } = await createRes.json();
      expect(schedule.scheduleId).toMatch(/^sch_/);

      const bookRes = await fetch(`${baseUrl}/api/v1/interviews/links/${schedule.scheduleId}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slotId: 'slot_a', note: '오후 2시 가능합니다.' })
      });
      expect(bookRes.status).toBe(200);
      const bookBody = await bookRes.json();
      expect(bookBody.schedule.status).toBe('booked');
      expect(bookBody.googleCalendarUrl).toContain('https://calendar.google.com/calendar/render?');
      expect(bookBody.icsContent).toContain('BEGIN:VCALENDAR');
    });

    it('사내 합격자 기준선(Few-shot) 등록 시 개인정보 자동 익명화 및 감사 로그 CSV 내보내기가 동작해야 한다', async () => {
      const bRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/baselines`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '2025 백엔드 최종합격 기준선',
          targetScore: 91,
          excerpt: '010-1234-5678 단국대학교 출신 합격자 사례: 대용량 주문 API 응답 시간을 3.2초에서 0.42초로 86.8% 단축했습니다.',
          strengthNote: '구체적 병목 분석과 수치 입증 우수'
        })
      });
      expect(bRes.status).toBe(201);
      const { baseline } = await bRes.json();
      expect(baseline.excerpt).not.toContain('010-1234-5678');
      expect(baseline.excerpt).toContain('[전화번호 익명화]');

      const logRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/audit-logs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorName: '김대표',
          actorRole: 'ADMIN',
          action: 'HITL_SCORE_CALIBRATED',
          targetName: '김지우',
          beforeScore: 74,
          afterScore: 81,
          reason: '=CMD() 현장 경력 가점 반영'
        })
      });
      expect(logRes.status).toBe(201);

      const csvRes = await fetch(`${baseUrl}/api/v1/tenants/toss-payments/audit-logs/export.csv`);
      expect(csvRes.status).toBe(200);
      const csvText = await csvRes.text();
      expect(csvText).toContain('담당자,권한,작업유형');
      expect(csvText).toContain('HITL_SCORE_CALIBRATED');
      // Formula injection must be neutralized with leading single quote
      expect(csvText).toContain("'=CMD()");
    });
  });
});
