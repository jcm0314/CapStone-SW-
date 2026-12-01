import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createPortalLink,
  getPortalLink,
  listPortalLinks,
  submitCandidateApplication,
  listPortalSubmissions,
  markSubmissionImported
} from './portalService';

describe('portalService (지원자 직접 제출 채용 접수 포털)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  });

  it('오프라인/로컬 환경에서도 접수 링크 발급 · 지원서 직접 제출 · 접수함 조회가 동작한다', async () => {
    const link = await createPortalLink({
      tenantId: 'sungwoon-eng',
      companyName: '(주)성운이엔지',
      jobId: 'tech_backend',
      jobTitle: '설비 엔지니어 신입 채용',
      deadline: '2026-12-31'
    });

    expect(link.portalId).toMatch(/^portal_/);
    expect(listPortalLinks('sungwoon-eng')).toHaveLength(1);

    const fetched = await getPortalLink(link.portalId);
    expect(fetched.companyName).toBe('(주)성운이엔지');

    const submitted = await submitCandidateApplication(link.portalId, {
      name: '김지원',
      email: 'jiwon@example.com',
      rawText: '지난 2년간 설비 자동화 제어 프로젝트를 주도하며 불량률을 32% 개선한 경험이 있습니다. 현장 문제를 끝까지 해결하겠습니다.',
      portalInfo: link
    });

    expect(submitted.status).toBe('pending');
    const inbox = await listPortalSubmissions('sungwoon-eng');
    expect(inbox).toHaveLength(1);
    expect(inbox[0].name).toBe('김지원');

    await markSubmissionImported(submitted.id);
    const afterImport = await listPortalSubmissions('sungwoon-eng');
    expect(afterImport[0].status).toBe('imported');
  });

  it('이메일 형식이나 자기소개서 길이가 부족하면 제출을 거부한다', async () => {
    await expect(
      submitCandidateApplication('portal_abc123456789', {
        name: '홍길동',
        email: 'bad-email',
        rawText: '충분히 긴 자기소개서 본문 내용입니다. 30자 이상을 충족하는 테스트 문장입니다.'
      })
    ).rejects.toThrow(/이메일/);

    await expect(
      submitCandidateApplication('portal_abc123456789', {
        name: '홍길동',
        email: 'ok@example.com',
        rawText: '너무 짧음'
      })
    ).rejects.toThrow(/30자/);
  });
});
