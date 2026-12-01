import { getApiBaseUrl } from './shareService';

const LOCAL_SCHEDULES_KEY = 'checkmate_interview_schedules_v1';

function loadLocalSchedules() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_SCHEDULES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveLocalSchedules(list) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOCAL_SCHEDULES_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}

export function buildClientGoogleCalendarUrl({ title, details = '', location = '', date, startTime, endTime }) {
  const toUtcStamp = (dStr, tStr) => {
    const [y, m, d] = String(dStr || '2026-12-10').split('-').map(Number);
    const [hh, mm] = String(tStr || '14:00').split(':').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, (hh || 14) - 9, mm || 0, 0));
    const pad = (n) => String(n).padStart(2, '0');
    return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}00Z`;
  };
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title || 'Check-Mate 면접 일정',
    dates: `${toUtcStamp(date, startTime)}/${toUtcStamp(date, endTime)}`,
    details,
    location
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function buildClientIcs({ uid, title, details = '', location = '', date, startTime, endTime }) {
  const toUtcStamp = (dStr, tStr) => {
    const [y, m, d] = String(dStr || '2026-12-10').split('-').map(Number);
    const [hh, mm] = String(tStr || '14:00').split(':').map(Number);
    const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1, (hh || 14) - 9, mm || 0, 0));
    const pad = (n) => String(n).padStart(2, '0');
    return `${dt.getUTCFullYear()}${pad(dt.getUTCMonth() + 1)}${pad(dt.getUTCDate())}T${pad(dt.getUTCHours())}${pad(dt.getUTCMinutes())}00Z`;
  };
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Check-Mate//HR Interview Scheduler//KO',
    'BEGIN:VEVENT',
    `UID:${uid || Date.now()}@checkmate-hr.kr`,
    `DTSTART:${toUtcStamp(date, startTime)}`,
    `DTEND:${toUtcStamp(date, endTime)}`,
    `SUMMARY:${String(title || '').replace(/\r?\n/g, ' ')}`,
    `DESCRIPTION:${String(details || '').replace(/\r?\n/g, '\\n')}`,
    `LOCATION:${String(location || '').replace(/\r?\n/g, ' ')}`,
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
}

export async function createInterviewScheduleLink({
  tenantId = 'toss-payments',
  companyName = 'Check-Mate 기업',
  candidateName,
  candidateEmail = '',
  jobTitle = '채용 면접',
  durationMinutes = 45,
  location = '본사 회의실 또는 Google Meet 화상 면접',
  slots = null,
  createdBy = '채용 담당자'
}) {
  const defaultSlots = slots && slots.length > 0
    ? slots
    : [
        { id: 'slot_1', date: '2026-12-08', startTime: '10:00', endTime: '10:45' },
        { id: 'slot_2', date: '2026-12-08', startTime: '14:00', endTime: '14:45' },
        { id: 'slot_3', date: '2026-12-09', startTime: '15:00', endTime: '15:45' }
      ];

  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const headers = { 'Content-Type': 'application/json', 'x-tenant-id': tenantId };
      const token = typeof window !== 'undefined' ? localStorage.getItem('checkmate_auth_token') : '';
      if (token && token.startsWith('chk_sso_')) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(`${baseUrl}/api/v1/interviews/links`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          tenantId,
          companyName,
          candidateName,
          candidateEmail,
          jobTitle,
          durationMinutes,
          location,
          slots: defaultSlots,
          createdBy
        })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.schedule) {
        const all = loadLocalSchedules();
        all.unshift(body.schedule);
        saveLocalSchedules(all);
        return body.schedule;
      }
    } catch {
      // fall through
    }
  }

  const scheduleId = `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://checkmate-hr.kr';
  const schedule = {
    scheduleId,
    tenantId,
    companyName,
    candidateName: candidateName || '지원자',
    candidateEmail,
    jobTitle,
    durationMinutes,
    location,
    slots: defaultSlots,
    bookedSlot: null,
    status: 'open',
    scheduleUrl: `${origin}/?schedule=${scheduleId}`,
    createdBy,
    createdAt: new Date().toISOString()
  };
  const all = loadLocalSchedules();
  all.unshift(schedule);
  saveLocalSchedules(all);
  return schedule;
}

export async function fetchInterviewSchedule(scheduleId) {
  if (!scheduleId) return null;
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/interviews/links/${encodeURIComponent(scheduleId)}`);
      if (res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body.schedule) return body.schedule;
      }
    } catch {
      // fall through
    }
  }
  return loadLocalSchedules().find((s) => s.scheduleId === scheduleId) || null;
}

export async function bookInterviewSlot(scheduleId, { slotId, note = '' }) {
  const baseUrl = getApiBaseUrl();
  if (baseUrl) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/interviews/links/${encodeURIComponent(scheduleId)}/book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slotId, note })
      });
      const body = await res.json().catch(() => ({}));
      if (res.ok && body.schedule) return body;
    } catch {
      // fall through
    }
  }

  const all = loadLocalSchedules();
  const target = all.find((s) => s.scheduleId === scheduleId);
  if (!target) throw new Error('면접 일정 링크를 찾을 수 없습니다.');
  const chosen = target.slots.find((sl) => sl.id === slotId);
  if (!chosen) throw new Error('유효한 시간 슬롯을 선택해 주세요.');

  const title = `[${target.companyName}] ${target.jobTitle} 면접 (${target.candidateName})`;
  const details = `지원자: ${target.candidateName}\nCheck-Mate 면접 일정 조율로 확정된 면접입니다.` + (note ? `\n메모: ${note}` : '');
  const googleCalendarUrl = buildClientGoogleCalendarUrl({
    title,
    details,
    location: target.location,
    date: chosen.date,
    startTime: chosen.startTime,
    endTime: chosen.endTime
  });
  const icsContent = buildClientIcs({
    uid: scheduleId,
    title,
    details,
    location: target.location,
    date: chosen.date,
    startTime: chosen.startTime,
    endTime: chosen.endTime
  });

  target.bookedSlot = { ...chosen, note, googleCalendarUrl };
  target.status = 'booked';
  target.bookedAt = new Date().toISOString();
  saveLocalSchedules(all);
  return { success: true, schedule: target, googleCalendarUrl, icsContent };
}
