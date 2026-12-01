import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { signupAccount, loginAccount, validateEmail, validatePassword } from './authService';

describe('authService (이메일 회원가입 · 로그인)', () => {
  const originalFetch = global.fetch;
  beforeEach(() => {
    localStorage.clear();
    global.fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('이메일과 비밀번호 유효성 검증을 수행한다', () => {
    expect(validateEmail('hr@sungwoon.co.kr')).toBe(true);
    expect(validateEmail('invalid-email')).toBe(false);
    expect(validatePassword('12345678')).toBe(true);
    expect(validatePassword('short')).toBe(false);
  });

  it('회원가입 후 동일 이메일·비밀번호로 로그인하고 잘못된 비밀번호를 차단한다', async () => {
    const signup = await signupAccount({
      companyName: '테스트기업',
      name: '장천명',
      email: 'jcm@test.co.kr',
      password: 'SecurePassword1!',
      plan: 'Free'
    });
    expect(signup.success).toBe(true);
    expect(signup.tenant.name).toBe('테스트기업');
    expect(signup.user.email).toBe('jcm@test.co.kr');

    await expect(
      signupAccount({
        companyName: '중복기업',
        name: '홍길동',
        email: 'jcm@test.co.kr',
        password: 'SecurePassword1!'
      })
    ).rejects.toThrow(/이미 가입된 이메일/);

    await expect(
      loginAccount({ email: 'jcm@test.co.kr', password: 'WrongPassword!' })
    ).rejects.toThrow(/올바르지 않습니다/);

    const login = await loginAccount({ email: 'jcm@test.co.kr', password: 'SecurePassword1!' });
    expect(login.success).toBe(true);
    expect(login.user.name).toBe('장천명');
    expect(login.tenant.id).toBe(signup.tenant.id);
  });
});
