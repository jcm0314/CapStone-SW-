import { describe, it, expect, beforeEach, vi } from 'vitest';
import { extractCandidateGroupKey, groupCandidateFilesByName } from '../utils/fileParser';
import { createInterviewScheduleLink, bookInterviewSlot } from './interviewScheduleService';
import {
  createCalibrationBaseline,
  fetchCalibrationBaselines,
  appendAuditLog,
  buildAuditLogsCsvString
} from './enterpriseComplianceService';

describe('Enterprise v2 Frontend Modules (다중 파일 병합 · 면접 일정/구글 캘린더 · 기준선 · 감사 로그 CSV)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  });

  it('같은 지원자의 이력서·자소서·포트폴리오 파일을 이름 기준으로 자동 병합한다', () => {
    expect(extractCandidateGroupKey('홍길동_이력서.pdf')).toBe('홍길동');
    expect(extractCandidateGroupKey('홍길동_자기소개서_최종.docx')).toBe('홍길동');
    expect(extractCandidateGroupKey('홍길동-포트폴리오.txt')).toBe('홍길동');

    const grouped = groupCandidateFilesByName([
      { filename: '홍길동_이력서.pdf', filesize: 100, filetype: 'PDF', extractedText: '이력서 내용' },
      { filename: '홍길동_자소서.docx', filesize: 200, filetype: 'DOCX', extractedText: '자소서 내용' },
      { filename: '김영희_지원서.txt', filesize: 150, filetype: 'TXT', extractedText: '김영희 지원서' }
    ]);

    expect(grouped).toHaveLength(2);
    const hong = grouped.find((g) => g.candidateNameHint === '홍길동');
    expect(hong.mergedFiles).toEqual(['홍길동_이력서.pdf', '홍길동_자소서.docx']);
    expect(hong.extractedText).toContain('이력서 내용');
    expect(hong.extractedText).toContain('자소서 내용');
  });

  it('면접 일정 링크 생성 및 예약 시 Google 캘린더 URL과 .ics 파일을 생성한다', async () => {
    const sch = await createInterviewScheduleLink({
      tenantId: 'sungwoon',
      companyName: '(주)성운이엔지',
      candidateName: '김지우',
      jobTitle: 'PLC 설비 엔지니어'
    });
    expect(sch.scheduleId).toMatch(/^sch_/);

    const booked = await bookInterviewSlot(sch.scheduleId, { slotId: sch.slots[0].id, note: '참석 가능합니다.' });
    expect(booked.schedule.status).toBe('booked');
    expect(booked.googleCalendarUrl).toContain('https://calendar.google.com/calendar/render?');
    expect(booked.icsContent).toContain('BEGIN:VCALENDAR');
  });

  it('사내 합격자 기준선 저장 및 감사 로그 CSV(수식 인젝션 방어)를 생성한다', async () => {
    await createCalibrationBaseline({
      tenantId: 'sungwoon',
      title: '2025 최종합격자 기준선',
      targetScore: 90,
      excerpt: '자동화 설비 트러블슈팅을 주도하여 설비 가동률을 81%에서 96%로 끌어올린 실무 경험이 있습니다.'
    });
    const list = await fetchCalibrationBaselines('sungwoon');
    expect(list).toHaveLength(1);

    const entry = await appendAuditLog({
      tenantId: 'sungwoon',
      actorName: '한대표',
      actorRole: 'ADMIN',
      action: 'HITL_SCORE_CALIBRATED',
      targetName: '김지우',
      beforeScore: 70,
      afterScore: 78,
      reason: '=SUM(A1) 현장 경력 보정'
    });
    const csv = buildAuditLogsCsvString([entry]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain("'=SUM(A1)");
  });
});
