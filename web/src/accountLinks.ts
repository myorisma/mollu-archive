// 내 정보's account settings that need no screen (direction.md 5.10b; spec 8): the one-time
// `?link=` flag a link's round trip comes back with, the texts of the "로그인 방법" rows (link
// results, hints, unlinking), and the withdrawal texts.

import type { Provider } from './api';
import { PROVIDER_NAMES } from './login';

/** The five results of a link (spec 8). */
export type LinkResult = 'done' | 'already' | 'taken' | 'cancelled' | 'error';

const RESULTS: readonly string[] = ['done', 'already', 'taken', 'cancelled', 'error'];
const PROVIDERS: readonly string[] = ['google', 'discord'];

/** A line of the "로그인 방법" section: a completion notice or an error panel (direction.md 5.4). */
export type LinkLine = { kind: 'done' | 'failed'; text: string };

/**
 * The `link` flag of [search] and the query without it. Whenever `link` is there, it and `provider`
 * leave the address; only a known result with `google` or `discord` is a flag. A provider name is
 * never copied from the address into a message: the name comes from [PROVIDER_NAMES].
 */
export function readLinkFlag(search: string): {
  flag: { result: LinkResult; provider: Provider } | null;
  /** Whether the address had a `link` parameter, which the screen removes. */
  present: boolean;
  rest: string;
} {
  const query = new URLSearchParams(search);
  const result = query.get('link');
  if (result === null) return { flag: null, present: false, rest: search };
  const provider = query.get('provider');
  query.delete('link');
  query.delete('provider');
  const left = query.toString();
  const rest = left === '' ? '' : `?${left}`;
  if (!RESULTS.includes(result) || provider === null || !PROVIDERS.includes(provider)) {
    return { flag: null, present: true, rest };
  }
  return {
    flag: { result: result as LinkResult, provider: provider as Provider },
    present: true,
    rest,
  };
}

/** What the result line says for a link's return (direction.md 5.10b "Link results"). */
export function linkLine(result: LinkResult, provider: Provider): LinkLine {
  const name = PROVIDER_NAMES[provider];
  switch (result) {
    case 'done':
      return { kind: 'done', text: `${name} 계정을 연결했습니다.` };
    case 'already':
      return {
        kind: 'failed',
        text: `이미 다른 ${name} 계정이 연결되어 있습니다. 바꾸려면 먼저 연결을 끊어 주세요.`,
      };
    case 'taken':
      return {
        kind: 'failed',
        text: `이 ${name} 계정은 이미 다른 회원과 연결되어 있어 연결할 수 없습니다. 계정은 합칠 수 없습니다.`,
      };
    case 'cancelled':
      return { kind: 'done', text: `${name} 연결을 취소했습니다.` };
    case 'error':
      return { kind: 'failed', text: `${name} 계정을 연결하지 못했습니다. 다시 시도해 주세요.` };
  }
}

/** The other social provider. */
export function otherProvider(provider: Provider): Provider {
  return provider === 'google' ? 'discord' : 'google';
}

/** The hint under the last linked account's "연결 끊기" (direction.md 5.10b). */
export function lastAccountHint(otherOn: boolean): string {
  const first = 'Google이나 Discord 가운데 하나는 남아 있어야 해서 끊을 수 없습니다.';
  return otherOn ? `${first} 다른 계정을 먼저 연결해 주세요.` : first;
}

export const BOTH_ACCOUNTS_LINE =
  'Google과 Discord를 둘 다 연결해 두면 하나를 쓸 수 없게 되어도 로그인할 수 있습니다.';

export const PROVIDER_OFF_LINE = '지금은 연결할 수 없습니다.';

export const UNLINK_FAILED = '연결을 끊지 못했습니다. 다시 시도해 주세요.';

export function unlinkDone(provider: Provider): string {
  return `${PROVIDER_NAMES[provider]} 연결을 끊었습니다.`;
}

export function linkStartFailed(provider: Provider): string {
  return `${PROVIDER_NAMES[provider]} 연결을 시작하지 못했습니다. 다시 시도해 주세요.`;
}

/**
 * The hint under the row of the provider that designates the admin (direction.md 5.10b): its
 * 연결 끊기 is off. It takes the place of the last-account hint.
 */
export const ADMIN_IDENTITY_HINT = '관리자로 지정된 계정이라 끊을 수 없습니다.';

/** The unlink confirm's line; both names take 로 (direction.md 5.10b). */
export function unlinkQuestion(provider: Provider): string {
  const name = PROVIDER_NAMES[provider];
  return `끊으면 ${name}로는 이 계정에 로그인할 수 없습니다. 나중에 다시 연결할 수 있습니다.`;
}

/** The withdrawal texts (direction.md 5.10b "Withdrawal"). */
export const WITHDRAW_TEXT = '탈퇴하면 내 택틱과 로그인 방법이 모두 삭제되고 되돌릴 수 없습니다.';
export const ADMIN_CANNOT_WITHDRAW_LINE = '관리자 계정은 탈퇴할 수 없습니다.';
export const WITHDRAW_FAILED = '탈퇴하지 못했습니다. 다시 시도해 주세요.';
