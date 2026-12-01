import React, { useMemo, useState, useEffect } from 'react';
import { Award, BarChart3, Plus, Trash2, CheckCircle2, TrendingUp, Database, ArrowRight } from 'lucide-react';
import {
  ONBOARDING_TRACK_TYPES,
  ONBOARDING_OUTCOMES,
  listOnboardingReviews,
  saveOnboardingReview,
  deleteOnboardingReview,
  computeCompanyDataInsights
} from '../services/onboardingService';

const TRACK_BADGE = {
  probation: 'bg-brand-soft text-brand-fg border-brand-line',
  intern: 'bg-warn-soft text-warn border-warn-line',
  performance: 'bg-ok-soft text-ok border-ok-line'
};

const OUTCOME_BADGE = {
  EXCELLENT: 'bg-ok-soft text-ok border-ok-line',
  GOOD: 'bg-brand-soft text-brand-fg border-brand-line',
  WATCH: 'bg-warn-soft text-warn border-warn-line',
  UNFIT: 'bg-bad-soft text-bad border-bad-line'
};

/**
 * 창업캠프 심사 피드백 반영:
 * 1) 수습기간 · 연계형 인턴 · 입사 후 성과 고과 연계 관리
 * 2) 축적된 채용·평가·보정 데이터 활용 인사이트 대시보드
 */
export default function OnboardingTrackerPanel({ tenantId, companyName, applicants = [] }) {
  const [subTab, setSubTab] = useState('tracker'); // 'tracker' | 'insights'
  const [reviews, setReviews] = useState(() => listOnboardingReviews(tenantId));

  const [selectedAppId, setSelectedAppId] = useState(() => applicants[0]?.id || '');
  const [trackType, setTrackType] = useState('probation');
  const [period, setPeriod] = useState('수습 3개월');
  const [score, setScore] = useState('86');
  const [outcome, setOutcome] = useState('GOOD');
  const [note, setNote] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setReviews(listOnboardingReviews(tenantId));
  }, [tenantId]);

  useEffect(() => {
    if (!selectedAppId && applicants[0]?.id) {
      setSelectedAppId(applicants[0].id);
    }
  }, [applicants, selectedAppId]);

  const insights = useMemo(
    () => computeCompanyDataInsights({ tenantId, applicants, reviews }),
    [tenantId, applicants, reviews]
  );

  const handleSave = (e) => {
    e.preventDefault();
    const app = applicants.find((a) => a.id === selectedAppId);
    const created = saveOnboardingReview(tenantId, {
      applicantId: app?.id || `manual_${Date.now()}`,
      applicantName: app?.name || '입사자',
      applyJobTitle: app?.applyJobTitle || '직무',
      docScore: app?.analysis?.summary?.totalScore ?? null,
      interviewScore: app?.interviewTrack?.score ?? null,
      trackType,
      period,
      score: Number(score || 0),
      outcome,
      note
    });
    setReviews((prev) => [created, ...prev.filter((x) => x.id !== created.id)]);
    setNote('');
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2200);
  };

  const handleDelete = (reviewId) => {
    const next = deleteOnboardingReview(tenantId, reviewId);
    setReviews(next);
  };

  const trackLabel = (id) => ONBOARDING_TRACK_TYPES.find((t) => t.id === id)?.label || id;
  const outcomeLabel = (id) => ONBOARDING_OUTCOMES.find((o) => o.id === id)?.label || id;

  return (
    <div className="space-y-5">
      {/* Header + Tabs */}
      <div className="card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-bold text-fg">
            수습·인턴·고과 연계 &amp; 축적 데이터 인사이트
          </h1>
          <p className="text-xs text-fg-muted mt-0.5">
            {companyName}의 서류·면접 평가 결과를 입사 후 수습·연계형 인턴·성과 고과까지 연결하고, 축적된 데이터로 평가 기준을 고도화합니다.
          </p>
        </div>
        <div className="flex items-center gap-1.5 bg-subtle p-1 rounded-xl border border-line shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('tracker')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subTab === 'tracker' ? 'bg-surface text-fg shadow-xs' : 'text-fg-muted hover:text-fg'
            }`}
          >
            <Award className="w-3.5 h-3.5" /> 수습 · 인턴 · 고과 ({reviews.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('insights')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              subTab === 'insights' ? 'bg-surface text-fg shadow-xs' : 'text-fg-muted hover:text-fg'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" /> 축적 데이터 인사이트
          </button>
        </div>
      </div>

      {subTab === 'tracker' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Form */}
          <form onSubmit={handleSave} className="lg:col-span-5 card p-5 space-y-3.5 self-start">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-fg">입사 후 평가 기록 추가</h2>
              {savedNotice && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-ok">
                  <CheckCircle2 className="w-3.5 h-3.5" /> 저장 완료
                </span>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="onb-applicant" className="text-xs font-medium text-fg-muted">연계할 지원자</label>
              <select
                id="onb-applicant"
                value={selectedAppId}
                onChange={(e) => setSelectedAppId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
              >
                {applicants.length === 0 ? (
                  <option value="">등록된 지원자 없음 (직접 기록)</option>
                ) : (
                  applicants.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · 서류 {a.analysis?.summary?.totalScore ?? '-'}점 ({a.applyJobTitle || '직무'})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="onb-track" className="text-xs font-medium text-fg-muted">평가 트랙</label>
                <select
                  id="onb-track"
                  value={trackType}
                  onChange={(e) => {
                    setTrackType(e.target.value);
                    if (e.target.value === 'probation') setPeriod('수습 3개월');
                    if (e.target.value === 'intern') setPeriod('연계형 인턴 8주');
                    if (e.target.value === 'performance') setPeriod('2026 상반기 고과');
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                >
                  {ONBOARDING_TRACK_TYPES.map((t) => (
                    <option key={t.id} value={t.id}>{t.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="onb-period" className="text-xs font-medium text-fg-muted">평가 기간</label>
                <input
                  id="onb-period"
                  type="text"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="onb-score" className="text-xs font-medium text-fg-muted">현업 평가 점수 (0~100)</label>
                <input
                  id="onb-score"
                  type="number"
                  min="0"
                  max="100"
                  required
                  value={score}
                  onChange={(e) => setScore(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="onb-outcome" className="text-xs font-medium text-fg-muted">전환 · 고과 판정</label>
                <select
                  id="onb-outcome"
                  value={outcome}
                  onChange={(e) => setOutcome(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                >
                  {ONBOARDING_OUTCOMES.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="onb-note" className="text-xs font-medium text-fg-muted">실무 팀장 코멘트</label>
              <textarea
                id="onb-note"
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="예: 자소서에 적은 캐싱 최적화 역량이 실제 업무에서도 그대로 발휘되어 정규 전환 추천"
                className="w-full p-2.5 rounded-lg border border-line bg-surface text-xs text-fg leading-relaxed"
              />
            </div>

            <button type="submit" className="w-full btn btn-primary btn-md justify-center">
              <Plus className="w-4 h-4" /> 입사 후 평가 기록 저장
            </button>
          </form>

          {/* Right: 3-Stage Linked Records */}
          <div className="lg:col-span-7 space-y-3">
            {reviews.length === 0 ? (
              <div className="card p-10 text-center space-y-2">
                <Award className="w-8 h-8 text-fg-subtle mx-auto" />
                <p className="text-sm font-semibold text-fg">아직 기록된 수습 · 인턴 · 고과 평가가 없습니다.</p>
                <p className="text-xs text-fg-muted">
                  왼쪽에서 입사자 평가를 추가하면 서류 → 면접 → 입사 후 성과가 하나로 연결되어 추적됩니다.
                </p>
              </div>
            ) : (
              reviews.map((rev) => (
                <div key={rev.id} className="card p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-fg">{rev.applicantName}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${TRACK_BADGE[rev.trackType] || 'bg-subtle text-fg-muted border-line'}`}>
                          {trackLabel(rev.trackType)}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${OUTCOME_BADGE[rev.outcome] || 'bg-subtle text-fg-muted border-line'}`}>
                          {outcomeLabel(rev.outcome)}
                        </span>
                      </div>
                      <div className="text-xs text-fg-subtle">{rev.applyJobTitle} · {rev.period}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDelete(rev.id)}
                      className="btn btn-ghost p-1.5 text-fg-subtle hover:text-bad"
                      aria-label={`${rev.applicantName} 평가 삭제`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* 3-Stage Journey Bar: 서류 -> 면접 -> 수습/인턴/고과 */}
                  <div className="grid grid-cols-3 gap-2 bg-subtle/70 border border-line rounded-xl p-3 text-center">
                    <div>
                      <div className="text-[11px] text-fg-subtle">1단계 · 서류 AI</div>
                      <div className="text-base font-bold text-fg mt-0.5">{rev.docScore ?? '-'}점</div>
                    </div>
                    <div className="border-x border-line">
                      <div className="text-[11px] text-fg-subtle">2단계 · 면접</div>
                      <div className="text-base font-bold text-fg mt-0.5">{rev.interviewScore ?? '-'}점</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-brand-fg font-semibold">3단계 · 입사 후</div>
                      <div className="text-base font-bold text-brand-fg mt-0.5">{rev.score}점</div>
                    </div>
                  </div>

                  {rev.note && (
                    <p className="text-xs text-fg-muted bg-subtle/40 rounded-lg px-3 py-2 border border-line">
                      “{rev.note}”
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        /* Accumulated Data Insights Tab */
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="card p-4">
              <div className="text-xs text-fg-muted flex items-center gap-1.5"><Database className="w-3.5 h-3.5 text-brand-fg" /> 누적 평가 지원자</div>
              <div className="text-2xl font-bold text-fg mt-1">{insights.totalApplicants}명</div>
              <div className="text-[11px] text-fg-subtle mt-0.5">합격권 비율 {insights.passRate}%</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-fg-muted flex items-center gap-1.5"><TrendingUp className="w-3.5 h-3.5 text-ok" /> 담당자 맞춤 보정</div>
              <div className="text-2xl font-bold text-ok mt-1">{insights.calibrationCount}건</div>
              <div className="text-[11px] text-fg-subtle mt-0.5">차기 AI 채점 기준에 자동 반영</div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-fg-muted flex items-center gap-1.5"><Award className="w-3.5 h-3.5 text-warn" /> 입사 후 추적 기록</div>
              <div className="text-2xl font-bold text-fg mt-1">{insights.reviewCount}건</div>
              <div className="text-[11px] text-fg-subtle mt-0.5">
                평균 고과 {insights.avgPostHireScore ?? '-'}점
              </div>
            </div>
            <div className="card p-4">
              <div className="text-xs text-fg-muted">서류–입사 후 평균 편차</div>
              <div className="text-2xl font-bold text-brand-fg mt-1">
                {insights.avgPostHireGap !== null ? `${insights.avgPostHireGap}점` : '-'}
              </div>
              <div className="text-[11px] text-fg-subtle mt-0.5">채용 정확도 피드백 지표</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Competency Benchmark Profile */}
            <div className="card p-5 space-y-3.5">
              <div>
                <h2 className="text-sm font-bold text-fg">우리 회사 합격자 5대 역량 프로필</h2>
                <p className="text-xs text-fg-muted mt-0.5">축적된 지원자 데이터를 바탕으로 합격권과 비합격권의 역량 차이를 분석합니다.</p>
              </div>
              <div className="space-y-3">
                {insights.competencyProfile.map((c) => (
                  <div key={c.id} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-fg">{c.label}</span>
                      <span className="text-fg-muted">
                        합격권 <strong className="text-brand-fg">{c.passAvg}점</strong> · 비합격권 {c.rejectAvg}점
                      </span>
                    </div>
                    <div className="h-2.5 bg-subtle rounded-full overflow-hidden flex">
                      <div
                        className="h-full bg-brand rounded-full transition-all"
                        style={{ width: `${Math.min(100, c.passAvg)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Calibration Memory Log */}
            <div className="card p-5 space-y-3">
              <div>
                <h2 className="text-sm font-bold text-fg">누적 담당자 보정 이력 (AI 자동 학습 기준)</h2>
                <p className="text-xs text-fg-muted mt-0.5">담당자가 점수를 보정한 기록이 쌓일수록 다음 AI 평가가 우리 회사 눈높이에 맞춰집니다.</p>
              </div>
              {insights.calibrations.length === 0 ? (
                <div className="py-8 text-center text-xs text-fg-subtle border border-dashed border-line rounded-xl">
                  아직 담당자 점수 보정 이력이 없습니다. 지원자 평가 화면에서 ‘담당자 점수 보정’을 저장하면 이곳에 축적됩니다.
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {insights.calibrations.map((cal) => (
                    <div key={cal.id} className="p-3 rounded-xl bg-subtle/60 border border-line text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-fg flex items-center gap-1.5">
                          AI {cal.originalScore}점 <ArrowRight className="w-3 h-3 text-fg-subtle" /> 확정 {cal.calibratedScore}점
                        </span>
                        <span className={`font-bold ${cal.scoreDelta >= 0 ? 'text-ok' : 'text-bad'}`}>
                          {cal.scoreDelta >= 0 ? `+${cal.scoreDelta}` : cal.scoreDelta}점
                        </span>
                      </div>
                      {cal.reviewerNote && <p className="text-fg-muted">{cal.reviewerNote}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
