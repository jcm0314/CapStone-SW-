# Check-Mate (체크메이트) v2.0
### 파편화된 채용 과정을 하나로 통합하는 4-Agent 근거 기반 AI 채용 검증 플랫폼

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![React 18](https://img.shields.io/badge/React-18.x-61DAFB?logo=react)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-6.x-646CFF?logo=vite)](https://vitejs.dev/)
[![Tests](https://img.shields.io/badge/Vitest-236%2F236_Pass_(44_Suites)-10B981?logo=vitest)](#%EF%B8%8F-6-로컬-실행-및-테스트-검증-방법)
[![Supabase PostgreSQL](https://img.shields.io/badge/Supabase-PostgreSQL_RLS_7%2F7-3ECF8E?logo=supabase)](https://supabase.com/)
[![GCP Cloud Run](https://img.shields.io/badge/GCP_Cloud_Run-Production_Live-4285F4?logo=google-cloud)](https://hr-evaluator-frontend-pt3ki5ggua-du.a.run.app/)

> **2026 단국대학교 소프트웨어학과 캡스톤디자인(종합설계) 최종 출품작**
> - **지도교수**: **박용범 교수님** (단국대학교 AI융합대학 소프트웨어학과)
> - **수행자**: **장천명** (단국대학교 컴퓨터공학과 · 32203919)
> - **대외 수상**: **KT × 고용노동부 AIVLE School Big Project 우수상** (`제 2026-09-AI-BS021 호`)
> - **프로덕션 라이브 서비스**: **[https://hr-evaluator-frontend-pt3ki5ggua-du.a.run.app/](https://hr-evaluator-frontend-pt3ki5ggua-du.a.run.app/)**
> - **시연 영상 (YouTube, 71초)**: **[https://www.youtube.com/watch?v=vVr5oSDSO-8](https://www.youtube.com/watch?v=vVr5oSDSO-8)**

---

## 📌 교수님 및 심사위원을 위한 핵심 산출물 바로가기 (Quick Access)

| 구분 | 산출물 바로가기 링크 | 상세 설명 및 규격 |
| :--- | :--- | :--- |
| **1. 캡스톤 최종 결과보고서 (PDF / HTML)** | **[`FINAL_GRADUATION_REPORT.pdf`](FINAL_GRADUATION_REPORT.pdf)** · **[`docs/FINAL_GRADUATION_REPORT.html`](docs/FINAL_GRADUATION_REPORT.html)** | **박용범 교수님 제출용 최신 v2.0 최종보고서 (A4 8쪽 · 7장 구성)** |
| **2. 시연 영상 (YouTube / MP4)** | **[▶ YouTube 71초 시연 영상 바로보기](https://www.youtube.com/watch?v=vVr5oSDSO-8)** | **실제 Cloud Run + Supabase DB 5대 핵심 시연** ([`Check-Mate_IR_시연영상.mp4`](Check-Mate_IR_시연영상.mp4)) |
| **3. 프로덕션 라이브 서비스 (Live)** | **[GCP Cloud Run 라이브 워크스페이스 접속](https://hr-evaluator-frontend-pt3ki5ggua-du.a.run.app/)** | 서울 리전(`asia-northeast3`) 상시 배포 · 2개사 7명 실DB 사전 시드 완료 |
| **4. 경진대회 직관형 발표자료 & 부스 키오스크** | **[`CheckMate_직관형_발표자료.pdf`](CheckMate_직관형_발표자료.pdf)** · **[`booth_kiosk.html`](booth_kiosk.html)** | 2026 캡스톤 경진대회 14장 직관형 슬라이드 + 자동 반복 부스 키오스크 |
| **5. 10분 상세 발표자료 & 포스터** | **[`CheckMate_캡스톤_10분_발표자료.pdf`](CheckMate_캡스톤_10분_발표자료.pdf)** · **[`poster_90x140.pdf`](poster_90x140.pdf)** | 10분 발표 슬라이드 · 대본([`docs/CAPSTONE_SCRIPT_10MIN.md`](docs/CAPSTONE_SCRIPT_10MIN.md)) · 포스터(90×140cm) |
| **6. 창업 IR 피칭덱 & 사업계획서** | **[`CheckMate_IR_발표자료.pdf`](CheckMate_IR_발표자료.pdf)** · **[`docs/submission/Check-Mate_사업계획서.pdf`](docs/submission/Check-Mate_사업계획서.pdf)** | 2026 다이나믹 단국 창업경진대회 IR 16장 및 사업계획서 8쪽 |

---

## 🎬 1. 71초 라이브 시연 영상 (YouTube)

아래 이미지를 클릭하시면 **YouTube 전체 시연 영상([https://www.youtube.com/watch?v=vVr5oSDSO-8](https://www.youtube.com/watch?v=vVr5oSDSO-8))**으로 바로 이동합니다.

<p align="center">
  <a href="https://www.youtube.com/watch?v=vVr5oSDSO-8">
    <img src="./docs/assets/current_ir/pii_3color_expanded_live.png" alt="Check-Mate v2.0 시연 영상 바로보기" width="92%" />
  </a>
</p>

| 시연 구간 | 핵심 시연 장면 | 실제 라이브 동작 검증 포인트 |
| :---: | :--- | :--- |
| **0:00 ~ 0:18** | **실제 Supabase DB 연동 & PII 이중 차단** | Cloud Run 접속 즉시 5명 대시보드 로드 → 업로드 시 **6종 자동 가림 + 카톡 ID 1줄 카드 클릭 가림**(직무 오탐 0%) |
| **0:18 ~ 0:36** | **3색 원문 형광펜 & `60≠56` 수치 모순** | `김지우(86점)` HITL 완료·`[성명 익명화]` 3색 형광펜 → `이준호(73점)` 연간 60건≠분기합 56건 모순 적발 및 압박 질문 |
| **0:36 ~ 0:49** | **서류·면접 21점 편차 & 표절 매트릭스** | `정민수` 서류 69점 vs 면접 48점(**21점 편차 빨간 경고**) → 5명 가중치·컷오프 시뮬레이션 & `정민수↔최현우 50%` 복붙 탐지 |
| **0:49 ~ 1:01** | **면접관 공유 링크 & RLS 테넌트 격리** | 만료 기한(24h/72h/7일) 공유 URL 즉시 발급 → 회사 전환(`토스페이먼츠 5명 → 당근 2명`)으로 타사 데이터 완전 격리 |
| **1:01 ~ 1:11** | **자동 파기·감사 로그 & 토스페이먼츠 요금제** | 채용절차법 30·90·180일 자동 파기, 감사 로그 CSV, 토스페이먼츠 3종 요금제(`9.9만 · 29만 · 3.9만`) 결제 모달 |

---

## 🚀 2. v2.0 핵심 검증 지표 · 실증 · 경제성 요약

### 1) SW공학 품질 및 프로덕션 실측 검증
| 검증 항목 | 실측 결과 | 상세 기준 |
| :--- | :---: | :--- |
| **자동화 테스트 (Vitest)** | **236 / 236 (100% Pass)** | 44개 테스트 스위트 전수 통과 (PII, 원문 매칭, 표절, 게이트웨이, RLS, UI) |
| **원문 3색 형광펜 매칭** | **28 / 28 (100% 일치)** | 5대 유형 자소서 28문장 1:1 좌표 일치 · **거짓 인용(환각) 0건** |
| **개인정보 이중 차단** | **자동 94.4% · 오탐 0%** | 브라우저 6종 자동 가림 + 비정형 예외(카톡 ID 등) 1줄 클릭 가림 + 서버 재차단 |
| **실제 한글 PDF 로컬 파싱** | **7,203자 · 오류 0건** | Cloud Run 라이브 환경 6페이지 한글 PDF 브라우저 추출 + 성명 자동 인식 |
| **멀티테넌트 데이터 격리** | **RLS 7 / 7 · 노출 0건** | Supabase PostgreSQL 7개 테이블 전수 RLS 적용 (`토스페이먼츠 ↔ 당근` 격리) |

### 2) 현장 실증 및 기업 검증
- **✔ 기업 실무 테스트 진행 중 — `(주)성운이엔지`**: HWPX·PDF·ZIP 다중 업로드 및 비동기 대량 처리 반영 후 v2.0 실무 테스트 진행 중
- **✔ 현장 실증 완료 — 교내 IT 동아리 DCC (`이근태` 회장)**: 신입 부원 서류심사·면접 질문 준비 시간 **50% 이상 단축**
- **✔ 현직자 자문 & 도입 의향 — KT AIVLE School 멘토진 · `(주)아이보테크` (`최승천` 대표)**: 보안·공정성 구조 검증 및 시범 도입 의향 확인

### 3) 상용 요금제 3종 및 경제성(ROI)
- **요금제 3종 (토스페이먼츠 결제 연동)**:
  - **스타터 (`월 99,000원`)**: 월 150명 AI 교차 검증 · 개인정보 자동 가림 · 3색 원문 · 압박 질문 · 서류/면접 편차 경고
  - **프로 (`월 290,000원`)**: 월 500명 대규모 공채 · 복붙 표절 매트릭스 무제한 · 수습/인턴 관리 · 공유 링크 무제한
  - **비수기 이용권 (`39,000원`)**: 50건 1회 충전(6개월 유효) · 채용 비수기 이탈 방지
- **비용 절감 및 단위 경제성**:
  - **고객 ROI**: 150명 수작업 `30시간 × 시급 3만 원 = 90만 원` → 핵심 2시간(6만) + 스타터(9.9만) = **약 16만 원 (회당 74만 원 · 최대 82% 절감)**
  - **운영 원가**: 150명 AI 변동비 **1,050원**(건당 ~7원, DB 캐싱 재조회 0원) + 서버 고정비 **월 5만 원 미만** → **인프라·원가 기준 유료 1곳부터 흑자**

---

## 🧠 3. 핵심 아키텍처 · 알고리즘 및 실배포 트러블슈팅

### ① 4-Agent 적대적 교차 검증 & 3번 채점 AI 원문 격리 (`Front/services/multiAgentEvaluator.js`)
| 에이전트 | 핵심 책임 | 핵심 설계 포인트 |
| :--- | :--- | :--- |
| **1. 근거 추출 AI** | 익명화 원문에서 정량 성과·기술 주장 원문 발췌 | 코드 4단계 원문 대조를 통과한 문장만 다음 단계로 전달 |
| **2. 반박 감사 AI** | 수치 모순(`60건≠56건`), 단독 과장, 논리 비약 검증 | 적대적 관점으로 검증 필요 리스크 태그 도출 |
| **3. 채점 AI (원문 격리★)** | 1번 근거 + 2번 반박 JSON만 대조해 5대 역량 채점 | **자소서 원문 미전달**로 미사여구·후광 편향 원천 차단 |
| **4. 면접관 AI** | 반박 리스크를 정조준한 압박 질문 + 체크리스트 생성 | 서류 검토 결과를 면접장 실전 검증으로 즉시 연결 |

### ② 4단계 하이브리드 원문 매칭 (`Front/utils/fuzzyMatcher.js`)
`1단계 Exact IndexOf` → `2단계 PDF 줄바꿈·공백 정규화 역매핑` → `3단계 Word Anchor & Jaccard 토큰 필터링` → `4단계 Dynamic Sliding Window(±20%) + Levenshtein DP(≥ 0.85)`로 PDF 깨진 줄바꿈에도 원문 좌표를 100% 복원합니다.

### ③ Supabase PostgreSQL 7-Table 멀티테넌트 스키마 & RLS (`Infra/supabase_schema.sql`)
<p align="center">
  <img src="./docs/assets/poster_fresh/09_supabase_schema_clean.png" alt="Supabase PostgreSQL 7-Table RLS Schema" width="86%" />
</p>

### ④ 프로덕션 실배포 트러블슈팅 3건
1. **PR `#169` — Cloud Run `nginx:alpine` `.mjs` MIME 누락 PDF 워커 차단 해결**: `nginx.conf`에 `.mjs` MIME 규칙 추가 + `scripts/copyPdfAssets.js`로 `public/pdfjs/pdf.worker.min.js` 정적 번들링 → 실제 6페이지 한글 PDF(7,203자) 0오류 추출 복구.
2. **PR `#174` — 신규 브라우저 최초 접속 시 Supabase 지원자 목록 미갱신 결함 수정**: `TenantContext.jsx`에 `setApplicantsVersion` 리렌더 트리거 추가 및 `supabaseClient.js` 익명화 원문·HITL·면접 트랙 복원 보강 → 첫 접속 5명 즉시 렌더링 검증.
3. **150명 대량 일괄 평가 타임아웃 해결**: 백엔드 **4-워커 비동기 잡 큐** + PostgreSQL 원자적 크레딧 차감으로 무중단 대량 처리 구현.

---

## 💻 4. 프로덕션 v2.0 핵심 구현 화면 (GCP Cloud Run Live)

| ① 비정형(카톡 ID) 1줄 클릭 가림 | ② `[성명 익명화]` 3색 원문 형광펜 |
| :---: | :---: |
| <img src="./docs/assets/current_ir/pii_1line_check_live.png" width="100%" /> | <img src="./docs/assets/current_ir/pii_3color_expanded_live.png" width="100%" /> |
| **③ 수치 모순 겨냥 팩트체크 압박 질문** | **④ 서류 69점 vs 면접 48점 (21점 편차 경고)** |
| <img src="./docs/assets/current_ir/06_keyword_questions_current.png" width="100%" /> | <img src="./docs/assets/current_ir/09_two_track_panel_current.png" width="100%" /> |
| **⑤ 5명 순위 · 컷오프 & 50% 표절 매트릭스** | **⑥ 면접관 실시간 공유 링크 & RLS 격리** |
| <img src="./docs/assets/current_ir/10_comparison_current.png" width="100%" /> | <img src="./docs/assets/current_ir/08_share_modal_current.png" width="100%" /> |

---

## 📂 5. 저장소 디렉터리 구조 (Repository Structure)

```text
CapStone-SW-/
├── Front/                            # React 18 프론트엔드 및 핵심 알고리즘
│   ├── services/                     # 4-Agent 오케스트레이터, Supabase 클라이언트, 결제 연동
│   ├── utils/                        # piiAnonymizer.js, fuzzyMatcher.js, fileParser.js, plagiarismEngine.js
│   ├── contexts/                     # Multi-Tenancy(RLS) & RBAC 권한 컨텍스트
│   └── components/                   # 3색 형광펜 뷰어, 서류·면접 비교, 표절 매트릭스, 자동 파기·감사 로그
├── Backend/                          # Express 5 보안 BFF 게이트웨이 · 4-워커 비동기 큐 · 공유 API
├── Infra/                            # Supabase 7-Table RLS DDL, Cloud Run / Docker / K8s / Terraform
├── scripts/                          # copyPdfAssets.js (PDF.js 워커 정적 번들링)
├── docs/
│   ├── FINAL_GRADUATION_REPORT.html  # 최종 결과보고서 v2.0 원본 HTML (A4 8쪽)
│   ├── CAPSTONE_SCRIPT_10MIN.md      # 캡스톤 10분 발표 대본 및 예상 Q&A
│   ├── IR_PITCH_SCRIPT_7MIN.md       # 창업경진대회 7분 발표 대본
│   └── assets/                       # v2.0 라이브 캡처, Supabase RLS 스키마, KT 우수상 원본 상장
├── FINAL_GRADUATION_REPORT.pdf       # 캡스톤디자인 최종 결과보고서 v2.0 (A4 8쪽 PDF)
├── Check-Mate_IR_시연영상.mp4         # 71초 5대 핵심 기능 라이브 시연 영상 (MP4)
├── CheckMate_직관형_발표자료.pdf      # 캡스톤 경진대회 14장 직관형 발표자료 (PDF)
├── booth_kiosk.html                  # 부스 전시용 영상+슬라이드 자동 반복 키오스크
├── CheckMate_캡스톤_10분_발표자료.pdf # 캡스톤 10분 상세 발표자료 (PDF)
└── poster_90x140.pdf                 # 캡스톤 경진대회 전시 포스터 (90×140cm PDF)
```

---

## 🛠️ 6. 로컬 실행 및 테스트 검증 방법

> **권장 환경**: Node.js `22.12+`

```bash
# 1. 의존성 패키지 설치
npm install

# 2. 로컬 개발 서버 실행 (http://localhost:3000)
npm run dev

# 3. 전체 자동화 테스트 실행 (Vitest — 44개 테스트 스위트 · 236/236 통과)
npm test

# 4. 프로덕션 빌드 검증 (PDF.js 워커 번들링 포함)
npm run build
```

---

© 2026 단국대학교 소프트웨어학과 캡스톤디자인 · **Check-Mate (체크메이트)** · **장천명**. All rights reserved.
