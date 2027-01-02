import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import {
  createTactic,
  openEditor,
  openPreview,
  SMALL_DOCUMENT,
  seriousViolations,
  titleBox,
} from './editor';
import { applyDarkTheme } from './theme-attribute';

// The card pictures in the editor (plan 2026-12-08-card-pictures, 4, 5.1, 5.2 and 10; direction.md
// 32.10): a picture picked with 그림 등록 or pasted with Ctrl+V is uploaded, saved and shown again
// after a reload; the thumbnail opens the large picture in a dialog. The pictures are drawn in the
// test; no picture file is in the repository.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
});

test.afterAll(async () => {
  await resetAccounts();
});

/** One party with one card, cost 4, and a written-in block. */
const DOCUMENT = {
  schemaVersion: 2,
  parties: [
    {
      ...SMALL_DOCUMENT.parties[0],
      steps: [
        {
          kind: 'card',
          id: 's1',
          timing: { type: 'cost', value: 4 },
          blocks: [{ type: 'custom', id: 'b1', label: '그림 카드 블록' }],
        },
      ],
    },
  ],
};

const card = (page: Page) => page.locator('#card-s1');
const slot = (page: Page) => card(page).locator('.picture-slot');
const thumbnail = (page: Page) => card(page).getByRole('button', { name: /카드 그림 · 4/ });
const pictureDialog = (page: Page) => page.getByRole('dialog', { name: '카드 그림' });

/** A 640 × 360 PNG drawn in the page: two coloured boxes. */
async function drawnPicture(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d canvas');
    context.fillStyle = '#2d6fd2';
    context.fillRect(0, 0, 640, 360);
    context.fillStyle = '#ffd34d';
    context.fillRect(80, 60, 240, 120);
    return canvas.toDataURL('image/png');
  });
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/** Signs up, makes the tactic, opens its editor and the card; gives the tactic's public ID. */
async function openCard(page: Page, context: Parameters<typeof createTactic>[0]): Promise<string> {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: DOCUMENT });
  await openEditor(page, publicId);
  await card(page).getByRole('button', { name: '코스트 4', exact: true }).click();
  await expect(slot(page)).toHaveClass(/is-empty/);
  return publicId;
}

/** Picks a drawn picture with 그림 등록 and waits until the card has it. */
async function registerWithButton(page: Page): Promise<void> {
  const buffer = await drawnPicture(page);
  const chooser = page.waitForEvent('filechooser');
  const uploaded = page.waitForResponse(
    (response) => response.request().method() === 'POST' && /\/pictures$/.test(response.url()),
  );
  await card(page)
    .getByRole('button', { name: /그림 등록/ })
    .click();
  await (await chooser).setFiles({ name: 'card.png', mimeType: 'image/png', buffer });
  expect((await uploaded).status()).toBe(201);
  await expect(slot(page)).toHaveClass(/is-registered/);
}

async function save(page: Page): Promise<void> {
  // Its own answer, not the toast alone: an earlier save's toast is still up for a while (PR 701),
  // and would let the test read the row before this save reaches it.
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        /^\/api\/v1\/tactics\/[^/]+$/.test(new URL(response.url()).pathname),
    ),
    page.getByRole('button', { name: '저장', exact: true }).click(),
  ]);
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();
}

async function openDialog(page: Page): Promise<Locator> {
  await thumbnail(page).click();
  const dialog = pictureDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

test('registers a picture with 그림 등록, saves, and shows the thumbnail after a reload', async ({
  page,
  context,
}) => {
  await openCard(page, context);
  await registerWithButton(page);
  await expect(thumbnail(page)).toBeVisible();
  await save(page);

  await page.reload();
  await expect(titleBox(page)).toBeVisible();
  // Closed: the thumbnail beside the blocks, not a control.
  await expect(card(page).locator('.picture-thumb')).toBeVisible();
  await card(page).getByRole('button', { name: '코스트 4', exact: true }).click();
  await expect(slot(page)).toHaveClass(/is-registered/);
  await expect(thumbnail(page)).toBeVisible();
});

test('the paste hint fits its slot on one line', async ({ page, context }) => {
  await openCard(page, context);
  const hint = slot(page).locator('.picture-hint');
  if ((await hint.count()) === 0) return;
  const lines = await hint.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
  expect(lines).toBe(1);
  const inside = await hint.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const frame = element.closest('.picture-slot')?.getBoundingClientRect();
    return frame !== undefined && rect.left >= frame.left && rect.right <= frame.right;
  });
  expect(inside).toBe(true);
});

test('registers a picture pasted with Ctrl+V on the chosen card', async ({ page, context }) => {
  await openCard(page, context);
  const uploaded = page.waitForResponse(
    (response) => response.request().method() === 'POST' && /\/pictures$/.test(response.url()),
  );
  // A paste event as the browser sends it for Ctrl+V with a picture on the clipboard. The
  // clipboard itself is not reachable in every browser under test, so the event is made here.
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 300;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d canvas');
    context.fillStyle = '#3c9a5f';
    context.fillRect(0, 0, 400, 300);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('no picture');
    const data = new DataTransfer();
    data.items.add(new File([blob], 'pasted.png', { type: 'image/png' }));
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: data });
    (document.activeElement ?? document.body).dispatchEvent(event);
  });
  expect((await uploaded).status()).toBe(201);
  await expect(slot(page)).toHaveClass(/is-registered/);
  await expect(thumbnail(page)).toBeVisible();
});

test('opens the picture dialog from the thumbnail and closes it with Esc', async ({
  page,
  context,
}) => {
  await openCard(page, context);
  await registerWithButton(page);
  const dialog = await openDialog(page);
  await expect(dialog.getByRole('img', { name: '카드 그림 · 4' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '바꾸기' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: '지우기' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(thumbnail(page)).toBeFocused();
});

test('has no serious axe violation in the picture dialog, light and dark', async ({
  page,
  context,
}) => {
  await openCard(page, context);
  await registerWithButton(page);
  await save(page);
  await openDialog(page);
  expect(await seriousViolations(page), 'light').toEqual([]);
  await page.keyboard.press('Escape');

  await applyDarkTheme(page);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(titleBox(page)).toBeVisible();
  await card(page).getByRole('button', { name: '코스트 4', exact: true }).click();
  await openDialog(page);
  expect(await seriousViolations(page), 'dark').toEqual([]);
});

test('failed-replace-reason is one line under the slot, out to the field edge, at 1280 and 390', async ({
  page,
  context,
}) => {
  await openCard(page, context);
  await registerWithButton(page);

  // The next upload is refused with the longest reason.
  await page.route(
    (url) => /\/pictures$/.test(url.pathname),
    (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({
            status: 413,
            contentType: 'application/problem+json',
            body: JSON.stringify({
              type: 'about:blank',
              title: 'Payload Too Large',
              status: 413,
              code: 'pictureTooLarge',
            }),
          })
        : route.fallback(),
  );
  const buffer = await drawnPicture(page);
  const chooser = page.waitForEvent('filechooser');
  await card(page).getByRole('button', { name: '바꾸기' }).click();
  await (await chooser).setFiles({ name: 'card.png', mimeType: 'image/png', buffer });
  const reason = card(page).locator('.picture-field > [role="alert"]');
  await expect(reason).toBeVisible();
  await expect(slot(page)).toHaveClass(/is-registered/);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const box = await reason.evaluate((element) => {
      const field = element.closest('.picture-field');
      if (!field) throw new Error('no picture field');
      const style = getComputedStyle(field);
      const fieldRect = field.getBoundingClientRect();
      const contentRight =
        fieldRect.left +
        field.clientLeft +
        field.clientWidth -
        Number.parseFloat(style.paddingRight);
      const slotBox = field.querySelector('.picture-slot')?.getBoundingClientRect();
      if (!slotBox) throw new Error('no slot');
      const rect = element.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        slotLeft: slotBox.left,
        contentRight,
        height: rect.height,
        lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
      };
    });
    expect(
      Math.abs(box.left - box.slotLeft),
      `${width}: alert starts under the slot`,
    ).toBeLessThanOrEqual(1);
    expect(box.right, `${width}: alert reaches the field's edge`).toBeGreaterThanOrEqual(
      box.contentRight - 1,
    );
    if (width === 1280) {
      expect(box.height, `${width}: alert is one line`).toBeLessThanOrEqual(1.6 * box.lineHeight);
    }
  }
});

// The read side (plan 5.2, 5.3; direction.md 32.10 "Read card"): the small "그림" button of a read
// card opens the dialog on the read screen and a new window from the popup and the preview.

/** A saved tactic whose card s1 has a stored picture; gives its public ID. */
async function savedWithPicture(page: Page, context: Parameters<typeof createTactic>[0]) {
  const publicId = await openCard(page, context);
  await registerWithButton(page);
  await save(page);
  return publicId;
}

const readButton = (page: Page) => card(page).getByRole('button', { name: '그림 · 코스트 4' });
const windowLink = (page: Page) => card(page).getByRole('link', { name: /^그림 · 코스트 4/ });

/** The picture [page] shows has loaded: the address answered with a picture. */
async function loaded(image: Locator): Promise<void> {
  await expect
    .poll(() => image.evaluate((each) => (each as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
}

test('the read screen opens the picture in a dialog from 그림, and Esc gives the focus back', async ({
  page,
  context,
}) => {
  const publicId = await savedWithPicture(page, context);
  await page.goto(`/tactics/${publicId}`);
  await readButton(page).click();
  const dialog = pictureDialog(page);
  await expect(dialog).toBeVisible();
  const image = dialog.getByRole('img', { name: '카드 그림 · 4' });
  await loaded(image);
  // Read only: no 바꾸기 or 지우기.
  await expect(dialog.getByRole('button', { name: '바꾸기' })).toHaveCount(0);
  expect(await seriousViolations(page), 'light').toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(readButton(page)).toBeFocused();

  await applyDarkTheme(page);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await readButton(page).click();
  await expect(pictureDialog(page)).toBeVisible();
  expect(await seriousViolations(page), 'dark').toEqual([]);
});

test('the popup opens the picture in one new window with no opener', async ({ page, context }) => {
  const publicId = await savedWithPicture(page, context);
  await page.goto(`/tactics/${publicId}/popup`);
  const link = windowLink(page);
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  const opened = context.waitForEvent('page');
  await link.click();
  const picture = await opened;
  await picture.waitForURL((url) => url.pathname === href);
  expect(await picture.evaluate(() => window.opener)).toBeNull();
  expect(context.pages()).toHaveLength(2);
});

test('the popup’s link opens one tab when the window is blocked', async ({ page, context }) => {
  const publicId = await savedWithPicture(page, context);
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.goto(`/tactics/${publicId}/popup`);
  const href = await windowLink(page).getAttribute('href');
  const opened = context.waitForEvent('page');
  await windowLink(page).click();
  const tab = await opened;
  await tab.waitForURL((url) => url.pathname === href);
  expect(context.pages()).toHaveLength(2);
});

test('the preview opens the picture in a new window', async ({ page, context }) => {
  await savedWithPicture(page, context);
  const preview = await openPreview(page);
  const link = windowLink(preview);
  await expect(link).toBeVisible();
  const href = await link.getAttribute('href');
  const opened = context.waitForEvent('page');
  await link.click();
  const picture = await opened;
  // A picture uploaded in this editor goes as its local file (a blob: address).
  await picture.waitForURL((url) => url.href === new URL(href ?? '', page.url()).href);
  expect(await picture.evaluate(() => window.opener)).toBeNull();
});
