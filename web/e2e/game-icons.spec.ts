import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { uiIconKey } from './global-setup';
import { READ_EXAMPLE_ID, readPath } from './tactics';
import { e2eAssetsFolder } from './test-database';

// The UI icons (step 11d, direction.md 2.5). The run's asset folder has a 1×1 PNG for each
// row of ui_icons (global-setup.ts), as the copy and fill commands would leave them.

test('the icons api names every picture, and a picture is served as png', async ({ request }) => {
  const response = await request.get('/api/v1/icons');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({
    terrain: {
      street: `/images/${uiIconKey('terrain', 'street')}`,
      outdoor: `/images/${uiIconKey('terrain', 'outdoor')}`,
      indoor: `/images/${uiIconKey('terrain', 'indoor')}`,
    },
    type: {
      attack: `/images/${uiIconKey('type', 'attack')}`,
      defense: `/images/${uiIconKey('type', 'defense')}`,
    },
    role: {
      striker: `/images/${uiIconKey('class', 'striker')}`,
      special: `/images/${uiIconKey('class', 'special')}`,
    },
    // The run uploads no card, undo, heart or hand picture (direction.md 27), and the start skill has none yet.
    spec: { star: null, weaponStar: null },
    startSkill: { button: null, frameHand: null, frameNext: null },
    tacticRole: { dealer: null, tanker: null, healer: null, supporter: null, vehicle: null },
    card: { roleTab: null, assist: null, digits: null, ground: null },
    common: { undo: null, heart: null },
    block: { manualControl: null },
    button: { subPattern: null, okPattern: null, finalPattern: null, dangerPattern: null },
    comingSoon: { video: null, poster: null },
    gacha: { pickup: null, new: null, first: null },
    // The run's students have no school yet, and no emblem row is filled.
    school: {},
    giftGrade: { best: null, love: null, like: null },
    terrainAptitude: { d: null, c: null, b: null, a: null, s: null, ss: null },
    // The 스택 help picture has four fixed keys and no row (spec 11.1), so it always has an address.
    stackHelp: {
      normal: '/images/ui/stack-help/normal.png',
      limited: '/images/ui/stack-help/limited.png',
      normalNarrow: '/images/ui/stack-help/normal-narrow.png',
      limitedNarrow: '/images/ui/stack-help/limited-narrow.png',
    },
  });

  const picture = await request.get(`/images/${uiIconKey('terrain', 'street')}`);
  expect(picture.status()).toBe(200);
  expect(picture.headers()['content-type']).toBe('image/png');
  expect((await picture.body()).subarray(1, 4).toString('ascii')).toBe('PNG');
});

test('the read screen draws the terrain, type and class pictures as masks', async ({ page }) => {
  await page.goto(readPath(READ_EXAMPLE_ID));
  // Line 3 of the head band (direction.md 5.10c).
  const meta = page.locator('.read-band .ig-meta');
  await expect(meta).toContainText('시가지');
  await expect(meta).toContainText('특수');

  const terrain = meta.locator('.terrain-icon');
  await expect(terrain).toHaveCount(1);
  await expect(terrain).toHaveAttribute('aria-hidden', 'true');
  const mask = await terrain.evaluate((node) => {
    const style = getComputedStyle(node);
    return style.maskImage || style.getPropertyValue('-webkit-mask-image');
  });
  expect(mask).toContain(uiIconKey('terrain', 'street'));
  // The boss's 방어 타입, the shield, then its 공격 타입 at Insane, the sword, each in its type
  // color, as on the board card (direction.md 64.1, 64.2): 특수 and 신비 are both blue.
  const types = meta.locator('.ig-type .type-icon.type-blue');
  await expect(types).toHaveCount(2);
  const masks = await types.evaluateAll((nodes) =>
    nodes.map((node) => {
      const style = getComputedStyle(node);
      return style.maskImage || style.getPropertyValue('-webkit-mask-image');
    }),
  );
  expect(masks[0]).toContain(uiIconKey('type', 'defense'));
  expect(masks[1]).toContain(uiIconKey('type', 'attack'));

  // The class lettering takes the place of the striker and special words, read by its name.
  const panel = page.getByRole('tabpanel');
  await expect(panel.getByRole('img', { name: '스트라이커' })).toBeVisible();
  await expect(panel.getByRole('img', { name: '스페셜' })).toBeVisible();
  await expect(panel.getByRole('list', { name: '스트라이커' })).toBeVisible();
});

test('with no card pictures a formation card draws its CSS star, text digit, letters and "A" box', async ({
  page,
}) => {
  await page.goto(readPath(READ_EXAMPLE_ID));
  const panel = page.getByRole('tabpanel');
  await expect(panel.locator('.fcard').first()).toBeVisible();

  await expect(
    panel.locator(
      '.fcard-stars.has-sprite, .fcard-digit-img, .fcard-role.has-tab, .fcard-role-icon, .fcard-assist.is-sprite',
    ),
  ).toHaveCount(0);
  // 5성, 전무 3성: the one star is the weapon's, with its digit in text.
  const star = panel.locator('.fcard-star.is-weapon').first();
  await expect(star.locator('.fcard-digit')).toHaveText('3');
  await expect(star.locator('.fcard-digit')).toBeVisible();
  const role = panel.locator('.fcard-role').first();
  await expect(role).toHaveText(/^(딜|탱|힐|서|TS)$/);
  await expect(role).toBeVisible();
  const assist = panel.getByRole('img', { name: '조력자' });
  await expect(assist).toHaveText('A');
  await expect(assist).toBeVisible();
});

test("on a phone the card star keeps the game's share of the card, its digit half of it, clear of the tab and badge", async ({
  page,
}) => {
  // direction.md 29.3: the run has no card pictures, so the api's card slots are given the run's
  // striker picture (any picture that loads draws the sprites).
  await page.setViewportSize({ width: 390, height: 844 });
  const picture = `/images/${uiIconKey('class', 'striker')}`;
  await page.route('**/api/v1/icons', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.spec = { star: picture, weaponStar: picture };
    body.card = { ...body.card, roleTab: picture, assist: picture, digits: picture };
    await route.fulfill({ response, json: body });
  });
  await page.goto(readPath(READ_EXAMPLE_ID));
  const panel = page.getByRole('tabpanel');
  // The example's starred card and its assist card are two cards: each box is taken from its own
  // card's corner, so the three can be laid on one card.
  const starred = panel
    .locator('.fcard')
    .filter({ has: page.locator('.fcard-stars') })
    .first();
  const assisted = panel
    .locator('.fcard')
    .filter({ has: page.locator('.fcard-assist') })
    .first();
  await expect(starred.locator('.fcard-digit-img')).toBeVisible();
  await expect(assisted.locator('.fcard-assist')).toBeVisible();

  type Box = { x: number; y: number; width: number; height: number };
  const box = async (card: typeof starred, selector: string): Promise<Box> => {
    const corner = await card.locator('.fcard-card').boundingBox();
    const found = await card.locator(selector).first().boundingBox();
    if (corner === null || found === null) throw new Error(`${selector} is not drawn`);
    return { ...found, x: found.x - corner.x, y: found.y - corner.y };
  };
  // direction.md 38.4: the star is the game's share of the card at every width, 25.9% by 26.7%
  // of the box inside the rim, with no phone floor. Computed sizes, as the card is skewed.
  const share = await starred.evaluate((card) => {
    const inner = card.querySelector('.fcard-card');
    const stars = card.querySelector('.fcard-stars.has-sprite');
    if (inner === null || stars === null) throw new Error('the star is not drawn');
    const probe = document.createElement('span');
    probe.style.cssText = 'position: absolute; width: 100cqw; height: 100cqh; visibility: hidden';
    inner.append(probe);
    const px = (node: Element, name: 'width' | 'height') =>
      Number.parseFloat(getComputedStyle(node)[name]);
    const sizes = {
      width: px(stars, 'width') / px(probe, 'width'),
      height: px(stars, 'height') / px(probe, 'height'),
    };
    probe.remove();
    return sizes;
  });
  expect(share.width).toBeCloseTo(0.259, 2);
  expect(share.height).toBeCloseTo(0.267, 2);
  const star = await box(starred, '.fcard-star.is-sprite');
  const digit = await box(starred, '.fcard-digit-img');
  // 62% of the star's height (direction.md 29.3 "Bigger digit").
  expect(digit.height).toBeCloseTo(star.height * 0.62, 0);
  // The digit's centre: 54% from the star's top (the star is upright).
  expect(digit.y + digit.height / 2 - star.y).toBeCloseTo(star.height * 0.54, 0);

  const apart = (a: Box, b: Box) =>
    a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  const role = await box(starred, '.fcard-role');
  const assist = await box(assisted, '.fcard-assist');
  expect(apart(star, role)).toBe(true);
  expect(apart(star, assist)).toBe(true);
  expect(apart(role, assist)).toBe(true);
});

test('a picture whose file is gone gives way to the name', async ({ page }) => {
  // The api still names the striker lettering (a key left in ui_icons), but its file answers 404,
  // as when the store lost it.
  const striker = `/images/${uiIconKey('class', 'striker')}`;
  await page.route(`**${striker}`, (route) => route.fulfill({ status: 404, body: '' }));
  await page.goto(readPath(READ_EXAMPLE_ID));

  const panel = page.getByRole('tabpanel');
  await expect(panel.getByRole('img', { name: '스페셜' })).toBeVisible();
  await expect(panel.getByRole('img', { name: '스트라이커' })).toHaveCount(0);
  await expect(panel.locator('.fgroup-head').first()).toHaveText('스트라이커');
  await expect(panel.getByRole('list', { name: '스트라이커' })).toBeVisible();
});

// In production the pictures come from the asset CDN, another origin, and browsers fetch
// mask-image in CORS mode. A small server on another origin (127.0.0.1, the page is on localhost)
// serves the run's pictures under /cors/ with Access-Control-Allow-Origin, as the CDN's response
// headers policy does, and under /plain/ without it.
test.describe('pictures from another origin', () => {
  let server: Server;
  let origin = '';
  /** Each picture request the server saw, with whether it carried an Origin header. */
  let seen: { path: string; withOrigin: boolean }[] = [];

  test.beforeAll(async ({ baseURL }) => {
    server = createServer((request, response) => {
      const path = new URL(request.url ?? '/', 'http://x').pathname;
      seen.push({ path, withOrigin: request.headers.origin !== undefined });
      const match = /^\/(cors|plain)\/(?:pattern\/)?(ui\/[a-z]+\/[a-z0-9-]+\.png)$/.exec(path);
      if (!match) {
        response.writeHead(404).end();
        return;
      }
      const headers: Record<string, string> = { 'Content-Type': 'image/png' };
      if (match[1] === 'cors')
        headers['Access-Control-Allow-Origin'] = new URL(baseURL ?? '').origin;
      response.writeHead(200, headers);
      response.end(readFileSync(join(e2eAssetsFolder(), 'objects', ...match[2].split('/'))));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  /** Opens the read screen with every picture address moved to [base]. */
  async function openWithPicturesAt(page: Page, base: string) {
    await page.route('**/api/v1/icons', async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replaceAll('"/images/', `"${base}/`);
      await route.fulfill({ response, body });
    });
    await page.goto(readPath(READ_EXAMPLE_ID));
  }

  test('without cors headers the names stay', async ({ page }) => {
    await openWithPicturesAt(page, `${origin}/plain`);

    const panel = page.getByRole('tabpanel');
    await expect(panel.locator('.fgroup-head').first()).toHaveText('스트라이커');
    await expect(panel.getByRole('img', { name: '스트라이커' })).toHaveCount(0);
    await expect(page.locator('.read-band .ig-meta .terrain-icon')).toHaveCount(0);
    await expect(page.locator('.read-band .ig-meta')).toContainText('시가지');
  });

  test('with cors headers the masks stay and the picture can be read', async ({ page }) => {
    await openWithPicturesAt(page, `${origin}/cors`);

    const striker = `${origin}/cors/${uiIconKey('class', 'striker')}`;
    // The same CORS request the mask and the check make: it loads.
    const loads = await page.evaluate(
      (url) =>
        new Promise<boolean>((resolve) => {
          const image = new Image();
          image.crossOrigin = 'anonymous';
          image.onload = () => resolve(true);
          image.onerror = () => resolve(false);
          image.src = url;
        }),
      striker,
    );
    expect(loads).toBe(true);
    const panel = page.getByRole('tabpanel');
    await expect(panel.getByRole('img', { name: '스트라이커' })).toBeVisible();
    await expect(page.locator('.read-band .ig-meta .terrain-icon')).toHaveCount(1);
  });

  // The CDN answers per Origin (Vary: Origin), so a file asked for with and without one is two
  // cache entries, checked again (304) on every visit. A background is never asked for in CORS
  // mode, so its check must not be either; a mask always is.
  test('a background is asked for without an Origin, a mask with one', async ({ page }) => {
    // The button pattern gets its own path, so no mask on the screen asks for the same file.
    const patternPath = `/cors/pattern/${uiIconKey('type', 'attack')}`;
    const pattern = origin + patternPath;
    await page.route('**/api/v1/icons', async (route) => {
      const response = await route.fetch();
      const text = (await response.text()).replaceAll('"/images/', `"${origin}/cors/`);
      const icons = JSON.parse(text);
      icons.button = {
        subPattern: pattern,
        okPattern: pattern,
        finalPattern: pattern,
        dangerPattern: pattern,
      };
      await route.fulfill({ response, json: icons });
    });
    seen = [];
    await page.goto(readPath(READ_EXAMPLE_ID));

    await expect(page.locator('.ig-sub.has-art').first()).toBeVisible();
    await expect(page.getByRole('tabpanel').getByRole('img', { name: '스트라이커' })).toBeVisible();
    const origins = (path: string) =>
      new Set(seen.filter((each) => each.path === path).map((each) => each.withOrigin));
    await expect.poll(() => origins(patternPath).size).toBeGreaterThan(0);
    expect(origins(patternPath)).toEqual(new Set([false]));
    expect(origins(`/cors/${uiIconKey('class', 'striker')}`)).toEqual(new Set([true]));
  });
});
