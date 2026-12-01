# Check-Mate 멀티 기업 상용 운영 배포 가이드

Check-Mate를 `(주)성운이엔지`뿐만 아니라 여러 외부 기업이 동시에 안전하게 사용할 수 있도록 **클라우드 DB 영구화 · 토스페이먼츠 실결제 · 자체 도메인 · 메일 인증(SPF/DKIM)**을 연결하는 운영 체크리스트입니다.

---

## 1. Supabase (PostgreSQL) DB 테이블 생성 및 Cloud Run 연결

Cloud Run은 재배포 또는 유휴 인스턴스 종료 시 로컬 컨테이너 파일(`*.json`)이 초기화됩니다. 아래 SQL을 Supabase에 한 번 실행하면 회원·결제·접수 포털·팀원 초대·맞춤 JD·공유 스냅샷이 모두 PostgreSQL에 영구 보존됩니다.

1. Supabase Dashboard → **SQL Editor**에서 [`Infra/supabase_saas_migration.sql`](../Infra/supabase_saas_migration.sql) 전체를 실행합니다.
   - `tenants`, `users`, `billing_orders`, `portal_links`, `portal_submissions`, `team_invites`, `custom_job_templates`, `shared_evaluation_snapshots` 테이블 및 RLS 정책 생성
   - `purge_expired_applicants()` 자동 파기 함수 생성 (Supabase `pg_cron`으로 매일 03:00 실행 권장)
2. Cloud Run 게이트웨이(`checkmate-gateway`) 환경변수에 아래 2개 키를 등록합니다.
   ```bash
   SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<service-role-secret-key>
   ```
3. 배포 후 `GET /api/v1/system/domain-status` 응답에서 `supabaseConnected: true`를 확인합니다.

---

## 2. 토스페이먼츠(TossPayments) 실결제 & 정기결제 빌링키 전환

1. 사업자등록 후 [토스페이먼츠 상점관리자](https://developers.tosspayments.com/)에서 API 라이브 키를 발급받습니다.
2. Cloud Run 게이트웨이에 시크릿 키를 설정합니다.
   ```bash
   TOSS_PAYMENTS_SECRET_KEY=live_sk_xxxxxxxxxxxxxxxx
   ```
   - 단건/최초 승인: `POST /api/v1/billing/confirm`이 자동으로 토스 실결제 승인 API(`/v1/payments/confirm`)를 호출합니다.
   - 정기결제 빌링키 발급: `POST /api/v1/billing/billing-key`가 `/v1/billing/authorizations/issue`와 연동됩니다.
   - B2B 세금계산서: 결제 화면에서 입력한 `사업자등록번호 · 법인명 · 대표자명`이 `billing_orders.tax_info`에 저장되어 전자세금계산서 발행 증빙으로 바로 활용할 수 있습니다.

---

## 3. 자체 도메인 연결 (Cloud Run Custom Domain)

`*.a.run.app` 대신 자체 도메인(예: `checkmate-hr.kr`, `api.checkmate-hr.kr`)을 연결합니다.

1. 도메인 구매 (가비아, 카페24, Cloudflare 등)
2. Google Cloud Run → **도메인 매핑 관리**에서 서비스 연결:
   - 프론트엔드(`checkmate-web`): `checkmate-hr.kr` 및 `www.checkmate-hr.kr`
   - 게이트웨이(`checkmate-gateway`): `api.checkmate-hr.kr`
3. DNS 관리 화면에서 Cloud Run이 안내하는 `A / AAAA / CNAME` 레코드를 등록하면 Google 관리형 TLS(HTTPS) 인증서가 자동 발급됩니다.
4. Cloud Run 환경변수 업데이트:
   ```bash
   PUBLIC_APP_DOMAIN=https://checkmate-hr.kr
   ALLOWED_ORIGINS=https://checkmate-hr.kr,https://www.checkmate-hr.kr
   ```

---

## 4. 발신 메일 도메인 인증 (Resend SPF / DKIM / DMARC)

지원자에게 보내는 합격·불합격·면접 안내 메일이 스팸함으로 분류되지 않도록 발신 도메인 인증을 완료합니다.

1. [Resend Dashboard](https://resend.com/domains) → **Add Domain** → `checkmate-hr.kr` 등록
2. 안내되는 아래 3종 DNS 레코드를 도메인 DNS에 추가:
   - **DKIM (`TXT` / `CNAME`)**: `resend._domainkey.checkmate-hr.kr` (메일 위변조 방지 서명)
   - **SPF (`TXT`)**: `v=spf1 include:amazonses.com ~all` (Resend 발신 서버 허용)
   - **DMARC (`TXT`)**: `_dmarc.checkmate-hr.kr` → `v=DMARC1; p=quarantine; rua=mailto:dmarc@checkmate-hr.kr`
3. Resend 상태가 **Verified**가 되면 Cloud Run 환경변수를 갱신합니다.
   ```bash
   RESEND_API_KEY=re_xxxxxxxxxxxxxxxx
   MAIL_FROM=Check-Mate 채용팀 <noreply@checkmate-hr.kr>
   ```
4. 앱 내 **`팀원 · 보안 설정` → `도메인 · SPF/DKIM 점검`** 탭에서 5개 항목이 모두 녹색 **완료**로 표시되면 상용 오픈 준비가 끝납니다.

---

## 5. 채용절차법 · 개인정보보호법 자동 파기 스케줄러 (권장)

Supabase SQL Editor에서 매일 새벽 3시 만료된 지원서를 자동 파기하도록 `pg_cron`을 등록할 수 있습니다.

```sql
select cron.schedule(
  'checkmate-daily-purge',
  '0 18 * * *', -- UTC 18:00 = KST 03:00
  $$ select public.purge_expired_applicants(); $$
);
```

기업 담당자는 언제든 앱 내 **`팀원 · 보안 설정` → `개인정보 자동 파기`** 탭에서 보관 기간(30일 / 90일 / 180일)을 변경하거나 만료 지원서를 즉시 파기할 수 있습니다.
