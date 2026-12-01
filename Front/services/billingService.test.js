import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  BILLING_PLANS,
  formatKrw,
  createBillingCheckout,
  confirmBillingPayment,
  fetchBillingHistory
} from './billingService';

describe('billingService (요금제 결제 · 금액 검증 · 결제 내역)', () => {
  const originalFetch = global.fetch;
  beforeEach(() => {
    localStorage.clear();
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('3종 요금제(Starter 9.9만, Pro 29만, 비수기 이용권 3.9만)와 금액 포맷을 제공한다', () => {
    expect(BILLING_PLANS).toHaveLength(3);
    expect(formatKrw(99000)).toBe('99,000원');
    expect(formatKrw(290000)).toBe('290,000원');
  });

  it('주문 생성 후 금액 위변조를 차단하고 정상 금액 승인 시 결제 내역에 기록한다', async () => {
    const checkout = await createBillingCheckout({
      tenantId: 'org-demo-1',
      planId: 'starter',
      paymentMethod: 'card',
      buyerName: '김대표',
      buyerEmail: 'ceo@org.co.kr',
      cardLast4: '4242'
    });
    expect(checkout.order.amount).toBe(99000);
    expect(checkout.order.credits).toBe(150);

    await expect(
      confirmBillingPayment({
        orderId: checkout.order.orderId,
        paymentKey: 'pay_bad',
        amount: 1000,
        tenantId: 'org-demo-1'
      })
    ).rejects.toThrow(/일치하지 않아/);

    const confirmed = await confirmBillingPayment({
      orderId: checkout.order.orderId,
      paymentKey: 'pay_ok',
      amount: 99000,
      tenantId: 'org-demo-1'
    });
    expect(confirmed.success).toBe(true);
    expect(confirmed.order.status).toBe('PAID');
    expect(confirmed.receipt.creditsAdded).toBe(150);

    const hist = await fetchBillingHistory('org-demo-1');
    expect(hist.orders).toHaveLength(1);
    expect(hist.orders[0].orderId).toBe(checkout.order.orderId);
  });
});
