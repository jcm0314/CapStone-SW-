import React, { useEffect, useState } from 'react';
import { X, Link2, Copy, Check, ExternalLink, Inbox, Sparkles, Plus, Loader2 } from 'lucide-react';
import { JOB_TEMPLATES } from '../data/jobTemplates';
import {
  buildPortalUrl,
  createPortalLink,
  listPortalLinks,
  listPortalSubmissions,
  markSubmissionImported
} from '../services/portalService';

/**
 * HR용 채용 접수 포털 관리 모달:
 * 1) 공고별 지원자 직접 제출 링크 발급/복사/미리보기
 * 2) 지원자가 직접 제출한 지원서함 확인 및 1클릭 AI 평가 실행
 */
export default function PortalManageModal({
  isOpen,
  onClose,
  tenantId,
  companyName,
  onOpenPortalPreview,
  onImportSubmission
}) {
  if (!isOpen) return null;
  return (
    <PortalManageModalContent
      onClose={onClose}
      tenantId={tenantId}
      companyName={companyName}
      onOpenPortalPreview={onOpenPortalPreview}
      onImportSubmission={onImportSubmission}
    />
  );
}

function PortalManageModalContent({ onClose, tenantId, companyName, onOpenPortalPreview, onImportSubmission }) {
  const [tab, setTab] = useState('inbox'); // 'inbox' | 'links'
  const [links, setLinks] = useState(() => listPortalLinks(tenantId));
  const [submissions, setSubmissions] = useState([]);
  const [loadingInbox, setLoadingInbox] = useState(true);

  const [jobId, setJobId] = useState(JOB_TEMPLATES[0]?.id || 'tech_backend');
  const [jobTitle, setJobTitle] = useState(JOB_TEMPLATES[0]?.title || '백엔드 엔지니어');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState('');
  const [creating, setCreating] = useState(false);
  const [copiedId, setCopiedId] = useState('');

  useEffect(() => {
    let active = true;
    setLoadingInbox(true);
    listPortalSubmissions(tenantId)
      .then((list) => {
        if (active) setSubmissions(list);
      })
      .finally(() => {
        if (active) setLoadingInbox(false);
      });
    return () => {
      active = false;
    };
  }, [tenantId]);

  const handleSelectJob = (nextId) => {
    setJobId(nextId);
    const tpl = JOB_TEMPLATES.find((j) => j.id === nextId);
    if (tpl) setJobTitle(tpl.title);
  };

  const handleCreateLink = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const link = await createPortalLink({ tenantId, companyName, jobId, jobTitle, description, deadline });
      setLinks((prev) => [link, ...prev.filter((x) => x.portalId !== link.portalId)]);
      setDescription('');
      setDeadline('');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async (portalId) => {
    try {
      await navigator.clipboard.writeText(buildPortalUrl(portalId));
      setCopiedId(portalId);
      window.setTimeout(() => setCopiedId(''), 1800);
    } catch {
      // ignore
    }
  };

  const handleRunEvaluation = async (sub) => {
    await markSubmissionImported(sub.id);
    setSubmissions((prev) => prev.map((x) => (x.id === sub.id ? { ...x, status: 'imported' } : x)));
    onClose();
    onImportSubmission?.(sub);
  };

  const pendingCount = submissions.filter((s) => s.status !== 'imported').length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="portal-modal-title"
        className="relative w-full max-w-3xl max-h-[90vh] bg-surface border border-line rounded-2xl shadow-pop overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-subtle">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-brand-fg" />
            <h2 id="portal-modal-title" className="text-sm font-semibold text-fg">
              지원자 직접 제출 포털 · {companyName}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost p-1.5" aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 border-b border-line flex items-center gap-2 bg-surface">
          <button
            type="button"
            onClick={() => setTab('inbox')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'inbox' ? 'border-brand text-brand-fg' : 'border-transparent text-fg-muted hover:text-fg'
            }`}
          >
            <Inbox className="w-3.5 h-3.5" />
            직접 접수된 지원서함
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-brand-soft text-brand-fg">{pendingCount}</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('links')}
            className={`px-3.5 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'links' ? 'border-brand text-brand-fg' : 'border-transparent text-fg-muted hover:text-fg'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            접수 링크 발급 ({links.length})
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {tab === 'inbox' ? (
            loadingInbox ? (
              <div className="py-12 text-center text-xs text-fg-muted flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-brand-fg" />
                접수된 지원서를 확인하는 중...
              </div>
            ) : submissions.length === 0 ? (
              <div className="py-10 text-center space-y-3 border border-dashed border-line rounded-xl bg-subtle/40">
                <Inbox className="w-8 h-8 text-fg-subtle mx-auto" />
                <p className="text-sm font-semibold text-fg">아직 직접 제출된 지원서가 없습니다.</p>
                <p className="text-xs text-fg-muted">
                  ‘접수 링크 발급’ 탭에서 공고 링크를 만들어 채용 공고에 올리면 지원자가 이곳으로 바로 제출할 수 있습니다.
                </p>
                <button type="button" onClick={() => setTab('links')} className="btn btn-primary btn-sm">
                  <Plus className="w-3.5 h-3.5" /> 접수 링크 만들기
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {submissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="p-4 rounded-xl border border-line bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-fg">{sub.name}</span>
                        <span className="text-xs text-fg-muted">{sub.email}</span>
                        <span className="px-2 py-0.5 rounded text-[10.5px] font-semibold bg-subtle text-fg-muted border border-line">
                          {sub.jobTitle}
                        </span>
                        {sub.status === 'imported' ? (
                          <span className="px-2 py-0.5 rounded text-[10.5px] font-semibold bg-ok-soft text-ok border border-ok-line">
                            평가 완료
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded text-[10.5px] font-semibold bg-warn-soft text-warn border border-warn-line">
                            신규 접수
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-fg-subtle truncate">
                        {sub.rawText.slice(0, 110)}...
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRunEvaluation(sub)}
                      className="btn btn-primary btn-sm shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> 바로 AI 평가
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-5">
              <form onSubmit={handleCreateLink} className="p-4 rounded-xl border border-line bg-subtle/50 space-y-3">
                <div className="text-xs font-semibold text-fg">새 채용 접수 링크 만들기</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="portal-job-select" className="text-[11px] font-medium text-fg-muted">직무 평가 기준</label>
                    <select
                      id="portal-job-select"
                      value={jobId}
                      onChange={(e) => handleSelectJob(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                    >
                      {JOB_TEMPLATES.map((j) => (
                        <option key={j.id} value={j.id}>{j.title}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="portal-title-input" className="text-[11px] font-medium text-fg-muted">공고 제목</label>
                    <input
                      id="portal-title-input"
                      type="text"
                      required
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-xs text-fg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label htmlFor="portal-desc-input" className="text-[11px] font-medium text-fg-muted">안내 문구 (선택)</label>
                    <input
                      id="portal-desc-input"
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="예: PDF 또는 자기소개서를 제출하시면 3일 내 결과를 안내드립니다."
                      className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-xs text-fg"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="portal-deadline-input" className="text-[11px] font-medium text-fg-muted">마감일 (선택)</label>
                    <input
                      id="portal-deadline-input"
                      type="date"
                      value={deadline}
                      onChange={(e) => setDeadline(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-xs text-fg"
                    />
                  </div>
                </div>
                <button type="submit" disabled={creating} className="btn btn-primary btn-sm">
                  {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  접수 링크 발급
                </button>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-fg">발급된 접수 링크</div>
                {links.length === 0 ? (
                  <p className="text-xs text-fg-subtle py-4 text-center">위에서 첫 채용 접수 링크를 발급해 보세요.</p>
                ) : (
                  links.map((link) => (
                    <div key={link.portalId} className="p-3.5 rounded-xl border border-line bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-fg">{link.jobTitle}</div>
                        <div className="text-[11px] text-fg-subtle truncate font-mono">{buildPortalUrl(link.portalId)}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => handleCopy(link.portalId)} className="btn btn-secondary btn-sm">
                          {copiedId === link.portalId ? <Check className="w-3.5 h-3.5 text-ok" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedId === link.portalId ? '복사됨' : '링크 복사'}
                        </button>
                        {onOpenPortalPreview && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenPortalPreview(link.portalId);
                            }}
                            className="btn btn-ghost btn-sm"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> 지원자 화면 보기
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
