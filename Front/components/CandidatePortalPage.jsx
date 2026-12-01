import React, { useEffect, useState } from 'react';
import { ShieldCheck, Upload, CheckCircle2, FileText, ArrowLeft, Loader2, AlertCircle } from 'lucide-react';
import { getPortalLink, submitCandidateApplication } from '../services/portalService';
import { parseCandidateFile } from '../utils/fileParser';

/**
 * 창업캠프 심사 피드백 반영: 지원자가 직접 이력서·자소서를 제출하는 공개 채용 접수 포털 페이지
 * URL 예: ?portal=portal_xxxx
 */
export default function CandidatePortalPage({ portalId, onExitPortal }) {
  const [linkInfo, setLinkInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [rawText, setRawText] = useState('');
  const [fileName, setFileName] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedRecord, setSubmittedRecord] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getPortalLink(portalId)
      .then((info) => {
        if (active) setLinkInfo(info);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [portalId]);

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParsing(true);
    setError('');
    try {
      const parsed = await parseCandidateFile(file);
      const text = typeof parsed === 'string' ? parsed : parsed?.rawText || parsed?.text || '';
      if (!text.trim()) {
        setError('파일에서 텍스트를 읽을 수 없습니다. 텍스트를 직접 붙여넣어 주세요.');
      } else {
        setRawText(text);
        setFileName(file.name);
      }
    } catch (err) {
      setError(err.message || '파일을 읽는 중 오류가 발생했습니다.');
    } finally {
      setParsing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!consentAccepted) {
      setError('개인정보 수집·이용에 동의해 주셔야 지원서를 제출할 수 있습니다.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const rec = await submitCandidateApplication(portalId, {
        name,
        email,
        rawText,
        fileName,
        consentAccepted: true,
        portalInfo: linkInfo
      });
      setSubmittedRecord(rec);
    } catch (err) {
      setError(err.message || '지원서 제출 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-fg flex flex-col">
      <header className="h-14 border-b border-line bg-surface px-4 sm:px-8 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-brand text-on-brand font-bold text-sm flex items-center justify-center">C</div>
          <span className="font-bold text-sm tracking-tight">Check-Mate 채용 접수</span>
        </div>
        {onExitPortal && (
          <button type="button" onClick={onExitPortal} className="btn btn-ghost btn-sm">
            <ArrowLeft className="w-3.5 h-3.5" /> 담당자 화면으로 돌아가기
          </button>
        )}
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-8">
        {loading ? (
          <div className="card p-10 text-center text-sm text-fg-muted flex flex-col items-center gap-3">
            <Loader2 className="w-6 h-6 animate-spin text-brand-fg" />
            채용 공고 정보를 불러오는 중입니다...
          </div>
        ) : !linkInfo ? (
          <div className="card p-10 text-center space-y-3">
            <AlertCircle className="w-8 h-8 text-warn mx-auto" />
            <h1 className="text-base font-bold text-fg">유효하지 않거나 만료된 접수 링크입니다.</h1>
            <p className="text-xs text-fg-muted">채용 담당자에게 최신 접수 링크를 요청해 주세요.</p>
          </div>
        ) : submittedRecord ? (
          <div className="card p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-ok-soft text-ok flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h1 className="text-lg font-bold text-fg">지원서가 성공적으로 접수되었습니다!</h1>
            <p className="text-sm text-fg-muted leading-relaxed">
              <strong>{linkInfo.companyName}</strong> · <strong>{linkInfo.jobTitle}</strong> 공고에{' '}
              <strong>{submittedRecord.name}</strong>님의 지원서가 안전하게 전달되었습니다.
            </p>
            <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-subtle border border-line text-xs text-fg-muted">
              <ShieldCheck className="w-4 h-4 text-ok" />
              이름·연락처·학교 등 개인정보는 AI 평가 전 자동으로 가려져 블라인드 심사됩니다.
            </div>
            {onExitPortal && (
              <div className="pt-2">
                <button type="button" onClick={onExitPortal} className="btn btn-primary btn-md">
                  담당자 접수함에서 바로 확인하기
                </button>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="card overflow-hidden">
            <div className="px-6 py-5 border-b border-line bg-subtle space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-soft text-brand-fg border border-brand-line">
                  {linkInfo.companyName}
                </span>
                {linkInfo.deadline && (
                  <span className="text-xs text-fg-muted">마감일: {linkInfo.deadline}</span>
                )}
              </div>
              <h1 className="text-xl font-bold text-fg">{linkInfo.jobTitle} 지원서 제출</h1>
              {linkInfo.description && (
                <p className="text-xs text-fg-muted leading-relaxed">{linkInfo.description}</p>
              )}
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-ok-soft border border-ok-line text-xs text-ok">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                공정한 블라인드 심사를 위해 개인정보는 AI 평가 전 자동으로 가려집니다.
              </div>

              {error && (
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-bad-soft border border-bad-line text-xs text-bad">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label htmlFor="portal-name" className="text-xs font-semibold text-fg">성함 *</label>
                  <input
                    id="portal-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="홍길동"
                    className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-sm text-fg"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="portal-email" className="text-xs font-semibold text-fg">결과 안내 이메일 *</label>
                  <input
                    id="portal-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="applicant@email.com"
                    className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-sm text-fg"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="portal-file" className="text-xs font-semibold text-fg">이력서·자기소개서 파일 업로드 (PDF / TXT)</label>
                  {fileName && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-ok font-semibold">
                      <FileText className="w-3.5 h-3.5" /> {fileName}
                    </span>
                  )}
                </div>
                <label
                  htmlFor="portal-file"
                  className="flex items-center justify-center gap-2 px-4 py-4 rounded-xl border-2 border-dashed border-line-strong hover:border-brand bg-subtle/50 cursor-pointer transition-colors text-xs text-fg-muted"
                >
                  {parsing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                  {parsing ? '파일에서 텍스트 추출 중...' : 'PDF 또는 TXT 파일을 선택하면 아래 자기소개서에 자동으로 채워집니다'}
                  <input
                    id="portal-file"
                    type="file"
                    accept=".pdf,.docx,.hwpx,.hwp,.txt,.md"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="portal-text" className="text-xs font-semibold text-fg">자기소개서 본문 *</label>
                  <span className="text-[11px] text-fg-subtle">{rawText.length.toLocaleString()}자</span>
                </div>
                <textarea
                  id="portal-text"
                  required
                  rows={10}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="자기소개서 내용을 붙여넣거나 위에서 PDF·DOCX·한글(HWPX) 파일을 올려 주세요."
                  className="w-full p-3 rounded-lg border border-line bg-surface text-sm text-fg leading-relaxed"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-subtle border border-line text-xs text-fg-muted cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-0.5 rounded border-line"
                />
                <span>
                  <strong className="text-fg">[필수] 개인정보 수집·이용 및 블라인드 처리 동의</strong><br />
                  제출하신 이력서는 채용 전형 목적으로만 사용되며 AI 평가 전 이름·연락처·학교 등이 자동 가려집니다. 채용절차법에 따라 미선발 시 보관 기간 경과 후 자동 파기됩니다.
                </span>
              </label>

              <button
                type="submit"
                disabled={submitting || parsing}
                className="w-full btn btn-primary btn-md justify-center"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {submitting ? '제출 중...' : '지원서 제출하기'}
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
