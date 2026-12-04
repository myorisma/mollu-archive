import { describe, expect, it } from 'vitest';
import { offeredProviders } from './api';
import {
  HOME_NOTICES,
  homeNoticeBackOf,
  homeNoticeOf,
  isSameOriginPath,
  loginStart,
  noticeBack,
  pendingStep,
  readLoginFlag,
  returnPath,
} from './login';
import { signupStatus } from './testing/fakeServer';

describe('readLoginFlag', () => {
  it.each([
    ['?login=error', 'error', ''],
    ['?login=cancelled', 'cancelled', ''],
    ['?login=signup', 'signup', ''],
    ['?login=consent', 'consent', ''],
    ['?boss=binah&login=error&page=2', 'error', '?boss=binah&page=2'],
  ])('reads %s as %s and leaves %j', (search, flag, rest) => {
    expect(readLoginFlag(search)).toEqual({ flag, rest });
  });

  it.each(['', '?boss=binah', '?login=', '?login=ERROR', '?login=other', '?logins=error'])(
    'ignores %j: no flag, the address as it is (spec 14 item 70)',
    (search) => {
      expect(readLoginFlag(search)).toEqual({ flag: null, rest: search });
    },
  );
});

describe('the return address check (spec 8)', () => {
  it.each(['/', '/tactics', '/tactics?boss=binah&page=2', '/tactics/abc#party-2', '/me/'])(
    'lets %s through',
    (path) => {
      expect(isSameOriginPath(path)).toBe(true);
      expect(returnPath(path)).toBe(path);
    },
  );

  it.each([
    '',
    'tactics',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/',
    'javascript:alert(1)',
    '/\t/evil.example',
    '/\n/evil.example',
    '/tactics\u0000',
    '/\u007f',
  ])('turns %j into "/"', (path) => {
    expect(isSameOriginPath(path)).toBe(false);
    expect(returnPath(path)).toBe('/');
  });
});

describe('loginStart', () => {
  it('starts at the framework address with the page as `return`, encoded', () => {
    expect(loginStart('google', '/tactics?boss=binah&page=2')).toBe(
      '/oauth2/authorization/google?return=%2Ftactics%3Fboss%3Dbinah%26page%3D2',
    );
    expect(loginStart('discord', '/')).toBe('/oauth2/authorization/discord?return=%2F');
  });

  it('sends a path that fails the check as "/"', () => {
    expect(loginStart('google', '//evil.example')).toBe('/oauth2/authorization/google?return=%2F');
  });
});

describe('pendingStep', () => {
  const pending = (reason: 'signup' | 'reconsent') => ({
    pending: { provider: 'google' as const, reason },
  });

  it('follows the pending login, whatever the flag says', () => {
    expect(pendingStep(signupStatus(pending('signup')), 'consent')).toBe('signup');
    expect(pendingStep(signupStatus(pending('reconsent')), 'signup')).toBe('consent');
    // The admin may sign up while sign-up is closed: the server kept the login.
    expect(pendingStep(signupStatus({ ...pending('signup'), signupOpen: false }), 'signup')).toBe(
      'signup',
    );
  });

  it('shows the closed notice for `signup` with no pending login while sign-up is closed', () => {
    expect(pendingStep(signupStatus({ signupOpen: false }), 'signup')).toBe('closed');
  });

  it('shows nothing for a pending login that ran out, or for `consent` without one', () => {
    expect(pendingStep(signupStatus({ signupOpen: true }), 'signup')).toBeNull();
    expect(pendingStep(signupStatus({ signupOpen: false }), 'consent')).toBeNull();
  });
});

describe('the home notices (spec 7)', () => {
  it('reads the notice a history entry carries, and nothing else', () => {
    expect(homeNoticeOf({ homeNotice: 'login' })).toBe('login');
    expect(homeNoticeOf({ homeNotice: 'missing' })).toBe('missing');
    for (const state of [null, undefined, 'login', {}, { homeNotice: 'other' }]) {
      expect(homeNoticeOf(state)).toBeNull();
    }
    expect(HOME_NOTICES).toEqual({
      login: '로그인하면 볼 수 있는 페이지예요',
      missing: '없는 주소라 홈으로 왔어요',
    });
  });
});

describe("the home notice's member page (spec 7, 2026-12-04)", () => {
  it('carries a same-origin path with the 로그인 notice', () => {
    expect(homeNoticeBackOf({ homeNotice: 'login', back: '/me/tactics' })).toBe('/me/tactics');
    expect(homeNoticeBackOf({ homeNotice: 'login', back: '/me?tab=a' })).toBe('/me?tab=a');
  });

  it('drops it with the other notice, or none', () => {
    expect(homeNoticeBackOf({ homeNotice: 'missing', back: '/me' })).toBeNull();
    expect(homeNoticeBackOf({ back: '/me' })).toBeNull();
    expect(homeNoticeBackOf(null)).toBeNull();
    expect(homeNoticeBackOf({ homeNotice: 'login' })).toBeNull();
  });

  it.each([
    '/admin',
    '/admin/settings',
    '/admin?x=1',
    '//evil.example',
    '/\\evil.example',
    'https://evil.example/me',
    'me',
    '',
    '/me\tx',
  ])('drops %j', (back) => {
    expect(noticeBack(back)).toBeNull();
    expect(homeNoticeBackOf({ homeNotice: 'login', back })).toBeNull();
  });

  it('keeps a page whose name only starts like the admin one', () => {
    expect(noticeBack('/administrators')).toBe('/administrators');
    expect(noticeBack(42)).toBeNull();
  });
});

describe('offeredProviders', () => {
  it('offers the sign-ins the server has set up, Google first', () => {
    expect(offeredProviders(signupStatus({ providers: ['discord', 'google'] }))).toEqual([
      'google',
      'discord',
    ]);
    // Discord not set up: no Discord button.
    expect(offeredProviders(signupStatus({ providers: ['google'] }))).toEqual(['google']);
    expect(offeredProviders(signupStatus({ providers: [] }))).toEqual([]);
  });

  it('offers Google alone before the answer comes, and for an answer without the list', () => {
    expect(offeredProviders(null)).toEqual(['google']);
    const { providers: _, ...older } = signupStatus();
    expect(offeredProviders(older as never)).toEqual(['google']);
  });
});
