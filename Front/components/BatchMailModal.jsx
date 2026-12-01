import React, { useEffect, useState } from 'react';
import { X, Mail, Send, Loader2, CheckCircle2, AlertCircle, Copy, Check } from 'lucide-react';
import {
  MAIL_TEMPLATES,
  fillTemplate,
  getEmailStatus,
  buildBatchMailDrafts,
  sendBatchApplicantEmails
} from '../services/notificationService';

/**
 * 성운이엔지 현장 피드백 반영: 합불 결과 메일 원클릭 일괄 자동 발송 모달
 */
export default function BatchMailModal({
  isOpen,
  onClose,
  applicants = [],
  companyName,
  topNIds = null,
  onBatchSent
}) {
  if (!isOpen) return null;
  return (
    <BatchMailModalContent
      onClose={onClose}
      applicants={applicants}
      companyName={companyName}
      topNIds={topNIds}
      onBatchSent={onBatchSent}
    />
  );
}

function BatchMailModalContent({ onClose, applicants, companyName, topNIds, onBatchSent }) {
  const [drafts, setDrafts] = useState(() => buildBatchMailDrafts(applicants, { companyName, topNIds }));
  const [activeId, setActiveId] = useState(() => drafts[0]?.applicantId || null);
  const [emailEnabled, setEmailEnabled] = useState(null);
  const [sending, setSending] = useState(false);
  const [summary, setSummary] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedAll, setCopiedAll] = useState(false);

  useEffect(() => {
    let active = true;
    getEmailStatus().then((s) => active && setEmailEnabled(Boolean(s.emailEnabled)));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !sending && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, sending]);

  const updateDraft = (applicantId, patch) => {
    setDrafts((prev) => prev.map((d) => (d.applicantId === applicantId ? { ...d, ...patch } : d)));
  };

  const changeTemplate = (applicantId, templateId) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (d.applicantId !== applicantId) return d;
        const app = applicants.find((a) => a.id === applicantId);
        const filled = fillTemplate(templateId, {
          name: d.name,
          company: companyName,
          job: app?.applyJobTitle
        });
        return { ...d, templateId, subject: filled.subject, text: filled.text };
      })
    );
  };

  const applySelectionPreset = (mode) => {
    setDrafts((prev) =>
      prev.map((d) => {
        if (mode === 'all') return { ...d, selected: true };
        if (mode === 'none') return { ...d, selected: false };
        if (mode === 'pass') return { ...d, selected: d.templateId === 'pass' || d.templateId === 'interview' };
        if (mode === 'reject') return { ...d, selected: d.templateId === 'reject' };
        if (mode === 'unsent') return { ...d, selected: !d.alreadySent };
        return d;
      })
    );
  };

  const selectedDrafts = drafts.filter((d) => d.selected);
  const readyToSend = selectedDrafts.filter((d) => d.to.trim());
  const missingEmailCount = selectedDrafts.length - readyToSend.length;
  const activeDraft = drafts.find((d) => d.applicantId === activeId) || drafts[0] || null;

  const handleBatchSend = async () => {
    if (readyToSend.length === 0) return;
    setSending(true);
    setErrorMsg('');
    setSummary(null);
    try {
      const payload = readyToSend.map((d) => ({
        applicantId: d.applicantId,
        to: d.to.trim(),
        subject: d.subject,
        text: d.text
      }));
      const res = await sendBatchApplicantEmails(payload);
      const sentAt = new Date().toISOString();
      const resultById = new Map((res.results || []).map((r) => [r.applicantId, r]));

      setDrafts((prev) =>
        prev.map((d) => {
          const r = resultById.get(d.applicantId);
          if (!r) return d;
          return {
            ...d,
            sendStatus: r.status,
            sendError: r.error || '',
            alreadySent: r.status === 'sent' ? true : d.alreadySent,
            selected: r.status === 'sent' ? false : d.selected
          };
        })
      );

      setSummary({ sentCount: res.sentCount || 0, failedCount: res.failedCount || 0 });
      const sentItems = (res.results || [])
        .filter((r) => r.status === 'sent')
        .map((r) => {
          const d = readyToSend.find((x) => x.applicantId === r.applicantId);
          return { applicantId: r.applicantId, templateId: d?.templateId || 'pass', to: r.to, sentAt };
        });
      if (sentItems.length > 0) {
        onBatchSent?.(sentItems);
      }
    } catch (err) {
      setErrorMsg(err.message || '일괄 메일 발송 중 오류가 발생했습니다.');
    } finally {
      setSending(false);
    }
  };

  const handleCopyAll = async () => {
    const content = selectedDrafts
      .map((d) => `[받는 사람: ${d.name} <${d.to || '이메일 미입력'}>]\n제목: ${d.subject}\n\n${d.text}`)
      .join('\n\n----------------------------------------\n\n');
    try {
      await navigator.clipboard.writeText(content);
      setCopiedAll(true);
      window.setTimeout(() => setCopiedAll(false), 2000);
    } catch {
      setErrorMsg('클립보드 복사에 실패했습니다.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-sm animate-fade-in"
      onClick={() => !sending && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="batch-mail-title"
        className="relative w-full max-w-4xl max-h-[92vh] bg-surface border border-line rounded-2xl shadow-pop overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line bg-subtle">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-brand-fg" />
            <h2 id="batch-mail-title" className="text-sm font-semibold text-fg">
              합불 결과 메일 원클릭 일괄 발송 ({applicants.length}명)
            </h2>
          </div>
          <button type="button" onClick={onClose} disabled={sending} className="btn btn-ghost p-1.5" aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Status / Preset Bar */}
        <div className="px-5 py-3 border-b border-line bg-surface space-y-2.5">
          {emailEnabled === false && (
            <p className="flex items-start gap-2 px-3 py-2 rounded-lg border border-warn-line bg-warn-soft text-[12.5px] text-warn">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              서버 메일 발송 설정(RESEND)이 꺼져 있습니다. 아래에서 대상자를 선택해 한 번에 복사하거나 서버 메일 설정을 켜고 바로 발송하세요.
            </p>
          )}
          {summary && (
            <p className="flex items-center gap-2 px-3 py-2 rounded-lg border border-ok-line bg-ok-soft text-[12.5px] text-ok font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              일괄 발송 완료: 성공 {summary.sentCount}건{summary.failedCount > 0 ? ` · 실패 ${summary.failedCount}건` : ''}
            </p>
          )}
          {errorMsg && (
            <p className="flex items-center gap-2 px-3 py-2 rounded-lg border border-bad-line bg-bad-soft text-[12.5px] text-bad">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {errorMsg}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button type="button" onClick={() => applySelectionPreset('all')} className="btn btn-secondary btn-sm">전체 선택</button>
              <button type="button" onClick={() => applySelectionPreset('pass')} className="btn btn-secondary btn-sm">합격·면접만</button>
              <button type="button" onClick={() => applySelectionPreset('reject')} className="btn btn-secondary btn-sm">불합격만</button>
              <button type="button" onClick={() => applySelectionPreset('unsent')} className="btn btn-secondary btn-sm">미발송만</button>
              <button type="button" onClick={() => applySelectionPreset('none')} className="btn btn-ghost btn-sm">선택 해제</button>
            </div>
            <span className="text-xs text-fg-muted">
              선택됨 <strong className="text-fg">{selectedDrafts.length}명</strong>
              {missingEmailCount > 0 && (
                <span className="text-warn ml-1.5">(이메일 미입력 {missingEmailCount}명)</span>
              )}
            </span>
          </div>
        </div>

        {/* Body: Left recipient table + Right live preview/edit */}
        <div className="grid grid-cols-1 md:grid-cols-12 flex-1 overflow-hidden">
          <div className="md:col-span-7 border-b md:border-b-0 md:border-r border-line overflow-y-auto divide-y divide-line">
            {drafts.map((d) => {
              const isActive = activeDraft?.applicantId === d.applicantId;
              return (
                <div
                  key={d.applicantId}
                  onClick={() => setActiveId(d.applicantId)}
                  className={`px-4 py-3 flex items-center gap-3 cursor-pointer transition-colors ${
                    isActive ? 'bg-brand-soft/60' : 'hover:bg-subtle'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`${d.name} 선택`}
                    checked={d.selected}
                    disabled={sending}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => updateDraft(d.applicantId, { selected: e.target.checked })}
                    className="w-4 h-4 accent-brand rounded"
                  />
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[13px] font-semibold text-fg truncate">{d.name}</span>
                      <span className="text-[11px] font-semibold text-fg-muted">{d.score}점</span>
                      {d.sendStatus === 'sent' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-ok-soft text-ok border border-ok-line">발송 완료</span>
                      )}
                      {d.sendStatus === 'failed' && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-bad-soft text-bad border border-bad-line" title={d.sendError}>실패</span>
                      )}
                      {!d.sendStatus && d.alreadySent && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-subtle text-fg-subtle border border-line">기발송</span>
                      )}
                    </div>
                    <input
                      type="email"
                      value={d.to}
                      disabled={sending}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => updateDraft(d.applicantId, { to: e.target.value })}
                      placeholder="지원자 이메일 입력 (예: candidate@email.com)"
                      aria-label={`${d.name} 이메일`}
                      className="w-full h-7 px-2 rounded border border-line bg-surface text-[12px] text-fg placeholder:text-fg-subtle"
                    />
                  </div>
                  <select
                    aria-label={`${d.name} 메일 유형`}
                    value={d.templateId}
                    disabled={sending}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => changeTemplate(d.applicantId, e.target.value)}
                    className="h-8 px-2 rounded border border-line bg-surface text-[12px] text-fg shrink-0"
                  >
                    {MAIL_TEMPLATES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>

          <div className="md:col-span-5 p-4 overflow-y-auto bg-subtle/40 space-y-3">
            {activeDraft ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-fg">
                    미리보기 · {activeDraft.name}
                  </span>
                  <span className="text-[11px] text-fg-subtle">개별 수정 가능</span>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-fg-muted">메일 제목</label>
                  <input
                    type="text"
                    value={activeDraft.subject}
                    disabled={sending}
                    onChange={(e) => updateDraft(activeDraft.applicantId, { subject: e.target.value })}
                    className="w-full h-8 px-2.5 rounded border border-line bg-surface text-[12.5px] text-fg"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-fg-muted">메일 본문</label>
                  <textarea
                    rows={11}
                    value={activeDraft.text}
                    disabled={sending}
                    onChange={(e) => updateDraft(activeDraft.applicantId, { text: e.target.value })}
                    className="w-full p-2.5 rounded border border-line bg-surface text-[12.5px] text-fg leading-relaxed resize-none"
                  />
                </div>
              </>
            ) : (
              <p className="text-xs text-fg-subtle text-center py-8">발송할 지원자가 없습니다.</p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-line bg-subtle flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleCopyAll}
            disabled={selectedDrafts.length === 0 || sending}
            className="btn btn-secondary btn-sm"
          >
            {copiedAll ? <Check className="w-3.5 h-3.5 text-ok" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedAll ? '전체 내용 복사됨' : `선택 ${selectedDrafts.length}건 내용 복사`}
          </button>

          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={sending} className="btn btn-ghost btn-sm">
              닫기
            </button>
            <button
              type="button"
              onClick={handleBatchSend}
              disabled={!emailEnabled || readyToSend.length === 0 || sending}
              className="btn btn-primary btn-sm"
            >
              {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {sending ? '일괄 발송 중...' : `선택한 ${readyToSend.length}명 원클릭 일괄 발송`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
