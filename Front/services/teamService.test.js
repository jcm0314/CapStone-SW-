import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  createTeamInvite,
  fetchTeamMembers,
  revokeTeamInvite,
  updateRetentionPolicy,
  fetchRetentionPolicy
} from './teamService';

describe('teamService (팀원 초대 · 권한 관리 · 개인정보 자동 파기 설정)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  });

  it('오프라인/로컬 폴백에서 팀원 초대 생성·조회·취소가 동작한다', async () => {
    const created = await createTeamInvite({
      tenantId: 'sungwoon-team',
      email: 'lead@sungwoon.co.kr',
      role: 'INTERVIEWER',
      roleTitle: '생산기술 팀장',
      invitedBy: '한대표'
    });
    expect(created.invite.inviteId).toMatch(/^inv_/);
    expect(created.invite.role).toBe('INTERVIEWER');

    const listed = await fetchTeamMembers('sungwoon-team');
    expect(listed.invites).toHaveLength(1);

    await revokeTeamInvite('sungwoon-team', created.invite.inviteId);
    const afterRevoke = await fetchTeamMembers('sungwoon-team');
    expect(afterRevoke.invites[0].status).toBe('revoked');
  });

  it('채용절차법 보관 기간(30/90/180일)을 저장하고 다시 불러온다', async () => {
    const updated = await updateRetentionPolicy('sungwoon-team', 30);
    expect(updated.retentionDays).toBe(30);

    const loaded = await fetchRetentionPolicy('sungwoon-team');
    expect(loaded.retentionDays).toBe(30);
  });
});
