import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const SERVER = { target: 'http://localhost:8080', changeOrigin: false };

export default defineConfig({
  plugins: [react()],
  build: {
    // Lightning CSS (Vite's CSS minifier) rewrites light-dark() for browsers that lack it, and the
    // tokens then freeze at :root. Name browsers that have it, so the CSS ships as written
    // (docs/design/direction.md 2.6). Older browsers draw light: styles.css has a fallback for them.
    // The JavaScript target (build.target) stays Vite's default.
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5', 'ios17.5'],
    // The notices the bundled JavaScript libraries ask to go with every copy (MIT and the like):
    // Vite lists the packages it bundled, each with its license file. Served beside fonts.txt.
    license: { fileName: 'licenses/javascript.txt' },
  },
  server: {
    port: 5173,
    strictPort: true,
    // In development the screen and the API still share one address: Vite hands /api to the
    // server program (gradlew bootRun, port 8080), and /images too, where the server program
    // serves the local asset store (an imageUrl in development is /images/<key>).
    //
    // The framework's login paths go there too (plan step 5, section 7): the Google login start
    // (/oauth2), Google's way back (/login/oauth2) and logout. Not all of /login: that is the
    // screen's own address. The Host header has to be passed on as it is, so the server builds
    // the redirect_uri on 5173: http://localhost:5173/login/oauth2/code/google must be one of
    // the development client's addresses. Hence the object form below: Vite turns a plain string
    // target into { target, changeOrigin: true }, which rewrites Host to 8080.
    //
    // The passkey paths go there too (spec 8): the framework's options and registration
    // (/webauthn) and its passkey login (/login/webauthn). The server checks the Origin against its
    // allowed origins, 5173 among them. /login/webauthn is not a screen: no route of App.tsx is
    // under /login.
    proxy: {
      '/api': SERVER,
      '/images': SERVER,
      '/oauth2': SERVER,
      '/login/oauth2': SERVER,
      '/logout': SERVER,
      '/webauthn': SERVER,
      '/login/webauthn': SERVER,
    },
  },
  test: {
    // Unit tests only. The e2e folder belongs to Playwright, except the unit tests of its helpers
    // (*.test.ts there; Playwright takes *.spec.ts).
    include: ['src/**/*.test.{ts,tsx}', 'e2e/**/*.test.ts'],
    environment: 'jsdom',
  },
});
