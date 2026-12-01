import { getHitlCalibrations } from './calibrationService';

const STORAGE_PREFIX = 'checkmate_onboarding_reviews_v1_';

export const ONBOARDING_TRACK_TYPES = [
  { id: 'probation', label: '수습기간 평가 (3개월)' },
  { id: 'intern', label: '연계형 인턴 평가' },
  { id: 'performance', label: '입사 후 성과 고과' }
];

export const ONBOARDING_OUTCOMES = [
  { id: 'EXCELLENT', label: '정규 전환 · 우수 성과' },
  { id: 'GOOD', label: '정상 정착 · 통과' },
  { id: 'WATCH', label: '추가 코칭 필요' },
  { id: 'UNFIT', label: '전환 보류 · 부적합' }
];

const COMPETENCY_META = [
  { id: 'problem_solving', label: '문제 해결력' },
  { id: 'tech_skill', label: '직무 전문성' },
  { id: 'teamwork', label: '소통 및 협업' },
  { id: 'growth', label: '성장 잠재력' },
  { id: 'ethics', label: '직업 윤리/진실성' }
];

export function listOnboardingReviews(tenantId = 'default') {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${tenantId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOnboardingReview(tenantId = 'default', review) {
  const existing = listOnboardingReviews(tenantId);
  const scoreNum = Math.max(0, Math.min(100, Number(review.score ?? 0)));
  const entry = {
    id: review.id || `onb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    tenantId,
    applicantId: review.applicantId,
    applicantName: String(review.applicantName || '').trim() || '지원자',
    applyJobTitle: String(review.applyJobTitle || '').trim() || '직무',
    docScore: Number.isFinite(Number(review.docScore)) ? Number(review.docScore) : null,
    interviewScore: Number.isFinite(Number(review.interviewScore)) ? Number(review.interviewScore) : null,
    trackType: review.trackType || 'probation',
    period: String(review.period || '').trim() || '수습 3개월',
    score: Number.isFinite(scoreNum) ? scoreNum : 0,
    outcome: review.outcome || 'GOOD',
    note: String(review.note || '').trim(),
    recordedAt: new Date().toISOString()
  };

  const next = [entry, ...existing.filter((x) => x.id !== entry.id)];
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${tenantId}`, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return entry;
}

export function deleteOnboardingReview(tenantId = 'default', reviewId) {
  const next = listOnboardingReviews(tenantId).filter((x) => x.id !== reviewId);
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${tenantId}`, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

/**
 * 회사별 축적된 지원자 평가·담당자 수정·수습/고과 데이터를 종합해 인사이트를 계산합니다.
 */
export function computeCompanyDataInsights({ tenantId = 'default', applicants = [], reviews = [], jobIds = ['tech_backend', 'biz_sales', 'prod_manager'] }) {
  const apps = Array.isArray(applicants) ? applicants : [];
  const revs = Array.isArray(reviews) ? reviews : [];

  const passApps = apps.filter((a) => ['STRONG_PASS', 'INTERVIEW'].includes(a.analysis?.summary?.decision));
  const rejectApps = apps.filter((a) => !['STRONG_PASS', 'INTERVIEW'].includes(a.analysis?.summary?.decision));

  const avg = (arr) => (arr.length ? Math.round(arr.reduce((s, v) => s + v, 0) / arr.length) : null);

  const avgDocScore = avg(apps.map((a) => a.analysis?.summary?.totalScore).filter((v) => typeof v === 'number'));
  const avgInterviewScore = avg(apps.map((a) => a.interviewTrack?.score).filter((v) => typeof v === 'number'));
  const avgPostHireScore = avg(revs.map((r) => r.score).filter((v) => typeof v === 'number'));

  // 5대 역량별 합격권 vs 비합격권 평균 비교
  const competencyProfile = COMPETENCY_META.map((c) => {
    const passAvg = avg(passApps.map((a) => a.analysis?.competencyScores?.[c.id]).filter((v) => typeof v === 'number'));
    const rejectAvg = avg(rejectApps.map((a) => a.analysis?.competencyScores?.[c.id]).filter((v) => typeof v === 'number'));
    return { id: c.id, label: c.label, passAvg: passAvg ?? 0, rejectAvg: rejectAvg ?? 0 };
  });

  // 누적 담당자 점수 보정 이력 수집
  const calibrations = [];
  const seenJobIds = new Set([...jobIds, ...apps.map((a) => a.applyJobId).filter(Boolean)]);
  seenJobIds.forEach((jid) => {
    const list = getHitlCalibrations(tenantId, jid);
    list.forEach((item) => calibrations.push(item));
  });
  calibrations.sort((a, b) => new Date(b.recordedAt) - new Date(a.recordedAt));

  // 서류 점수 대비 입사 후 수습/고과 점수 평균 편차
  const linkedGaps = revs
    .filter((r) => typeof r.docScore === 'number' && typeof r.score === 'number')
    .map((r) => Math.abs(r.score - r.docScore));
  const avgPostHireGap = avg(linkedGaps);

  return {
    totalApplicants: apps.length,
    passCount: passApps.length,
    passRate: apps.length ? Math.round((passApps.length / apps.length) * 100) : 0,
    avgDocScore,
    avgInterviewScore,
    avgPostHireScore,
    avgPostHireGap,
    reviewCount: revs.length,
    calibrationCount: calibrations.length,
    calibrations: calibrations.slice(0, 8),
    competencyProfile
  };
}
