import { describe, it, expect } from 'vitest';
import { buildBatchMailDrafts } from './notificationService';

describe('buildBatchMailDrafts (합불 메일 일괄 발송 초안 생성)', () => {
  it('컷오프(topNIds)에 따라 합격·불합격 메일 템플릿을 자동 배정하고 기발송 지원자는 기본 선택에서 제외한다', () => {
    const applicants = [
      {
        id: 'app-1',
        name: '이합격',
        applyJobTitle: '백엔드 엔지니어',
        contactEmail: 'pass@example.com',
        analysis: { summary: { totalScore: 91, decision: 'STRONG_PASS' } }
      },
      {
        id: 'app-2',
        name: '최탈락',
        applyJobTitle: '백엔드 엔지니어',
        contactEmail: 'reject@example.com',
        analysis: { summary: { totalScore: 48, decision: 'REJECT' } }
      },
      {
        id: 'app-3',
        name: '박기발송',
        applyJobTitle: '백엔드 엔지니어',
        contactEmail: 'sent@example.com',
        lastMail: { templateId: 'pass', to: 'sent@example.com', sentAt: '2026-12-01T00:00:00Z' },
        analysis: { summary: { totalScore: 85, decision: 'INTERVIEW' } }
      }
    ];

    const drafts = buildBatchMailDrafts(applicants, {
      companyName: '(주)성운이엔지',
      topNIds: new Set(['app-1'])
    });

    expect(drafts).toHaveLength(3);
    expect(drafts[0].templateId).toBe('pass');
    expect(drafts[0].selected).toBe(true);
    expect(drafts[0].subject).toContain('(주)성운이엔지');

    expect(drafts[1].templateId).toBe('reject');
    expect(drafts[1].selected).toBe(true);
    expect(drafts[1].text).toContain('최탈락님');

    expect(drafts[2].alreadySent).toBe(true);
    expect(drafts[2].selected).toBe(false);
  });
});
