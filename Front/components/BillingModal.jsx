import React, { useState, useEffect } from 'react';
import {
  X,
  CreditCard,
  Check,
  Sparkles,
  ShieldCheck,
  Receipt,
  Clock,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  Printer,
  Ban
} from 'lucide-react';
import {
  BILLING_PLANS,
  PAYMENT_METHODS,
  formatKrw,
  fetchBillingPlans,
  createBillingCheckout,
  confirmBillingPayment,
  fetchBillingHistory,
  cancelBillingSubscription
} from '../services/billingService';
import { useTenant } from '../contexts/TenantContext';
import { useAuth } from '../contexts/AuthContext';

function formatCardNumber(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1-');
}

function formatExpiry(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

export default function BillingModal({ isOpen, initialPlanId = null, onClose, onPaid }) {
  const { currentTenant, applyTenantPlanUpdate } = useTenant();
  const { currentUser } = useAuth();

  const [tab, setTab] = useState('plans'); // 'plans' | 'history'
  const [step, setStep] = useState('select'); // 'select' | 'checkout' | 'receipt'
  const [plans, setPlans] = useState(BILLING_PLANS);
  const [paymentMode, setPaymentMode] = useState('sandbox');
  const [selectedPlan, setSelectedPlan] = useState(null);

  // Checkout form state
  const [paymentMethod, setPaymentMethod] = useState('card');
  const [cardNumber, setCardNumber] = useState('4242-4242-4242-4242');
  const [cardExpiry, setCardExpiry] = useState('12/28');
  const [cardBirth, setCardBirth] = useState('990101');
  const [buyerName, setBuyerName] = useState(currentUser?.name || '');
  const [buyerEmail, setBuyerEmail] = useState(currentUser?.email || '');
  const [wantTaxInvoice, setWantTaxInvoice] = useState(false);
  const [taxBusinessNo, setTaxBusinessNo] = useState('');
  const [taxCompanyName, setTaxCompanyName] = useState(currentTenant?.name || '');
  const [taxCeoName, setTaxCeoName] = useState('');
  const [agreed, setAgreed] = useState(true);

  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [historyData, setHistoryData] = useState({ orders: [] });
  const [cancelMsg, setCancelMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setCancelMsg('');
    setBuyerName(currentUser?.name || '');
    setBuyerEmail(currentUser?.email || '');

    fetchBillingPlans().then((res) => {
      if (Array.isArray(res?.plans) && res.plans.length > 0) setPlans(res.plans);
      if (res?.mode) setPaymentMode(res.mode);
      if (initialPlanId) {
        const matched = (res?.plans || BILLING_PLANS).find((p) => p.id === initialPlanId);
        if (matched) {
          setSelectedPlan(matched);
          setTab('plans');
          setStep('checkout');
          return;
        }
      }
      setTab('plans');
      setStep('select');
    });

    fetchBillingHistory(currentTenant.id).then((hist) => {
      setHistoryData(hist || { orders: [] });
    });
  }, [isOpen, initialPlanId, currentTenant.id]);

  if (!isOpen) return null;

  const remainingCredit = Math.max(
    0,
    (Number(currentTenant?.totalCredit) || 0) - (Number(currentTenant?.usedCredit) || 0)
  );

  const handleSelectPlan = (plan) => {
    setSelectedPlan(plan);
    setErrorMsg('');
    setStep('checkout');
  };

  const handlePaySubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!selectedPlan) return;
    if (!agreed) {
      setErrorMsg('결제 및 환불 약관에 동의해 주세요.');
      return;
    }
    if (paymentMethod === 'card') {
      const digits = cardNumber.replace(/\D/g, '');
      if (digits.length < 15) {
        setErrorMsg('올바른 카드번호 15~16자리를 입력해 주세요.');
        return;
      }
      if (cardExpiry.replace(/\D/g, '').length !== 4) {
        setErrorMsg('유효기간(MM/YY) 4자리를 입력해 주세요.');
        return;
      }
    }

    setIsProcessing(true);
    try {
      // 1) Create server-authoritative order (prevents client price tampering)
      const checkoutRes = await createBillingCheckout({
        tenantId: currentTenant.id,
        planId: selectedPlan.id,
        paymentMethod,
        buyerName,
        buyerEmail,
        cardLast4: paymentMethod === 'card' ? cardNumber.replace(/\D/g, '').slice(-4) : '',
        taxInfo: wantTaxInvoice && taxBusinessNo.trim()
          ? {
              businessNo: taxBusinessNo.trim(),
              companyName: taxCompanyName.trim() || currentTenant.name,
              ceoName: taxCeoName.trim(),
              taxEmail: buyerEmail
            }
          : null
      });

      const order = checkoutRes.order;

      // 2) Confirm payment (calls TossPayments Confirm API if live secret key set, else verified sandbox approval)
      const confirmRes = await confirmBillingPayment({
        orderId: order.orderId,
        paymentKey: `pay_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        amount: order.amount,
        tenantId: currentTenant.id
      });

      // 3) Immediately upgrade tenant plan & credits in context
      applyTenantPlanUpdate({
        tenantId: currentTenant.id,
        plan: confirmRes.order.planName,
        creditsAdded: confirmRes.order.credits,
        totalCredit: confirmRes.tenant?.totalCredit,
        subscriptionStatus: confirmRes.order.billingType === 'subscription' ? 'active' : 'one_time',
        nextBillingDate: confirmRes.order.nextBillingDate
      });

      setReceipt(confirmRes.receipt);
      setStep('receipt');
      const updatedHist = await fetchBillingHistory(currentTenant.id);
      setHistoryData(updatedHist || { orders: [] });
      onPaid?.(confirmRes);
    } catch (err) {
      setErrorMsg(err?.message || '결제 처리 중 오류가 발생했습니다.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCancelSubscription = async () => {
    setCancelMsg('');
    try {
      const res = await cancelBillingSubscription(currentTenant.id);
      applyTenantPlanUpdate({
        tenantId: currentTenant.id,
        subscriptionStatus: 'canceled'
      });
      setCancelMsg(res.message || '정기 결제가 해지되었습니다.');
    } catch (err) {
      setErrorMsg(err?.message || '구독 해지에 실패했습니다.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label="요금제 및 결제"
    >
      <div className="w-full max-w-4xl bg-surface border border-line rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-line flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-brand-soft text-brand-fg flex items-center justify-center">
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-fg">요금제 및 결제</h2>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-subtle border border-line text-fg-muted">
                  {currentTenant.name} · {currentTenant.plan}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-ok-soft text-ok border border-ok-line">
                  잔여 {remainingCredit.toLocaleString('ko-KR')}건
                </span>
              </div>
              <p className="text-xs text-fg-subtle mt-0.5">
                {paymentMode === 'live'
                  ? '토스페이먼츠 실결제 API 연동 활성화됨'
                  : '토스페이먼츠 결제 API 연동 · 테스트 승인 모드 (실제 청구 없음)'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost p-1.5" aria-label="닫기">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-6 pt-3 border-b border-line flex items-center gap-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => { setTab('plans'); if (step === 'receipt') setStep('select'); }}
            className={`pb-2.5 border-b-2 transition-colors ${
              tab === 'plans' ? 'border-accent text-fg' : 'border-transparent text-fg-subtle hover:text-fg'
            }`}
          >
            요금제 선택 · 결제
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('history');
              fetchBillingHistory(currentTenant.id).then((h) => setHistoryData(h || { orders: [] }));
            }}
            className={`pb-2.5 border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === 'history' ? 'border-accent text-fg' : 'border-transparent text-fg-subtle hover:text-fg'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            결제 내역 · 구독 관리 ({historyData.orders?.length || 0})
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="mb-4 flex items-start gap-2 p-3 rounded-lg bg-bad-soft border border-bad-line text-xs text-bad font-medium">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* TAB 1: PLANS & CHECKOUT */}
          {tab === 'plans' && step === 'select' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {plans.map((plan) => {
                  const isPro = plan.id === 'pro';
                  const isCurrent = currentTenant.plan === plan.name;
                  return (
                    <div
                      key={plan.id}
                      className={`rounded-xl border p-5 flex flex-col justify-between transition-all ${
                        isPro
                          ? 'border-accent bg-brand-soft/30 shadow-sm'
                          : 'border-line bg-surface hover:border-line-strong'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            isPro ? 'bg-accent text-accent-ink' : 'bg-subtle text-fg-muted border border-line'
                          }`}>
                            {plan.badge}
                          </span>
                          {isCurrent && (
                            <span className="text-[11px] font-bold text-ok">이용 중</span>
                          )}
                        </div>
                        <h3 className="text-lg font-black text-fg">{plan.label}</h3>
                        <div className="mt-2 flex items-baseline gap-1">
                          <span className="text-2xl font-black text-fg tabular-nums">{formatKrw(plan.priceKrw)}</span>
                          <span className="text-xs text-fg-subtle">
                            {plan.billingType === 'subscription' ? '/ 월 (VAT 포함)' : '/ 1회 (6개월 유효)'}
                          </span>
                        </div>
                        <p className="mt-2 text-xs text-fg-muted leading-relaxed">{plan.summary}</p>
                        <ul className="mt-4 space-y-2">
                          {plan.features.map((feat) => (
                            <li key={feat} className="flex items-start gap-2 text-xs text-fg">
                              <Check className="w-3.5 h-3.5 text-ok shrink-0 mt-0.5" />
                              <span>{feat}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSelectPlan(plan)}
                        className={`mt-5 w-full h-9 rounded-lg text-xs font-bold transition-opacity ${
                          isPro
                            ? 'bg-accent text-accent-ink hover:opacity-95'
                            : 'bg-subtle hover:bg-line text-fg border border-line-strong'
                        }`}
                      >
                        {plan.billingType === 'subscription' ? '이 요금제로 결제하기' : '50건 이용권 충전하기'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="p-3.5 rounded-xl bg-subtle border border-line flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-ok" />
                  <strong>서버 금액 검증:</strong> 결제 승인 시 주문 금액 위변조를 서버에서 차단하고 즉시 건수를 충전합니다.
                </span>
                <span className="text-fg-subtle">150명 수작업 90만 원 → 월 9.9만 원 (회당 약 74만 원 절감)</span>
              </div>
            </div>
          )}

          {/* STEP B: CHECKOUT FORM */}
          {tab === 'plans' && step === 'checkout' && selectedPlan && (
            <form onSubmit={handlePaySubmit} className="grid grid-cols-1 md:grid-cols-12 gap-6">
              <div className="md:col-span-7 space-y-4">
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-fg-muted hover:text-fg"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> 요금제 다시 선택
                </button>

                <div>
                  <label className="block text-xs font-bold text-fg mb-2">결제 수단 선택</label>
                  <div className="grid grid-cols-2 gap-2">
                    {PAYMENT_METHODS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPaymentMethod(m.id)}
                        className={`p-3 rounded-xl border text-left transition-colors ${
                          paymentMethod === m.id
                            ? 'border-accent bg-brand-soft/40 text-fg'
                            : 'border-line bg-surface text-fg-muted hover:bg-subtle'
                        }`}
                      >
                        <div className="text-xs font-bold">{m.label}</div>
                        <div className="text-[11px] text-fg-subtle mt-0.5">{m.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {paymentMethod === 'card' && (
                  <div className="p-4 rounded-xl bg-subtle border border-line space-y-3">
                    <div className="text-xs font-bold text-fg">카드 정보 입력 (테스트 카드 기본 입력됨)</div>
                    <div>
                      <label className="block text-[11px] font-semibold text-fg-muted mb-1">카드 번호</label>
                      <input
                        type="text"
                        value={cardNumber}
                        onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                        placeholder="0000-0000-0000-0000"
                        className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-sm font-mono text-fg"
                        required
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-fg-muted mb-1">유효기간 (MM/YY)</label>
                        <input
                          type="text"
                          value={cardExpiry}
                          onChange={(e) => setCardExpiry(formatExpiry(e.target.value))}
                          placeholder="12/28"
                          className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-sm font-mono text-fg"
                          required
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-fg-muted mb-1">생년월일 6자리 / 사업자번호</label>
                        <input
                          type="text"
                          value={cardBirth}
                          onChange={(e) => setCardBirth(e.target.value.replace(/\D/g, '').slice(0, 10))}
                          placeholder="990101"
                          className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-sm font-mono text-fg"
                          required
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-fg-muted mb-1">결제자 성함 *</label>
                    <input
                      type="text"
                      value={buyerName}
                      onChange={(e) => setBuyerName(e.target.value)}
                      placeholder="담당자 이름"
                      className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-sm text-fg"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-fg-muted mb-1">영수증 수신 이메일 *</label>
                    <input
                      type="email"
                      value={buyerEmail}
                      onChange={(e) => setBuyerEmail(e.target.value)}
                      placeholder="billing@company.co.kr"
                      className="w-full h-9 px-3 rounded-lg border border-line bg-surface text-sm text-fg"
                      required
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-subtle border border-line space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-bold text-fg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wantTaxInvoice}
                      onChange={(e) => setWantTaxInvoice(e.target.checked)}
                      className="rounded border-line"
                    />
                    <span>전자세금계산서 / 법인 증빙 발행 신청 (B2B)</span>
                  </label>
                  {wantTaxInvoice && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                      <input
                        type="text"
                        value={taxBusinessNo}
                        onChange={(e) => setTaxBusinessNo(e.target.value)}
                        placeholder="사업자등록번호 (000-00-00000)"
                        className="h-8 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                      />
                      <input
                        type="text"
                        value={taxCompanyName}
                        onChange={(e) => setTaxCompanyName(e.target.value)}
                        placeholder="법인명 (상호)"
                        className="h-8 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                      />
                      <input
                        type="text"
                        value={taxCeoName}
                        onChange={(e) => setTaxCeoName(e.target.value)}
                        placeholder="대표자명"
                        className="h-8 px-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                      />
                    </div>
                  )}
                </div>

                <label className="flex items-start gap-2 text-xs text-fg-muted cursor-pointer">
                  <input
                    type="checkbox"
                    checked={agreed}
                    onChange={(e) => setAgreed(e.target.checked)}
                    className="mt-0.5 rounded border-line"
                  />
                  <span>
                    선택한 요금제 결제 조건 및 언제든 해지 가능한 환불 정책에 동의합니다.
                    {paymentMode !== 'live' && ' (현재 테스트 모드로 실제 금액은 청구되지 않습니다.)'}
                  </span>
                </label>
              </div>

              {/* Right: Order Summary */}
              <div className="md:col-span-5">
                <div className="p-5 rounded-xl bg-subtle border border-line space-y-4 sticky top-0">
                  <div className="flex items-center gap-2 text-xs font-bold text-brand-fg">
                    <Sparkles className="w-4 h-4" /> 주문 요약
                  </div>
                  <div className="space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-fg-muted">대상 회사</span>
                      <span className="font-semibold text-fg">{currentTenant.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fg-muted">선택 요금제</span>
                      <span className="font-semibold text-fg">{selectedPlan.label}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fg-muted">충전 평가 건수</span>
                      <span className="font-bold text-ok">+{selectedPlan.credits}건 즉시 지급</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-fg-muted">결제 수단</span>
                      <span className="font-semibold text-fg">
                        {PAYMENT_METHODS.find((m) => m.id === paymentMethod)?.label}
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-line flex items-baseline justify-between">
                    <span className="text-xs font-bold text-fg">최종 결제 금액</span>
                    <span className="text-2xl font-black text-fg tabular-nums">{formatKrw(selectedPlan.priceKrw)}</span>
                  </div>

                  <button
                    type="submit"
                    disabled={isProcessing}
                    className="w-full h-11 rounded-xl bg-accent hover:opacity-95 text-accent-ink font-bold text-sm transition-opacity disabled:opacity-60"
                  >
                    {isProcessing ? '결제 승인 확인 중...' : `${formatKrw(selectedPlan.priceKrw)} 결제하기`}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* STEP C: RECEIPT */}
          {tab === 'plans' && step === 'receipt' && receipt && (
            <div className="max-w-lg mx-auto py-4 space-y-5">
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-full bg-ok-soft text-ok flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h3 className="text-xl font-black text-fg">결제가 정상 승인되었습니다!</h3>
                <p className="text-xs text-fg-muted">
                  <strong>{currentTenant.name}</strong> 계정에 <strong>+{receipt.creditsAdded}건</strong>이 즉시 충전되었습니다.
                </p>
              </div>

              <div className="rounded-xl border border-line bg-subtle p-5 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-fg-muted">주문번호</span>
                  <span className="font-mono font-semibold text-fg">{receipt.orderId}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">승인번호</span>
                  <span className="font-mono font-semibold text-fg">{receipt.approvalNumber}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">요금제</span>
                  <span className="font-bold text-fg">{receipt.planName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">결제 수단</span>
                  <span className="font-semibold text-fg">{receipt.paymentMethodLabel}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">결제 금액</span>
                  <span className="font-black text-fg text-sm">{formatKrw(receipt.amount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">승인 일시</span>
                  <span className="text-fg">{new Date(receipt.paidAt).toLocaleString('ko-KR')}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-fg-muted">결제 모드</span>
                  <span className="font-semibold text-brand-fg">
                    {receipt.mode === 'live' ? '실결제 (TossPayments)' : '테스트 결제 승인'}
                  </span>
                </div>
                {receipt.taxInfo?.businessNo && (
                  <div className="pt-2 mt-2 border-t border-line flex justify-between">
                    <span className="text-fg-muted">전자세금계산서 신청</span>
                    <span className="font-semibold text-fg">
                      {receipt.taxInfo.companyName || currentTenant.name} ({receipt.taxInfo.businessNo})
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn btn-ghost border border-line text-xs"
                >
                  <Printer className="w-3.5 h-3.5" /> 영수증 인쇄
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 h-9 rounded-lg bg-accent text-accent-ink text-xs font-bold"
                >
                  워크스페이스로 돌아가기
                </button>
              </div>
            </div>
          )}

          {/* TAB 2: PAYMENT HISTORY & SUBSCRIPTION */}
          {tab === 'history' && (
            <div className="space-y-4">
              {cancelMsg && (
                <div className="p-3 rounded-lg bg-ok-soft border border-ok-line text-xs text-ok font-medium">
                  {cancelMsg}
                </div>
              )}

              <div className="p-4 rounded-xl bg-subtle border border-line flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-fg-subtle">현재 이용 중인 요금제</div>
                  <div className="text-base font-black text-fg mt-0.5">
                    {currentTenant.plan} · 잔여 {remainingCredit.toLocaleString('ko-KR')}건
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => { setTab('plans'); setStep('select'); }}
                    className="px-3.5 h-8 rounded-lg bg-accent text-accent-ink text-xs font-bold"
                  >
                    요금제 업그레이드 · 충전
                  </button>
                  {currentTenant.subscriptionStatus === 'active' && (
                    <button
                      type="button"
                      onClick={handleCancelSubscription}
                      className="px-3 h-8 rounded-lg border border-bad-line text-bad text-xs font-semibold hover:bg-bad-soft inline-flex items-center gap-1"
                    >
                      <Ban className="w-3.5 h-3.5" /> 정기 구독 해지
                    </button>
                  )}
                </div>
              </div>

              {!historyData.orders || historyData.orders.length === 0 ? (
                <div className="py-10 text-center text-xs text-fg-subtle border border-dashed border-line rounded-xl">
                  <Clock className="w-6 h-6 mx-auto mb-2 opacity-60" />
                  아직 결제 내역이 없습니다. 요금제를 선택하면 이곳에 전자 영수증이 기록됩니다.
                </div>
              ) : (
                <div className="overflow-x-auto border border-line rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-subtle text-fg-muted border-b border-line">
                      <tr>
                        <th className="py-2.5 px-3">결제일시</th>
                        <th className="py-2.5 px-3">요금제</th>
                        <th className="py-2.5 px-3">결제수단</th>
                        <th className="py-2.5 px-3">금액</th>
                        <th className="py-2.5 px-3">충전 건수</th>
                        <th className="py-2.5 px-3">상태 · 승인번호</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {historyData.orders.map((ord) => (
                        <tr key={ord.orderId} className="hover:bg-subtle/60">
                          <td className="py-2.5 px-3 text-fg-muted tabular-nums">
                            {new Date(ord.paidAt || ord.createdAt).toLocaleString('ko-KR')}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-fg">{ord.planLabel || ord.planName}</td>
                          <td className="py-2.5 px-3 text-fg-muted">{ord.paymentMethodLabel}</td>
                          <td className="py-2.5 px-3 font-bold text-fg tabular-nums">{formatKrw(ord.amount)}</td>
                          <td className="py-2.5 px-3 font-semibold text-ok">+{ord.credits}건</td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              ord.status === 'PAID'
                                ? 'bg-ok-soft text-ok'
                                : 'bg-warn-soft text-warn'
                            }`}>
                              {ord.status === 'PAID' ? '결제 완료' : ord.status}
                            </span>
                            {ord.approvalNumber && (
                              <span className="ml-1.5 font-mono text-[11px] text-fg-subtle">#{ord.approvalNumber}</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
