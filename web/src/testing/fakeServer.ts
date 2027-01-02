// Test support for the unit tests (Vitest). Not part of the app: nothing outside *.test.* files
// imports it.
import { vi } from 'vitest';
import type { Me, SignupStatus } from '../api';
import { TERMS_VERSION } from '../legal';

/** A request the screen sent, as the fake server saw it. */
export type Sent = { method: string; url: string; headers: Headers; body: unknown };

type Answer = (request: Sent) => Response | Promise<Response>;

/**
 * Stands in for `fetch`: answers the routes given as `METHOD /path` (with the query), and records
 * every request in order. A route that ends in `?*` answers that path with any query. A request
 * without a route fails, as a network error would.
 */
export function fakeServer(routes: Record<string, Answer>) {
  const sent: Sent[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const url = String(input);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const request: Sent = { method, url, headers: new Headers(init?.headers), body };
    sent.push(request);
    const answer = routes[`${method} ${url}`] ?? routes[`${method} ${url.split('?')[0]}?*`];
    if (!answer) throw new TypeError(`Unexpected request: ${method} ${url}`);
    return answer(request);
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    sent,
    /** "METHOD /path" of every request so far. */
    requests: () => sent.map((request) => `${request.method} ${request.url}`),
  };
}

/** problem+json as the server writes it (`SecurityProblems`, `AccountException`). */
export function problem(status: number, code?: string): Response {
  const body = {
    detail: 'A fixed English text.',
    status,
    title: 'Title',
    ...(code ? { code } : {}),
  };
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/problem+json' },
  });
}

export const notLoggedIn = () => problem(401, 'unauthenticated');

/**
 * An answer the test gives when it wants: `answer` is the route, `release` sends the response.
 * Until then the request is out, as it is while the real server works.
 */
export function heldAnswer() {
  const waiting: ((response: Response) => void)[] = [];
  return {
    answer: () => new Promise<Response>((resolve) => waiting.push(resolve)),
    release(response: Response) {
      for (const resolve of waiting.splice(0)) resolve(response);
    },
  };
}

/** Lets the promises and timers that are due run: a late answer reaches the screen. */
export async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

/** Whether a control is off. The screens use `aria-disabled`, which keeps it in the tab order. */
export function isOff(control: HTMLElement): boolean {
  return control.getAttribute('aria-disabled') === 'true';
}

/** A made-up member. */
export function member(changes: Partial<Me> = {}): Me {
  return {
    displayName: '테스트선생',
    role: 'member',
    joinedAt: '2026-11-27T01:00:00Z',
    identities: [{ provider: 'google' }],
    namecardBackground: 'sky',
    namecardLineMode: 'official',
    profilePublic: false,
    gameProfiles: [],
    ...changes,
  };
}

/** A member whose writing the admin suspended (spec 11.3), with [reason]. */
export function suspendedMember(
  reason: string | null = '스팸·도배',
  changes: Partial<Me> = {},
): Me {
  return member({ writeSuspension: { since: '2026-12-14T03:00:00Z', reason }, ...changes });
}

export function signupStatus(changes: Partial<SignupStatus> = {}): SignupStatus {
  return {
    signupOpen: false,
    termsVersion: TERMS_VERSION,
    pending: null,
    providers: ['google', 'discord'],
    ...changes,
  };
}

/** What the server's `Set-Cookie: XSRF-TOKEN=...; Path=/` leaves in the browser. */
export function setCsrfCookie(value: string): void {
  // biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
  document.cookie = `XSRF-TOKEN=${value}; Path=/`;
}

export function clearCsrfCookie(): void {
  // biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
}

/** The browser's address, which App reads to pick the screen. */
export function openAt(path: string): void {
  window.history.replaceState(null, '', path);
}
