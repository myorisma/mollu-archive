import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { expectDatesOneLine } from './dates';

// 내 정보's 패스키 추가 dialog (direction.md 5.10b) against the real JAR, in Chromium and WebKit
// (playwright.config.ts): WebAuthn has to start inside the press on 등록, which each engine checks
// in its own way. The engines have no authenticator here, so navigator.credentials is made up.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

/**
 * A browser whose passkey dialog the person refuses once and then finishes: the first
 * `navigator.credentials.create` fails as a cancel does (NotAllowedError), the next returns a
 * made-up credential. Playwright's engines have no authenticator to press.
 */
async function fakePasskeyBrowser(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const scope = window as unknown as Record<string, unknown>;
    if (typeof scope.PublicKeyCredential !== 'function') {
      scope.PublicKeyCredential = class PublicKeyCredential {};
    }
    const Credential = scope.PublicKeyCredential as { prototype: object };
    let tries = 0;
    const credentials = {
      get: () => Promise.reject(new DOMException('no', 'NotAllowedError')),
      create: async () => {
        tries += 1;
        if (tries === 1) throw new DOMException('cancelled', 'NotAllowedError');
        const bytes = (values: number[]) => new Uint8Array(values).buffer;
        const made = Object.create(Credential.prototype);
        for (const [key, value] of Object.entries({
          id: 'CQ',
          rawId: bytes([9]),
          type: 'public-key',
          authenticatorAttachment: 'platform',
          response: {
            attestationObject: bytes([7]),
            clientDataJSON: bytes([8]),
            getTransports: () => ['internal'],
          },
          getClientExtensionResults: () => ({}),
        })) {
          Object.defineProperty(made, key, { value });
        }
        return made;
      },
    };
    Object.defineProperty(navigator, 'credentials', { configurable: true, value: credentials });
  });
}

test('adds a passkey from its dialog: a cancel keeps it with 다시 등록, then it registers', async ({
  page,
}) => {
  await fakePasskeyBrowser(page);
  // The made-up credential is no real attestation: the server's end of the registration and the
  // list after it are answered here.
  let registered: unknown = null;
  await page.route('**/webauthn/register', async (route) => {
    registered = route.request().postDataJSON();
    await route.fulfill({ json: { success: true } });
  });
  await page.route('**/api/v1/me/passkeys', (route) =>
    route.fulfill({
      json:
        registered === null
          ? []
          : [{ id: 'CQ', label: '패스키 1', createdAt: '2026-12-14T03:00:00Z', lastUsedAt: null }],
    }),
  );
  await signUp(page, MEMBER_SUBJECT, '패스키회원');
  await page.goto('/me');

  const add = page.getByRole('button', { name: '+ 패스키 추가' });
  await add.click();
  const dialog = page.getByRole('dialog', { name: '패스키 추가' });
  await expect(dialog).toContainText(
    '등록하면 다음부터 로그인 팝업의 "패스키로 로그인"으로 로그인할 수 있습니다.',
  );
  const name = dialog.getByRole('textbox', { name: '패스키 이름' });
  await expect(name).toHaveValue('패스키 1');
  await expect(name).toBeFocused();

  await dialog.getByRole('button', { name: '등록' }).click();
  await expect(dialog.getByRole('alert')).toHaveText(
    '패스키를 등록하지 않았습니다. 다시 누르면 등록할 수 있습니다.',
  );
  const again = dialog.getByRole('button', { name: '다시 등록' });
  await expect(again).toBeVisible();
  expect(registered).toBeNull();

  await again.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: '패스키를 등록했습니다.' })).toBeVisible();
  await expect(page.locator('.me-row', { has: page.locator('.passkey-label') })).toHaveCount(1);
  await expect(page.locator('.passkey-label')).toHaveText('패스키 1');
  await expect(add).toBeFocused();
  expect(registered).toMatchObject({ publicKey: { label: '패스키 1' } });
});

test('registers a real passkey with the server, from the screen', async ({
  page,
  context,
  browserName,
}) => {
  // Chromium's virtual authenticator (DevTools protocol) signs as a real one would; the server
  // checks the signature and the page's origin (the JAR's own, picked at start).
  test.skip(browserName !== 'chromium', 'the virtual authenticator is Chromium’s');
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await signUp(page, MEMBER_SUBJECT, '패스키회원');
  await page.goto('/me');

  await page.getByRole('button', { name: '+ 패스키 추가' }).click();
  const dialog = page.getByRole('dialog', { name: '패스키 추가' });
  await dialog.getByRole('button', { name: '등록' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: '패스키를 등록했습니다.' })).toBeVisible();
  await expect(page.locator('.passkey-label')).toHaveText('패스키 1');
});

// A year on every date (direction.md 102): the passkey row's days at 320, 390 and 1280, each day
// with its word whole (a narrow row breaks only after "·"), with no sideways scroll.
for (const width of [320, 390, 1280]) {
  test(`102 at ${width}: the passkey row writes its days with the year, each day whole`, async ({
    page,
  }) => {
    await page.route('**/api/v1/me/passkeys', (route) =>
      route.fulfill({
        json: [
          {
            id: 'CQ',
            label: '가짜 노트북 패스키 이름',
            createdAt: '2026-12-14T03:00:00Z',
            lastUsedAt: '2027-01-05T03:00:00Z',
          },
        ],
      }),
    );
    await page.setViewportSize({ width, height: 900 });
    await signUp(page, MEMBER_SUBJECT, '패스키회원');
    await page.goto('/me');
    const dates = page.locator('.passkey-date');
    await expect(dates).toHaveText(['2026.12.14 등록 · 2027.01.05 사용']);
    await page.evaluate(() => document.fonts.ready);
    expect(await expectDatesOneLine(dates.locator('.nowrap'), `passkey ${width}`)).toEqual([
      '2026.12.14 등록',
      '2027.01.05 사용',
    ]);
    // scrollWidth hides up to the scrollbar's width in Chromium: scroll and read where it went.
    expect(
      await page.evaluate(() => {
        window.scrollTo(9999, 0);
        return window.scrollX;
      }),
    ).toBe(0);
  });
}
