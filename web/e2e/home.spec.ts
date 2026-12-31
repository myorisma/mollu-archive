import { expect, type Page, test } from '@playwright/test';
import packageJson from '../package.json' with { type: 'json' };
import { comingSoonScreens } from '../src/siteNav';

test('the screen comes up with the home and the notices', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
  // The h1 is for screen readers only and the notice is the footer's alone (direction.md 79.1).
  await expect(page.getByRole('heading', { level: 1 })).toHaveClass(/visually-hidden/);
  await expect(page.getByRole('banner').getByText('비공식 팬 사이트')).toHaveCount(0);
  await expect(page.getByRole('contentinfo').getByText('비공식 팬 사이트')).toBeVisible();
  await expect(page.getByRole('main').getByText('비공식 팬 사이트')).toHaveCount(0);
  await expect(
    page.getByRole('contentinfo').getByRole('link', { name: '참고 자료' }),
  ).toHaveAttribute('href', '/references');
  await expect(page.getByRole('contentinfo').getByText('SchaleDB')).toHaveCount(0);

  // The home of design 62: 지금 진행 중 and its panels; no server status and no write button
  // (direction.md 5.9). With no schedule on the test server, its only links are the 공식 링크, the
  // 몰루 아카이브 소식 panel's and 업데이트 소식's two 공지 게시판 (71.5).
  await expect(page.getByTestId('health')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
    /^지금 진행 중/,
  );
  await expect(page.locator('.home-links a')).toHaveCount(8);
  await expect(page.locator('.home-updates a')).toHaveCount(2);
  await expect(
    page.getByRole('main').locator('a:not(.home-links a, .home-news a, .home-updates a)'),
  ).toHaveCount(0);

  // The real 401 of GET /api/v1/me makes the account place offer the login popup (5.1a).
  const login = page.locator('.frame-side').getByRole('button', { name: '로그인' });
  await expect(login).toHaveAttribute('aria-haspopup', 'dialog');
  await login.click();
  await expect(page.getByRole('dialog', { name: '로그인' })).toBeVisible();
});

test('the home links the three newest 몰루 아카이브 소식 entries, and the first one is a headed notice on /news', async ({
  page,
}) => {
  const title = '몰루 아카이브에서 할 수 있는 것';
  for (const width of [375, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
    // Newer entries push the first one off the three home lines, so check the lines' shape only.
    const lines = page
      .getByRole('region', { name: '몰루 아카이브 소식' })
      .getByRole('list')
      .getByRole('link');
    await expect(lines).toHaveCount(3);
    for (const href of await lines.evaluateAll((links) =>
      links.map((link) => link.getAttribute('href')),
    )) {
      expect(href).toMatch(/^\/news#\d{4}-\d{2}-\d{2}-/);
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  }

  await page.goto('/news');
  await expect(page).toHaveTitle('몰루 아카이브 소식 · 몰루 아카이브');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브 소식');
  const entry = page.getByRole('region', { name: title });
  await expect(entry.getByRole('heading', { level: 3 })).toHaveText([
    '둘러보기',
    '로그인하면',
    '준비 중이에요',
  ]);
  await expect(entry.getByRole('listitem')).toHaveCount(8);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});

test('the references page names the data source and links the font license', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: '참고 자료' }).click();

  await expect(page).toHaveURL(/\/references$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('참고 자료');
  const main = page.getByRole('main');
  await expect(
    main.getByText('학생·보스·일정·이벤트 등 게임 정보 전반과 학생 그림, 아이콘'),
  ).toBeVisible();
  await expect(main.getByRole('link', { name: 'SchaleDB' })).toHaveAttribute(
    'href',
    'https://schaledb.com/',
  );
  await expect(main.getByRole('link', { name: '폰트 라이선스' })).toHaveAttribute(
    'href',
    '/licenses/fonts.txt',
  );
  await expect(main.locator('a[href*="arca.live"], a[href*="namu.wiki"]')).toHaveCount(0);
  await expect(main.locator('a[href="/licenses/javascript.txt"]')).toHaveCount(0);
});

// MIT asks that the copyright and permission notice go with every copy. Vite writes the file from
// the packages it bundled (build.license in vite.config.ts).
test('the notices of the bundled libraries are served beside the font license', async ({
  request,
}) => {
  const response = await request.get('/licenses/javascript.txt');

  expect(response.status()).toBe(200);
  expect(response.headers()['content-type'].toLowerCase().replace(/\s/g, '')).toBe(
    'text/plain;charset=utf-8',
  );
  // One section a package: "## name - version (license)", then the package's license file.
  const [, ...sections] = (await response.text()).split(/^## /m);
  const titles = sections.map((section) => section.split('\n', 1)[0]);
  for (const [name, version] of Object.entries(packageJson.dependencies)) {
    expect(
      titles.some((title) => title.startsWith(`${name} - ${version} (`)),
      `${name} ${version}`,
    ).toBe(true);
  }
  for (const section of sections) {
    // The font package ships no license file here: fonts.txt carries its whole license.
    if (section.startsWith('pretendard ')) continue;
    expect(section, section.split('\n', 1)[0]).toContain('Permission is hereby granted');
  }
});

test('an asset address without a file is 404, not the screen', async ({ request }) => {
  for (const path of ['/images/students/icon/90001-000000000000.webp', '/images/foo']) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(404);
    expect(await response.text(), path).not.toContain('<html');
  }
});

test('the base data apis answer as json', async ({ request }) => {
  for (const path of [
    '/api/v1/students',
    '/api/v1/bosses',
    '/api/v1/seasons?content=total_assault',
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()['content-type'], path).toContain('application/json');
  }

  const bad = await request.get('/api/v1/seasons?content=x');
  expect(bad.status()).toBe(400);
  expect(bad.headers()['content-type']).toContain('application/problem+json');
});

// The server answers 404 with the screen's page for an address not in its table of screens (plan
// 2026-12-31-search-opening, section 2); the screen sends it home with a notice (spec 7).
// (/tactics/abc is the read screen and /tactics/abc/edit the editor: this address is neither.) The
// old /login, /signup and /bookmarks go the same way.
for (const path of ['/tactics/abc/edit/more', '/login', '/signup', '/bookmarks']) {
  test(`${path} opened directly goes home with "없는 주소라 홈으로 왔어요"`, async ({ page }) => {
    const response = await page.goto(path);

    expect(response?.status()).toBe(404);
    await expect(page).toHaveURL('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
    await expect(
      page.getByRole('status').filter({ hasText: '없는 주소라 홈으로 왔어요' }),
    ).toBeVisible();
  });
}

test('a member page opened by a guest goes home with "로그인하면 볼 수 있는 페이지예요"', async ({
  page,
}) => {
  await page.goto('/me/tactics');

  await expect(page).toHaveURL('/');
  const notice = page.locator('.home-alert');
  await expect(notice).toContainText('로그인하면 볼 수 있는 페이지예요');
  await notice.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('dialog', { name: '로그인' })).toBeVisible();
});

// The sample 준비 중 page is one that stays so (direction.md 89.10): a member's, so the account's
// answer says a member (its screen asks nothing else).
const SOON_PAGE = '/me/raids';
const SOON_LABEL = comingSoonScreens().find((each) => each.item.href === SOON_PAGE)?.item.label;

async function openSoonPage(page: Page) {
  await page.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        displayName: '테스트선생',
        role: 'member',
        joinedAt: '2026-11-27T01:00:00Z',
        identities: [{ provider: 'google' }],
        namecardBackground: 'sky',
        namecardLineMode: 'official',
      },
    }),
  );
  await page.goto(SOON_PAGE);
}

test('a 준비 중 page shows its name and one line at its own address', async ({ page }) => {
  await openSoonPage(page);

  await expect(page.getByRole('heading', { level: 1 })).toHaveText(SOON_LABEL ?? '');
  await expect(page.getByRole('main').getByText('이 화면은 준비 중입니다.')).toBeVisible();
  await expect(page).toHaveTitle(`${SOON_LABEL} · 몰루 아카이브`);
});

// The 준비 중 clip (spec 11.1, direction.md 5.1a). The run uploads none, so the addresses are made up
// here: a 1×1 PNG stands in for the poster; no clip file is in the repository.
const SOON = '/images/ui/coming-soon/';
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

async function soonIcons(page: Page, comingSoon: { video: string | null; poster: string | null }) {
  await page.route('**/api/v1/icons', async (route) => {
    const icons = await (await route.fetch()).json();
    await route.fulfill({ json: { ...icons, comingSoon } });
  });
  await page.route(`**${SOON}*.png`, (route) =>
    route.fulfill({ contentType: 'image/png', body: PIXEL }),
  );
  await page.route(`**${SOON}missing-*.mp4`, (route) => route.fulfill({ status: 404, body: '' }));
}

test('a 준비 중 page without the clip file is text only', async ({ page }) => {
  await soonIcons(page, { video: `${SOON}missing-0123456789ab.mp4`, poster: null });
  await openSoonPage(page);

  await expect(page.getByRole('main').getByText('이 화면은 준비 중입니다.')).toBeVisible();
  await expect(page.locator('.soon-plate')).toHaveCount(0);
});

test('under reduced motion the 준비 중 page shows the still beside the line, 100px on its plate', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await soonIcons(page, {
    video: `${SOON}missing-0123456789ab.mp4`,
    poster: `${SOON}soon-poster-0123456789ab.png`,
  });
  await openSoonPage(page);

  const plate = page.locator('.soon-plate');
  await expect(plate.locator('img')).toHaveAttribute('alt', '');
  await expect(page.locator('video')).toHaveCount(0);
  const still = await plate.locator('img').boundingBox();
  const box = await plate.boundingBox();
  const line = await page.getByRole('main').getByText('이 화면은 준비 중입니다.').boundingBox();
  expect([still?.width, still?.height, box?.width, box?.height]).toEqual([100, 100, 114, 114]);
  // Beside the line, clip first.
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThan(line?.x ?? 0);
  expect(line?.y ?? 0).toBeLessThan((box?.y ?? 0) + (box?.height ?? 0));
});

// The API is an allow-list: an address that is not on it is closed (401 for a visitor).
test('an unknown api address is 401 as json', async ({ request }) => {
  const response = await request.get('/api/v1/nothing');

  expect(response.status()).toBe(401);
  expect(response.headers()['content-type']).toContain('application/problem+json');
  expect((await response.json()).code).toBe('unauthenticated');
});

// The link preview card (src/linkPreview.test.ts checks the tags against the file in public/). A
// screen address gets index.html, tags included, and the image is its own file at the site.
test('every address carries the link preview, and its image is served as a PNG', async ({
  page,
  request,
}) => {
  await page.goto('/references');
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    'https://mollu-archive.app/og.png',
  );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
    'content',
    'summary_large_image',
  );

  const response = await request.get('/og.png');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toBe('image/png');
  const bytes = await response.body();
  expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([1200, 630]);
});

// The halo favicon F1 and the top bar color of a phone browser (direction.md 2.6, 5.1). The icons
// are in public/ under fixed names: each one is its file, never the screen that a missing file
// would not get either, and the browser checks it with the server every time.
test('the page links the favicons, and each one is served as its own type', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#FFFFFF');
  const links = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((elements) =>
      elements.map((element) => ({
        rel: element.getAttribute('rel'),
        href: element.getAttribute('href'),
        type: element.getAttribute('type'),
        sizes: element.getAttribute('sizes'),
      })),
    );
  // The dark icon F3 is linked by the theme switch of step 7, not here.
  expect(links).toEqual([
    { rel: 'icon', href: '/favicon-32.png', type: 'image/png', sizes: '32x32' },
    { rel: 'icon', href: '/favicon-light.svg', type: 'image/svg+xml', sizes: null },
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', type: null, sizes: null },
  ]);

  for (const [path, type] of [
    ['/favicon-32.png', 'image/png'],
    ['/favicon-light.svg', 'image/svg+xml'],
    ['/favicon-dark.svg', 'image/svg+xml'],
    ['/apple-touch-icon.png', 'image/png'],
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()['content-type'], path).toBe(type);
    expect(response.headers()['cache-control'], path).toBe('no-cache');
    expect(await response.text(), path).not.toContain('<html');
  }
});
