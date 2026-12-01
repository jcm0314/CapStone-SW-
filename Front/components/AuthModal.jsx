import React, { useState, useEffect } from 'react';
import { X, Mail, Lock, Building2, User, Eye, EyeOff, CheckCircle2, AlertCircle, ShieldCheck, ArrowRight } from 'lucide-react';
import {
  loginAccount,
  signupAccount,
  requestPasswordReset,
  confirmPasswordReset,
  validateEmail,
  validatePassword
} from '../services/authService';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';

const INITIAL_PLAN_OPTIONS = [
  { id: 'Free', label: '무료 체험 (10건)', paidPlanId: null },
  { id: 'Starter', label: 'Starter · 월 9.9만 (150건)', paidPlanId: 'starter' },
  { id: 'Pro', label: 'Pro · 월 29만 (500건)', paidPlanId: 'pro' },
  { id: 'Season Credit', label: '비수기 이용권 · 3.9만 (50건)', paidPlanId: 'season' }
];

export default function AuthModal({
  isOpen,
  initialMode = 'login',
  onClose,
  onSuccess,
  onProceedToBilling
}) {
  const { loginWorkspaceUser } = useAuth();
  const { upsertAndSelectTenant } = useTenant();

  const [mode, setMode] = useState(initialMode);
  const [companyName, setCompanyName] = useState('');
  const [industry, setIndustry] = useState('IT · 소프트웨어');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [selectedPlan, setSelectedPlan] = useState('Free');
  const [termsAccepted, setTermsAccepted] = useState(true);
  const [dpaAccepted, setDpaAccepted] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setErrorMsg('');
      setSuccessMsg('');
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (mode === 'reset') {
      setIsSubmitting(true);
      try {
        if (!resetRequested) {
          const res = await requestPasswordReset(email);
          setResetRequested(true);
          if (res.resetToken) setResetToken(res.resetToken);
          setSuccessMsg(res.message || '비밀번호 재설정 안내가 발송되었습니다.');
        } else {
          const res = await confirmPasswordReset({ token: resetToken, newPassword: password });
          setSuccessMsg(res.message || '비밀번호가 변경되었습니다.');
          setResetRequested(false);
          setResetToken('');
          setPassword('');
          setMode('login');
        }
      } catch (err) {
        setErrorMsg(err.message || '비밀번호 재설정에 실패했습니다.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === 'login') {
      if (!validateEmail(email)) {
        setErrorMsg('올바른 이메일 주소를 입력해 주세요.');
        return;
      }
      if (!password) {
        setErrorMsg('비밀번호를 입력해 주세요.');
        return;
      }
      setIsSubmitting(true);
      try {
        const res = await loginAccount({ email, password });
        if (res.tenant) upsertAndSelectTenant(res.tenant);
        loginWorkspaceUser({
          id: res.user.id,
          name: res.user.name,
          email: res.user.email,
          role: res.user.role || 'ADMIN',
          roleTitle: res.user.roleTitle || '대표 / 채용 총괄',
          provider: 'Check-Mate Account',
          token: res.token
        });
        setSuccessMsg(`${res.user.name}님, 환영합니다!`);
        setTimeout(() => {
          onSuccess?.({ mode: 'login', user: res.user, tenant: res.tenant });
          onClose?.();
        }, 350);
      } catch (err) {
        setErrorMsg(err?.message || '로그인에 실패했습니다.');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    // Signup validation
    if (!companyName.trim()) {
      setErrorMsg('회사명을 입력해 주세요.');
      return;
    }
    if (!name.trim()) {
      setErrorMsg('담당자 이름을 입력해 주세요.');
      return;
    }
    if (!validateEmail(email)) {
      setErrorMsg('올바른 이메일 주소를 입력해 주세요.');
      return;
    }
    if (!validatePassword(password)) {
      setErrorMsg('비밀번호는 8자 이상으로 입력해 주세요.');
      return;
    }
    if (password !== passwordConfirm) {
      setErrorMsg('비밀번호 확인이 일치하지 않습니다.');
      return;
    }
    if (!termsAccepted || !dpaAccepted) {
      setErrorMsg('이용약관 및 개인정보 처리 위탁에 모두 동의해 주세요.');
      return;
    }

    setIsSubmitting(true);
    try {
      const planMeta = INITIAL_PLAN_OPTIONS.find((p) => p.id === selectedPlan);
      // Create workspace with Free credits first if paid plan chosen (payment adds paid credits)
      const res = await signupAccount({
        companyName,
        industry,
        name,
        email,
        password,
        plan: planMeta?.paidPlanId ? 'Free' : 'Free'
      });
      if (res.tenant) upsertAndSelectTenant(res.tenant);
      loginWorkspaceUser({
        id: res.user.id,
        name: res.user.name,
        email: res.user.email,
        role: 'ADMIN',
        roleTitle: res.user.roleTitle || '대표 / 채용 총괄',
        provider: 'Check-Mate Account',
        token: res.token
      });

      setSuccessMsg(`'${res.tenant.name}' 전용 계정이 생성되었습니다.`);
      setTimeout(() => {
        onSuccess?.({ mode: 'signup', user: res.user, tenant: res.tenant });
        onClose?.();
        if (planMeta?.paidPlanId && onProceedToBilling) {
          onProceedToBilling(planMeta.paidPlanId);
        }
      }, 400);
    } catch (err) {
      setErrorMsg(err?.message || '회원가입에 실패했습니다.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'login' ? '로그인' : '기업 회원가입'}
    >
      <div className="w-full max-w-md bg-surface border border-line rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-line flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-accent text-accent-ink flex items-center justify-center font-black text-sm">
              C
            </span>
            <div>
              <h2 className="text-base font-bold text-fg leading-tight">
                {mode === 'login' ? 'Check-Mate 로그인' : mode === 'reset' ? '비밀번호 재설정' : '기업 회원가입'}
              </h2>
              <p className="text-xs text-fg-subtle">
                {mode === 'login'
                  ? '우리 회사 전용 채용 공간으로 접속합니다.'
                  : mode === 'reset'
                  ? '가입한 업무 이메일로 30분 유효 인증 코드를 발급합니다.'
                  : '가입 즉시 회사별 독립 DB 공간이 생성됩니다.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost p-1.5"
            aria-label="닫기"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="px-6 pt-4">
          <div className="grid grid-cols-2 p-1 rounded-lg bg-subtle border border-line text-xs font-semibold">
            <button
              type="button"
              onClick={() => { setMode('login'); setErrorMsg(''); }}
              className={`py-2 rounded-md transition-colors ${
                mode === 'login' ? 'bg-surface text-fg shadow-xs' : 'text-fg-muted hover:text-fg'
              }`}
            >
              로그인
            </button>
            <button
              type="button"
              onClick={() => { setMode('signup'); setErrorMsg(''); }}
              className={`py-2 rounded-md transition-colors ${
                mode === 'signup' ? 'bg-surface text-fg shadow-xs' : 'text-fg-muted hover:text-fg'
              }`}
            >
              기업 회원가입
            </button>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="px-6 py-4 space-y-3.5 max-h-[75vh] overflow-y-auto">
          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-bad-soft border border-bad-line text-xs text-bad font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {successMsg && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-ok-soft border border-ok-line text-xs text-ok font-medium">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {mode === 'signup' && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-fg-muted mb-1">회사명 *</label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="예: (주)성운이엔지"
                      className="w-full h-9 pl-9 pr-3 rounded-lg border border-line bg-surface text-sm text-fg focus:outline-none focus:border-accent"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-fg-muted mb-1">담당자 이름 *</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="예: 김대표"
                      className="w-full h-9 pl-9 pr-3 rounded-lg border border-line bg-surface text-sm text-fg focus:outline-none focus:border-accent"
                      required
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-fg-muted mb-1">업종</label>
                <input
                  type="text"
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="예: 제조·설비 / IT·개발"
                  className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-sm text-fg focus:outline-none focus:border-accent"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-fg-muted mb-1">업무용 이메일 *</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="hr@company.co.kr"
                autoComplete="email"
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-line bg-surface text-sm text-fg focus:outline-none focus:border-accent"
                required
              />
            </div>
          </div>

          {mode === 'reset' && resetRequested && (
            <div>
              <label className="block text-xs font-semibold text-fg-muted mb-1">재설정 인증 코드 *</label>
              <input
                type="text"
                value={resetToken}
                onChange={(e) => setResetToken(e.target.value)}
                placeholder="이메일 또는 발급된 인증 코드 입력"
                className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-xs font-mono text-fg"
                required
              />
            </div>
          )}

          {(mode !== 'reset' || resetRequested) && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-fg-muted">
                {mode === 'reset' ? '새 비밀번호 (8자 이상) *' : '비밀번호 *'}{' '}
                {mode === 'signup' && <span className="font-normal text-fg-subtle">(8자 이상)</span>}
              </label>
              {mode === 'login' && (
                <button
                  type="button"
                  onClick={() => { setMode('reset'); setResetRequested(false); setErrorMsg(''); setSuccessMsg(''); }}
                  className="text-[11px] font-semibold text-brand-fg hover:underline"
                >
                  비밀번호를 잊으셨나요?
                </button>
              )}
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                className="w-full h-9 pl-9 pr-9 rounded-lg border border-line bg-surface text-sm text-fg focus:outline-none focus:border-accent"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-fg-subtle hover:text-fg"
                aria-label={showPassword ? '비밀번호 숨기기' : '비밀번호 보기'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          )}

          {mode === 'signup' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-fg-muted mb-1">비밀번호 확인 *</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={passwordConfirm}
                    onChange={(e) => setPasswordConfirm(e.target.value)}
                    placeholder="비밀번호를 한 번 더 입력해 주세요"
                    autoComplete="new-password"
                    className="w-full h-9 pl-9 pr-3 rounded-lg border border-line bg-surface text-sm text-fg focus:outline-none focus:border-accent"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-fg-muted mb-1.5">시작 요금제 선택</label>
                <div className="grid grid-cols-2 gap-2">
                  {INITIAL_PLAN_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedPlan(opt.id)}
                      className={`px-2.5 py-2 rounded-lg border text-left text-xs font-semibold transition-colors ${
                        selectedPlan === opt.id
                          ? 'border-accent bg-brand-soft text-brand-fg'
                          : 'border-line bg-surface text-fg-muted hover:bg-subtle'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {selectedPlan !== 'Free' && (
                  <p className="mt-1.5 text-[11px] text-brand-fg">
                    가입 완료 후 바로 요금제 결제 화면으로 이동합니다.
                  </p>
                )}
              </div>

              <div className="p-3 rounded-xl bg-subtle border border-line space-y-2 text-[11.5px] text-fg-muted">
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="mt-0.5 rounded border-line"
                  />
                  <span><strong className="text-fg">[필수]</strong> Check-Mate 서비스 이용약관 및 개인정보 처리방침에 동의합니다.</span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dpaAccepted}
                    onChange={(e) => setDpaAccepted(e.target.checked)}
                    className="mt-0.5 rounded border-line"
                  />
                  <span><strong className="text-fg">[필수]</strong> 채용 서류 개인정보 처리 위탁(개인정보보호법 제26조) 및 보관 기간 만료 자동 파기 정책에 동의합니다.</span>
                </label>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full h-10 rounded-lg bg-accent hover:opacity-95 text-accent-ink font-semibold text-sm flex items-center justify-center gap-2 transition-opacity disabled:opacity-60"
          >
            <span>
              {isSubmitting
                ? '처리 중...'
                : mode === 'reset'
                ? (resetRequested ? '새 비밀번호로 변경 완료' : '비밀번호 재설정 코드 발급')
                : mode === 'login'
                ? '이메일로 로그인'
                : selectedPlan === 'Free'
                ? '기업 계정 만들기 (무료 10건)'
                : '계정 생성 후 요금제 결제하기'}
            </span>
            {!isSubmitting && <ArrowRight className="w-4 h-4" />}
          </button>

          <div className="pt-2 border-t border-line flex items-center justify-between text-[11px] text-fg-subtle">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-ok" />
              솔트 암호화(scrypt) · 위변조 방지 토큰
            </span>
            <button
              type="button"
              onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setErrorMsg(''); }}
              className="text-brand-fg font-semibold hover:underline"
            >
              {mode === 'login' ? '처음이신가요? 회원가입' : '이미 계정이 있나요? 로그인'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
