import React, { useState, useEffect, useRef } from 'react';
import Header from './components/Header';
import EvaluationCriteria from './components/EvaluationCriteria';
import ApplicantInput from './components/ApplicantInput';
import DashboardSummary from './components/DashboardSummary';
import EvidenceViewer from './components/EvidenceViewer';
import InterviewQuestions from './components/InterviewQuestions';
import ApplicantComparison from './components/ApplicantComparison';
import ReportExporter from './components/ReportExporter';
import PromptStudioModal from './components/PromptStudioModal';
import HITLEditorModal from './components/HITLEditorModal';
import DepartmentCreditDashboard from './components/DepartmentCreditDashboard';
import ShareModal from './components/ShareModal';
import InterviewerCollaborationPanel from './components/InterviewerCollaborationPanel';
import TwoTrackPanel from './components/TwoTrackPanel';
import PerQuestionEvaluation from './components/PerQuestionEvaluation';
import CandidateFeedbackModal from './components/CandidateFeedbackModal';
import MailModal from './components/MailModal';
import BatchMailModal from './components/BatchMailModal';
import PortalManageModal from './components/PortalManageModal';
import CandidatePortalPage from './components/CandidatePortalPage';
import CandidateSchedulePage from './components/CandidateSchedulePage';
import OnboardingTrackerPanel from './components/OnboardingTrackerPanel';
import AuthModal from './components/AuthModal';
import BillingModal from './components/BillingModal';
import TeamAndComplianceModal from './components/TeamAndComplianceModal';
import AtsIntegrationModal from './components/AtsIntegrationModal';
import Footer from './components/Footer';
import { suggestTemplateId } from './services/notificationService';
import { logoutSession } from './services/authService';
import { submitAsyncBatchJob, fetchBatchJobStatus } from './services/batchJobService';
import { appendAuditLog } from './services/enterpriseComplianceService';
import SampleBadge from './components/SampleBadge';
import { isSampleResult, isDemoMockResult } from './utils/sampleResult';

import { JOB_TEMPLATES } from './data/jobTemplates';
import { analyzeApplicant } from './services/aiEvaluator';
import { saveAnalysisToCache } from './services/cacheService';
import { getSharedEvaluation } from './services/shareService';
import { useTenant } from './contexts/TenantContext';
import { useAuth } from './contexts/AuthContext';
import confetti from 'canvas-confetti';
import { Lock, Link2, Info, ChevronLeft } from 'lucide-react';
import ApplicantList from './components/ApplicantList';
import Sidebar from './components/Sidebar';
import CommandPalette from './components/CommandPalette';
import { FEATURES, PLANNED_MESSAGE } from './data/featureCatalog';
import { useTheme } from './hooks/useTheme';
import LandingPage from './components/LandingPage';

export default function App() {
  const { currentTenant, getTenantApplicants, saveTenantApplicants, deleteTenantApplicant, switchTenant, applyTenantPlanUpdate, applicantsVersion } = useTenant();
  const { currentUser, authToken, resetToDemo, hasPermission } = useAuth();

  const [activePortalId, setActivePortalId] = useState(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('portal') || null;
  });

  const [activeScheduleId, setActiveScheduleId] = useState(() => {
    if (typeof window === 'undefined') return null;
    return new URLSearchParams(window.location.search).get('schedule') || null;
  });

  const [activeBatchJob, setActiveBatchJob] = useState(null);

  const [showLanding, setShowLanding] = useState(() => {
    if (typeof window === 'undefined') return true;
    const params = new URLSearchParams(window.location.search);
    return !params.get('share') && !params.get('portal') && !params.get('schedule');
  });
  const [activeTab, setActiveTab] = useState('evaluator');
  const [currentJob, setCurrentJob] = useState(JOB_TEMPLATES[0]);
  const [applicantList, setApplicantList] = useState(() => getTenantApplicants());
  const [selectedApplicant, setSelectedApplicant] = useState(() => getTenantApplicants()[0] || null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [progressState, setProgressState] = useState(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showPromptStudio, setShowPromptStudio] = useState(false);
  const [showHITLEditor, setShowHITLEditor] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showCandidateFeedback, setShowCandidateFeedback] = useState(false);
  const [mailTarget, setMailTarget] = useState(null); // { applicant, templateId }
  const [batchMailState, setBatchMailState] = useState(null); // { applicants, topNIds }
  const [showPortalModal, setShowPortalModal] = useState(false);
  const [authModalState, setAuthModalState] = useState({ open: false, mode: 'login' });
  const [billingModalState, setBillingModalState] = useState({ open: false, planId: null });
  const [showTeamModal, setShowTeamModal] = useState(false);
  const [activeShareId, setActiveShareId] = useState(null);
  const [sharedBannerInfo, setSharedBannerInfo] = useState(null);

  // Restore shared evaluation from URL query parameter (?share=eval_xxxx)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const urlParams = new URLSearchParams(window.location.search);
    const shareParam = urlParams.get('share');
    if (shareParam) {
      setActiveShareId(shareParam);
      getSharedEvaluation(shareParam)
        .then((payload) => {
          if (payload && payload.applicantSnapshot) {
            setSelectedApplicant(payload.applicantSnapshot);
            if (payload.tenantId && payload.tenantId !== currentTenant.id) {
              switchTenant(payload.tenantId);
            }
            setSharedBannerInfo({
              shareId: shareParam,
              createdBy: payload.createdBy?.name || '채용담당자',
              tenantId: payload.tenantId
            });
            setActiveTab('evaluator');
          }
        })
        .catch((err) => {
          console.warn('Failed to load shared eval:', err);
        });
    }
  }, []);

  // Sync state when Tenant switches (Multi-Tenancy Isolation) or Spring 목록이 합쳐졌을 때
  useEffect(() => {
    // 영상 촬영용으로 넣었던 목업 지원자·가짜 평가 결과(#104)가 브라우저에 남아 있으면 지움
    const stored = getTenantApplicants();
    const tenantApps = stored.filter((a) => !isDemoMockResult(a));
    if (tenantApps.length !== stored.length) saveTenantApplicants(tenantApps);
    setApplicantList(tenantApps);
    if (!activeShareId) {
      setSelectedApplicant(prev => tenantApps.find(a => a.id === prev?.id) || tenantApps[0] || null);
    }
  }, [currentTenant.id, applicantsVersion]);

  // Analysis via the API gateway (server-side Claude API; no API key in the browser, no fake-score fallbacks)
  const handleAnalyze = async ({ name, rawText }) => {
    if (!hasPermission('RUN_EVALUATION')) {
      alert(`[권한 제한] 현재 계정(${currentUser.roleTitle})은 면접관(Interviewer) 권한으로, 서류 업로드 및 AI 평가 가동 권한이 없습니다. 상단 프로필에서 Recruiter 또는 Admin으로 전환해주세요.`);
      return;
    }

    setIsAnalyzing(true);
    setProgressState({ percent: 15, status: '🔒 개인정보 자동 가림 처리 중...' });

    try {
      // 실패하면 가짜 점수로 대체하지 않고 오류를 그대로 보여줍니다
      const newResult = await analyzeApplicant({
        name,
        applyJobId: currentJob.id,
        rawText,
        tenantId: currentTenant.id,
        onProgress: (p) => setProgressState(p)
      });

      // Attach tenant ID for RLS
      const tenantBoundResult = {
        ...newResult,
        orgId: currentTenant.id
      };

      // Sync real-time remaining credit returned by gateway
      if (typeof newResult?.remainingCredit === 'number') {
        const nextUsed = Math.max(0, (Number(currentTenant.totalCredit) || 0) - newResult.remainingCredit);
        applyTenantPlanUpdate({ tenantId: currentTenant.id, usedCredit: nextUsed });
      }

      // Add to list and select as current
      const updatedList = [tenantBoundResult, ...applicantList.filter(a => a.id !== tenantBoundResult.id)];
      setApplicantList(updatedList);
      setSelectedApplicant(tenantBoundResult);
      saveTenantApplicants(updatedList);

      // Trigger celebration confetti if high score
      if (tenantBoundResult.analysis?.summary?.totalScore >= 88) {
        confetti({
          particleCount: 60,
          spread: 70,
          origin: { y: 0.6 }
        });
      }
    } catch (err) {
      console.error("AI Analysis failed:", err);
      if (err?.code === 'CREDIT_EXHAUSTED' || err?.status === 402) {
        setToastMessage('잔여 평가 건수가 모두 소진되었습니다. 요금제를 충전해 주세요.');
        setBillingModalState({ open: true, planId: null });
      } else {
        alert(err.message || '[AI 평가 실패] 서류 분석 도중 오류가 발생했습니다.');
      }
    } finally {
      setIsAnalyzing(false);
      setProgressState(null);
    }
  };

  // Batch evaluation handler for multiple uploaded files (uses server 4-worker async queue when >= 3 candidates)
  const handleBatchAnalyze = async (candidates) => {
    if (!hasPermission('RUN_EVALUATION')) {
      alert(`[권한 제한] 현재 계정(${currentUser.roleTitle})은 서류 업로드 및 AI 평가 가동 권한이 없습니다.`);
      return;
    }

    // For 3+ candidates, enqueue into non-blocking server 4-worker async queue with completion email!
    if (candidates.length >= 3) {
      try {
        const queued = await submitAsyncBatchJob({
          tenantId: currentTenant.id,
          applyJobId: currentJob.id,
          candidates,
          notifyEmail: currentUser?.email || '',
          createdBy: currentUser?.name || '채용 담당자'
        });
        if (queued?.job?.jobId) {
          setActiveBatchJob(queued.job);
          setToastMessage(queued.message || `${candidates.length}명이 백그라운드 병렬 큐에 등록되었습니다.`);
          return;
        }
      } catch (queueErr) {
        if (queueErr?.code === 'CREDIT_EXHAUSTED' || queueErr?.status === 402) {
          setToastMessage('잔여 평가 건수가 모두 소진되었습니다. 요금제를 충전해 주세요.');
          setBillingModalState({ open: true, planId: null });
          return;
        }
        // Fallback cleanly to client-side sequential evaluation if queue endpoint is unreachable
      }
    }

    setIsAnalyzing(true);
    const newEvaluatedApplicants = [];

    try {
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        setProgressState({
          percent: Math.round(((i + 0.3) / candidates.length) * 100),
          status: `[대량 일괄 심사 ${i + 1}/${candidates.length}] ${c.name} 지원서 4대 에이전트 평가 중...`
        });

        const result = await analyzeApplicant({
          name: c.name,
          applyJobId: currentJob.id,
          rawText: c.rawText,
          tenantId: currentTenant.id
        });

        const tenantBound = {
          ...result,
          orgId: currentTenant.id
        };
        if (typeof result?.remainingCredit === 'number') {
          const nextUsed = Math.max(0, (Number(currentTenant.totalCredit) || 0) - result.remainingCredit);
          applyTenantPlanUpdate({ tenantId: currentTenant.id, usedCredit: nextUsed });
        }
        newEvaluatedApplicants.push(tenantBound);
      }

      // Merge and sort by total score descending (Top Ranking)
      const updatedList = [
        ...newEvaluatedApplicants,
        ...applicantList.filter(a => !newEvaluatedApplicants.some(na => na.id === a.id))
      ].sort((a, b) => (b.analysis?.summary?.totalScore || 0) - (a.analysis?.summary?.totalScore || 0));

      setApplicantList(updatedList);
      if (newEvaluatedApplicants.length > 0) {
        setSelectedApplicant(newEvaluatedApplicants[0]);
      }
      saveTenantApplicants(updatedList);

      // Auto switch to comparison tab for ranking review
      setActiveTab('comparison');

      confetti({
        particleCount: 80,
        spread: 80,
        origin: { y: 0.6 }
      });
    } catch (err) {
      console.error("Batch Analysis failed:", err);
      if (err?.code === 'CREDIT_EXHAUSTED' || err?.status === 402) {
        setToastMessage('일괄 평가 중 잔여 건수가 소진되었습니다. 요금제를 충전해 주세요.');
        setBillingModalState({ open: true, planId: null });
      } else {
        alert(`[일괄 평가 실패] ${err.message || '대량 서류 분석 도중 오류가 발생했습니다.'}`);
      }
    } finally {
      setIsAnalyzing(false);
      setProgressState(null);
    }
  };

  // Human-in-the-Loop (HITL) Score & Evidence Calibration Save Handler
  const handleSaveHITL = async ({ updatedAnalysis, reviewerNote }) => {
    if (!selectedApplicant) return;

    const originalDraft = selectedApplicant.originalAnalysis || selectedApplicant.analysis;

    const calibratedApplicant = {
      ...selectedApplicant,
      orgId: currentTenant.id,
      originalAnalysis: originalDraft, // Preserve AI original draft for rollback
      analysis: updatedAnalysis,
      isHumanVerified: true,
      lastEditedAt: new Date().toISOString(),
      reviewerNote: reviewerNote || selectedApplicant.reviewerNote || `${currentUser.name} (${currentUser.roleTitle}) 보정 완료`
    };

    // Update in memory state
    setSelectedApplicant(calibratedApplicant);
    const updatedList = applicantList.map(app => (app.id === calibratedApplicant.id ? calibratedApplicant : app));
    setApplicantList(updatedList);
    saveTenantApplicants(updatedList);

    // Record immutable compliance audit log entry for HITL score calibration
    appendAuditLog({
      tenantId: currentTenant.id,
      actorName: currentUser?.name || '채용 담당자',
      actorRole: currentUser?.role || 'RECRUITER',
      action: 'HITL_SCORE_CALIBRATED',
      targetName: calibratedApplicant.name,
      beforeScore: originalDraft?.summary?.totalScore ?? null,
      afterScore: updatedAnalysis?.summary?.totalScore ?? null,
      reason: calibratedApplicant.reviewerNote
    }).catch(() => {});

    // Persist calibrated data to IndexedDB cache
    try {
      await saveAnalysisToCache(calibratedApplicant.rawText, calibratedApplicant.applyJobId, calibratedApplicant);
    } catch (cacheErr) {
      console.warn("Failed to persist HITL changes to cache:", cacheErr);
    }
  };

  // Rollback to original AI draft
  const handleRevertHITL = async () => {
    if (!selectedApplicant || !selectedApplicant.originalAnalysis) return;

    // Drop HITL-only metadata so the record is identical to the original AI draft
    const { originalAnalysis, lastEditedAt, ...rest } = selectedApplicant;
    const revertedApplicant = {
      ...rest,
      orgId: currentTenant.id,
      analysis: originalAnalysis,
      isHumanVerified: false,
      reviewerNote: ''
    };

    setSelectedApplicant(revertedApplicant);
    const updatedList = applicantList.map(app => (app.id === revertedApplicant.id ? revertedApplicant : app));
    setApplicantList(updatedList);
    // Persist to tenant storage (same path as handleSaveHITL) so the rollback survives reload
    saveTenantApplicants(updatedList);

    appendAuditLog({
      tenantId: currentTenant.id,
      actorName: currentUser?.name || '채용 담당자',
      actorRole: currentUser?.role || 'RECRUITER',
      action: 'HITL_SCORE_REVERTED',
      targetName: revertedApplicant.name,
      beforeScore: selectedApplicant.analysis?.summary?.totalScore ?? null,
      afterScore: originalAnalysis?.summary?.totalScore ?? null,
      reason: 'AI 원본 점수로 원복'
    }).catch(() => {});

    try {
      await saveAnalysisToCache(revertedApplicant.rawText, revertedApplicant.applyJobId, revertedApplicant);
    } catch (cacheErr) {
      console.warn("Failed to revert cache:", cacheErr);
    }
  };

  // 결과 메일: 보낸 기록을 지원자에 남김 (브라우저 저장)
  const openMail = (applicant, opts) => {
    if (!applicant) return;
    setMailTarget({ applicant, templateId: suggestTemplateId(applicant, opts) });
  };

  const handleMailSent = ({ applicantId, templateId, to, sentAt }) => {
    const updatedList = applicantList.map((app) =>
      app.id === applicantId ? { ...app, contactEmail: app.contactEmail || to, lastMail: { templateId, to, sentAt } } : app
    );
    setApplicantList(updatedList);
    saveTenantApplicants(updatedList);
    if (selectedApplicant?.id === applicantId) {
      setSelectedApplicant(updatedList.find((a) => a.id === applicantId) || selectedApplicant);
    }
  };

  const handleBatchMailSent = (sentItems = []) => {
    if (!sentItems.length) return;
    const byId = new Map(sentItems.map((item) => [item.applicantId, item]));
    const updatedList = applicantList.map((app) => {
      const info = byId.get(app.id);
      if (!info) return app;
      return {
        ...app,
        contactEmail: app.contactEmail || info.to,
        lastMail: { templateId: info.templateId, to: info.to, sentAt: info.sentAt }
      };
    });
    setApplicantList(updatedList);
    saveTenantApplicants(updatedList);
    setToastMessage(`${sentItems.length}명에게 합불 결과 메일을 발송했습니다.`);
  };

  const handleImportPortalSubmission = (sub) => {
    if (!sub) return;
    const matchedJob = JOB_TEMPLATES.find((j) => j.id === sub.jobId);
    if (matchedJob) setCurrentJob(matchedJob);
    goView('new');
    handleAnalyze({ name: sub.name, rawText: sub.rawText });
  };

  // 서류·면접 2-Track 면접 기록 저장
  const handleSaveTwoTrack = (applicantId, interviewTrack) => {
    const updatedList = applicantList.map((app) =>
      app.id === applicantId ? { ...app, interviewTrack } : app
    );
    setApplicantList(updatedList);
    saveTenantApplicants(updatedList);
    if (selectedApplicant?.id === applicantId) {
      setSelectedApplicant(updatedList.find((a) => a.id === applicantId) || selectedApplicant);
    }
    setToastMessage('서류·면접 비교 기록이 저장되었습니다.');
  };

  // 지원자 삭제 (목록 + localStorage + Supabase)
  const handleDeleteApplicant = (app) => {
    if (!app) return;
    const remaining = applicantList.filter((item) => item.id !== app.id);
    setApplicantList(remaining);
    deleteTenantApplicant(app.id, remaining);
    if (selectedApplicant?.id === app.id) {
      setSelectedApplicant(remaining[0] || null);
    }
    setToastMessage(`'${app.name}' 지원자가 삭제되었습니다.`);
  };

  // ───────────────────────── 화면 이동 · 메뉴 · ⌘K 검색 (UI 전용 상태) ─────────────────────────
  const { theme, toggleTheme } = useTheme();
  const [evalView, setEvalView] = useState('list'); // 'list' | 'result' | 'new' (activeTab === 'evaluator' 일 때)
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showSSOModal, setShowSSOModal] = useState(false);
  const [showAtsModal, setShowAtsModal] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [inputTabRequest, setInputTabRequest] = useState(null);
  const analyzeStartIdRef = useRef(null);

  const activeView = activeTab === 'evaluator' ? evalView : activeTab;

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setIsMenuOpen(false);
        setIsPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!toastMessage) return undefined;
    const id = window.setTimeout(() => setToastMessage(''), 2600);
    return () => window.clearTimeout(id);
  }, [toastMessage]);

  // 공유 링크로 들어오면 바로 평가 결과 화면
  useEffect(() => {
    if (sharedBannerInfo) setEvalView('result');
  }, [sharedBannerInfo]);

  // 평가가 끝나 새 결과가 선택되면 결과 화면으로 이동
  useEffect(() => {
    if (isAnalyzing) {
      analyzeStartIdRef.current = selectedApplicant?.id ?? '__none__';
      return;
    }
    if (analyzeStartIdRef.current !== null) {
      if (activeTab === 'evaluator' && selectedApplicant && selectedApplicant.id !== analyzeStartIdRef.current) {
        setEvalView('result');
      }
      analyzeStartIdRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAnalyzing]);

  const goView = (view) => {
    setIsMenuOpen(false);
    if (view === 'comparison' || view === 'credits' || view === 'onboarding') {
      setActiveTab(view);
    } else {
      setActiveTab('evaluator');
      setEvalView(view);
    }
    window.scrollTo({ top: 0 });
  };

  const openApplicant = (app) => {
    setSelectedApplicant(app);
    goView('result');
  };

  const scrollToSection = (sectionId) => {
    window.setTimeout(() => {
      const el = document.getElementById(sectionId);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const requireApplicant = (fn) => {
    if (!selectedApplicant) {
      setToastMessage('지원자를 먼저 선택하세요.');
      return;
    }
    fn();
  };

  const handleSelectFeature = (item) => {
    setIsPaletteOpen(false);
    setIsMenuOpen(false);
    if (item.status === 'planned') {
      setToastMessage(`${item.title}: ${PLANNED_MESSAGE}`);
      return;
    }
    const action = item.action || {};
    switch (action.type) {
      case 'view':
        goView(action.view);
        if (action.target) scrollToSection(action.target);
        break;
      case 'tab':
        goView(action.tab);
        break;
      case 'result':
        requireApplicant(() => {
          goView('result');
          scrollToSection(action.target);
        });
        break;
      case 'upload':
        setInputTabRequest({ tab: 'FILE', at: Date.now() });
        goView('new');
        break;
      case 'modal':
        if (action.modal === 'profile') setShowSSOModal(true);
        if (action.modal === 'auth') setAuthModalState({ open: true, mode: 'login' });
        if (action.modal === 'billing') setBillingModalState({ open: true, planId: null });
        if (action.modal === 'team') setShowTeamModal(true);
        if (action.modal === 'ats') setShowAtsModal(true);
        if (action.modal === 'portal') setShowPortalModal(true);
        if (action.modal === 'batch-mail') {
          if (applicantList.length === 0) {
            setToastMessage('일괄 발송할 평가 완료 지원자가 없습니다.');
          } else {
            setBatchMailState({ applicants: applicantList, topNIds: null });
          }
        }
        if (action.modal === 'hitl') requireApplicant(() => setShowHITLEditor(true));
        if (action.modal === 'share') requireApplicant(() => setShowShareModal(true));
        if (action.modal === 'report') requireApplicant(() => setShowExportModal(true));
        if (action.modal === 'feedback') requireApplicant(() => setShowCandidateFeedback(true));
        break;
      case 'theme':
        toggleTheme();
        break;
      case 'prompt':
        setShowPromptStudio(true);
        break;
      default:
        break;
    }
  };

  const canSeeCredits = hasPermission('MANAGE_CREDITS');
  const paletteItems = [
    { id: 'nav-list', group: '화면', icon: 'Users', title: '지원자', desc: `${applicantList.length}명`, keywords: '홈 목록 지원자 리스트', action: { type: 'view', view: 'list' } },
    { id: 'nav-new', group: '화면', icon: 'Plus', title: '새 평가', desc: '자기소개서 입력', keywords: '평가 실행 입력 새로', action: { type: 'view', view: 'new' } },
    { id: 'nav-comparison', group: '화면', icon: 'Columns3', title: '평가 결과', desc: '순위, 컷오프, 표절, 결과 메일', keywords: '평가 결과 비교 순위 컷오프 표절 메일 발송', action: { type: 'tab', tab: 'comparison' } },
    ...(canSeeCredits
      ? [{ id: 'nav-credits', group: '화면', icon: 'Gauge', title: '크레딧', desc: '부서별 AI 사용량', keywords: '크레딧 비용 사용량 쿼터', action: { type: 'tab', tab: 'credits' } }]
      : []),
    ...FEATURES.filter((f) => f.status === 'ready').map((f) => ({ ...f, group: '기능' })),
    ...FEATURES.filter((f) => f.status === 'planned').map((f) => ({ ...f, group: '로드맵' })),
    { id: 'set-theme', group: '설정', icon: theme === 'dark' ? 'Sun' : 'Moon', title: theme === 'dark' ? '라이트 모드' : '다크 모드', desc: '', keywords: '테마 다크 라이트 dark light 모드', action: { type: 'theme' } },
    ...(hasPermission('MANAGE_API_KEYS')
      ? [{ id: 'set-prompt', group: '설정', icon: 'SlidersHorizontal', title: '평가 프롬프트', desc: '회사별 평가 기준 문구', keywords: '프롬프트 스튜디오 prompt studio 설정', action: { type: 'prompt' } }]
      : [])
  ];

  const sidebarProps = {
    activeView,
    onNavigate: goView,
    applicantCount: applicantList.length,
    canSeeCredits,
    onSelectFeature: handleSelectFeature,
    onOpenPalette: () => {
      setIsMenuOpen(false);
      setIsPaletteOpen(true);
    },
    theme,
    onToggleTheme: toggleTheme
  };

  const MOBILE_TABS = [
    { id: 'list', label: '지원자' },
    { id: 'new', label: '새 평가' },
    { id: 'comparison', label: '평가 결과' },
    ...(canSeeCredits ? [{ id: 'credits', label: '크레딧' }] : [])
  ];

  const showResult = activeTab === 'evaluator' && evalView === 'result' && selectedApplicant;

  // Poll active server-side async batch job and auto-merge completed evaluations
  useEffect(() => {
    if (!activeBatchJob?.jobId) return undefined;
    if (activeBatchJob.status === 'completed' || activeBatchJob.status === 'failed') return undefined;
    const timer = window.setInterval(async () => {
      const latest = await fetchBatchJobStatus(activeBatchJob.jobId);
      if (!latest) return;
      setActiveBatchJob(latest);
      if (latest.status === 'completed' || latest.status === 'failed') {
        window.clearInterval(timer);
        if (Array.isArray(latest.results) && latest.results.length > 0) {
          setApplicantList((prev) => {
            const merged = [
              ...latest.results,
              ...prev.filter((a) => !latest.results.some((r) => r.id === a.id))
            ].sort((a, b) => (b.analysis?.summary?.totalScore || 0) - (a.analysis?.summary?.totalScore || 0));
            saveTenantApplicants(merged);
            return merged;
          });
          setActiveTab('comparison');
          setToastMessage(`백그라운드 대량 평가 완료! ${latest.completedCount}/${latest.totalCount}명 결과가 반영되었습니다.`);
        }
      }
    }, 3000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBatchJob?.jobId, activeBatchJob?.status]);

  if (activeScheduleId) {
    return (
      <CandidateSchedulePage
        scheduleId={activeScheduleId}
        onExit={() => {
          setActiveScheduleId(null);
          setShowLanding(false);
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('schedule');
            window.history.replaceState({}, '', url.toString());
          }
        }}
      />
    );
  }

  if (activePortalId) {
    return (
      <CandidatePortalPage
        portalId={activePortalId}
        onExitPortal={() => {
          setActivePortalId(null);
          setShowLanding(false);
          setShowPortalModal(true);
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('portal');
            window.history.replaceState({}, '', url.toString());
          }
        }}
      />
    );
  }

  const handleLogout = async () => {
    await logoutSession(authToken);
    resetToDemo();
    setToastMessage('로그아웃되었습니다. 데모 모드로 전환됩니다.');
  };

  if (showLanding && !sharedBannerInfo) {
    return (
      <>
        <LandingPage
          onEnterWorkspace={(tab = 'evaluator') => {
            setActiveTab(tab);
            setShowLanding(false);
            window.scrollTo({ top: 0 });
          }}
          onSelectApplicant={(index) => {
            const target = applicantList[index] || applicantList[0];
            if (target) {
              setSelectedApplicant(target);
              setEvalView('result');
            }
          }}
          onOpenAuth={(mode = 'login') => setAuthModalState({ open: true, mode })}
          onOpenBilling={(planId = null) => setBillingModalState({ open: true, planId })}
        />
        <AuthModal
          isOpen={authModalState.open}
          initialMode={authModalState.mode}
          onClose={() => setAuthModalState((prev) => ({ ...prev, open: false }))}
          onSuccess={({ mode, user }) => {
            setShowLanding(false);
            setActiveTab('evaluator');
            setToastMessage(
              mode === 'signup'
                ? `'${user.tenantName || ''}' 기업 계정이 생성되었습니다.`
                : `${user.name}님, 로그인되었습니다.`
            );
          }}
          onProceedToBilling={(planId) => setBillingModalState({ open: true, planId })}
        />
        <BillingModal
          isOpen={billingModalState.open}
          initialPlanId={billingModalState.planId}
          onClose={() => setBillingModalState({ open: false, planId: null })}
          onPaid={({ order }) => {
            setShowLanding(false);
            setToastMessage(`${order.planName} 결제가 완료되어 +${order.credits}건이 충전되었습니다.`);
          }}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-fg font-sans">
      <Header
        onOpenPromptStudio={() => setShowPromptStudio(true)}
        onOpenPalette={() => setIsPaletteOpen(true)}
        onOpenMenu={() => setIsMenuOpen(true)}
        onOpenAuth={(mode = 'login') => setAuthModalState({ open: true, mode })}
        onOpenBilling={(planId = null) => setBillingModalState({ open: true, planId })}
        onLogout={handleLogout}
        theme={theme}
        onToggleTheme={toggleTheme}
        showSSOModal={showSSOModal}
        setShowSSOModal={setShowSSOModal}
      />

      <div className="flex">
        <Sidebar {...sidebarProps} />

        <main className="flex-1 min-w-0">
          <div className="max-w-[1180px] mx-auto px-3 sm:px-5 lg:px-6 pt-3 sm:pt-5 pb-24 space-y-4">
            {/* 모바일/태블릿 화면 전환 */}
            <div className="lg:hidden flex border-b border-line -mx-3 sm:-mx-5 px-3 sm:px-5 text-[13px]" role="tablist">
              {MOBILE_TABS.map((t) => {
                const active = activeView === t.id || (t.id === 'list' && activeView === 'result');
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => goView(t.id)}
                    className={`relative px-3 h-9 ${active ? 'text-fg font-medium' : 'text-fg-muted'}`}
                  >
                    {t.label}
                    {active && <span className="absolute left-2 right-2 -bottom-px h-[2px] bg-fg" />}
                  </button>
                );
              })}
            </div>

            {/* 공유 링크(?share=...)로 들어온 경우 */}
            {sharedBannerInfo && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-3 py-2.5 rounded-md border border-line bg-surface text-[13px]">
                <div className="flex items-start gap-2 min-w-0">
                  <Link2 className="w-4 h-4 text-fg-subtle mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-fg">
                      공유받은 평가서 <span className="text-fg-subtle font-mono text-xs">{sharedBannerInfo.shareId}</span>
                    </p>
                    <p className="text-xs text-fg-muted">보낸 사람 {sharedBannerInfo.createdBy}</p>
                    {isSampleResult(selectedApplicant) && (
                      <div className="mt-1 flex items-center gap-2 text-xs text-fg-muted">
                        <SampleBadge />
                        <span>공유된 평가서는 AI를 실행하지 않은 예시 결과입니다.</span>
                      </div>
                    )}
                  </div>
                </div>
                <button
                  onClick={() => {
                    setSharedBannerInfo(null);
                    setActiveShareId(null);
                    window.history.replaceState({}, '', window.location.pathname);
                    goView('list');
                  }}
                  className="btn btn-secondary btn-md shrink-0"
                >
                  내 목록으로
                </button>
              </div>
            )}

            {activeTab === 'evaluator' && evalView === 'list' && (
              <ApplicantList
                applicants={applicantList}
                selectedId={selectedApplicant?.id}
                onOpen={openApplicant}
                onNew={() => goView('new')}
                tenantName={currentTenant?.name}
                onUpload={() => {
                  setInputTabRequest({ tab: 'FILE', at: Date.now() });
                  goView('new');
                }}
                onPaste={() => {
                  setInputTabRequest({ tab: 'TEXT', at: Date.now() });
                  goView('new');
                }}
                onOpenReport={(app) => {
                  setSelectedApplicant(app);
                  setShowExportModal(true);
                }}
                onDelete={handleDeleteApplicant}
              />
            )}

            {activeTab === 'evaluator' && evalView === 'new' && (
              <section id="section-input" className="space-y-3">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => goView('list')} className="btn btn-ghost btn-sm -ml-2">
                    <ChevronLeft className="w-4 h-4" /> 지원자
                  </button>
                  <h1 className="text-lg font-semibold text-fg">새 평가</h1>
                </div>
                {currentUser.role === 'INTERVIEWER' && (
                  <div className="flex items-start gap-2 px-3 py-2.5 rounded-md border border-line bg-surface text-[13px]">
                    <Lock className="w-4 h-4 text-fg-subtle mt-0.5 shrink-0" />
                    <p className="text-fg-muted">면접관 계정은 조회 전용입니다. 평가 실행은 채용 담당자와 관리자만 할 수 있습니다.</p>
                  </div>
                )}
                <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
                  <ApplicantInput
                    onAnalyze={handleAnalyze}
                    onBatchAnalyze={handleBatchAnalyze}
                    isAnalyzing={isAnalyzing}
                    progressState={progressState}
                    currentJobId={currentJob.id}
                    tabRequest={inputTabRequest}
                  />
                  <EvaluationCriteria
                    currentJob={currentJob}
                    setCurrentJob={setCurrentJob}
                    onCriteriaChange={(job) => setCurrentJob(job)}
                  />
                </div>
              </section>
            )}

            {activeTab === 'evaluator' && evalView === 'result' && !selectedApplicant && (
              <div className="card px-6 py-10 text-center text-sm text-fg-muted">
                선택된 지원자가 없습니다.{' '}
                <button type="button" className="underline text-fg" onClick={() => goView('list')}>
                  지원자 목록
                </button>
              </div>
            )}

            {showResult && (
              <div className="space-y-4">
                {!sharedBannerInfo && (
                  <button type="button" onClick={() => goView('list')} className="btn btn-ghost btn-sm -ml-2">
                    <ChevronLeft className="w-4 h-4" /> 지원자
                  </button>
                )}
                <div id="section-summary" className="scroll-mt-16">
                  <DashboardSummary
                    result={selectedApplicant}
                    currentJob={currentJob}
                    onOpenHITLEditor={() => setShowHITLEditor(true)}
                    onOpenShareModal={() => setShowShareModal(true)}
                    onOpenCandidateFeedback={() => setShowCandidateFeedback(true)}
                    onOpenReport={() => setShowExportModal(true)}
                    onOpenMail={() => openMail(selectedApplicant)}
                  />
                </div>
                {/* 순서: 요약 → 면접 질문 → 서류·면접 2-Track → 근거 문장 → 면접관 메모 */}
                <div id="section-questions" className="scroll-mt-16">
                  <InterviewQuestions result={selectedApplicant} />
                </div>
                <div id="section-two-track" className="scroll-mt-16">
                  <TwoTrackPanel
                    applicant={selectedApplicant}
                    currentJob={currentJob}
                    onSaveTwoTrack={handleSaveTwoTrack}
                  />
                </div>
                <div id="section-evidence" className="scroll-mt-16">
                  <EvidenceViewer result={selectedApplicant} />
                </div>
                <div id="section-per-question" className="scroll-mt-16">
                  <PerQuestionEvaluation applicant={selectedApplicant} />
                </div>
                <div id="section-collab" className="scroll-mt-16">
                  <InterviewerCollaborationPanel applicant={selectedApplicant} shareId={activeShareId} />
                </div>
              </div>
            )}

            {activeTab === 'comparison' && (
              <ApplicantComparison
                applicants={applicantList}
                onSelectApplicant={(app) => openApplicant(app)}
                onOpenExport={(app) => {
                  setSelectedApplicant(app);
                  setShowExportModal(true);
                }}
                onSendMail={(app, opts) => openMail(app, opts)}
                onOpenBatchMail={(payload) => setBatchMailState(payload)}
              />
            )}

            {activeTab === 'onboarding' && (
              <OnboardingTrackerPanel
                tenantId={currentTenant?.id}
                companyName={currentTenant?.name}
                applicants={applicantList}
              />
            )}

            {activeTab === 'credits' && <DepartmentCreditDashboard />}
          </div>
          <Footer />
        </main>
      </div>

      {/* 비동기 대량 평가 백그라운드 큐 상태 배너 */}
      {activeBatchJob && (
        <div className="fixed right-5 bottom-6 z-[65] w-80 p-3.5 rounded-xl bg-surface border border-accent shadow-xl text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-fg">
              {activeBatchJob.status === 'completed'
                ? '대량 평가 완료'
                : activeBatchJob.status === 'failed'
                ? '대량 평가 오류'
                : '백그라운드 병렬 평가 중 (4-Worker)'}
            </span>
            <button
              type="button"
              onClick={() => setActiveBatchJob(null)}
              className="text-fg-subtle hover:text-fg text-[11px]"
            >
              닫기
            </button>
          </div>
          <div className="w-full h-1.5 rounded-full bg-subtle overflow-hidden">
            <div
              className="h-full bg-accent transition-all duration-300"
              style={{
                width: `${Math.min(
                  100,
                  Math.round((((activeBatchJob.completedCount || 0) + (activeBatchJob.failedCount || 0)) / Math.max(1, activeBatchJob.totalCount || 1)) * 100)
                )}%`
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-fg-muted">
            <span>
              완료 {activeBatchJob.completedCount || 0} / {activeBatchJob.totalCount || 0}명
              {activeBatchJob.failedCount ? ` (실패 ${activeBatchJob.failedCount})` : ''}
            </span>
            {activeBatchJob.notifyEmail && <span className="truncate max-w-[140px]">알림: {activeBatchJob.notifyEmail}</span>}
          </div>
        </div>
      )}

      {/* 안내 토스트 (로드맵 기능 등) */}
      {toastMessage && (
        <div
          role="status"
          className="toast-in fixed left-1/2 -translate-x-1/2 bottom-6 z-[70] max-w-[92vw] px-3.5 py-2 rounded-md bg-fg text-canvas text-[13px] flex items-center gap-2"
        >
          <Info className="w-4 h-4 shrink-0" />
          {toastMessage}
        </div>
      )}

      {isMenuOpen && <Sidebar variant="drawer" {...sidebarProps} onClose={() => setIsMenuOpen(false)} />}

      <CommandPalette
        isOpen={isPaletteOpen}
        onClose={() => setIsPaletteOpen(false)}
        items={paletteItems}
        onSelect={handleSelectFeature}
      />

      {/* Report Exporter Modal */}
      {showExportModal && selectedApplicant && (
        <ReportExporter
          result={selectedApplicant}
          currentJob={currentJob}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {/* Custom HR Prompt Studio Modal */}
      {showPromptStudio && (
        <PromptStudioModal
          onClose={() => setShowPromptStudio(false)}
          onSaved={() => setShowPromptStudio(false)}
        />
      )}

      {/* Human-in-the-Loop (HITL) Calibration Modal */}
      {showHITLEditor && selectedApplicant && (
        <HITLEditorModal
          isOpen={showHITLEditor}
          onClose={() => setShowHITLEditor(false)}
          result={selectedApplicant}
          currentJob={currentJob}
          onSave={handleSaveHITL}
          onRevert={handleRevertHITL}
        />
      )}

      {/* Multi-Interviewer Real-time Share Modal */}
      <ShareModal
        isOpen={showShareModal}
        onClose={() => setShowShareModal(false)}
        applicant={selectedApplicant}
        onShareCreated={(newShareId) => setActiveShareId(newShareId)}
      />

      {/* Candidate Growth Feedback Modal (ESG / B2B2C) */}
      {/* 지원자 결과 메일 (Resend) */}
      <MailModal
        isOpen={Boolean(mailTarget)}
        onClose={() => setMailTarget(null)}
        applicant={mailTarget?.applicant}
        initialTemplateId={mailTarget?.templateId}
        companyName={currentTenant?.name}
        onSent={handleMailSent}
      />

      <BatchMailModal
        isOpen={Boolean(batchMailState)}
        onClose={() => setBatchMailState(null)}
        applicants={batchMailState?.applicants || []}
        topNIds={batchMailState?.topNIds || null}
        companyName={currentTenant?.name}
        onBatchSent={handleBatchMailSent}
      />

      <PortalManageModal
        isOpen={showPortalModal}
        onClose={() => setShowPortalModal(false)}
        tenantId={currentTenant?.id}
        companyName={currentTenant?.name}
        onOpenPortalPreview={(portalId) => setActivePortalId(portalId)}
        onImportSubmission={handleImportPortalSubmission}
      />

      <AtsIntegrationModal
        isOpen={showAtsModal}
        onClose={() => setShowAtsModal(false)}
        tenant={currentTenant}
        applicants={applicantList}
        selectedApplicant={selectedApplicant}
      />

      <CandidateFeedbackModal
        isOpen={showCandidateFeedback}
        onClose={() => setShowCandidateFeedback(false)}
        result={selectedApplicant}
        currentJob={currentJob}
        tenantName={currentTenant?.name}
      />

      <AuthModal
        isOpen={authModalState.open}
        initialMode={authModalState.mode}
        onClose={() => setAuthModalState((prev) => ({ ...prev, open: false }))}
        onSuccess={({ mode, user }) => {
          setToastMessage(
            mode === 'signup'
              ? `'${user.tenantName || ''}' 기업 계정이 생성되었습니다.`
              : `${user.name}님, 로그인되었습니다.`
          );
        }}
        onProceedToBilling={(planId) => setBillingModalState({ open: true, planId })}
      />

      <BillingModal
        isOpen={billingModalState.open}
        initialPlanId={billingModalState.planId}
        onClose={() => setBillingModalState({ open: false, planId: null })}
        onPaid={({ order }) => {
          setToastMessage(`${order.planName} 결제가 완료되어 +${order.credits}건이 충전되었습니다.`);
        }}
      />

      <TeamAndComplianceModal
        isOpen={showTeamModal}
        onClose={() => setShowTeamModal(false)}
      />
    </div>
  );
}
