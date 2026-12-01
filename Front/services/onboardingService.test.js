import { describe, it, expect, beforeEach } from 'vitest';
import {
  listOnboardingReviews,
  saveOnboardingReview,
  deleteOnboardingReview,
  computeCompanyDataInsights
} from './onboardingService';
import { recordHitlCalibration } from './calibrationService';

describe('onboardingService (수습·인턴·고과 연계 & 축적 데이터 인사이트)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('회사별로 수습·인턴·성과 고과 평가를 저장하고 분리 조회한다', () => {
    saveOnboardingReview('company-a', {
      applicantId: 'app-1',
      applicantName: '김체크',
      applyJobTitle: '백엔드 엔지니어',
      docScore: 84,
      interviewScore: 88,
      trackType: 'probation',
      period: '수습 3개월',
      score: 90,
      outcome: 'EXCELLENT',
      note: '실무 적응 우수'
    });
    saveOnboardingReview('company-b', {
      applicantId: 'app-2',
      applicantName: '박타사',
      trackType: 'intern',
      score: 78
    });

    const listA = listOnboardingReviews('company-a');
    const listB = listOnboardingReviews('company-b');
    expect(listA).toHaveLength(1);
    expect(listA[0].applicantName).toBe('김체크');
    expect(listA[0].score).toBe(90);
    expect(listB).toHaveLength(1);
    expect(listB[0].applicantName).toBe('박타사');

    const afterDelete = deleteOnboardingReview('company-a', listA[0].id);
    expect(afterDelete).toHaveLength(0);
  });

  it('축적된 지원자·보정 이력·수습 고과 데이터로 회사별 인사이트를 산출한다', () => {
    const applicants = [
      {
        id: 'a1',
        applyJobId: 'tech_backend',
        analysis: {
          summary: { totalScore: 86, decision: 'STRONG_PASS' },
          competencyScores: { problem_solving: 90, tech_skill: 88, teamwork: 82, growth: 85, ethics: 85 }
        },
        interviewTrack: { score: 90 }
      },
      {
        id: 'a2',
        applyJobId: 'tech_backend',
        analysis: {
          summary: { totalScore: 52, decision: 'REJECT' },
          competencyScores: { problem_solving: 50, tech_skill: 54, teamwork: 55, growth: 50, ethics: 51 }
        }
      }
    ];
    recordHitlCalibration({
      tenantId: 'sungwoon',
      jobId: 'tech_backend',
      originalScore: 78,
      calibratedScore: 84,
      originalDecision: 'INTERVIEW',
      calibratedDecision: 'STRONG_PASS',
      reviewerNote: '실무 프로젝트 기여도 가점'
    });
    const rev = saveOnboardingReview('sungwoon', {
      applicantId: 'a1',
      applicantName: '합격자1',
      docScore: 86,
      score: 92,
      trackType: 'performance'
    });

    const insights = computeCompanyDataInsights({
      tenantId: 'sungwoon',
      applicants,
      reviews: [rev]
    });

    expect(insights.totalApplicants).toBe(2);
    expect(insights.passCount).toBe(1);
    expect(insights.passRate).toBe(50);
    expect(insights.calibrationCount).toBe(1);
    expect(insights.reviewCount).toBe(1);
    expect(insights.avgPostHireScore).toBe(92);
    expect(insights.avgPostHireGap).toBe(6);
    expect(insights.competencyProfile.find((c) => c.id === 'problem_solving')?.passAvg).toBe(90);
  });
});
