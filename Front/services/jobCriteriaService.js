import { getApiBaseUrl } from './shareService';

const CUSTOM_JOBS_STORAGE_PREFIX = 'checkmate_custom_jobs_';

export function buildLocalCriteriaFromJD(title, jdText) {
  const combined = `${title || ''} ${jdText || ''}`.toLowerCase();
  const isManufacturing = /설비|시공|제조|생산|공정|품질|안전|cad|현장|기계|전기|건축|플랜트/.test(combined);
  const isSales = /영업|b2b|수주|거래처|매출|계약|고객사|사업개발|제안서/.test(combined);
  const isMarketing = /마케팅|퍼포먼스|브랜드|콘텐츠|sns|광고|roas|그로스|캠페인/.test(combined);
  const isMedical = /간호|병원|의료|임상|환자|원무|보건|약국|재활/.test(combined);
  const isFinanceHr = /회계|재무|세무|인사|노무|총무|경영지원|급여|결산/.test(combined);

  let competencies;
  let focusTags;

  if (isManufacturing) {
    competencies = [
      { id: 'tech_skill', name: '현장 설비·기술 이해도', weight: 30, color: '#3B82F6' },
      { id: 'problem_solving', name: '공정 트러블슈팅·품질 개선', weight: 25, color: '#8B5CF6' },
      { id: 'ethics', name: '안전 규정 준수·책임감', weight: 20, color: '#EC4899' },
      { id: 'teamwork', name: '현장·협력사 소통 협업', weight: 15, color: '#10B981' },
      { id: 'growth', name: '신공법 학습·적응력', weight: 10, color: '#F59E0B' }
    ];
    focusTags = ['현장경험', '안전수칙', '품질개선', '납기준수'];
  } else if (isSales) {
    competencies = [
      { id: 'problem_solving', name: '고객 니즈 발굴·제안 역량', weight: 30, color: '#3B82F6' },
      { id: 'tech_skill', name: '매출·수주 정량 성과', weight: 25, color: '#8B5CF6' },
      { id: 'teamwork', name: '협상·커뮤니케이션', weight: 20, color: '#10B981' },
      { id: 'growth', name: '신규 거래처 개척 주도성', weight: 15, color: '#F59E0B' },
      { id: 'ethics', name: '계약 신뢰·사후 관리', weight: 10, color: '#EC4899' }
    ];
    focusTags = ['B2B수주', '매출지표', '고객협상', '장기유지'];
  } else if (isMarketing) {
    competencies = [
      { id: 'tech_skill', name: '데이터 분석·매체 운영력', weight: 30, color: '#8B5CF6' },
      { id: 'problem_solving', name: '캠페인 가설 검증·ROAS 개선', weight: 25, color: '#3B82F6' },
      { id: 'growth', name: '콘텐츠 기획·트렌드 감각', weight: 20, color: '#F59E0B' },
      { id: 'teamwork', name: '유관부서·대행사 협업', weight: 15, color: '#10B981' },
      { id: 'ethics', name: '목표 달성 집요함', weight: 10, color: '#EC4899' }
    ];
    focusTags = ['전환율개선', 'ROAS', '콘텐츠기획', '데이터분석'];
  } else if (isMedical) {
    competencies = [
      { id: 'tech_skill', name: '임상·의료 실무 전문성', weight: 30, color: '#3B82F6' },
      { id: 'ethics', name: '환자 안전·윤리 의식', weight: 25, color: '#EC4899' },
      { id: 'teamwork', name: '환자 공감·의료진 협업', weight: 20, color: '#10B981' },
      { id: 'problem_solving', name: '응급·돌발 상황 대처력', weight: 15, color: '#8B5CF6' },
      { id: 'growth', name: '지속적 직무 역량 개발', weight: 10, color: '#F59E0B' }
    ];
    focusTags = ['환자안전', '임상경험', '응급대응', '협업소통'];
  } else if (isFinanceHr) {
    competencies = [
      { id: 'tech_skill', name: '회계·노무·규정 실무 정확성', weight: 30, color: '#3B82F6' },
      { id: 'ethics', name: '보안 의식·윤리적 책임감', weight: 25, color: '#EC4899' },
      { id: 'problem_solving', name: '프로세스 개선·리스크 예방', weight: 20, color: '#8B5CF6' },
      { id: 'teamwork', name: '임직원·외부기관 소통', weight: 15, color: '#10B981' },
      { id: 'growth', name: '제도 변화 학습·적응력', weight: 10, color: '#F59E0B' }
    ];
    focusTags = ['정확성', '법규준수', '프로세스개선', '보안의식'];
  } else {
    competencies = [
      { id: 'problem_solving', name: '문제 해결력·논리적 사고', weight: 30, color: '#3B82F6' },
      { id: 'tech_skill', name: '직무 핵심 전문성', weight: 25, color: '#8B5CF6' },
      { id: 'teamwork', name: '협업·커뮤니케이션', weight: 20, color: '#10B981' },
      { id: 'growth', name: '주도성·성장 가능성', weight: 15, color: '#F59E0B' },
      { id: 'ethics', name: '책임감·조직 적합성', weight: 10, color: '#EC4899' }
    ];
    focusTags = ['정량성과', '본인기여도', '문제해결', '협업경험'];
  }

  const techKeywords = (String(jdText || '').match(/\b[A-Za-z][A-Za-z0-9.+#-]{1,14}\b/g) || [])
    .filter((w) => !/^(the|and|for|with|from|this|that|http|https|www|com)$/i.test(w))
    .slice(0, 3);
  return { competencies, focusTags: Array.from(new Set([...focusTags, ...techKeywords])).slice(0, 6) };
}

export function loadSavedCustomJobs(tenantId) {
  if (typeof window === 'undefined' || !tenantId) return [];
  try {
    const raw = localStorage.getItem(`${CUSTOM_JOBS_STORAGE_PREFIX}${tenantId}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveCustomJobLocal(tenantId, jobTemplate) {
  if (typeof window === 'undefined' || !tenantId || !jobTemplate?.id) return;
  try {
    const existing = loadSavedCustomJobs(tenantId).filter((j) => j.id !== jobTemplate.id);
    localStorage.setItem(
      `${CUSTOM_JOBS_STORAGE_PREFIX}${tenantId}`,
      JSON.stringify([jobTemplate, ...existing].slice(0, 20))
    );
  } catch {
    // ignore
  }
}

export async function generateCustomJobCriteria({ tenantId = 'toss-payments', title, jdText }) {
  const cleanTitle = String(title || '').trim();
  const cleanJd = String(jdText || '').trim();
  if (!cleanTitle) throw new Error('채용 직무명을 입력해 주세요.');
  if (cleanJd.length < 20) throw new Error('채용 공고(JD) 내용을 20자 이상 입력해 주세요.');

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/jobs/generate-criteria`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tenantId, title: cleanTitle, jdText: cleanJd, save: true })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.jobTemplate) {
        saveCustomJobLocal(tenantId, body.jobTemplate);
        return body.jobTemplate;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 404) {
        throw new Error(body.message || body.error || '평가 기준 생성에 실패했습니다.');
      }
    } catch (err) {
      if (err?.message && !/fetch|network|Failed to fetch/i.test(err.message)) {
        throw err;
      }
    }
  }

  const { competencies, focusTags } = buildLocalCriteriaFromJD(cleanTitle, cleanJd);
  const jobTemplate = {
    id: `custom_${Date.now().toString(36)}`,
    tenantId,
    title: cleanTitle,
    description: `${cleanTitle} 채용 공고 기반 맞춤 5대 평가 기준`,
    jdText: cleanJd,
    competencies,
    focusTags,
    isCustom: true,
    createdAt: new Date().toISOString()
  };
  saveCustomJobLocal(tenantId, jobTemplate);
  return jobTemplate;
}
