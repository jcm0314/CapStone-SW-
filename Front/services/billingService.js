import { getApiBaseUrl } from './shareService';

const LOCAL_ORDERS_KEY = 'checkmate_billing_orders_v1';

export const BILLING_PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    label: '스타터 (월 구독)',
    billingType: 'subscription',
    priceKrw: 99000,
    credits: 150,
    badge: '중소기업 추천',
    summary: '월 150명 서류 AI 검증 · 채용 1회 기준 약 74만 원 절감',
    features: [
      '월 150건 4단계 AI 교차 검증',
      '개인정보 자동 가림 + 3색 원문 형광펜',
      '맞춤 면접 질문 · 서류·면접 15점 편차 경고',
      '합불 메일 원클릭 일괄 발송'
    ]
  },
  {
    id: 'pro',
    name: 'Pro',
    label: '프로 (월 구독)',
    billingType: 'subscription',
    priceKrw: 290000,
    credits: 500,
    badge: '성장 기업 인기',
    summary: '월 500명 대규모 채용 · 지원자 직접 접수 포털 & 수습 관리 포함',
    features: [
      '월 500건 4단계 AI 교차 검증',
      '지원자 전용 접수 링크 포털 무제한 생성',
      '수습기간·연계형 인턴·성과 고과 연계',
      '면접관 실시간 공유 링크 · 팀원 무제한'
    ]
  },
  {
    id: 'season',
    name: 'Season Credit',
    label: '비수기 이용권 (1회 충전)',
    billingType: 'one_time',
    priceKrw: 39000,
    credits: 50,
    badge: '정기 결제 부담 없음',
    summary: '채용이 드문 시기에 50건만 필요할 때 1회 결제 (6개월 유효)',
    features: [
      '50건 즉시 충전 (유효기간 6개월)',
      '자동 갱신 없음 · 필요할 때만 재충전',
      'Starter의 모든 AI 검증·면접 질문 기능 포함',
      '동아리·소규모 스타트업 수시 채용 최적화'
    ]
  }
];

export const PAYMENT_METHODS = [
  { id: 'card', label: '신용/체크카드', desc: '국내 모든 법인·개인 카드 즉시 승인' },
  { id: 'tosspay', label: '토스페이', desc: '토스 앱 간편 결제' },
  { id: 'kakaopay', label: '카카오페이', desc: '카카오톡 간편 결제' },
  { id: 'transfer', label: '계좌이체', desc: '기업 계좌 실시간 이체 · 세금계산서 발행' }
];

export function formatKrw(amount) {
  return `${Number(amount || 0).toLocaleString('ko-KR')}원`;
}

function loadLocalOrders() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_ORDERS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalOrders(list) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_ORDERS_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchBillingPlans() {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/billing/plans`);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // fall through
    }
  }
  return {
    plans: BILLING_PLANS,
    provider: 'tosspayments',
    mode: 'sandbox',
    clientKey: 'test_ck_checkmate_sandbox_key'
  };
}

export async function createBillingCheckout({
  tenantId,
  planId,
  paymentMethod = 'card',
  buyerName = '',
  buyerEmail = '',
  cardLast4 = '',
  taxInfo = null
}) {
  const plan = BILLING_PLANS.find((p) => p.id === planId);
  if (!plan) throw new Error('유효하지 않은 요금제입니다.');
  if (!tenantId) throw new Error('결제할 기업 정보가 필요합니다.');

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/billing/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, planId, paymentMethod, buyerName, buyerEmail, cardLast4, taxInfo })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.order) {
        return { ...body, source: 'gateway' };
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(body.message || body.error || '주문 생성에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) {
        throw err;
      }
    }
  }

  const methodObj = PAYMENT_METHODS.find((m) => m.id === paymentMethod) || PAYMENT_METHODS[0];
  const order = {
    orderId: `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    tenantId,
    planId: plan.id,
    planName: plan.name,
    planLabel: plan.label,
    billingType: plan.billingType,
    amount: plan.priceKrw,
    credits: plan.credits,
    paymentMethod: methodObj.id,
    paymentMethodLabel: methodObj.label,
    buyerName: buyerName || '채용 담당자',
    buyerEmail,
    cardLast4: String(cardLast4 || '').replace(/\D/g, '').slice(-4),
    taxInfo: taxInfo?.businessNo ? taxInfo : null,
    status: 'PENDING',
    mode: 'sandbox',
    createdAt: new Date().toISOString()
  };

  const orders = loadLocalOrders();
  orders.unshift(order);
  saveLocalOrders(orders);
  return { success: true, order, mode: 'sandbox', source: 'local' };
}

export async function confirmBillingPayment({ orderId, paymentKey, amount, tenantId }) {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/billing/confirm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId, paymentKey, amount, tenantId })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.order) {
        // Also mirror to local history cache
        const local = loadLocalOrders().filter((o) => o.orderId !== body.order.orderId);
        local.unshift(body.order);
        saveLocalOrders(local);
        return { ...body, source: 'gateway' };
      }
      if (res.status >= 400 && res.status < 500 && !(res.status === 404 && !body.error)) {
        throw new Error(body.message || body.error || '결제 승인에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) {
        throw err;
      }
    }
  }

  // Offline / sandbox fallback
  const orders = loadLocalOrders();
  const idx = orders.findIndex((o) => o.orderId === orderId);
  if (idx === -1) throw new Error('주문 정보를 찾을 수 없습니다.');
  const order = orders[idx];
  if (Number(amount) !== order.amount) {
    throw new Error('결제 금액이 주문 금액과 일치하지 않아 승인이 차단되었습니다.');
  }

  const paidAt = new Date().toISOString();
  const nextBillingDate = order.billingType === 'subscription'
    ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    : new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();
  const approvalNumber = String(Math.floor(10000000 + Math.random() * 90000000));

  const paidOrder = {
    ...order,
    status: 'PAID',
    paymentKey: paymentKey || `pay_${Math.random().toString(36).slice(2, 12)}`,
    approvalNumber,
    paidAt,
    nextBillingDate
  };
  orders[idx] = paidOrder;
  saveLocalOrders(orders);

  return {
    success: true,
    order: paidOrder,
    receipt: {
      orderId: paidOrder.orderId,
      approvalNumber,
      amount: paidOrder.amount,
      creditsAdded: paidOrder.credits,
      planName: paidOrder.planName,
      paymentMethodLabel: paidOrder.paymentMethodLabel,
      paidAt,
      nextBillingDate,
      mode: 'sandbox'
    },
    source: 'local'
  };
}

export async function fetchBillingHistory(tenantId) {
  if (!tenantId) return { orders: [] };
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/billing/history/${encodeURIComponent(tenantId)}`);
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // fall through
    }
  }
  const orders = loadLocalOrders().filter((o) => o.tenantId === tenantId);
  return { tenantId, orders };
}

export async function cancelBillingSubscription(tenantId) {
  if (!tenantId) throw new Error('기업 정보가 필요합니다.');
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/billing/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok) return body;
      if (res.status >= 400 && res.status < 500) {
        throw new Error(body.message || body.error || '구독 해지에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) {
        throw err;
      }
    }
  }
  return {
    success: true,
    message: '정기 결제가 해지되었습니다. 남은 평가 건수는 유효기간까지 그대로 사용하실 수 있습니다.'
  };
}
