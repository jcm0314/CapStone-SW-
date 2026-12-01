import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  generateCustomJobCriteria,
  loadSavedCustomJobs
} from './jobCriteriaService';

describe('jobCriteriaService (회사별 맞춤 채용 공고 JD → 5대 기준 자동 생성)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  });

  it('제조·설비 JD를 입력하면 5개 역량(가중치 합 100%)을 생성하고 회사별로 저장한다', async () => {
    const job = await generateCustomJobCriteria({
      tenantId: 'sungwoon-test',
      title: '공정 설비 엔지니어',
      jdText: 'PLC 자동화 설비 제어, CAD 도면 검토, 현장 안전 및 품질 관리(QA/QC) 업무를 담당합니다.'
    });

    expect(job.title).toBe('공정 설비 엔지니어');
    expect(job.competencies).toHaveLength(5);
    const totalWeight = job.competencies.reduce((s, c) => s + c.weight, 0);
    expect(totalWeight).toBe(100);
    expect(job.competencies.some((c) => c.name.includes('설비') || c.name.includes('안전'))).toBe(true);

    const fetched = loadSavedCustomJobs('sungwoon-test');
    expect(fetched).toHaveLength(1);
    expect(fetched[0].id).toBe(job.id);
  });

  it('병원·간호 JD에 맞는 의료 직무 5대 역량을 자동 생성한다', async () => {
    const job = await generateCustomJobCriteria({
      tenantId: 'hospital-test',
      title: '병동 간호사',
      jdText: '환자 케어, 진료 보조, 임상 기록 관리 및 원내 감염 예방 업무를 수행합니다.'
    });
    expect(job.competencies).toHaveLength(5);
    expect(job.competencies.some((c) => c.name.includes('환자') || c.name.includes('임상'))).toBe(true);
  });
});
