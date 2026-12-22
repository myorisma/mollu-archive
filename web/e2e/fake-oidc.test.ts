// @vitest-environment node
import { Agent, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startFakeOidc } from './fake-oidc';

// The fake provider's connections (a unit test of the helper, not a browser test).

let server: Awaited<ReturnType<typeof startFakeOidc>>;
beforeAll(async () => {
  server = await startFakeOidc();
});
afterAll(() => new Promise<void>((done) => server.close(() => done())));

// The JAR's client keeps an idle connection longer than Node does and does not send a POST again
// when it finds the connection closed: a /token call on a kept connection could fail the login.
it('keeps no connection for the next request, even when the client asks to', async () => {
  const { port } = server.address() as AddressInfo;
  const agent = new Agent({ keepAlive: true });
  try {
    const connection = await new Promise<string | undefined>((resolve, reject) => {
      request({ host: '127.0.0.1', port, path: '/jwks', agent }, (response) => {
        response.resume();
        resolve(response.headers.connection);
      })
        .on('error', reject)
        .end();
    });
    expect(connection).toBe('close');
  } finally {
    agent.destroy();
  }
});
