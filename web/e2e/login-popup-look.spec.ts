import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The login popup (docs/design/direction.md 5.10a): the 5.8 head every dialog has, with the logo on
// a row above the title and the ×, on every step, at 320, 390 and 1440 in both themes, with no
// sideways scroll and no serious axe violation; the 25rem width and the white passkey button. The
// texts are LoginPopup.test.tsx's.

const SIZES = [320, 390, 1440];
/** A folder for photographs of the popup, when the run names one (the PR's pictures). */
const SHOTS = process.env.LOGIN_SHOTS;

/** The computed look of one dialog's head, as the shared 5.8 head and the login popup differ in it. */
async function headLook(page: Page, selector: string) {
  return page.evaluate((root) => {
    const dialog = document.querySelector(root) as HTMLElement;
    const head = dialog.querySelector('.dialog-head') as HTMLElement;
    const title = head.querySelector('.dialog-title') as HTMLElement;
    const close = head.querySelector('.dialog-close') as HTMLElement;
    const logo = head.querySelector('.dialog-head-logo');
    const bar = getComputedStyle(title, '::before');
    const [headStyle, titleStyle] = [getComputedStyle(head), getComputedStyle(title)];
    const [words, cross] = [title.getBoundingClientRect(), close.getBoundingClientRect()];
    return {
      shared: [
        headStyle.backgroundImage,
        headStyle.borderBottom,
        titleStyle.backgroundColor,
        titleStyle.clipPath,
        titleStyle.fontSize,
        titleStyle.color,
        bar.display,
        bar.width,
        bar.backgroundColor,
      ],
      // The × sits on the title's row, to its right.
      oneRow: cross.top < words.bottom && words.top < cross.bottom && cross.left >= words.right - 1,
      logoAbove: logo !== null && logo.getBoundingClientRect().bottom <= words.top,
    };
  }, selector);
}

/**
 * The passkey button's words and key mark against the plate behind them: the lowest contrast of
 * their colour to any pixel of a shot of the button with them made transparent, over the box they
 * take (the way contrast.ts measures the card words).
 */
async function passkeyContrast(page: Page): Promise<number> {
  const button = page.locator('.login-popup .login-provider.is-passkey');
  const { color, box } = await button.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const words = range.getBoundingClientRect();
    const own = element.getBoundingClientRect();
    return {
      color: getComputedStyle(element).color,
      box: [words.left - own.left, words.top - own.top, words.width, words.height],
    };
  });
  const style = await page.addStyleTag({
    content: '.login-popup .login-provider.is-passkey { color: transparent !important; }',
  });
  const bare = (await button.screenshot({ animations: 'disabled' })).toString('base64');
  await style.evaluate((element) => (element as HTMLElement).remove());
  return button.evaluate(
    async (element, [shot, word, [left, top, width, height]]) => {
      const image = await createImageBitmap(
        await (await fetch(`data:image/png;base64,${shot}`)).blob(),
      );
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no canvas');
      context.drawImage(image, 0, 0);
      const scale = image.width / element.getBoundingClientRect().width;
      const [x, y, w, h] = [left, top, width, height].map((value) => Math.round(value * scale));
      const data = context.getImageData(x, y, w, h).data;
      const luminance = (rgb: ArrayLike<number>) => {
        const [r, g, b] = [rgb[0], rgb[1], rgb[2]].map((value) => {
          const part = value / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const ink = luminance((word.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number));
      // No pixel read is 0: a shot that misses the words must not pass.
      let contrast = 0;
      for (let at = 0; at < data.length; at += 4) {
        const [dark, light] = [ink, luminance([data[at], data[at + 1], data[at + 2]])].sort(
          (p, q) => p - q,
        );
        const ratio = (light + 0.05) / (dark + 0.05);
        contrast = at === 0 ? ratio : Math.min(contrast, ratio);
      }
      return Math.round(contrast * 100) / 100;
    },
    [bare, color, box] as const,
  );
}

/** Each step of the popup: the address that opens it and what `GET /signup` says for it. */
const STEPS = [
  { step: 'login', flag: 'error', title: '로그인', status: {} },
  {
    step: 'signup',
    flag: 'signup',
    title: '가입',
    status: { signupOpen: true, pending: { provider: 'discord', reason: 'signup' } },
  },
  {
    step: 'consent',
    flag: 'consent',
    title: '약관 동의',
    status: { signupOpen: true, pending: { provider: 'discord', reason: 'reconsent' } },
  },
  { step: 'closed', flag: 'signup', title: '가입', status: { signupOpen: false, pending: null } },
];

/** A stand-in for another window with the shared head, as the card picture window draws it. */
async function otherHead(page: Page) {
  await page.evaluate(() => {
    const other = document.createElement('dialog');
    other.className = 'dialog other-dialog';
    other.setAttribute('open', '');
    other.innerHTML =
      '<div class="dialog-head"><h2 class="dialog-title">다른 창</h2><button type="button" class="dialog-close" aria-label="닫기"></button></div>';
    document.body.append(other);
  });
  const look = await headLook(page, 'dialog.other-dialog');
  await page.locator('dialog.other-dialog').evaluate((element) => element.remove());
  return look.shared;
}

for (const theme of ['light', 'dark'] as const) {
  for (const { step, flag, title, status } of STEPS) {
    test(`the ${step} step has the shared dialog head with the logo above, ${theme}`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.route('**/api/v1/signup', async (route) => {
        if (route.request().method() !== 'GET') return route.fulfill({ status: 204 });
        const response = await route.fetch();
        // Discord is off in this run; offer it so all three method buttons show.
        const json = { ...(await response.json()), providers: ['google', 'discord'], ...status };
        await route.fulfill({ response, json });
      });
      await page.goto(`/?login=${flag}`);
      const dialog = page.getByRole('dialog', { name: title });
      await expect(dialog).toBeVisible();
      // The first focus is the step's own first control, not the ×.
      await expect(dialog.locator('[data-autofocus]').first()).toBeFocused();

      for (const width of SIZES) {
        await expectFits(page, width, `login popup ${step}, ${theme}`);
        const box = await dialog.boundingBox();
        expect(box?.width, `the popup's width at ${width}px`).toBeLessThanOrEqual(
          Math.min(400, width - 32) + 1,
        );
        if (width === 1440) expect(box?.width).toBeCloseTo(400, 0);
        if (SHOTS) await dialog.screenshot({ path: `${SHOTS}/${step}-${width}-${theme}.png` });

        const look = await headLook(page, 'dialog.login-popup');
        expect(look.oneRow, `the title and the × on one row at ${width}px`).toBe(true);
        expect(look.logoAbove, `the logo above the title at ${width}px`).toBe(true);
        expect(look.shared).toEqual(await otherHead(page));
        await expect(dialog.locator('.dialog-head-logo img:visible')).toHaveCSS('height', '32px');
        // Every button in the head and the three method buttons stay 44px or more.
        const heights = await dialog
          .locator('a.login-provider, button.login-provider, .dialog-close')
          .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));
        for (const height of heights) expect(height).toBeGreaterThanOrEqual(44);
        // Only the logo of the theme shows.
        const shown = await dialog
          .locator('.dialog-head-logo img')
          .evaluateAll((imgs) =>
            imgs
              .filter((img) => getComputedStyle(img).display !== 'none')
              .map((img) => img.className),
          );
        expect(shown).toEqual([theme === 'dark' ? 'dialog-logo-night' : 'dialog-logo-paper']);
      }
      // The plate stays white in the dark theme, so the passkey words keep its navy word colour.
      if (theme === 'dark' && step === 'login') {
        expect(await passkeyContrast(page)).toBeGreaterThanOrEqual(4.5);
      }
      await dialog.getByRole('button', { name: '닫기' }).first().click();
      await expect(dialog).toBeHidden();
    });
  }
}

// The one control height in the popup (direction.md 96): three 36px plates in 44px boxes with the
// words on one line, 12px between the plates, and 「또는」 as far from the plates as before.
test('the login popup buttons are 36px plates in 44px boxes with their gaps kept, at 390', async ({
  page,
}) => {
  await page.route('**/api/v1/signup', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    const status = await response.json();
    await route.fulfill({ response, json: { ...status, providers: ['google', 'discord'] } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?login=error');
  const dialog = page.getByRole('dialog', { name: '로그인' });
  await expect(dialog).toBeVisible();
  const read = () =>
    dialog.evaluate((root) => {
      const plateOf = (element: Element) => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element, '::before');
        const top = box.top + Number.parseFloat(style.top);
        return { box: box.height, top, bottom: top + Number.parseFloat(style.height) };
      };
      const [google, discord] = [...root.querySelectorAll('.is-google, .is-discord')].map(plateOf);
      const passkeyBox = root.querySelector('.is-passkey')?.getBoundingClientRect();
      const or = root.querySelector('.login-or')?.getBoundingClientRect();
      const words = [...root.querySelectorAll('.login-provider')].map((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const lines = new Set(
          [...range.getClientRects()]
            .filter((rect) => rect.width > 20)
            .map((rect) => Math.round(rect.top)),
        );
        return [lines.size, getComputedStyle(button).fontSize];
      });
      return {
        google,
        discord,
        passkeyTop: (passkeyBox?.top ?? 0) + 4,
        orTop: or?.top ?? 0,
        orBottom: or?.bottom ?? 0,
        words,
        height: root.getBoundingClientRect().height,
      };
    });
  const now = await read();
  // Develop drew the boxes as the plates (44px) with an 8px gap; put its rule back to measure it.
  await page.addStyleTag({
    content: '.login-popup .login-methods { gap: var(--space-2) !important; }',
  });
  const before = await read();
  await page.evaluate(() => document.querySelector('style:last-of-type')?.remove());
  for (const plate of [now.google, now.discord]) {
    expect(plate.box).toBeCloseTo(44, 1);
    expect(plate.bottom - plate.top).toBeCloseTo(36, 1);
  }
  expect(now.discord.top - now.google.bottom).toBeCloseTo(12, 0);
  // 「또는」 sits 8px from the plate above and the one below, and the popup is 16px shorter than
  // with the 8px gap of before (measured: 447.7 then, 431.7 now).
  expect(now.orTop - now.discord.bottom).toBeCloseTo(8, 0);
  expect(now.passkeyTop - now.orBottom).toBeCloseTo(8, 0);
  expect(before.height - now.height).toBeCloseTo(16, 0);
  for (const [lines, size] of now.words) {
    expect(lines).toBe(1);
    expect(size).toBe('16px');
  }
});

// The focus ring of Google and Discord goes round the 36px plate, 2px out, not round the 44px box.
test('the login method buttons ring their plate on keyboard focus, at 390', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/?login=error');
  const dialog = page.getByRole('dialog', { name: '로그인' });
  await expect(dialog).toBeVisible();
  const google = dialog.locator('.login-provider.is-google');
  await google.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(google).toBeFocused();
  const ring = await google.evaluate((element) => {
    const own = getComputedStyle(element);
    const plate = getComputedStyle(element, '::before');
    return {
      host: own.outlineStyle,
      style: plate.outlineStyle,
      width: plate.outlineWidth,
      offset: plate.outlineOffset,
      plate: Number.parseFloat(plate.height),
      box: element.getBoundingClientRect().height,
    };
  });
  expect(ring).toEqual({
    host: 'none',
    style: 'solid',
    width: '2px',
    offset: '2px',
    plate: 36,
    box: 44,
  });
});

// Words stay on one line (no name wrapping): at 320 the Google label fits inside the 36px plate.
test('the Google label stays on one line inside its plate at 320', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/?login=error');
  const google = page.getByRole('dialog', { name: '로그인' }).locator('.login-provider.is-google');
  await expect(google).toBeVisible();
  const found = await google.evaluate((element) => {
    const plate = element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(element);
    const rects = [...range.getClientRects()].filter((rect) => rect.width > 4);
    const edge = getComputedStyle(element, '::before');
    // Lines are counted on the words alone: the mark sits at its own height on the same line.
    const words = document.createRange();
    words.selectNodeContents(element.lastChild as Node);
    return {
      lines: new Set([...words.getClientRects()].map((rect) => Math.round(rect.top))).size,
      left: Math.min(...rects.map((rect) => rect.left)) - plate.left,
      right: plate.right - Math.max(...rects.map((rect) => rect.right)),
      top: Math.min(...rects.map((rect) => rect.top)) - plate.top - Number.parseFloat(edge.top),
      bottom:
        plate.bottom -
        Number.parseFloat(edge.bottom) -
        Math.max(...rects.map((rect) => rect.bottom)),
    };
  });
  expect(found.lines).toBe(1);
  expect(found.left).toBeGreaterThanOrEqual(0);
  expect(found.right).toBeGreaterThanOrEqual(0);
  expect(found.top).toBeGreaterThanOrEqual(-0.5);
  expect(found.bottom).toBeGreaterThanOrEqual(-0.5);
});
