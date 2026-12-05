import { expect, test } from '@playwright/test';
import packageJson from '../package.json' with { type: 'json' };

test('the screen comes up with the home and the notices', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
  // At the bottom of every screen, and on the home as its guide (direction.md 5.7); never on top.
  await expect(page.getByRole('banner').getByText('비공식 팬 사이트')).toHaveCount(0);
  await expect(page.getByRole('contentinfo').getByText('비공식 팬 사이트')).toBeVisible();
  await expect(page.getByRole('main').getByText('비공식 팬 사이트')).toBeVisible();
  await expect(
    page.getByRole('contentinfo').getByRole('link', { name: '참고 자료' }),
  ).toHaveAttribute('href', '/references');
  await expect(page.getByRole('contentinfo').getByText('SchaleDB')).toHaveCount(0);

  // The home is a short guide for now (direction.md 5.7, spec 14 item 68): no server status, no
  // write button, no recent tactics and no bosses (e2e/list.spec.ts).
  await expect(page.getByTestId('health')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveCount(0);

  // The real 401 of GET /api/v1/me makes the account place offer the login popup (5.1a).
  const login = page.locator('nav.sidebar').getByRole('button', { name: '로그인' });
  await expect(login).toHaveAttribute('aria-haspopup', 'dialog');
  await login.click();
  await expect(page.getByRole('dialog', { name: '로그인' })).toBeVisible();
});

test('the references page names the data source and links the font license', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: '참고 자료' }).click();

  await expect(page).toHaveURL(/\/references$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('참고 자료');
  const main = page.getByRole('main');
  await expect(
    main.getByText(
      '학생·보스·시즌·일정 정보와 학생 아이콘·상반신 이미지, 지형·타입 아이콘: SchaleDB',
    ),
  ).toBeVisible();
  await expect(main.getByRole('link', { name: 'SchaleDB' })).toHaveAttribute(
    'href',
    'https://schaledb.com/',
  );
  await expect(main.getByRole('link', { name: '폰트 라이선스' })).toHaveAttribute(
    'href',
    '/licenses/fonts.txt',
  );
  await expect(page.getByText('분류 글자 그림')).toHaveCount(0);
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

// The server answers the screen for any screen address; the screen sends one it does not serve
// home with a notice (spec 7). (/tactics/abc is the read screen and /tactics/abc/edit the editor:
// this address is neither.) The old /login, /signup and /bookmarks go the same way.
for (const path of ['/tactics/abc/edit/more', '/login', '/signup', '/bookmarks']) {
  test(`${path} opened directly goes home with "없는 주소라 홈으로 왔어요"`, async ({ page }) => {
    const response = await page.goto(path);

    expect(response?.status()).toBe(200);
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

test('a 준비 중 page shows its name and one line at its own address', async ({ page }) => {
  await page.goto('/coupons');

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('쿠폰');
  await expect(page.getByRole('main').getByText('이 화면은 준비 중입니다.')).toBeVisible();
  await expect(page).toHaveTitle('쿠폰 · 몰루 아카이브');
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
