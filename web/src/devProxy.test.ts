// @vitest-environment node
import { describe, expect, it } from 'vitest';
import config from '../vite.config';
import { PASSKEY_PATHS } from './passkey';
import { SITE_NAV } from './siteNav';

// The browser tests run against the JAR, so nothing else sees the development proxy.
describe('the development proxy', () => {
  it('passes the Host header on for every path, so redirect_uri stays on 5173', () => {
    const proxy = Object.entries(config.server?.proxy ?? {});

    expect(proxy.map(([path]) => path).sort()).toEqual([
      '/api',
      '/images',
      '/login/oauth2',
      '/login/webauthn',
      '/logout',
      '/oauth2',
      '/webauthn',
    ]);
    // A plain string would not do: Vite turns it into { target, changeOrigin: true }.
    for (const [path, options] of proxy) {
      expect(options, path).toMatchObject({ changeOrigin: false });
    }
  });

  // Vite hands on a path that starts with a key, as written (no segment boundary).
  const prefixes = Object.keys(config.server?.proxy ?? {});
  const proxied = (path: string) => prefixes.some((prefix) => path.startsWith(prefix));

  it('hands every passkey address to the server', () => {
    for (const path of Object.values(PASSKEY_PATHS)) expect(proxied(path), path).toBe(true);
  });

  it('keeps every screen of the menu on Vite', () => {
    const screens = SITE_NAV.flatMap((group) => group.items.map((item) => item.href));
    expect(screens.length).toBeGreaterThan(0);
    for (const path of screens) expect(proxied(path), path).toBe(false);
  });
});
