import React, { useEffect, useState } from 'react';
import {
  X,
  Users,
  UserPlus,
  ShieldCheck,
  Trash2,
  Copy,
  Check,
  Globe,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Award,
  FileSpreadsheet,
  Download
} from 'lucide-react';
import {
  fetchTeamMembers,
  createTeamInvite,
  revokeTeamInvite,
  fetchRetentionPolicy,
  updateRetentionPolicy,
  purgeExpiredSubmissions,
  fetchDomainReadiness
} from '../services/teamService';
import {
  fetchCalibrationBaselines,
  createCalibrationBaseline,
  deleteCalibrationBaseline,
  fetchAuditLogs,
  downloadAuditLogsCsv
} from '../services/enterpriseComplianceService';
import { useTenant } from '../contexts/TenantContext';
import { useAuth } from '../contexts/AuthContext';

const ROLE_OPTIONS = [
  { id: 'RECRUITER', label: '채용 담당자', desc: '서류 업로드 · AI 평가 · 합불 메일 발송' },
  { id: 'INTERVIEWER', label: '실무 면접관', desc: '지원서 열람 · 면접 질문 확인 · 면접 점수 입력' },
  { id: 'ADMIN', label: '관리자 (대표)', desc: '요금제 결제 · 팀원 초대 · 전체 권한' }
];

const RETENTION_OPTIONS = [
  { days: 30, label: '30일 후 자동 파기', desc: '단기 수시 채용 · 가장 엄격한 보안 기준' },
  { days: 90, label: '90일 후 자동 파기 (권장)', desc: '채용절차법 표준 보관 기간 준수' },
  { days: 180, label: '180일 후 자동 파기', desc: '상·하반기 공채 인재풀 연계 기업' }
];

export default function TeamAndComplianceModal({ isOpen, onClose }) {
  const { currentTenant } = useTenant();
  const { currentUser } = useAuth();

  const [tab, setTab] = useState('team'); // 'team' | 'retention' | 'domain'
  const [members, setMembers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('INTERVIEWER');
  const [inviteTitle, setInviteTitle] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [retentionDays, setRetentionDays] = useState(90);
  const [expiredCount, setExpiredCount] = useState(0);
  const [domainStatus, setDomainStatus] = useState(null);
  const [baselines, setBaselines] = useState([]);
  const [baseTitle, setBaseTitle] = useState('');
  const [baseScore, setBaseScore] = useState(88);
  const [baseExcerpt, setBaseExcerpt] = useState('');
  const [baseStrength, setBaseStrength] = useState('');
  const [auditLogs, setAuditLogs] = useState([]);

  const loadAll = async () => {
    if (!currentTenant?.id) return;
    const [teamRes, retRes, domRes, baseList, auditList] = await Promise.all([
      fetchTeamMembers(currentTenant.id),
      fetchRetentionPolicy(currentTenant.id),
      fetchDomainReadiness(),
      fetchCalibrationBaselines(currentTenant.id),
      fetchAuditLogs(currentTenant.id)
    ]);
    setMembers(teamRes.members || []);
    setInvites(teamRes.invites || []);
    setRetentionDays(retRes.retentionDays || 90);
    setExpiredCount(retRes.expiredCount || 0);
    setDomainStatus(domRes);
    setBaselines(baseList || []);
    setAuditLogs(auditList || []);
  };

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
      setStatusMsg('');
      loadAll();
    }
  }, [isOpen, currentTenant?.id]);

  if (!isOpen) return null;

  const handleInviteSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await createTeamInvite({
        tenantId: currentTenant.id,
        tenantName: currentTenant.name,
        email: inviteEmail,
        role: inviteRole,
        roleTitle: inviteTitle,
        invitedBy: currentUser?.name || '관리자'
      });
      setInvites((prev) => [res.invite, ...prev]);
      setInviteEmail('');
      setInviteTitle('');
      setStatusMsg(
        res.emailSent
          ? `초대 메일을 발송했습니다. (${res.invite.email})`
          : '초대 링크가 생성되었습니다. 아래 복사 버튼으로 팀원에게 전달하세요.'
      );
    } catch (err) {
      setErrorMsg(err?.message || '초대 생성에 실패했습니다.');
    }
  };

  const handleCopyInvite = async (inv) => {
    try {
      await navigator.clipboard.writeText(inv.inviteUrl);
      setCopiedId(inv.inviteId);
      setTimeout(() => setCopiedId(''), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleRevoke = async (inviteId) => {
    await revokeTeamInvite(currentTenant.id, inviteId);
    setInvites((prev) => prev.map((i) => (i.inviteId === inviteId ? { ...i, status: 'revoked' } : i)));
  };

  const handleSaveRetention = async (days) => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      await updateRetentionPolicy(currentTenant.id, days);
      setRetentionDays(days);
      setStatusMsg(`자동 파기 보관 기간이 ${days}일로 저장되었습니다.`);
    } catch (err) {
      setErrorMsg(err?.message || '보관 기간 변경에 실패했습니다.');
    }
  };

  const handlePurgeNow = async () => {
    const res = await purgeExpiredSubmissions(currentTenant.id);
    setExpiredCount(0);
    setStatusMsg(`보관 기간이 만료된 서류 ${res.purgedCount || 0}건을 안전하게 영구 파기했습니다.`);
  };

  const handleAddBaseline = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    try {
      await createCalibrationBaseline({
        tenantId: currentTenant.id,
        title: baseTitle,
        targetScore: Number(baseScore) || 88,
        excerpt: baseExcerpt,
        strengthNote: baseStrength,
        createdBy: currentUser?.name || '채용 담당자'
      });
      setBaseTitle('');
      setBaseExcerpt('');
      setBaseStrength('');
      setStatusMsg('사내 합격자 기준선(Few-shot)이 등록되었습니다. 다음 AI 평가부터 자동 보정에 반영됩니다.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err?.message || '기준선 등록에 실패했습니다.');
    }
  };

  const handleDeleteBaseline = async (id) => {
    await deleteCalibrationBaseline(currentTenant.id, id);
    await loadAll();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="팀원 초대 및 보안·운영 설정"
    >
      <div className="w-full max-w-3xl bg-surface border border-line rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-6 py-4 border-b border-line flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-fg">팀원 협업 · 개인정보 자동 파기 · 운영 설정</h2>
            <p className="text-xs text-fg-subtle">{currentTenant.name} 워크스페이스 관리</p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost p-1.5" aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-3 border-b border-line flex items-center gap-4 text-xs font-semibold overflow-x-auto">
          <button
            type="button"
            onClick={() => { setTab('team'); setStatusMsg(''); setErrorMsg(''); }}
            className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap ${
              tab === 'team' ? 'border-accent text-fg' : 'border-transparent text-fg-subtle hover:text-fg'
            }`}
          >
            <Users className="w-3.5 h-3.5" /> 팀원 초대 · 권한
          </button>
          <button
            type="button"
            onClick={() => { setTab('retention'); setStatusMsg(''); setErrorMsg(''); }}
            className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap ${
              tab === 'retention' ? 'border-accent text-fg' : 'border-transparent text-fg-subtle hover:text-fg'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" /> 개인정보 자동 파기
          </button>
          <button
            type="button"
            onClick={() => { setTab('baselines'); setStatusMsg(''); setErrorMsg(''); }}
            className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap ${
              tab === 'baselines' ? 'border-accent text-fg' : 'border-transparent text-fg-subtle hover:text-fg'
            }`}
          >
            <Award className="w-3.5 h-3.5" /> 합격자 기준선 ({baselines.length})
          </button>
          <button
            type="button"
            onClick={() => { setTab('audit'); setStatusMsg(''); setErrorMsg(''); }}
            className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 whitespace-nowrap ${
              tab === 'audit' ? 'border-accent text-fg' : 'border-transparent text-fg-subtle hover:text-fg'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> 감사 로그 · CSV ({auditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => { setTab('domain'); setStatusMsg(''); setErrorMsg(''); }}
            className={`pb-2.5 border-b-2 inline-flex items-center gap-1.5 ${
              tab === 'domain' ? 'border-accent text-fg' : 'border-transparent text-fg-subtle hover:text-fg'
            }`}
          >
            <Globe className="w-3.5 h-3.5" /> 도메인 · SPF/DKIM 점검
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-bad-soft border border-bad-line text-xs text-bad font-medium">{errorMsg}</div>
          )}
          {statusMsg && (
            <div className="p-3 rounded-lg bg-ok-soft border border-ok-line text-xs text-ok font-medium">{statusMsg}</div>
          )}

          {/* TAB 1: TEAM INVITES */}
          {tab === 'team' && (
            <div className="space-y-5">
              <form onSubmit={handleInviteSubmit} className="p-4 rounded-xl bg-subtle border border-line space-y-3">
                <div className="text-xs font-bold text-fg flex items-center gap-1.5">
                  <UserPlus className="w-4 h-4 text-brand-fg" /> 같은 회사 팀원 초대하기 (인사담당자 · 실무 면접관)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(e) => setInviteEmail(e.target.value)}
                    placeholder="colleague@company.co.kr"
                    className="field text-xs"
                    required
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="field text-xs"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.id} value={r.id}>{r.label}</option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={inviteTitle}
                    onChange={(e) => setInviteTitle(e.target.value)}
                    placeholder="직책 (예: 개발팀장)"
                    className="field text-xs"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-fg-subtle">
                    {ROLE_OPTIONS.find((r) => r.id === inviteRole)?.desc}
                  </span>
                  <button type="submit" className="px-4 h-8 rounded-lg bg-accent text-accent-ink text-xs font-bold shrink-0">
                    초대 링크 발급
                  </button>
                </div>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-bold text-fg">발급된 초대 내역 ({invites.length})</div>
                {invites.length === 0 ? (
                  <p className="text-xs text-fg-subtle py-4 text-center border border-dashed border-line rounded-xl">
                    아직 초대한 팀원이 없습니다. 위에서 동료 이메일을 입력해 초대 링크를 만드세요.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {invites.map((inv) => (
                      <div key={inv.inviteId} className="p-3 rounded-xl border border-line bg-surface flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-fg">
                            {inv.email}{' '}
                            <span className="ml-1 px-1.5 py-0.5 rounded bg-subtle border border-line text-[10px] text-fg-muted">
                              {inv.roleTitle || inv.role}
                            </span>
                          </div>
                          <div className="text-[11px] text-fg-subtle mt-0.5 font-mono truncate max-w-md">{inv.inviteUrl}</div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {inv.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleCopyInvite(inv)}
                                className="btn btn-ghost btn-sm text-brand-fg"
                              >
                                {copiedId === inv.inviteId ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                {copiedId === inv.inviteId ? '복사됨' : '링크 복사'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRevoke(inv.inviteId)}
                                className="btn btn-ghost btn-sm text-bad"
                                aria-label="초대 취소"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-subtle text-fg-subtle">
                              {inv.status === 'accepted' ? '합류 완료' : '취소됨'}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {members.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-fg">현재 소속 팀원 ({members.length}명)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {members.map((m) => (
                      <div key={m.id} className="p-3 rounded-xl border border-line bg-subtle text-xs">
                        <div className="font-bold text-fg">{m.name} · {m.roleTitle}</div>
                        <div className="text-fg-subtle">{m.email} ({m.role})</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: RETENTION & AUTO-PURGE */}
          {tab === 'retention' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-brand-soft/40 border border-brand-line text-xs text-fg space-y-1">
                <div className="font-bold text-brand-fg">채용절차법 제11조 · 개인정보보호법 제21조 자동 준수</div>
                <p className="text-fg-muted leading-relaxed">
                  탈락자 및 보관 기간이 지난 지원서 원문은 설정된 기간이 지나면 자동으로 파기 대상이 되며, 원클릭 또는 DB 스케줄러(`purge_expired_applicants()`)로 영구 삭제됩니다.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {RETENTION_OPTIONS.map((opt) => {
                  const active = retentionDays === opt.days;
                  return (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => handleSaveRetention(opt.days)}
                      className={`p-4 rounded-xl border text-left transition-all ${
                        active ? 'border-accent bg-brand-soft/40' : 'border-line bg-surface hover:bg-subtle'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <Clock className={`w-4 h-4 ${active ? 'text-brand-fg' : 'text-fg-subtle'}`} />
                        {active && <span className="text-[11px] font-bold text-ok">적용 중</span>}
                      </div>
                      <div className="text-sm font-black text-fg mt-2">{opt.label}</div>
                      <p className="text-[11px] text-fg-muted mt-1">{opt.desc}</p>
                    </button>
                  );
                })}
              </div>

              <div className="p-4 rounded-xl border border-line bg-subtle flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-bold text-fg">현재 보관 만료 서류: {expiredCount}건</div>
                  <div className="text-fg-subtle mt-0.5">만료된 서류를 지금 즉시 영구 파기할 수 있습니다.</div>
                </div>
                <button
                  type="button"
                  onClick={handlePurgeNow}
                  className="px-4 h-8 rounded-lg border border-bad-line text-bad text-xs font-bold hover:bg-bad-soft"
                >
                  만료 서류 즉시 파기
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: COMPANY HIRED-ALUMNI FEW-SHOT CALIBRATION BASELINES */}
          {tab === 'baselines' && (
            <div className="space-y-4">
              <form onSubmit={handleAddBaseline} className="p-4 rounded-xl bg-subtle border border-line space-y-3">
                <div className="text-xs font-bold text-fg">
                  우리 회사 과거 합격자 기준선 등록 (최대 5개 · 개인정보 자동 익명화 후 AI 평가 Few-shot 반영)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <input
                    type="text"
                    value={baseTitle}
                    onChange={(e) => setBaseTitle(e.target.value)}
                    placeholder="기준선 제목 (예: 2025 설비팀 최종합격자)"
                    className="sm:col-span-3 h-9 px-3 rounded-lg border border-line bg-surface text-xs text-fg"
                    required
                  />
                  <input
                    type="number"
                    min={60}
                    max={100}
                    value={baseScore}
                    onChange={(e) => setBaseScore(e.target.value)}
                    placeholder="기준점수"
                    className="h-9 px-3 rounded-lg border border-line bg-surface text-xs text-fg"
                  />
                </div>
                <textarea
                  rows={3}
                  value={baseExcerpt}
                  onChange={(e) => setBaseExcerpt(e.target.value)}
                  placeholder="과거 합격자의 핵심 자기소개서 발췌 내용을 붙여넣으면 AI가 우리 회사 합격 수준에 맞춰 점수를 보정합니다 (30자 이상)."
                  className="w-full p-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                  required
                />
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={baseStrength}
                    onChange={(e) => setBaseStrength(e.target.value)}
                    placeholder="채용팀 핵심 평가 포인트 (선택, 예: 정량 수치 및 현장 문제 해결력 우수)"
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-line bg-surface text-xs text-fg"
                  />
                  <button type="submit" className="h-9 px-4 rounded-lg bg-accent text-accent-ink text-xs font-bold">
                    합격자 기준선 등록
                  </button>
                </div>
              </form>

              {baselines.length === 0 ? (
                <div className="p-6 text-center text-xs text-fg-subtle border border-dashed border-line rounded-xl">
                  등록된 합격자 기준선이 없습니다. 과거 합격자 자소서 2~3건을 등록하면 우리 회사 맞춤 점수 캘리브레이션이 적용됩니다.
                </div>
              ) : (
                <div className="space-y-2">
                  {baselines.map((b) => (
                    <div key={b.id} className="p-3.5 rounded-xl border border-line bg-surface flex items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-fg">{b.title}</span>
                          <span className="px-2 py-0.5 rounded-full bg-ok-soft text-ok text-[11px] font-bold">기준 {b.targetScore}점</span>
                        </div>
                        <p className="text-xs text-fg-muted line-clamp-2">{b.excerpt}</p>
                        {b.strengthNote && <p className="text-[11px] text-brand-fg">포인트: {b.strengthNote}</p>}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteBaseline(b.id)}
                        className="btn btn-ghost p-1.5 text-bad shrink-0"
                        aria-label="기준선 삭제"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 5: IMMUTABLE COMPLIANCE AUDIT LOGS & CSV EXPORT */}
          {tab === 'audit' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 p-3.5 rounded-xl bg-subtle border border-line">
                <div className="text-xs text-fg-muted">
                  채용 공정성 검증을 위해 <strong className="text-fg">점수 보정 · 일괄 평가 · 자동 파기 · 면접 확정</strong> 이력을 모두 기록합니다.
                </div>
                <button
                  type="button"
                  onClick={() => downloadAuditLogsCsv(currentTenant.id, auditLogs)}
                  className="h-8 px-3 rounded-lg bg-accent text-accent-ink text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> 감사 로그 CSV 다운로드
                </button>
              </div>

              {auditLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-fg-subtle border border-dashed border-line rounded-xl">
                  기록된 감사 로그가 없습니다. 담당자 점수 보정이나 일괄 평가를 실행하면 자동으로 기록됩니다.
                </div>
              ) : (
                <div className="overflow-x-auto border border-line rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-subtle text-fg-muted border-b border-line">
                      <tr>
                        <th className="py-2 px-3">일시</th>
                        <th className="py-2 px-3">담당자</th>
                        <th className="py-2 px-3">작업</th>
                        <th className="py-2 px-3">대상</th>
                        <th className="py-2 px-3">점수 변경</th>
                        <th className="py-2 px-3">사유</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {auditLogs.slice(0, 50).map((log) => (
                        <tr key={log.id}>
                          <td className="py-2 px-3 text-fg-subtle tabular-nums whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleString('ko-KR')}
                          </td>
                          <td className="py-2 px-3 font-semibold text-fg whitespace-nowrap">
                            {log.actorName} <span className="text-[10px] text-fg-subtle">({log.actorRole})</span>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px] text-brand-fg">{log.action}</td>
                          <td className="py-2 px-3 text-fg">{log.targetName}</td>
                          <td className="py-2 px-3 tabular-nums">
                            {log.beforeScore !== null || log.afterScore !== null
                              ? `${log.beforeScore ?? '-'} → ${log.afterScore ?? '-'}`
                              : '-'}
                          </td>
                          <td className="py-2 px-3 text-fg-muted">{log.reason || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: DOMAIN & PRODUCTION READINESS */}
          {tab === 'domain' && domainStatus && (
            <div className="space-y-3">
              {[
                {
                  ok: domainStatus.supabaseDbConnected,
                  title: 'Supabase PostgreSQL 영구 저장소 연결',
                  desc: domainStatus.supabaseDbConnected
                    ? 'Cloud Run 재시작 시에도 회원·결제·포털 데이터가 영구 유지됩니다.'
                    : '환경변수 SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY 설정 후 Infra/supabase_saas_migration.sql 실행 필요'
                },
                {
                  ok: domainStatus.tossLiveMode,
                  title: '토스페이먼츠 실결제 API 키 연동',
                  desc: domainStatus.tossLiveMode
                    ? '실제 법인·개인카드 결제 승인 및 빌링키가 활성화되어 있습니다.'
                    : '현재 테스트 승인 모드입니다. 사업자등록 후 TOSS_PAYMENTS_SECRET_KEY 등록 시 즉시 실결제 전환'
                },
                {
                  ok: domainStatus.customAppDomainConfigured,
                  title: `자체 서비스 도메인 (${domainStatus.publicAppUrl})`,
                  desc: domainStatus.customAppDomainConfigured
                    ? 'Cloud Run 커스텀 도메인 매핑이 완료되었습니다.'
                    : 'Cloud Run 도메인 매핑 + PUBLIC_APP_URL=https://checkmate-hr.kr 설정 권장 (docs/PRODUCTION_SAAS_LAUNCH_GUIDE.md)'
                },
                {
                  ok: domainStatus.customMailDomainConfigured,
                  title: `Resend 발신 도메인 SPF/DKIM 인증 (${domainStatus.mailFromDomain})`,
                  desc: domainStatus.customMailDomainConfigured
                    ? '인증된 자체 도메인으로 합불 메일이 스팸함 없이 발송됩니다.'
                    : 'Resend에서 도메인 DNS(SPF·DKIM·DMARC) 등록 후 MAIL_FROM=noreply@checkmate-hr.kr 설정 필요'
                }
              ].map((item) => (
                <div key={item.title} className="p-4 rounded-xl border border-line bg-subtle flex items-start gap-3">
                  {item.ok ? (
                    <CheckCircle2 className="w-5 h-5 text-ok shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-warn shrink-0 mt-0.5" />
                  )}
                  <div className="text-xs">
                    <div className="font-bold text-fg">{item.title}</div>
                    <p className="text-fg-muted mt-0.5 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
