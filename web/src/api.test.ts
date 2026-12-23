import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  createTactic,
  deleteTactic,
  fetchBossGimmicks,
  fetchCommonGimmicks,
  fetchMe,
  fetchMyTactics,
  fetchSignupStatus,
  fetchTactic,
  fetchTacticForEdit,
  logout,
  saveTactic,
  saveTacticDraft,
  signUp,
  updateMe,
} from './api';
import { errorMessage } from './errorMessages';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
  signupStatus,
} from './testing/fakeServer';
import { tacticResponse } from './testing/tacticFixtures';

afterEach(() => {
  clearCsrfCookie();
  vi.unstubAllGlobals();
});

describe('writes', () => {
  it('send the XSRF-TOKEN cookie back in the X-XSRF-TOKEN header', async () => {
    setCsrfCookie('token-1');
    const server = fakeServer({ 'PATCH /api/v1/me': () => Response.json(member()) });

    const me = await updateMe({ displayName: '새이름' });

    expect(me).toEqual(member());
    expect(server.requests()).toEqual(['PATCH /api/v1/me']);
    const [request] = server.sent;
    expect(request.headers.get('X-XSRF-TOKEN')).toBe('token-1');
    expect(request.headers.get('Content-Type')).toBe('application/json');
    expect(request.body).toEqual({ displayName: '새이름' });
  });

  it('send the cookie value as it is, as the server compares it', async () => {
    // Not a value the server writes (a UUID), but one a script of the same site could.
    setCsrfCookie('a%2Fb%E0%A4%A');
    const server = fakeServer({ 'PATCH /api/v1/me': () => Response.json(member()) });

    await updateMe({ displayName: '새이름' });

    expect(server.sent[0].headers.get('X-XSRF-TOKEN')).toBe('a%2Fb%E0%A4%A');
  });

  it('read the cookie by its whole name, not one that only contains it', async () => {
    // Only cookies whose names contain XSRF-TOKEN: there is no token yet. (Without the real one,
    // the order jsdom keeps the cookies in does not matter.)
    // biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
    document.cookie = 'X-XSRF-TOKEN=other-1; Path=/';
    // biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
    document.cookie = 'XSRF-TOKEN2=other-2; Path=/';
    const server = fakeServer({
      'GET /api/v1/signup': () => {
        setCsrfCookie('token-0');
        return Response.json(signupStatus());
      },
      'PATCH /api/v1/me': () => Response.json(member()),
    });

    try {
      await updateMe({ displayName: '새이름' });
    } finally {
      // biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
      document.cookie = 'X-XSRF-TOKEN=; Max-Age=0; Path=/';
      // biome-ignore lint/suspicious/noDocumentCookie: jsdom has no Cookie Store API
      document.cookie = 'XSRF-TOKEN2=; Max-Age=0; Path=/';
    }

    expect(server.requests()).toEqual(['GET /api/v1/signup', 'PATCH /api/v1/me']);
    expect(server.sent[1].headers.get('X-XSRF-TOKEN')).toBe('token-0');
  });

  it('get the cookie with a GET first when there is none', async () => {
    let cookieAtGet = '';
    const server = fakeServer({
      'GET /api/v1/signup': () => {
        cookieAtGet = document.cookie;
        setCsrfCookie('token-2');
        return Response.json(signupStatus());
      },
      'POST /api/v1/signup': () => Response.json(member()),
    });

    await signUp({ termsVersion: 1, ageConfirmed: true, displayName: '테스트선생' });

    expect(cookieAtGet).not.toContain('XSRF-TOKEN');
    expect(server.requests()).toEqual(['GET /api/v1/signup', 'POST /api/v1/signup']);
    expect(server.sent[1].headers.get('X-XSRF-TOKEN')).toBe('token-2');
    expect(server.sent[1].body).toEqual({
      termsVersion: 1,
      ageConfirmed: true,
      displayName: '테스트선생',
    });
  });

  it('get a new token and send once more after 403 csrf', async () => {
    setCsrfCookie('stale');
    let cookieAtGet = '';
    const server = fakeServer({
      'PATCH /api/v1/me': (request) =>
        request.headers.get('X-XSRF-TOKEN') === 'fresh'
          ? Response.json(member({ displayName: '새이름' }))
          : problem(403, 'csrf'),
      'GET /api/v1/signup': () => {
        cookieAtGet = document.cookie;
        setCsrfCookie('fresh');
        return Response.json(signupStatus());
      },
    });

    const me = await updateMe({ displayName: '새이름' });

    expect(me.displayName).toBe('새이름');
    expect(server.requests()).toEqual([
      'PATCH /api/v1/me',
      'GET /api/v1/signup',
      'PATCH /api/v1/me',
    ]);
    // The rejected token is dropped first, so that the GET brings a new one.
    expect(cookieAtGet).not.toContain('stale');
    expect(server.sent.map((request) => request.headers.get('X-XSRF-TOKEN'))).toEqual([
      'stale',
      null,
      'fresh',
    ]);
  });

  it('send once more only, not twice', async () => {
    setCsrfCookie('token-3');
    const server = fakeServer({
      'PATCH /api/v1/me': () => problem(403, 'csrf'),
      'GET /api/v1/signup': () => {
        setCsrfCookie('token-4');
        return Response.json(signupStatus());
      },
    });

    const result = updateMe({ displayName: '새이름' });

    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({ status: 403, code: 'csrf' });
    expect(server.requests()).toEqual([
      'PATCH /api/v1/me',
      'GET /api/v1/signup',
      'PATCH /api/v1/me',
    ]);
  });

  it('do not send again after a 403 that is not about CSRF', async () => {
    setCsrfCookie('token-5');
    const server = fakeServer({ 'POST /api/v1/signup': () => problem(403, 'signupClosed') });

    await expect(signUp({ termsVersion: 1 })).rejects.toMatchObject({
      status: 403,
      code: 'signupClosed',
    });
    expect(server.requests()).toEqual(['POST /api/v1/signup']);
  });

  it('turn problem+json into an ApiError with its code', async () => {
    setCsrfCookie('token-6');
    fakeServer({ 'PATCH /api/v1/me': () => problem(400, 'invalidDisplayName') });

    const error = await updateMe({ displayName: '관리자' }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    // The message stays "HTTP n": screens show it as it is, the code is for the screen to read.
    expect(error).toMatchObject({
      status: 400,
      code: 'invalidDisplayName',
      message: 'HTTP 400',
    });
  });

  it('give an ApiError without a code when the body is not problem+json', async () => {
    setCsrfCookie('token-7');
    fakeServer({
      'PATCH /api/v1/me': () =>
        new Response('<html>Bad Gateway</html>', {
          status: 502,
          headers: { 'Content-Type': 'text/html' },
        }),
    });

    const error = await updateMe({ displayName: '새이름' }).catch((e: unknown) => e);

    expect(error).toMatchObject({ status: 502, code: null, message: 'HTTP 502' });
  });
});

describe('fetchMe', () => {
  it('gives the member', async () => {
    fakeServer({ 'GET /api/v1/me': () => Response.json(member({ role: 'admin' })) });

    expect(await fetchMe()).toEqual(member({ role: 'admin' }));
  });

  it('gives null for a visitor (401)', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });

    expect(await fetchMe()).toBeNull();
  });

  // A body left unread keeps the request open in Chromium: it never finishes, so the page never
  // goes network-idle.
  it('reads the 401 body to its end', async () => {
    const answer = notLoggedIn();
    fakeServer({ 'GET /api/v1/me': () => answer });

    await fetchMe();

    expect(answer.bodyUsed).toBe(true);
  });

  it('throws for any other failure', async () => {
    fakeServer({ 'GET /api/v1/me': () => problem(500) });

    await expect(fetchMe()).rejects.toMatchObject({ status: 500, code: null });
  });
});

describe('fetchSignupStatus', () => {
  it('gives the sign-up state', async () => {
    const status = signupStatus({ pending: { provider: 'google', reason: 'signup' } });
    fakeServer({ 'GET /api/v1/signup': () => Response.json(status) });

    expect(await fetchSignupStatus()).toEqual(status);
  });
});

describe('fetchTactic', () => {
  it('asks for the id as one path segment and gives the tactic', async () => {
    const server = fakeServer({
      'GET /api/v1/tactics/a%2Fb%3Fc': () => Response.json(tacticResponse()),
    });

    expect(await fetchTactic('a/b?c')).toEqual(tacticResponse());
    expect(server.requests()).toEqual(['GET /api/v1/tactics/a%2Fb%3Fc']);
  });

  it('throws 404 tacticNotFound as an ApiError with its sentence', async () => {
    fakeServer({ 'GET /api/v1/tactics/x': () => problem(404, 'tacticNotFound') });

    const error = await fetchTactic('x').catch((thrown: unknown) => thrown);
    expect(error).toEqual(new ApiError(404, 'tacticNotFound'));
    expect((error as ApiError).code).toBe('tacticNotFound');
    expect(errorMessage(error)).toBe('없거나 볼 수 없는 택틱입니다.');
  });
});

describe('logout', () => {
  it('posts to the framework path with the token and no body', async () => {
    setCsrfCookie('token-8');
    const server = fakeServer({ 'POST /logout': () => new Response(null, { status: 204 }) });

    await logout();

    expect(server.requests()).toEqual(['POST /logout']);
    const [request] = server.sent;
    expect(request.headers.get('X-XSRF-TOKEN')).toBe('token-8');
    expect(request.headers.get('Content-Type')).toBeNull();
    expect(request.body).toBeUndefined();
  });
});

describe('the editor API', () => {
  /** The server's TacticProblem for a refused save. */
  function tacticProblem(status: number, code: string, extra: Record<string, unknown>): Response {
    return new Response(
      JSON.stringify({ status, title: 'Title', detail: 'A fixed English text.', code, ...extra }),
      { status, headers: { 'Content-Type': 'application/problem+json' } },
    );
  }

  it('saves the whole content over a revision, with the token', async () => {
    setCsrfCookie('token-2');
    const content = tacticResponse().tactic;
    const server = fakeServer({
      'PUT /api/v1/tactics/abc': () =>
        Response.json({ revision: 4, updatedAt: '2026-11-28T00:00:00Z' }),
    });

    expect(await saveTactic('abc', { revision: 3, tactic: content })).toEqual({
      revision: 4,
      updatedAt: '2026-11-28T00:00:00Z',
    });
    const [request] = server.sent;
    expect(request.headers.get('X-XSRF-TOKEN')).toBe('token-2');
    expect(request.body).toEqual({ revision: 3, tactic: content });
  });

  it('sends a draft kept alive past the page, unless it is too big for that', async () => {
    setCsrfCookie('token-2');
    fakeServer({
      'PUT /api/v1/tactics/abc/draft': () =>
        Response.json({ revision: 4, draftSavedAt: '2026-11-28T00:00:00Z' }),
    });
    const small = { title: '제목' };
    // Korean text is 3 bytes a letter in UTF-8: 20 000 letters are over 60 000 bytes.
    const big = { title: '가'.repeat(20_000) };

    await saveTacticDraft('abc', { revision: 3, draft: small as never });
    await saveTacticDraft('abc', { revision: 4, draft: big as never });
    const calls = vi.mocked(fetch).mock.calls;
    expect(calls.map(([, init]) => init?.keepalive)).toEqual([true, false]);
  });

  it("gives a refused save's fields, dropping entries of another shape", async () => {
    setCsrfCookie('token-2');
    const errors = [
      { reason: 'multipleAssists', path: '/tactic/document/parties/1/members/0/assist' },
      { reason: 'tooLong', path: '/tactic/title' },
    ];
    fakeServer({
      'PUT /api/v1/tactics/abc': () =>
        tacticProblem(400, 'tacticRejected', { errors: [...errors, { reason: 3 }, 'x'] }),
    });

    const error = (await saveTactic('abc', {
      revision: 3,
      tactic: tacticResponse().tactic,
    }).catch((thrown: unknown) => thrown)) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.code).toBe('tacticRejected');
    expect(error.errors).toEqual(errors);
    expect(error.currentRevision).toBeNull();
  });

  it("gives a conflict's current revision when the server knows it", async () => {
    setCsrfCookie('token-2');
    fakeServer({
      'PUT /api/v1/tactics/abc': () =>
        tacticProblem(409, 'revisionConflict', { currentRevision: 9 }),
      'PUT /api/v1/tactics/def': () =>
        tacticProblem(409, 'revisionConflict', { currentRevision: null }),
    });
    const request = { revision: 3, tactic: tacticResponse().tactic };

    const known = (await saveTactic('abc', request).catch((e: unknown) => e)) as ApiError;
    expect([known.status, known.code, known.currentRevision, known.errors]).toEqual([
      409,
      'revisionConflict',
      9,
      [],
    ]);
    const unknown = (await saveTactic('def', request).catch((e: unknown) => e)) as ApiError;
    expect(unknown.currentRevision).toBeNull();
    expect(errorMessage(unknown)).toBe('다른 곳에서 먼저 저장했습니다.');
  });

  it('creates, reads for editing, deletes and lists', async () => {
    setCsrfCookie('token-3');
    const conditions = {
      bossKey: 'e2e-boss',
      content: 'total_assault',
      terrain: 'street',
      armorType: 'special',
      difficulty: 'insane',
    } as const;
    const list = { items: [], page: 2, totalPages: 1, totalCount: 3 };
    const server = fakeServer({
      'POST /api/v1/tactics': () =>
        Response.json({ publicId: 'abc', revision: 0 }, { status: 201 }),
      'GET /api/v1/tactics/abc/edit': () => problem(403, 'notAuthor'),
      'DELETE /api/v1/tactics/abc': () => new Response(null, { status: 204 }),
      'GET /api/v1/me/tactics?page=2': () => Response.json(list),
      'GET /api/v1/bosses/a%2Fb/gimmicks': () => Response.json({ gimmicks: [] }),
      'GET /api/v1/gimmicks/common': () => Response.json({ gimmicks: [] }),
    });

    expect(await createTactic(conditions)).toEqual({ publicId: 'abc', revision: 0 });
    expect(server.sent[0].body).toEqual(conditions);
    const notAuthor = await fetchTacticForEdit('abc').catch((e: unknown) => e);
    expect(errorMessage(notAuthor)).toBe('이 택틱을 수정할 수 없습니다.');
    await deleteTactic('abc');
    expect(await fetchMyTactics('page=2')).toEqual(list);
    expect(await fetchBossGimmicks('a/b')).toEqual({ gimmicks: [] });
    expect(await fetchCommonGimmicks()).toEqual({ gimmicks: [] });
    expect(server.requests()).toEqual([
      'POST /api/v1/tactics',
      'GET /api/v1/tactics/abc/edit',
      'DELETE /api/v1/tactics/abc',
      'GET /api/v1/me/tactics?page=2',
      'GET /api/v1/bosses/a%2Fb/gimmicks',
      'GET /api/v1/gimmicks/common',
    ]);
  });
});
