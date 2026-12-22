import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

/**
 * Plays Google for the browser test (plan step 5, section 9 "브라우저 테스트"), with `node:http`
 * and `node:crypto` only. playwright.config.ts starts it before the JAR with
 * `node e2e/fake-oidc.ts` (Node runs the file by stripping the types), and hands its addresses to
 * the JAR in place of Google's.
 *
 * - `GET /authorize`: the browser comes here from the app's login start. It sends the browser
 *   straight back to `redirect_uri` with a `code` and the `state`, and keeps the request's
 *   `nonce`, PKCE challenge and the subject set below with that code.
 * - `POST /token`: the app trades the code for an RS256 ID token signed with a key made at start.
 *   As at Google, the client (Basic), the redirect address and the PKCE verifier must match, and
 *   a code works once.
 * - `GET /jwks`: that key.
 * - `POST /control/redirect-uri`: the one callback address it accepts (the body). The JAR's port
 *   is only known once the JAR has started, which is after this server, so e2e/global-setup.ts
 *   sets it, once: a second call is refused, and so is every login before it.
 * - `POST /control/next-subject`: the test says who the next login is (the body is the `sub`).
 *   Each login takes it once, so a login the test did not set up fails at once.
 *
 * Like the server tests' fake (FakeOidcProvider.kt), every answer carries more than Google sends
 * for scope `openid` on purpose: an email, a name and an access token. None of it may reach a
 * table (A4).
 *
 * Only for the browser test on this machine: it listens on the loopback address alone, on a port
 * the system picks. Run as a program, it binds port 0, so the system picks a free port in the bind
 * itself and no other program can take it between a pick and the bind, and prints
 * `Fake OIDC provider on http://127.0.0.1:<port>`. playwright.config.ts reads the port from that
 * line (webServer `wait`) into MOLLU_E2E_OIDC_PORT.
 */

/**
 * The fake's address in this run. 127.0.0.1, not localhost: the JAR (Java) and the browser must
 * reach the same listener. Playwright puts the port into the environment once the server has
 * started (playwright.config.ts), before the global setup and the workers.
 */
export function fakeOidcUrl(): string {
  const port = process.env.MOLLU_E2E_OIDC_PORT;
  if (!port) throw new Error('MOLLU_E2E_OIDC_PORT is not set: the fake provider has not started.');
  return `http://127.0.0.1:${port}`;
}

/** Made-up client values the JAR gets as GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. */
export const FAKE_CLIENT_ID = 'e2e-fake-client-id';
export const FAKE_CLIENT_SECRET = 'e2e-fake-client-secret';
/** The subject the JAR gets as ADMIN_SUBJECT (plan step 5, section 9). */
export const E2E_ADMIN_SUBJECT = 'e2e-admin';

/** What every ID token or token answer carries on purpose (a reserved domain, never a person). */
export const LEAK_EMAIL_DOMAIN = 'leak-domain.example.com';
export const LEAK_EMAIL = `leak-check@${LEAK_EMAIL_DOMAIN}`;
export const LEAK_NAME = 'Leaky Display Name';
export const FAKE_ACCESS_TOKEN = 'e2e-fake-access-token-0123456789';

/**
 * The issuer of Google's registration in the app (CommonOAuth2Provider.GOOGLE). The app compares
 * the token's `iss` with it, so the fake signs as Google; its own address would fail every login.
 */
const GOOGLE_ISSUER = 'https://accounts.google.com';
const KEY_ID = 'e2e-fake-key';
const CODE_LIFETIME_MS = 60_000;
const ID_TOKEN_LIFETIME_S = 600;

/** What one `/authorize` request leaves for its `/token` request. */
type Grant = {
  subject: string;
  nonce: string;
  redirectUri: string;
  codeChallenge: string;
  expiresAt: number;
};

class Refusal extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function base64url(data: Buffer | string): string {
  return Buffer.from(data).toString('base64url');
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

function sendText(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(text);
}

/** A parameter that must be there. */
function required(params: URLSearchParams, name: string): string {
  const value = params.get(name);
  if (!value) throw new Refusal(400, 'invalid_request', `${name} is missing`);
  return value;
}

/** `Authorization: Basic`, the way the app's Google registration sends the client (RFC 6749 2.3.1). */
function checkClient(request: IncomingMessage): void {
  const header = request.headers.authorization ?? '';
  const match = /^Basic (.+)$/.exec(header);
  if (!match) throw new Refusal(401, 'invalid_client', 'client_secret_basic expected');
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) throw new Refusal(401, 'invalid_client', 'id:secret expected');
  // Each part is form-encoded before Base64. The fake's own values have nothing to decode.
  const id = decoded.slice(0, colon);
  const secret = decoded.slice(colon + 1);
  if (id !== FAKE_CLIENT_ID || secret !== FAKE_CLIENT_SECRET) {
    throw new Refusal(401, 'invalid_client', 'unknown client');
  }
}

/**
 * Starts the fake provider on the loopback address. Resolves once it listens. Port 0 (the
 * default) lets the system pick a free one; `server.address()` tells which.
 *
 * The redirect address it accepts is registered once with `POST /control/redirect-uri`, as a
 * Google client has its list (e2e/global-setup.ts gives the JAR's callback). Any other address
 * gets Google's `redirect_uri_mismatch`, so the fake never sends a browser somewhere else.
 */
export function startFakeOidc(port = 0): Promise<Server> {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwks = {
    keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KEY_ID, alg: 'RS256', use: 'sig' }],
  };
  const grants = new Map<string, Grant>();
  let registeredRedirectUri: string | null = null;
  let nextSubject: string | null = null;

  function signIdToken(claims: Record<string, unknown>): string {
    const header = base64url(JSON.stringify({ alg: 'RS256', kid: KEY_ID, typ: 'JWT' }));
    const payload = base64url(JSON.stringify(claims));
    const signature = sign('sha256', Buffer.from(`${header}.${payload}`), privateKey);
    return `${header}.${payload}.${base64url(signature)}`;
  }

  function authorize(url: URL, response: ServerResponse): void {
    const params = url.searchParams;
    if (params.get('response_type') !== 'code') {
      throw new Refusal(400, 'unsupported_response_type', 'response_type must be code');
    }
    if (params.get('client_id') !== FAKE_CLIENT_ID) {
      throw new Refusal(400, 'unauthorized_client', 'unknown client_id');
    }
    // The app asks for `openid` alone (spec 11.3, A7): no email, no profile.
    if (params.get('scope') !== 'openid') {
      throw new Refusal(
        400,
        'invalid_scope',
        `scope must be openid alone, not ${params.get('scope')}`,
      );
    }
    if (params.get('code_challenge_method') !== 'S256') {
      throw new Refusal(400, 'invalid_request', 'code_challenge_method must be S256');
    }
    const redirectUri = required(params, 'redirect_uri');
    if (registeredRedirectUri === null) {
      throw new Refusal(409, 'no_redirect_uri', 'POST /control/redirect-uri before any login');
    }
    if (redirectUri !== registeredRedirectUri) {
      // Google's answer to an address that is not on the client's list.
      throw new Refusal(
        400,
        'redirect_uri_mismatch',
        `redirect_uri ${redirectUri} is not registered`,
      );
    }
    const state = required(params, 'state');
    const nonce = required(params, 'nonce');
    const codeChallenge = required(params, 'code_challenge');
    if (nextSubject === null) {
      throw new Refusal(409, 'no_subject', 'POST /control/next-subject before each login');
    }

    const code = base64url(randomBytes(24));
    grants.set(code, {
      subject: nextSubject,
      nonce,
      redirectUri,
      codeChallenge,
      expiresAt: Date.now() + CODE_LIFETIME_MS,
    });
    nextSubject = null;

    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    target.searchParams.set('state', state);
    response.writeHead(302, { Location: target.href, 'Cache-Control': 'no-store' });
    response.end();
  }

  async function token(request: IncomingMessage, response: ServerResponse): Promise<void> {
    checkClient(request);
    const form = new URLSearchParams(await readBody(request));
    if (form.get('grant_type') !== 'authorization_code') {
      throw new Refusal(400, 'unsupported_grant_type', 'grant_type must be authorization_code');
    }
    const code = required(form, 'code');
    const grant = grants.get(code);
    // A code works once.
    grants.delete(code);
    if (!grant || grant.expiresAt < Date.now()) {
      throw new Refusal(400, 'invalid_grant', 'unknown or expired code');
    }
    if (form.get('redirect_uri') !== grant.redirectUri) {
      throw new Refusal(400, 'invalid_grant', 'redirect_uri differs from the authorization');
    }
    const verifier = required(form, 'code_verifier');
    if (base64url(createHash('sha256').update(verifier).digest()) !== grant.codeChallenge) {
      throw new Refusal(400, 'invalid_grant', 'code_verifier does not match code_challenge');
    }

    const now = Math.floor(Date.now() / 1000);
    const idToken = signIdToken({
      iss: GOOGLE_ISSUER,
      sub: grant.subject,
      aud: FAKE_CLIENT_ID,
      iat: now,
      exp: now + ID_TOKEN_LIFETIME_S,
      nonce: grant.nonce,
      email: LEAK_EMAIL,
      email_verified: true,
      name: LEAK_NAME,
    });
    sendJson(response, 200, {
      access_token: FAKE_ACCESS_TOKEN,
      token_type: 'Bearer',
      expires_in: 3600,
      scope: 'openid',
      id_token: idToken,
    });
  }

  async function nextSubjectControl(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const subject = (await readBody(request)).trim();
    if (!subject) throw new Refusal(400, 'invalid_request', 'the body is the subject');
    nextSubject = subject;
    response.writeHead(204);
    response.end();
  }

  async function redirectUriControl(
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const body = (await readBody(request)).trim();
    if (registeredRedirectUri !== null) {
      throw new Refusal(409, 'redirect_uri_set', 'the redirect address is set once');
    }
    let target: URL;
    try {
      target = new URL(body);
    } catch {
      throw new Refusal(400, 'invalid_request', 'the body is the redirect address');
    }
    // This machine only, like everything else in the run.
    if (target.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(target.hostname)) {
      throw new Refusal(400, 'invalid_request', `${body} is not on this machine`);
    }
    registeredRedirectUri = body;
    response.writeHead(204);
    response.end();
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const route = `${request.method} ${url.pathname}`;
    try {
      if (route === 'GET /authorize') authorize(url, response);
      else if (route === 'POST /token') await token(request, response);
      else if (route === 'GET /jwks') sendJson(response, 200, jwks);
      else if (route === 'POST /control/redirect-uri') await redirectUriControl(request, response);
      else if (route === 'POST /control/next-subject') await nextSubjectControl(request, response);
      else sendText(response, 404, `${route} is not here`);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      // The JAR calls /token itself and the browser only sees /login?error, so every refusal is
      // also written to stderr, which the e2e output shows with this server's name. All of it is
      // made up.
      console.error(
        `fake-oidc: ${route} refused (${error.status} ${error.code}): ${error.message}`,
      );
      // The browser shows the authorization's refusal, so the test's failure says why.
      if (url.pathname === '/authorize') {
        sendText(response, error.status, error.message);
      } else {
        sendJson(response, error.status, { error: error.code, error_description: error.message });
      }
    }
  }

  const server = createServer((request, response) => {
    // No connection is kept for the next request. Node closes an idle one after 6 s (keepAliveTimeout
    // and its buffer), while the JAR's HTTP client keeps it for 30 s and does not send a POST again
    // on a connection the other end has just closed: a /token call at that moment failed the login
    // (`?login=error`) when two logins came about 6 s apart.
    response.setHeader('Connection', 'close');
    handle(request, response).catch((error: unknown) => {
      console.error('fake-oidc:', error);
      if (!response.headersSent) sendJson(response, 500, { error: 'server_error' });
      else response.end();
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

// Playwright ends this process by killing it when the tests end (it has no graceful shutdown on
// Windows); should Playwright itself be killed, e2e/reaper.ts does. Started by hand, Ctrl+C ends
// it. Arguments are ignored: playwright.config.ts adds the run's name (--run=...) only so that
// the reaper can find this process by its command line.
if (import.meta.main) {
  const server = await startFakeOidc();
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('No TCP address');
  // playwright.config.ts waits for this line and reads the port from it.
  console.log(`Fake OIDC provider on http://127.0.0.1:${address.port}`);
}
