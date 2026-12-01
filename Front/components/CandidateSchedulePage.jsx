import React, { useEffect, useState } from 'react';
import { Calendar, Clock, MapPin, CheckCircle2, ExternalLink, Download, ArrowLeft } from 'lucide-react';
import { fetchInterviewSchedule, bookInterviewSlot } from '../services/interviewScheduleService';

export default function CandidateSchedulePage({ scheduleId, onExit }) {
  const [schedule, setSchedule] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [bookedResult, setBookedResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setLoading(true);
    fetchInterviewSchedule(scheduleId)
      .then((res) => {
        setSchedule(res);
        if (res?.bookedSlot) {
          setBookedResult({
            schedule: res,
            googleCalendarUrl: res.bookedSlot.googleCalendarUrl || ''
          });
        } else if (res?.slots?.[0]) {
          setSelectedSlotId(res.slots[0].id);
        }
      })
      .finally(() => setLoading(false));
  }, [scheduleId]);

  const handleBook = async (e) => {
    e.preventDefault();
    if (!selectedSlotId) return;
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await bookInterviewSlot(scheduleId, { slotId: selectedSlotId, note });
      setBookedResult(res);
      setSchedule(res.schedule);
    } catch (err) {
      setErrorMsg(err.message || '일정 확정에 실패했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadIcs = () => {
    if (!bookedResult?.icsContent) return;
    const blob = new Blob([bookedResult.icsContent], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `checkmate_interview_${scheduleId}.ics`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center text-sm text-fg-muted">
        면접 일정 정보를 불러오는 중입니다...
      </div>
    );
  }

  if (!schedule) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center p-6 text-center space-y-4">
        <p className="text-base font-bold text-fg">면접 일정 선택 링크를 찾을 수 없습니다.</p>
        {onExit && (
          <button type="button" onClick={onExit} className="btn btn-secondary btn-md">
            <ArrowLeft className="w-4 h-4" /> 워크스페이스로 돌아가기
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-fg py-10 px-4">
      <div className="max-w-xl mx-auto bg-surface border border-line rounded-2xl shadow-lg overflow-hidden">
        <div className="px-6 py-5 border-b border-line bg-subtle flex items-center justify-between">
          <div>
            <div className="text-xs font-bold text-brand-fg">{schedule.companyName} · Check-Mate 면접 일정 조율</div>
            <h1 className="text-lg font-black text-fg mt-0.5">{schedule.candidateName}님, 편하신 면접 시간을 선택해 주세요</h1>
          </div>
          {onExit && (
            <button type="button" onClick={onExit} className="btn btn-ghost btn-sm text-xs">
              닫기
            </button>
          )}
        </div>

        <div className="p-6 space-y-5">
          <div className="p-4 rounded-xl bg-subtle border border-line space-y-1.5 text-xs text-fg-muted">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-brand-fg" />
              <span>포지션: <strong className="text-fg">{schedule.jobTitle}</strong> ({schedule.durationMinutes}분 소요)</span>
            </div>
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-brand-fg" />
              <span>장소/방식: <strong className="text-fg">{schedule.location}</strong></span>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-bad-soft border border-bad-line text-xs text-bad font-medium">
              {errorMsg}
            </div>
          )}

          {bookedResult ? (
            <div className="p-5 rounded-xl bg-ok-soft/40 border border-ok-line space-y-4 text-center">
              <CheckCircle2 className="w-10 h-10 text-ok mx-auto" />
              <div>
                <h2 className="text-base font-black text-fg">면접 일정이 확정되었습니다!</h2>
                <p className="text-sm font-semibold text-ok mt-1">
                  {schedule.bookedSlot?.date} · {schedule.bookedSlot?.startTime} ~ {schedule.bookedSlot?.endTime} (KST)
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                {bookedResult.googleCalendarUrl && (
                  <a
                    href={bookedResult.googleCalendarUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-4 h-9 rounded-lg bg-accent text-accent-ink text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" /> Google 캘린더에 바로 추가
                  </a>
                )}
                {bookedResult.icsContent && (
                  <button
                    type="button"
                    onClick={handleDownloadIcs}
                    className="btn btn-secondary btn-md text-xs inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> .ics 캘린더 파일 저장
                  </button>
                )}
              </div>
            </div>
          ) : (
            <form onSubmit={handleBook} className="space-y-4">
              <div>
                <div className="text-xs font-bold text-fg mb-2">선택 가능한 면접 시간</div>
                <div className="space-y-2">
                  {(schedule.slots || []).map((slot) => (
                    <label
                      key={slot.id}
                      className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition-colors ${
                        selectedSlotId === slot.id
                          ? 'border-accent bg-brand-soft/40'
                          : 'border-line bg-surface hover:bg-subtle'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="interviewSlot"
                          checked={selectedSlotId === slot.id}
                          onChange={() => setSelectedSlotId(slot.id)}
                        />
                        <Clock className="w-4 h-4 text-fg-subtle" />
                        <span className="text-sm font-bold text-fg">
                          {slot.date} ({slot.startTime} ~ {slot.endTime})
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-ok">예약 가능</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-fg-muted mb-1">채용팀에 남길 메모 (선택)</label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="예: 화상 면접 링크 사전 안내 부탁드립니다."
                  className="w-full p-2.5 rounded-lg border border-line bg-surface text-xs text-fg"
                />
              </div>

              <button
                type="submit"
                disabled={submitting || !selectedSlotId}
                className="w-full h-10 rounded-xl bg-accent text-accent-ink font-bold text-sm disabled:opacity-60"
              >
                {submitting ? '일정 확정 중...' : '이 시간으로 면접 일정 확정하기'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
