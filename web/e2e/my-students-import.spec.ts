import { expect, type Page, type Request, type TestInfo, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { expectFits, seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// 몰루로그에서 가져오기 (direction.md 67.4, 93): the dialog, with Mollulog answered here, never the real
// site. With MOLLU_SCREENSHOTS=1 each state is also taken for the review by eye.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const KEY = 'made-up';
const MOLLULOG = 'https://api.mollulog.net/v1';
const TITLE = '몰루로그에서 가져오기';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization',
};

type Answer = { status?: number; students?: unknown[]; nextCursor?: string | null };

/** Answers Mollulog's two lists by path and query, and gives the reads it got. */
async function serveMollulog(page: Page, answer: (path: string) => Answer): Promise<Request[]> {
  const reads: Request[] = [];
  await page.route('https://api.mollulog.net/**', (route) => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
    reads.push(request);
    const {
      status = 200,
      students = [],
      nextCursor = null,
    } = answer(request.url().slice(MOLLULOG.length));
    return route.fulfill({ status, headers: CORS, json: { students, nextCursor } });
  });
  return reads;
}

const theirs = (studentUid: string, values = {}) => ({
  studentUid,
  tier: 5,
  weaponTier: 0,
  ...values,
});
const dialog = (page: Page) => page.getByRole('dialog', { name: TITLE });
const keyField = (page: Page) => dialog(page).getByRole('textbox', { name: '몰루로그 API 키' });

test('imports by keyboard, with the key sent to Mollulog alone', async ({ page }) => {
  test.setTimeout(60_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  const reads = await serveMollulog(page, (path) => {
    if (path.startsWith('/students'))
      return { students: [{ studentUid: '999999', name: '새 학생' }] };
    return path.includes('cursor=')
      ? { students: [theirs('999999'), theirs('10002', { tier: 3 })] }
      : { students: [theirs('10001', { level: 90, bond: 101 })], nextCursor: 'second' };
  });
  const ours: Request[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith(MOLLULOG)) ours.push(request);
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  const link = page.getByRole('main').getByRole('button', { name: TITLE });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(keyField(page)).toBeFocused();
  await page.keyboard.type(KEY);
  await page.keyboard.press('Enter');

  // Nothing owned yet: two new faces, one unknown.
  const tiles = dialog(page).locator('.mys-import-tiles');
  await expect(tiles).toBeFocused();
  await expect(tiles).toHaveText('0 바뀌는 학생2 새로 추가1 건너뜀');
  await expect(dialog(page).locator('.mys-import-unknown')).toHaveText(
    '우리 사이트에 아직 없는 학생 1명새 학생',
  );
  // A new face shows no values, but its 인연 101 out of range is counted.
  await expect(dialog(page).getByText(/비워 두고/)).toContainText(
    '값 1개는 비워 두고 가져옵니다(위 목록의 「비움」).',
  );
  expect(reads.map((request) => `${request.method()} ${request.url()}`)).toEqual([
    `GET ${MOLLULOG}/me/students?limit=100`,
    `GET ${MOLLULOG}/me/students?limit=100&cursor=second`,
    `GET ${MOLLULOG}/students?limit=100`,
  ]);
  for (const request of reads) {
    const headers = await request.allHeaders();
    expect(headers.authorization).toBe(`Bearer ${KEY}`);
    expect(headers.cookie).toBeUndefined();
    expect(headers.referer).toBeUndefined();
  }

  // Tab order (93.8): 새로 추가 「모두」, then each face.
  await page.keyboard.press('Tab');
  await expect(dialog(page).getByRole('checkbox', { name: '새로 추가 모두' })).toBeFocused();
  await page.keyboard.press('Tab');
  const face = dialog(page).getByRole('checkbox', { name: '동명학생(무장) 가져오기' });
  await expect(face).toBeFocused();
  await page.keyboard.press('Space');
  await expect(face).not.toBeChecked();
  await dialog(page).getByRole('button', { name: '1명 가져오기' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('.toast-text', { hasText: '1명을 가져왔습니다.' })).toBeVisible();
  await expect(link).toBeFocused();

  expect(ours.filter((request) => request.method() === 'PUT')).toHaveLength(1);
  for (const request of ours)
    expect(
      request.url() + JSON.stringify(await request.allHeaders()) + (request.postData() ?? ''),
    ).not.toContain(KEY);
  const kept = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]),
  );
  expect(kept).not.toContain(KEY);

  await page.reload();
  await expect(
    page.getByRole('main').getByRole('button', { name: /^학생10001 ?, ★5$/ }),
  ).toBeVisible();
  // The kept one is not among the owned.
  await expect(page.locator('.mys-count-detail')).toHaveText(/^보유 1 ·/);
  // Opened again the field is empty, and Escape closes it, the focus back on the link.
  await link.click();
  await expect(keyField(page)).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(link).toBeFocused();
});

/** The longest real names (direction.md 43.5, 32.11). */
const LONG_NAMES = [
  '세리나(크리스마스)',
  '하나에(크리스마스)',
  '주리(아르바이트)',
  '미사카 미코토',
];
const FULL = {
  level: 90,
  weaponTier: 4,
  weaponLevel: 60,
  skillEx: 5,
  skillNormal: 10,
  skillEnhanced: 10,
  skillSub: 10,
  equip1: 10,
  equip2: 10,
  equip3: 10,
  equipSpecial: 2,
  abilityHp: 25,
  abilityAtk: 25,
  abilityHeal: 25,
  bond: 100,
};

/** 30 made-up students, every other one owned (91004 with no value), the longest names first. */
async function serveStudents(page: Page): Promise<void> {
  const students = Array.from({ length: 30 }, (_, i) => ({
    id: 91_000 + i,
    name: LONG_NAMES[i] ?? `학생${i}`,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
  }));
  const owned = students
    .filter((_, i) => i % 2 === 0)
    .map(({ id }) => ({
      studentId: id,
      spec: id === 91_004 ? {} : { star: 3, level: 80, skills: { ex: 4 } },
      recruitedOn: '2025-03-01',
      updatedAt: '2026-12-20T00:00:00Z',
    }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({ json: { students: owned } }),
  );
}

/** The names and values of the dialog that are cut, broken or out of it; its buttons in view. */
const brokenLines = (page: Page) =>
  dialog(page).evaluate((window_) => {
    const box = window_.getBoundingClientRect();
    const lines = [
      ...window_.querySelectorAll(
        '.mys-table-name, .mys-import-value, .mys-import-tile-word, .mys-import-unknown > span, .dialog-actions > button',
      ),
    ].filter((line) => {
      // A value holds hidden words for the ear and a tag: its own box says it, one line (a 22px
      // tag at most) inside the window.
      if (line.matches('.mys-import-value')) {
        const value = line.getBoundingClientRect();
        return value.height > 32 || value.left < box.left || value.right > box.right;
      }
      const range = document.createRange();
      range.selectNodeContents(line);
      const text = range.getBoundingClientRect();
      const heights = new Set([...range.getClientRects()].map((each) => Math.round(each.top)));
      // A tile's word stays inside its --fog tile, not only the window.
      const edge = line.matches('.mys-import-tile-word')
        ? (line.parentElement as HTMLElement).getBoundingClientRect()
        : box;
      return heights.size > 1 || text.left < edge.left || text.right > edge.right;
    });
    // A name and what is beside it in its row.
    const over = [...window_.querySelectorAll('.mys-import-list > li')].filter((row) => {
      const name = row.querySelector('.mys-table-name')?.getBoundingClientRect() as DOMRect;
      return [...row.children]
        .slice(1)
        .map((each) => each.getBoundingClientRect())
        .some((each) => each.top < name.bottom && each.bottom > name.top && each.left < name.right);
    });
    const actions = window_.querySelector('.dialog-actions')?.getBoundingClientRect() as DOMRect;
    return {
      lines: [...lines, ...over].map((line) => line.textContent),
      actions: actions.bottom <= Math.min(box.bottom, window.innerHeight),
    };
  });

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1920, 1440, 1280, 800, 390, 360, 320]) {
    // One test per width: all seven in one took most of a 180 s limit.
    test(`the import dialog's states fit and pass axe at ${width} in ${theme}`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(90_000);
      if (theme === 'dark') await applyDarkTheme(page);
      await signUp(page, MEMBER_SUBJECT, '학생회원');
      await serveStudents(page);
      let answer: (path: string) => Answer = () => ({});
      await serveMollulog(page, (path) => answer(path));

      await page.setViewportSize({ width, height: 800 });
      await page.goto('/me/students');
      const main = page.getByRole('main');
      const opener = main.getByRole('button', { name: /^필터 및 정렬/ });
      if (width < 1024) await opener.click();
      const link = page.getByRole('button', { name: TITLE });
      await link.scrollIntoViewIfNeeded();
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
      await shot(page, testInfo, `link-${width}`, theme);
      await link.click();
      const check = async (state: string) => {
        await page.evaluate(() => document.fonts.ready);
        await expectFits(page, width, `${state} in ${theme}`, { axe: false });
        expect.soft(await seriousViolations(page), `${state} at ${width}: axe`).toEqual([]);
        expect
          .soft(await brokenLines(page), `${state} at ${width}`)
          .toEqual({ lines: [], actions: true });
        await shot(page, testInfo, `${state}-${width}`, theme);
      };
      const read = () => dialog(page).getByRole('button', { name: '불러오기' }).click();

      await expect(keyField(page)).toBeFocused();
      await check('key');

      answer = () => ({ status: 401 });
      await keyField(page).fill(KEY);
      await read();
      await expect(dialog(page).getByRole('alert')).toHaveText('키를 확인해 주세요. (HTTP 401)');
      await expect(keyField(page)).toBeFocused();
      await check('wrong-key');

      answer = () => ({ status: 429 });
      await read();
      await expect(dialog(page).getByRole('alert')).toContainText('1분 뒤');
      await check('limit');

      answer = (path) =>
        path.startsWith('/students')
          ? {
              students: LONG_NAMES.map((name, i) => ({
                studentUid: `${92_000 + i}`,
                name: `새 ${name}`,
              })),
            }
          : {
              students: [
                theirs('91000', FULL),
                ...Array.from({ length: 29 }, (_, i) =>
                  // 91002's level does not fit, so ours is cleared with the switch off; 91006's is
                  // lower than ours.
                  theirs(`${91_001 + i}`, {
                    level: i === 1 ? 95 : i === 5 ? 70 : 90,
                    skillEx: 5,
                    bond: 20,
                  }),
                ),
                ...LONG_NAMES.map((_, i) => theirs(`${92_000 + i}`)),
              ],
            };
      await read();
      const tiles = dialog(page).locator('.mys-import-tiles');
      await expect(tiles).toBeFocused();
      await expect(tiles).toHaveText('15 바뀌는 학생15 새로 추가4 건너뜀');
      await check('preview');
      const value = (text: string) => dialog(page).locator('.mys-import-value', { hasText: text });
      // The switch on keeps ours where theirs does not fit: no 「비움」 until it is off.
      await expect(value('비움')).toHaveCount(0);
      // 91002's 95 does not fit and 91006's 70 is lower: both keep ours.
      await expect(value('유지')).toHaveText([
        '레벨 80 → 95, 지금 값 유지',
        '레벨 80 → 70, 지금 값 유지',
      ]);
      await value('80 → 70').scrollIntoViewIfNeeded();
      await check('kept');
      await dialog(page).getByText('값 새로 추가').scrollIntoViewIfNeeded();
      await check('blank');
      const faces = dialog(page).getByRole('list', { name: '새로 추가' });
      await faces.getByRole('checkbox').first().uncheck();
      await faces.scrollIntoViewIfNeeded();
      // 4 a row at 390 (93.1).
      if (width === 390)
        expect(
          await faces.evaluate(
            (list) => getComputedStyle(list).gridTemplateColumns.split(' ').length,
          ),
        ).toBe(4);
      await check('faces');
      await dialog(page).getByRole('checkbox', { name: '낮아지는 값은 지금 값 유지' }).uncheck();
      await expect(value('70 ▼')).toBeVisible();
      await check('switch-off');
      await value('비움').scrollIntoViewIfNeeded();
      await check('cleared');
      await dialog(page).getByRole('button', { name: '더 보기' }).click();
      await dialog(page).getByText('범위를 벗어나 비운 값').scrollIntoViewIfNeeded();
      await check('unknown');
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toBeHidden();
      await expect(width < 1024 ? opener : link).toBeFocused();

      if (width < 1024) await opener.click();
      await link.click();
      answer = () => ({});
      await keyField(page).fill(KEY);
      await read();
      await expect(dialog(page).getByText('바뀌는 학생이 없습니다.')).toBeVisible();
      await check('nothing');
      await dialog(page).getByRole('button', { name: '닫기' }).click();
      await expect(dialog(page)).toBeHidden();
    });
  }
}

async function shot(page: Page, testInfo: TestInfo, name: string, theme: string): Promise<void> {
  if (!process.env.MOLLU_SCREENSHOTS) return;
  await page.screenshot({ path: testInfo.outputPath(`${name}-${theme}.png`) });
}
