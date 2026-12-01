import crypto from 'node:crypto';

/**
 * RBAC Middleware: enforces role & tenant isolation whenever an Authorization Bearer token is provided.
 * Backward-compatible with unauthenticated demo requests (when no Bearer header is sent).
 */
export function createRoleGuard(verifySsoToken, allowedRoles = ['ADMIN', 'RECRUITER']) {
  const allowed = new Set(allowedRoles);
  return (req, res, next) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return next();
    }
    const rawToken = authHeader.slice(7).trim();
    const verified = verifySsoToken(rawToken);
    if (!verified) {
      return res.status(401).json({
        error: 'UNAUTHORIZED',
        message: '로그인 세션이 만료되었거나 유효하지 않습니다. 다시 로그인해 주세요.'
      });
    }
    const role = String(verified.role || 'INTERVIEWER').toUpperCase();
    if (!allowed.has(role)) {
      return res.status(403).json({
        error: 'ROLE_FORBIDDEN',
        message: `현재 권한(${verified.roleTitle || role})으로는 이 작업을 수행할 수 없습니다. 관리자 또는 채용 담당자에게 문의하세요.`
      });
    }
    const targetTenant = req.params?.tenantId || req.body?.tenantId || req.headers['x-tenant-id'];
    if (targetTenant && verified.tenantId && verified.tenantId !== String(targetTenant).trim()) {
      return res.status(403).json({
        error: 'TENANT_FORBIDDEN',
        message: '다른 기업의 워크스페이스 자원에 접근할 수 없습니다.'
      });
    }
    req.authUser = verified;
    return next();
  };
}

/**
 * Builds Few-shot calibration instructions from a company's registered past-hired alumni resumes.
 */
export function buildBaselineFewShotAddendum(baselinesStore, tenantId, jobId = 'all') {
  if (!baselinesStore || !tenantId) return '';
  const matched = Array.from(baselinesStore.values())
    .filter((b) => b.tenantId === tenantId && (b.jobId === 'all' || b.jobId === jobId))
    .slice(0, 3);
  if (matched.length === 0) return '';

  const lines = [
    '\n[우리 회사 과거 합격자 기준선(Few-shot 캘리브레이션 참고)]',
    '아래는 이 기업에서 실제 최종 합격한 인재의 익명화 자기소개서 기준선입니다. 지원자의 직무 구체성과 성과 수준을 아래 기준선과 비교해 점수 편차를 일관되게 조정하세요:'
  ];
  matched.forEach((b, idx) => {
    lines.push(
      `기준선 #${idx + 1} (${b.title} / 기준점수 ${b.targetScore}점): ${b.excerpt.slice(0, 380)}` +
        (b.strengthNote ? ` [채용팀 핵심 평가 포인트: ${b.strengthNote}]` : '')
    );
  });
  return lines.join('\n');
}

/**
 * Generates Google Calendar "Add to Calendar" deep-link URL (KST UTC+9 -> UTC Z format).
 */
export function buildGoogleCalendarUrl({ title, details = '', location = '', date, startTime, endTime }) {
  const toUtcStamp = (dStr, tStr) => {
    const [y, m, d] = String(dStr || '2026-12-10').split('-').map(Number);
    const [hh, mm] = String(tStr || '14:00').split(':').map(Number);
    const kstMs = Date.UTC(y, (m || 1) - 1, d || 1, (hh || 14) - 9, mm || 0, 0);
    const dt = new Date(kstMs);
    const pad = (n) => String(n).padStart(2, '0');
    return (
      `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}` +
      `T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}00Z`
    );
  };
  const startStamp = toUtcStamp(date, startTime);
  const endStamp = toUtcStamp(date, endTime);
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title || 'Check-Mate 면접 일정',
    dates: `${startStamp}/${endStamp}`,
    details,
    location
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildIcsContent({ uid, title, details = '', location = '', date, startTime, endTime }) {
  const toUtcStamp = (dStr, tStr) => {
    const [y, m, d] = String(dStr || '2026-12-10').split('-').map(Number);
    const [hh, mm] = String(tStr || '14:00').split(':').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, (hh || 14) - 9, mm || 0, 0));
    const pad = (n) => String(n).padStart(2, '0');
    return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}00Z`;
  };
  const esc = (s) => String(s || '').replace(/\r?\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Check-Mate//HR Interview Scheduler//KO',
    'BEGIN:VEVENT',
    `UID:${uid || crypto.randomUUID()}@checkmate-hr.kr`,
    `DTSTART:${toUtcStamp(date, startTime)}`,
    `DTEND:${toUtcStamp(date, endTime)}`,
    `SUMMARY:${esc(title)}`,
    `DESCRIPTION:${esc(details)}`,
    `LOCATION:${esc(location)}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
}

function csvCell(val) {
  const s = val === null || val === undefined ? '' : String(val);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatAuditLogsCsv(logs = []) {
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

export function registerEnterpriseRoutes(app, deps) {
  const {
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
  } = deps;

  const requireAdmin = createRoleGuard(verifySsoToken, ['ADMIN']);
  const requireEvaluator = createRoleGuard(verifySsoToken, ['ADMIN', 'RECRUITER']);

  // -------------------------------------------------------------
  // [A] Password Reset Request & Confirmation (비밀번호 재설정)
  // -------------------------------------------------------------
  app.post('/api/v1/auth/password-reset/request', async (req, res) => {
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'INVALID_EMAIL', message: '올바른 이메일 주소를 입력해 주세요.' });
    }
    const user = usersStore.get(cleanEmail);
    if (!user) {
      // Do not leak whether email exists in production, but return clear confirmation
      return res.status(200).json({
        success: true,
        emailSent: false,
        message: '등록된 이메일이라면 비밀번호 재설정 안내가 발송되었습니다.'
      });
    }

    const token = `rst_${crypto.randomBytes(16).toString('hex')}`;
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    passwordResetStore.set(token, { token, email: cleanEmail, expiresAt, used: false });

    const publicBase = (process.env.PUBLIC_APP_URL || 'https://hr-evaluator-frontend-pt3ki5ggua-du.a.run.app').replace(/\/+$/, '');
    const resetUrl = `${publicBase}/?resetToken=${token}`;
    let emailSent = false;
    if (isMailConfigured()) {
      try {
        await sendMail({
          to: cleanEmail,
          subject: '[Check-Mate] 비밀번호 재설정 안내 (30분 유효)',
          text: `${user.name}님, 아래 링크 또는 인증 코드를 사용해 30분 내에 새 비밀번호를 설정해 주세요.\n링크: ${resetUrl}\n인증 코드: ${token}`
        });
        emailSent = true;
      } catch {
        emailSent = false;
      }
    }

    recordAudit({
      tenantId: user.tenantId,
      actorName: user.name,
      actorRole: user.role,
      action: 'PASSWORD_RESET_REQUEST',
      targetName: cleanEmail,
      reason: '비밀번호 재설정 토큰 발급'
    });

    return res.status(200).json({
      success: true,
      emailSent,
      expiresAt,
      // Include token when mail provider is not configured (sandbox/demo/test convenience)
      ...(emailSent ? {} : { resetToken: token, resetUrl }),
      message: emailSent
        ? '비밀번호 재설정 메일을 발송했습니다. 30분 내에 새 비밀번호를 설정해 주세요.'
        : '비밀번호 재설정 인증 코드가 발급되었습니다. 아래 코드로 새 비밀번호를 설정해 주세요.'
    });
  });

  app.post('/api/v1/auth/password-reset/confirm', (req, res) => {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (!token) return res.status(400).json({ error: 'TOKEN_REQUIRED', message: '인증 코드를 입력해 주세요.' });
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'WEAK_PASSWORD', message: '새 비밀번호는 8자 이상으로 설정해 주세요.' });
    }
    const record = passwordResetStore.get(token);
    if (!record || record.used || new Date(record.expiresAt).getTime() < Date.now()) {
      return res.status(400).json({ error: 'INVALID_RESET_TOKEN', message: '유효하지 않거나 만료된 재설정 코드입니다.' });
    }
    const user = usersStore.get(record.email);
    if (!user) {
      return res.status(404).json({ error: 'USER_NOT_FOUND', message: '계정을 찾을 수 없습니다.' });
    }

    user.passwordHash = hashPassword(newPassword);
    user.passwordUpdatedAt = new Date().toISOString();
    usersStore.set(record.email, user);
    persistUsers();
    syncUserToDb(user);

    record.used = true;
    passwordResetStore.set(token, record);

    recordAudit({
      tenantId: user.tenantId,
      actorName: user.name,
      actorRole: user.role,
      action: 'PASSWORD_RESET_CONFIRMED',
      targetName: user.email,
      reason: '비밀번호 재설정 완료'
    });

    return res.status(200).json({ success: true, message: '비밀번호가 안전하게 변경되었습니다. 새 비밀번호로 로그인해 주세요.' });
  });

  // -------------------------------------------------------------
  // [B] Async Batch Evaluation Queue (50~150 candidates, concurrency=4)
  // -------------------------------------------------------------
  async function runBatchWorker(job, candidates, jobTemplate, promptSettings) {
    job.status = 'processing';
    batchJobsStore.set(job.jobId, job);
    syncBatchJobToDb(job);

    const CONCURRENCY = Math.min(4, Math.max(1, candidates.length));
    let cursor = 0;

    const baselineAddendum = buildBaselineFewShotAddendum(baselinesStore, job.tenantId, jobTemplate.id);
    const combinedPromptAddendum = [buildPromptAddendumFromSettings(promptSettings), baselineAddendum]
      .filter(Boolean)
      .join('\n');

    const processOne = async (cand) => {
      const tenant = tenantsStore.get(job.tenantId);
      if (tenant) {
        const remaining = (Number(tenant.totalCredit) || 0) - (Number(tenant.usedCredit) || 0);
        if (remaining < 1) {
          job.failedCount += 1;
          job.errors.push({ name: cand.name, error: 'CREDIT_EXHAUSTED', message: '잔여 평가 건수가 소진되었습니다.' });
          return;
        }
      }

      try {
        const pii = anonymizePII(cand.rawText, cand.name);
        const result = await executeMultiAgentEvaluation({
          name: cand.name,
          jobTemplate,
          cleanText: pii.anonymizedText,
          originalRawText: pii.anonymizedText,
          promptAddendum: combinedPromptAddendum,
          tenantId: job.tenantId
        });

        // Atomic credit deduction (DB RPC first, in-memory fallback)
        if (tenant) {
          const dbRes = await deductCreditAtomicDb(job.tenantId, 1);
          if (dbRes && dbRes.success) {
            tenant.usedCredit = dbRes.usedCredit;
          } else {
            tenant.usedCredit = Math.min(tenant.totalCredit, (Number(tenant.usedCredit) || 0) + 1);
            syncTenantToDb(tenant);
          }
          persistTenants();
        }

        job.results.push({ ...result, orgId: job.tenantId, mergedFiles: cand.mergedFiles || undefined });
        job.completedCount += 1;
      } catch (err) {
        job.failedCount += 1;
        job.errors.push({
          name: cand.name,
          error: err.code || 'EVAL_FAILED',
          message: err.message || '평가 처리 중 오류가 발생했습니다.'
        });
      } finally {
        job.updatedAt = new Date().toISOString();
        batchJobsStore.set(job.jobId, job);
        syncBatchJobToDb(job);
      }
    };

    const workers = Array.from({ length: CONCURRENCY }, async () => {
      while (cursor < candidates.length) {
        const idx = cursor;
        cursor += 1;
        await processOne(candidates[idx]);
      }
    });

    await Promise.all(workers);

    job.status = job.completedCount > 0 || job.failedCount === 0 ? 'completed' : 'failed';
    job.completedAt = new Date().toISOString();
    job.updatedAt = job.completedAt;

    if (job.notifyEmail && isMailConfigured()) {
      try {
        await sendMail({
          to: job.notifyEmail,
          subject: `[Check-Mate] 대량 지원서 ${job.totalCount}명 AI 검증 완료 안내`,
          text: `요청하신 대량 서류 평가 작업(${job.jobId})이 완료되었습니다.\n- 총 요청: ${job.totalCount}명\n- 분석 완료: ${job.completedCount}명\n- 실패/건너뜀: ${job.failedCount}명\nCheck-Mate 워크스페이스에서 순위와 3색 근거를 확인해 주세요.`
        });
        job.notificationSent = true;
      } catch {
        job.notificationSent = false;
      }
    }

    batchJobsStore.set(job.jobId, job);
    syncBatchJobToDb(job);

    recordAudit({
      tenantId: job.tenantId,
      actorName: job.createdBy || '채용 담당자',
      actorRole: 'RECRUITER',
      action: 'BATCH_JOB_COMPLETED',
      targetName: `${job.totalCount}명 일괄 평가 (${job.jobId})`,
      reason: `성공 ${job.completedCount}건 / 실패 ${job.failedCount}건`
    });
  }

  app.post('/api/v1/batch-jobs', requireEvaluator, (req, res) => {
    const {
      tenantId: bodyTenantId,
      applyJobId = 'tech_backend',
      candidates = [],
      notifyEmail = '',
      promptSettings = null,
      createdBy = '채용 담당자'
    } = req.body || {};

    const tenantId = String(req.headers['x-tenant-id'] || bodyTenantId || 'toss-payments').trim();
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return res.status(400).json({ error: 'EMPTY_CANDIDATES', message: '분석할 지원자 목록이 비어 있습니다.' });
    }
    if (candidates.length > 150) {
      return res.status(400).json({ error: 'BATCH_LIMIT_EXCEEDED', message: '1회 일괄 큐는 최대 150명까지 등록할 수 있습니다.' });
    }

    const sanitized = candidates
      .filter((c) => c && typeof c.name === 'string' && typeof c.rawText === 'string' && c.rawText.trim().length > 0)
      .map((c) => ({
        name: c.name.trim().slice(0, 100),
        rawText: c.rawText.slice(0, 30000),
        mergedFiles: Array.isArray(c.mergedFiles) ? c.mergedFiles.slice(0, 10) : undefined
      }));

    if (sanitized.length === 0) {
      return res.status(400).json({ error: 'INVALID_CANDIDATES', message: '유효한 지원서 본문이 없습니다.' });
    }

    const tenant = tenantsStore.get(tenantId);
    if (tenant) {
      const remaining = (Number(tenant.totalCredit) || 0) - (Number(tenant.usedCredit) || 0);
      if (remaining < 1) {
        return res.status(402).json({
          error: 'CREDIT_EXHAUSTED',
          message: '잔여 평가 건수가 모두 소진되었습니다. 요금제를 충전한 뒤 다시 시도해 주세요.'
        });
      }
    }

    if (!isClaudeConfigured()) {
      return res.status(503).json({
        error: 'SERVER_API_KEY_NOT_CONFIGURED',
        message: '서버에 ANTHROPIC_API_KEY가 설정되지 않았습니다.'
      });
    }

    const jobTemplate = JOB_TEMPLATES.find((j) => j.id === applyJobId) || JOB_TEMPLATES[0];
    const jobId = `bjob_${crypto.randomBytes(6).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const job = {
      jobId,
      tenantId,
      jobTemplateId: jobTemplate.id,
      status: 'queued',
      totalCount: sanitized.length,
      completedCount: 0,
      failedCount: 0,
      notifyEmail: String(notifyEmail || '').trim().slice(0, 254),
      notificationSent: false,
      results: [],
      errors: [],
      createdBy: String(createdBy || '채용 담당자').slice(0, 40),
      createdAt: nowIso,
      updatedAt: nowIso,
      completedAt: null
    };
    batchJobsStore.set(jobId, job);
    syncBatchJobToDb(job);

    // Kick off async 4-worker parallel processing without blocking HTTP response
    setImmediate(() => {
      runBatchWorker(job, sanitized, jobTemplate, promptSettings).catch((err) => {
        job.status = 'failed';
        job.errors.push({ name: 'system', error: 'WORKER_CRASH', message: err.message });
        batchJobsStore.set(jobId, job);
        syncBatchJobToDb(job);
      });
    });

    return res.status(202).json({
      success: true,
      job: {
        jobId: job.jobId,
        tenantId: job.tenantId,
        status: job.status,
        totalCount: job.totalCount,
        completedCount: 0,
        failedCount: 0,
        notifyEmail: job.notifyEmail,
        createdAt: job.createdAt
      },
      message: `${sanitized.length}명의 지원서를 비동기 병렬 큐에 등록했습니다. 브라우저를 닫아도 백그라운드에서 계속 분석됩니다.`
    });
  });

  app.get('/api/v1/batch-jobs/:jobId', (req, res) => {
    const job = batchJobsStore.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'BATCH_JOB_NOT_FOUND', message: '해당 일괄 평가 작업을 찾을 수 없습니다.' });
    }
    return res.status(200).json({ success: true, job });
  });

  app.get('/api/v1/tenants/:tenantId/batch-jobs', (req, res) => {
    const tenantId = String(req.params.tenantId || '').trim();
    const jobs = Array.from(batchJobsStore.values())
      .filter((j) => j.tenantId === tenantId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 30)
      .map(({ results, ...summary }) => ({ ...summary, resultCount: (results || []).length }));
    return res.status(200).json({ tenantId, jobs });
  });

  // -------------------------------------------------------------
  // [C] Interview Scheduling & Google Calendar Integration
  // -------------------------------------------------------------
  app.post('/api/v1/interviews/links', requireEvaluator, (req, res) => {
    const {
      tenantId = 'toss-payments',
      companyName = 'Check-Mate 기업',
      candidateName,
      candidateEmail = '',
      jobTitle = '채용 면접',
      durationMinutes = 45,
      location = '본사 회의실 또는 Google Meet 화상 면접',
      slots = [],
      createdBy = '채용 담당자'
    } = req.body || {};

    const cleanName = String(candidateName || '').trim().slice(0, 60);
    if (!cleanName) {
      return res.status(400).json({ error: 'CANDIDATE_REQUIRED', message: '면접 대상 지원자 이름을 입력해 주세요.' });
    }

    const normalizedSlots = (Array.isArray(slots) && slots.length > 0
      ? slots
      : [
          { date: '2026-12-08', startTime: '10:00', endTime: '10:45' },
          { date: '2026-12-08', startTime: '14:00', endTime: '14:45' },
          { date: '2026-12-09', startTime: '15:00', endTime: '15:45' }
        ]
    )
      .slice(0, 12)
      .map((s, idx) => ({
        id: s.id || `slot_${idx + 1}`,
        date: String(s.date || '').trim(),
        startTime: String(s.startTime || '').trim(),
        endTime: String(s.endTime || '').trim()
      }))
      .filter((s) => s.date && s.startTime && s.endTime);

    const scheduleId = `sch_${crypto.randomBytes(6).toString('hex')}`;
    const publicBase = (process.env.PUBLIC_APP_URL || 'https://hr-evaluator-frontend-pt3ki5ggua-du.a.run.app').replace(/\/+$/, '');
    const record = {
      scheduleId,
      tenantId: String(tenantId).trim(),
      companyName: String(companyName || 'Check-Mate').trim().slice(0, 80),
      candidateName: cleanName,
      candidateEmail: String(candidateEmail || '').trim().slice(0, 254),
      jobTitle: String(jobTitle || '채용 면접').trim().slice(0, 80),
      durationMinutes: Math.min(180, Math.max(15, Number(durationMinutes) || 45)),
      location: String(location || '').trim().slice(0, 160),
      slots: normalizedSlots,
      bookedSlot: null,
      status: 'open',
      scheduleUrl: `${publicBase}/?schedule=${scheduleId}`,
      createdBy: String(createdBy || '채용 담당자').slice(0, 40),
      createdAt: new Date().toISOString(),
      bookedAt: null
    };

    interviewSchedulesStore.set(scheduleId, record);
    syncInterviewScheduleToDb(record);

    return res.status(201).json({ success: true, schedule: record });
  });

  app.get('/api/v1/interviews/links/:scheduleId', (req, res) => {
    const record = interviewSchedulesStore.get(req.params.scheduleId);
    if (!record) {
      return res.status(404).json({ error: 'SCHEDULE_NOT_FOUND', message: '면접 일정 선택 링크를 찾을 수 없습니다.' });
    }
    return res.status(200).json({ success: true, schedule: record });
  });

  app.post('/api/v1/interviews/links/:scheduleId/book', (req, res) => {
    const record = interviewSchedulesStore.get(req.params.scheduleId);
    if (!record) {
      return res.status(404).json({ error: 'SCHEDULE_NOT_FOUND', message: '면접 일정 선택 링크를 찾을 수 없습니다.' });
    }
    const slotId = String(req.body?.slotId || '').trim();
    const candidateNote = String(req.body?.note || '').trim().slice(0, 300);
    const chosen = record.slots.find((s) => s.id === slotId);
    if (!chosen) {
      return res.status(400).json({ error: 'INVALID_SLOT', message: '선택하신 시간 슬롯이 올바르지 않습니다.' });
    }

    const title = `[${record.companyName}] ${record.jobTitle} 면접 (${record.candidateName})`;
    const details = `지원자: ${record.candidateName}\n채용 포지션: ${record.jobTitle}\nCheck-Mate 면접 일정 조율로 확정된 면접입니다.` + (candidateNote ? `\n지원자 메모: ${candidateNote}` : '');
    const googleCalendarUrl = buildGoogleCalendarUrl({
      title,
      details,
      location: record.location,
      date: chosen.date,
      startTime: chosen.startTime,
      endTime: chosen.endTime
    });
    const icsContent = buildIcsContent({
      uid: record.scheduleId,
      title,
      details,
      location: record.location,
      date: chosen.date,
      startTime: chosen.startTime,
      endTime: chosen.endTime
    });

    record.bookedSlot = { ...chosen, note: candidateNote, googleCalendarUrl };
    record.status = 'booked';
    record.bookedAt = new Date().toISOString();
    interviewSchedulesStore.set(record.scheduleId, record);
    syncInterviewScheduleToDb(record);

    recordAudit({
      tenantId: record.tenantId,
      actorName: record.candidateName,
      actorRole: 'CANDIDATE',
      action: 'INTERVIEW_SLOT_BOOKED',
      targetName: `${chosen.date} ${chosen.startTime}~${chosen.endTime}`,
      reason: record.jobTitle
    });

    return res.status(200).json({
      success: true,
      schedule: record,
      googleCalendarUrl,
      icsContent
    });
  });

  app.get('/api/v1/tenants/:tenantId/interviews', (req, res) => {
    const tenantId = String(req.params.tenantId || '').trim();
    const list = Array.from(interviewSchedulesStore.values())
      .filter((s) => s.tenantId === tenantId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return res.status(200).json({ tenantId, schedules: list });
  });

  // -------------------------------------------------------------
  // [D] Company Hired-Alumni Few-Shot Calibration Baselines
  // -------------------------------------------------------------
  app.get('/api/v1/tenants/:tenantId/baselines', (req, res) => {
    const tenantId = String(req.params.tenantId || '').trim();
    const baselines = Array.from(baselinesStore.values())
      .filter((b) => b.tenantId === tenantId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return res.status(200).json({ tenantId, baselines });
  });

  app.post('/api/v1/tenants/:tenantId/baselines', requireEvaluator, (req, res) => {
    const tenantId = String(req.params.tenantId || '').trim();
    const title = String(req.body?.title || '').trim().slice(0, 80);
    const jobId = String(req.body?.jobId || 'all').trim().slice(0, 80);
    const targetScore = Math.min(100, Math.max(60, Number(req.body?.targetScore) || 88));
    const rawExcerpt = String(req.body?.excerpt || '').trim().slice(0, 3000);
    const strengthNote = String(req.body?.strengthNote || '').trim().slice(0, 300);
    const createdBy = String(req.body?.createdBy || '채용 담당자').trim().slice(0, 40);

    if (!title) return res.status(400).json({ error: 'TITLE_REQUIRED', message: '기준선 제목(예: 2025 백엔드 최종합격자)을 입력해 주세요.' });
    if (rawExcerpt.length < 30) {
      return res.status(400).json({ error: 'EXCERPT_TOO_SHORT', message: '합격자 자소서 발췌 내용을 30자 이상 입력해 주세요.' });
    }

    const existingCount = Array.from(baselinesStore.values()).filter((b) => b.tenantId === tenantId).length;
    if (existingCount >= 5) {
      return res.status(400).json({ error: 'BASELINE_LIMIT', message: '회사별 합격자 기준선은 최대 5개까지 등록할 수 있습니다.' });
    }

    // Automatically anonymize any PII inside registered baseline excerpts!
    const pii = anonymizePII(rawExcerpt, '');
    const baseline = {
      id: `base_${crypto.randomBytes(5).toString('hex')}`,
      tenantId,
      title,
      jobId,
      targetScore,
      excerpt: pii.anonymizedText,
      strengthNote,
      createdBy,
      createdAt: new Date().toISOString()
    };

    baselinesStore.set(baseline.id, baseline);
    syncBaselineToDb(baseline);

    recordAudit({
      tenantId,
      actorName: createdBy,
      actorRole: req.authUser?.role || 'RECRUITER',
      action: 'BASELINE_CREATED',
      targetName: title,
      afterScore: targetScore,
      reason: '사내 합격자 기준선(Few-shot) 등록'
    });

    return res.status(201).json({ success: true, baseline });
  });

  app.delete('/api/v1/tenants/:tenantId/baselines/:baselineId', requireAdmin, (req, res) => {
    const { tenantId, baselineId } = req.params;
    const item = baselinesStore.get(baselineId);
    if (!item || item.tenantId !== tenantId) {
      return res.status(404).json({ error: 'BASELINE_NOT_FOUND', message: '해당 합격자 기준선을 찾을 수 없습니다.' });
    }
    baselinesStore.delete(baselineId);
    deleteBaselineFromDb(baselineId);
    return res.status(200).json({ success: true, id: baselineId });
  });

  // -------------------------------------------------------------
  // [E] Immutable Compliance Audit Logs & CSV Export
  // -------------------------------------------------------------
  app.get('/api/v1/tenants/:tenantId/audit-logs', (req, res) => {
    const tenantId = String(req.params.tenantId || '').trim();
    const logs = auditLogsStore
      .filter((l) => l.tenantId === tenantId)
      .slice(0, 200);
    return res.status(200).json({ tenantId, logs });
  });

  app.post('/api/v1/tenants/:tenantId/audit-logs', (req, res) => {
    const tenantId = String(req.params.tenantId || '').trim();
    const {
      actorName = '채용 담당자',
      actorRole = 'RECRUITER',
      action = 'SCORE_CALIBRATED',
      targetName = '',
      beforeScore = null,
      afterScore = null,
      reason = '',
      metadata = {}
    } = req.body || {};

    const entry = recordAudit({
      tenantId,
      actorName,
      actorRole,
      action,
      targetName,
      beforeScore: typeof beforeScore === 'number' ? beforeScore : null,
      afterScore: typeof afterScore === 'number' ? afterScore : null,
      reason,
      metadata
    });
    return res.status(201).json({ success: true, log: entry });
  });

  app.get('/api/v1/tenants/:tenantId/audit-logs/export.csv', (req, res) => {
    const tenantId = String(req.params.tenantId || '').trim();
    const logs = auditLogsStore.filter((l) => l.tenantId === tenantId);
    const csv = formatAuditLogsCsv(logs);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="checkmate_audit_${tenantId}.csv"`);
    return res.status(200).send(csv);
  });
}
