// The login popup's rules that need no screen (direction.md 5.10a; spec 8 and 14 item 70): the
// one-time `?login=` flag the server puts on the return address, the return address check, and
// the start address of a provider's login.

import type { Provider, SignupStatus } from './api';

/** The four values of the flag; any other value is ignored (spec 14 item 70). */
export type LoginFlag = 'error' | 'cancelled' | 'signup' | 'consent';

const FLAGS: readonly string[] = ['error', 'cancelled', 'signup', 'consent'];
const FLAG_NAME = 'login';

/**
 * The flag of [search] and the query without it (with its "?", or "" when nothing is left). A
 * value that is not one of the four is no flag, and stays in the address as it is.
 */
export function readLoginFlag(search: string): { flag: LoginFlag | null; rest: string } {
  const query = new URLSearchParams(search);
  const value = query.get(FLAG_NAME);
  if (value === null || !FLAGS.includes(value)) return { flag: null, rest: search };
  query.delete(FLAG_NAME);
  const rest = query.toString();
  return { flag: value as LoginFlag, rest: rest === '' ? '' : `?${rest}` };
}

/**
 * Whether [path] is a path of this site and nothing else (spec 8 "Return address check"): exactly
 * one "/" first, never "//" or "/\", and no scheme or host. Control characters, which a browser
 * drops from an address and so could turn "/\t/evil" into "//evil", are refused too.
 */
export function isSameOriginPath(path: string): boolean {
  if (!path.startsWith('/')) return false;
  if (path.startsWith('//') || path.startsWith('/\\')) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: refusing them is the point
  if (/[\u0000-\u001f\u007f]/.test(path)) return false;
  try {
    const base = 'https://check.invalid';
    return new URL(path, base).origin === base;
  } catch {
    return false;
  }
}

/** [path] when it passes the check, else "/" (spec 8: an address that fails becomes "/"). */
export function returnPath(path: string): string {
  return isSameOriginPath(path) ? path : '/';
}

/**
 * Where a provider's login starts: the framework's start address, with the page to come back to
 * as `return` (spec 8). The server checks it again when it receives and when it uses it.
 */
export function loginStart(provider: Provider, back: string): string {
  return `/oauth2/authorization/${provider}?return=${encodeURIComponent(returnPath(back))}`;
}

/** The provider's name on the buttons and in the sign-up line (direction.md 5.10a). */
export const PROVIDER_NAMES: Record<Provider, string> = { google: 'Google', discord: 'Discord' };

/** The step 1 failure lines (direction.md 5.10a "Failure"). */
export const LOGIN_FAILED = '로그인하지 못했어요. 다시 시도해 주세요.';
export const LOGIN_CANCELLED = '로그인을 취소했어요.';

/** When the browser returns no passkey (direction.md 5.10a; user decision, round 3). */
export const NO_PASSKEY =
  '등록한 패스키가 없어요. 구글이나 디스코드로 로그인한 뒤 내 정보에서 등록하세요';

/** The two notices of home for an address the site does not serve (spec 7). */
export type HomeNotice = 'login' | 'missing';

export const HOME_NOTICES: Record<HomeNotice, string> = {
  login: '로그인하면 볼 수 있는 페이지예요',
  missing: '없는 주소라 홈으로 왔어요',
};

/**
 * After leaving the service, home's completion announcement (direction.md 5.10b). It names no
 * address, so it is no third address notice; it is shown once in the same way.
 */
export const WITHDRAWN_NOTICE = '탈퇴했습니다.';

/** The history state that carries [WITHDRAWN_NOTICE] to home. */
export const WITHDRAWN_STATE = { withdrawn: true } as const;

/** Whether a history entry carries [WITHDRAWN_NOTICE]. */
export function withdrawnOf(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    (state as { withdrawn?: unknown }).withdrawn === true
  );
}

/** The notice a history entry carries to home (GoHome), or null. */
export function homeNoticeOf(state: unknown): HomeNotice | null {
  if (typeof state !== 'object' || state === null) return null;
  const notice = (state as { homeNotice?: unknown }).homeNotice;
  return notice === 'login' || notice === 'missing' ? notice : null;
}

/**
 * The history state GoHome leaves for home: the notice, and with "로그인하면 볼 수 있는 페이지예요"
 * the member page the person tried to open, where its 로그인 returns (spec 7, 2026-12-04 user
 * decision "가").
 */
export type HomeNoticeState = { homeNotice: HomeNotice; back?: string };

/**
 * [value] as the page the notice's 로그인 returns to, or null: a same-origin path (spec 8) that is
 * no admin page. Admin pages get the other notice, and are never a return target from this one.
 */
export function noticeBack(value: unknown): string | null {
  if (typeof value !== 'string' || !isSameOriginPath(value)) return null;
  const { pathname } = new URL(value, 'https://check.invalid');
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return null;
  return value;
}

/** The member page a history entry carries with the 로그인 notice, checked, or null. */
export function homeNoticeBackOf(state: unknown): string | null {
  if (homeNoticeOf(state) !== 'login') return null;
  return noticeBack((state as { back?: unknown }).back);
}

/** A step of the popup after the provider's round trip. */
export type PendingStep = 'signup' | 'consent' | 'closed';

/**
 * Which step a `signup` or `consent` flag opens, from `GET /signup` alone (spec 14 item 70): the
 * pending login's reason, whatever the flag says. Without a pending login, sign-up closed shows its
 * notice for the `signup` flag (the server dropped the login, spec 3.1); anything else shows nothing.
 */
export function pendingStep(status: SignupStatus, flag: 'signup' | 'consent'): PendingStep | null {
  const reason = status.pending?.reason;
  // Kept while sign-up is closed only for the admin's login (spec 3.1), who may sign up then.
  if (reason === 'signup') return 'signup';
  if (reason === 'reconsent') return 'consent';
  return flag === 'signup' && !status.signupOpen ? 'closed' : null;
}
