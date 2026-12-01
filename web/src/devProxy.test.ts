// @vitest-environment node
import { describe, expect, it } from 'vitest';
import config from '../vite.config';

// The browser tests run against the JAR, so nothing else sees the development proxy.
describe('the development proxy', () => {
  it('passes the Host header on for every path, so redirect_uri stays on 5173', () => {
    const proxy = Object.entries(config.server?.proxy ?? {});

    expect(proxy.map(([path]) => path).sort()).toEqual([
      '/api',
      '/images',
      '/login/oauth2',
      '/logout',
      '/oauth2',
    ]);
    // A plain string would not do: Vite turns it into { target, changeOrigin: true }.
    for (const [path, options] of proxy) {
      expect(options, path).toMatchObject({ changeOrigin: false });
    }
  });
});
