import { join } from 'node:path';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { csrfToken, MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { whiteBossArt, wordsUnder45 } from './contrast';
import {
  createTactic,
  expectFits,
  expectPreviewFacesFill,
  findStudent,
  hideAriaReflection,
  openEditor,
  pickerSearch,
  SMALL_DOCUMENT,
  type TacticFields,
} from './editor';
import { inkAboveOnWholePixel } from './ink';
import { READ_BOSS, waitFilterReady } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// Step 11's list screens in the browser (plan step 11; direction.md 5.1a, 5.7, 5.9): the
// home's short guide, the list with its conditions in the address and its 작성, and its
// "좋아요한 택틱" filter. Each test makes its own public tactics as its member, which resetAccounts()
// takes away with them; the seeded tactics are link-shared and not in the list.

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

type Box = { x: number; y: number; width: number; height: number };

const FIRST = '첫째 공개 택틱';
const SECOND = '둘째 공개 택틱';

/** The first tactic: SMALL_DOCUMENT (10001, 9001, 20001), insane. */
const FIRST_FIELDS: TacticFields = { title: FIRST, document: SMALL_DOCUMENT };

/** The second: another party (10002, 20002) and hardcore. */
const SECOND_FIELDS = {
  title: SECOND,
  difficulty: 'hardcore',
  document: {
    schemaVersion: 2,
    parties: [
      {
        members: [
          { slot: 'striker1', studentId: 10002, assist: false },
          { slot: 'special1', studentId: 20002, assist: false },
        ],
        startSkills: [],
        startHp: { bars: 111, man: 1000 },
        steps: [],
      },
    ],
  },
} as TacticFields;

/** Where the screenshots go when the run names a folder (LT_SHOTS); none are taken without it. */
async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.LT_SHOTS;
  if (!folder || test.info().project.name !== 'chromium') return;
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: join(folder, `${name}.png`), fullPage: true });
}

async function send(
  context: BrowserContext,
  page: Page,
  method: 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  data?: unknown,
): Promise<void> {
  const headers = { 'X-XSRF-TOKEN': await csrfToken(context, page) };
  const answer = await page.request.fetch(path, { method, headers, data });
  expect(answer.status(), `${method} ${path}: ${await answer.text()}`).toBe(200);
}

/**
 * The member's two public tactics, the first published first and liked, so the newest order and
 * the likes order differ. Returns their ids, first and second.
 */
async function twoPublic(context: BrowserContext, page: Page): Promise<[string, string]> {
  const first = await createTactic(context, page, FIRST_FIELDS);
  const second = await createTactic(context, page, SECOND_FIELDS);
  for (const id of [first, second]) {
    await send(context, page, 'PATCH', `/api/v1/tactics/${id}/visibility`, {
      visibility: 'public',
    });
  }
  await send(context, page, 'PUT', `/api/v1/tactics/${first}/like`);
  return [first, second];
}

/** The list's My tactics cards (5.9), the liked filter's too. */
const listOf = (page: Page) => page.locator('main .board-list');

async function expectTitles(page: Page, titles: string[]): Promise<void> {
  await expect(listOf(page)).not.toHaveAttribute('aria-busy', 'true');
  await expect(listOf(page).getByRole('heading', { level: 2 })).toHaveText(titles);
}

/** Presses [button] by the keyboard: the focus on it, then Enter. */
async function pressByKeyboard(page: Page, button: Locator): Promise<void> {
  await button.focus();
  await page.keyboard.press('Enter');
}

test('writing starts from the 작성 of the list, for a member only; the home is a short guide', async ({
  page,
  browser,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');

  // The home (direction.md 5.7, 62): it has links now, but no way to write and no tactics.
  await page.goto('/');
  const home = page.getByRole('main');
  await expect(home.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
  // The content starts with 지금 진행 중; the notice is the footer's alone (direction.md 79.1).
  await expect(home.locator('.home-ongoing-head')).toBeVisible();
  await expect(page.getByRole('contentinfo').getByText(/비공식 팬 사이트입니다/)).toBeVisible();
  await expect(page.getByRole('region', { name: '최근 공개 택틱' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '택틱 쓰기' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '새 택틱' })).toHaveCount(0);
  await expect(home.locator('a[href^="/tactics/new"]')).toHaveCount(0);

  // The sidebar's 택틱 leads to the list, whose 작성 leads to the 보스 정보 screen (5.9).
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('.frame-side').getByRole('link', { name: '택틱', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('택틱 목록');
  const write = page.getByRole('main').getByRole('link', { name: '작성' });
  await expect(write).toHaveAttribute('href', '/tactics/new');
  // On the h1's line, at its end.
  const [heading, button] = await Promise.all([
    page.getByRole('heading', { level: 1 }).boundingBox(),
    write.boundingBox(),
  ]);
  if (!heading || !button) throw new Error('the header row is not drawn');
  expect(button.x).toBeGreaterThan(heading.x + heading.width);
  expect(button.height).toBeGreaterThanOrEqual(44);
  await write.click();
  await expect(page).toHaveURL('/tactics/new');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  // A visitor sees the list but no 작성, nor the items of 나의 집무실 (5.1a, 5.9).
  const visitor = await browser.newPage();
  await visitor.goto('/tactics');
  await expect(
    visitor.locator('.frame-side').getByRole('button', { name: '로그인' }),
  ).toBeVisible();
  await expect(visitor.getByRole('heading', { level: 1 })).toHaveText('택틱 목록');
  await expect(visitor.getByRole('link', { name: '작성' })).toHaveCount(0);
  await expect(visitor.getByRole('button', { name: '좋아요한 택틱' })).toHaveCount(0);
  for (const name of ['새 택틱', '내 택틱', '내 정보']) {
    await expect(visitor.getByRole('link', { name, exact: true })).toHaveCount(0);
  }
  await visitor.close();
});

test('the list filters and sorts by keyboard, the conditions in the address', async ({
  page,
  context,
}) => {
  test.setTimeout(2 * 60_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await twoPublic(context, page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tactics');
  await waitFilterReady(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('택틱 목록');
  await expect(page.locator('.list-count')).toHaveText('2개');
  await expectTitles(page, [SECOND, FIRST]);
  // The My tactics card (5.8, 5.9): the like mark, no author and no date, and the boss line, the
  // party count and party 1 as on My tactics. The member liked the first one: its heart is in
  // color and the mark says so; the other's heart is gray (5.9 "Liked and not liked").
  const cards = page.locator('main .board-list > li.mine-item');
  await expect(cards.locator('.mine-likes')).toHaveText(['좋아요 0', '좋아요 1, 내가 누름']);
  await expect(cards.locator('.mine-likes.is-liked')).toHaveText(['좋아요 1, 내가 누름']);
  await expect(cards.getByRole('button')).toHaveCount(0);
  // The run has no heart picture: the drawn heart, pink when liked, gray when not; the count
  // keeps the row's white in both.
  const heartColor = (index: number) =>
    cards
      .nth(index)
      .locator('.mine-likes .react-icon')
      .evaluate((icon) => getComputedStyle(icon).color);
  expect(await heartColor(0)).not.toBe(await heartColor(1));
  const inkOf = (index: number) =>
    cards
      .nth(index)
      .locator('.mine-likes')
      .evaluate((mark) => getComputedStyle(mark).color);
  expect(await inkOf(0)).toBe(await inkOf(1));
  // The mark ends line 3, after the 방어 타입 or the score, on the row's line, with no plate (5.9
  // "Like mark place", option A); the party 1 preview has no "+N" beside it.
  for (const index of [0, 1]) {
    const meta = cards.nth(index).locator('.ig-meta');
    await expect(meta.locator(':scope > *').last()).toHaveClass(/mine-likes/);
    await expect(cards.nth(index).locator('.ig-party .mine-likes')).toHaveCount(0);
    const where = await meta.locator('.ig-where').boundingBox();
    const mark = await meta.locator('.mine-likes').boundingBox();
    expect(where && mark).toBeTruthy();
    if (where && mark) {
      expect(Math.abs(where.y + where.height / 2 - (mark.y + mark.height / 2))).toBeLessThan(2);
      expect(mark.x).toBeGreaterThan(where.x + where.width);
    }
    expect(
      await meta.locator('.mine-likes').evaluate((mark) => getComputedStyle(mark).backgroundColor),
    ).toBe('rgba(0, 0, 0, 0)');
    await expect(cards.nth(index).locator('.mine-party')).not.toContainText('+');
  }
  // A visitor sees every heart gray, and no "내가 누름".
  const visitor = await context.browser()?.newPage();
  if (!visitor) throw new Error('no browser');
  await visitor.goto('/tactics');
  await waitFilterReady(visitor);
  await expect(visitor.locator('main .board-list .mine-likes')).toHaveText([
    '좋아요 0',
    '좋아요 1',
  ]);
  await expect(visitor.locator('.mine-likes.is-liked')).toHaveCount(0);
  await visitor.close();
  await expect(listOf(page)).not.toContainText('작성자');
  await expect(cards.locator('time')).toHaveCount(0);
  await expect(cards.nth(1).locator('.ig-top .pc')).toHaveText('1 파티');
  await expect(cards.nth(1).locator('.ig-party .fboard')).toBeVisible();
  await expect(cards.first().getByRole('link')).toHaveAttribute('href', /^\/tactics\/[^/]+$/);

  // The order: a radio group, the arrows move and pick; the address follows at once.
  await page.getByRole('radio', { name: '최신 공개순' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: '좋아요순' })).toBeChecked();
  await expect(page).toHaveURL('/tactics?sort=likes');
  await expectTitles(page, [FIRST, SECOND]);
  await expect(page.getByRole('radio', { name: '좋아요순' })).toBeFocused();

  // The content: toggles with no 전체 (direction.md 40.6); 대결전 has none; "조건 초기화" takes it
  // back and keeps the order.
  const content = page.getByRole('group', { name: '콘텐츠' });
  await expect(content.getByRole('button')).toHaveText(['총력전', '대결전']);
  await pressByKeyboard(page, content.getByRole('button', { name: '대결전' }));
  await expect(content.getByRole('button', { name: '대결전' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page).toHaveURL('/tactics?content=grand_assault&sort=likes');
  const empty = page.locator('.list-empty');
  await expect(empty).toContainText('조건에 맞는 택틱이 없습니다.');
  await pressByKeyboard(page, empty.getByRole('button', { name: /조건 초기화/ }));
  await expect(page).toHaveURL('/tactics?sort=likes');
  await expectTitles(page, [FIRST, SECOND]);

  // The detailed rows are folded (5.9 "Detail fold"): the toggle opens them by the keyboard.
  const detail = page.getByRole('button', { name: /^상세 조건/ });
  await expect(detail).toHaveText('상세 조건');
  await expect(detail).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('button', { name: '포함 학생 선택' })).toHaveCount(0);
  await pressByKeyboard(page, detail);
  await expect(detail).toHaveAttribute('aria-expanded', 'true');
  await expect(detail).toHaveText('상세 조건');

  // A student to include, picked in the window by the keyboard: at once, no pause.
  const add = page.getByRole('button', { name: '포함 학생 선택' });
  await pressByKeyboard(page, add);
  const picker = page.getByRole('dialog', { name: '포함 학생 선택' });
  await expect(picker).toBeVisible();
  // No one is listed until a name is typed; Enter presses the first found row (direction.md 5.8).
  await expect(pickerSearch(picker)).toBeFocused();
  await expect(picker.getByRole('option')).toHaveCount(0);
  const student = await findStudent(picker, '학생20001');
  await page.keyboard.press('Enter');
  await expect(student).toHaveAttribute('aria-selected', 'true');
  await expect(picker.getByRole('button', { name: '학생20001 빼기' })).toBeVisible();
  await expect(pickerSearch(picker)).toHaveValue('학생20001');
  await expect(page).toHaveURL('/tactics?include=20001&sort=likes');
  await pressByKeyboard(page, picker.getByRole('button', { name: '선택 완료' }));
  await expect(picker).toHaveCount(0);
  await expect(add).toBeFocused();
  await expectTitles(page, [FIRST]);
  // The grade is the star group, nothing lit (direction.md 40.7).
  const grade = page.getByRole('radiogroup', { name: '학생20001 등급' });
  await expect(grade.getByRole('radio')).toHaveCount(9);
  await expect(grade.getByRole('radio', { checked: true })).toHaveCount(0);
  await grade.getByRole('radio', { name: '3성', exact: true }).click();
  await expect(page).toHaveURL('/tactics?include=20001%3A3&sort=likes');
  await grade.getByRole('radio', { name: '3성', exact: true }).click();
  await expect(page).toHaveURL('/tactics?include=20001&sort=likes');
  await expect(detail).toHaveText('상세 조건 · 1개 선택');
  // The address changes before the answer: axe waits for the list to stop being dimmed.
  await expect(page.locator('main .list-page')).not.toHaveAttribute('data-pending');
  await expectFits(page, 1280, 'the list with a student picked');

  // Its "×" takes it out and gives the focus to the add button.
  await pressByKeyboard(page, page.getByRole('button', { name: '학생20001 빼기' }));
  await expect(page).toHaveURL('/tactics?sort=likes');
  await expect(add).toBeFocused();
  await expectTitles(page, [FIRST, SECOND]);

  // The assist, opened by the mouse: one student, and a press on it again takes it out, as in the
  // other rows. Esc gives the focus back to the button, in WebKit too, where a click does not focus
  // it.
  const assistAdd = page.getByRole('button', { name: '조력자 선택', exact: true });
  await assistAdd.click();
  const assistPicker = page.getByRole('dialog', { name: '조력자 선택' });
  await expect(assistPicker).toBeVisible();
  const assist = await findStudent(assistPicker, '학생20001');
  await assist.click();
  await expect(assist).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL('/tactics?assist=20001&sort=likes');
  await assist.click();
  await expect(assist).toHaveAttribute('aria-selected', 'false');
  await expect(page).toHaveURL('/tactics?sort=likes');
  await page.keyboard.press('Escape');
  await expect(assistPicker).toHaveCount(0);
  await expect(assistAdd).toBeFocused();

  // The difficulty: the site dropdown by the keyboard (direction.md 40.2), at once on Enter;
  // the arrows on the closed box only open it.
  const difficulty = page.getByRole('combobox', { name: '난이도' });
  await difficulty.focus();
  await page.keyboard.press('ArrowDown');
  await expect(difficulty).toHaveAttribute('aria-expanded', 'true');
  await expect(page).toHaveURL('/tactics?sort=likes');
  await page.getByRole('option', { name: /^HARDCORE/ }).click();
  await expect(difficulty).toHaveAttribute('aria-expanded', 'false');
  await expect(page).toHaveURL('/tactics?difficulty=hardcore&sort=likes');
  await expectTitles(page, [SECOND]);

  // The fold never closes on its own: the student taken out, it stays open.
  await expect(detail).toHaveAttribute('aria-expanded', 'true');

  // A load with a detailed condition opens the fold on its own.
  await page.goto('/tactics?minParties=2&sort=likes');
  await waitFilterReady(page);
  await expect(detail).toHaveAttribute('aria-expanded', 'true');
  await expect(detail).toHaveText('상세 조건 · 1개 선택');
  await expect(page.getByRole('combobox', { name: '파티 수 최소' })).toHaveText('2');
  // Closed by the viewer, cleared: it stays as it is.
  await detail.click();
  await expect(detail).toHaveAttribute('aria-expanded', 'false');
  await expect(detail).toHaveText('상세 조건 · 1개 선택');
  await page
    .locator('.filter-detail-bar')
    .getByRole('button', { name: /조건 초기화/ })
    .click();
  await expect(page).toHaveURL('/tactics?sort=likes');
  await expect(detail).toHaveText('상세 조건');
  // Back, from outside the panel, to the address with the condition: open again.
  await page.goBack();
  await expect(page).toHaveURL('/tactics?minParties=2&sort=likes');
  await expect(detail).toHaveAttribute('aria-expanded', 'true');
  await page.goto('/tactics?difficulty=hardcore&sort=likes');
  await waitFilterReady(page);
  await expect(detail).toHaveAttribute('aria-expanded', 'false');

  // The address alone opens the same: a new load reads it back into the panel.
  await page.reload();
  await expect(page.getByRole('combobox', { name: '난이도' })).toHaveText('HARDCORE하드코어');
  await expect(page.getByRole('radio', { name: '좋아요순' })).toBeChecked();
  await expectTitles(page, [SECOND]);
});

// The list card's party 1 preview is the full card at 45% (40% on a phone): each face fills its
// card's height in every engine, on a wide screen and a phone.
test("the list card's party 1 preview draws each face as tall as its card", async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const id = await createTactic(context, page, FIRST_FIELDS);
  await send(context, page, 'PATCH', `/api/v1/tactics/${id}/visibility`, { visibility: 'public' });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tactics');
    await expectPreviewFacesFill(page, `list ${width}`);
  }
});

// 5.8 (2026-12-21): over a near-white picture a list card's colored type word passes 4.5:1. The
// text shadow is left out of the measure.
test('the list card keeps its type word at 4.5:1 over a white picture, at 1280 and 390', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const id = await createTactic(context, page, FIRST_FIELDS);
  await send(context, page, 'PATCH', `/api/v1/tactics/${id}/visibility`, { visibility: 'public' });
  await whiteBossArt(page);
  const under: string[] = [];
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tactics');
    const card = page.locator('.mine-link').first();
    await expect(card).toBeVisible();
    for (const word of await wordsUnder45(page, card)) under.push(`${width}: ${word}`);
  }
  expect(under).toEqual([]);
});

// In forced colors the 상세 조건 chevron takes the button's system text color, on a dark system
// too, not the author's ink that would all but vanish on black.
test('in forced colors the detail chevron is painted in the button text color', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Forced colors are emulated in Chromium.');
  await page.emulateMedia({ forcedColors: 'active', colorScheme: 'dark' });
  await page.goto('/tactics?sort=likes');
  const detail = page.getByRole('button', { name: /^상세 조건/ });
  await expect(detail).toBeVisible();
  const colors = await detail.evaluate((button) => {
    const chevron = button.querySelector('.filter-detail-chevron');
    const probe = document.createElement('span');
    probe.style.color = 'ButtonText';
    document.body.append(probe);
    const buttonText = getComputedStyle(probe).color;
    probe.remove();
    return {
      chevron: chevron ? getComputedStyle(chevron).backgroundColor : '',
      buttonText,
    };
  });
  expect(colors.chevron).toBe(colors.buttonText);
});

test('a condition the server does not take says so, with the way back', async ({ page }) => {
  await page.goto('/tactics?difficulty=nope&sort=likes');
  const failed = page.locator('.list-failed');
  await expect(failed.getByRole('alert')).toHaveText(
    '사용할 수 없는 조건이 있습니다. 조건을 다시 골라 주세요.',
  );
  await pressByKeyboard(page, failed.getByRole('button', { name: /조건 초기화/ }));
  await expect(page).toHaveURL('/tactics?sort=likes');
  await expect(page.locator('.list-empty')).toContainText('아직 전체 공개한 택틱이 없습니다.');
});

test('the like count on the card shares its middle with the heart, liked or not', async ({
  page,
  context,
}) => {
  test.setTimeout(2 * 60_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await twoPublic(context, page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tactics');
  await expectTitles(page, [SECOND, FIRST]);
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  // direction.md 3.4, 3.5: the mark's line is as tall as the heart, and with the font's metric
  // overrides the digits meet the heart without .num. Each card is moved first so the heart's top
  // is on a whole pixel, so the answer does not hang on where the layout put it. Before the fix
  // the count sat 1px high or more; the engines' rounding leaves at most .5px either way now.
  const cards = page.locator('main .board-list > li.mine-item');
  for (const index of [0, 1]) {
    const likes = cards.nth(index).locator('.ig-meta .mine-likes');
    const heart = likes.locator('.react-icon');
    const above = await inkAboveOnWholePixel(
      page,
      cards.nth(index),
      likes,
      likes.locator('.react-count'),
      heart,
    );
    expect(
      Math.abs(above),
      `card ${index}: the count sits ${above}px above the heart`,
    ).toBeLessThan(0.75);
  }
});

test('a filter button applies at once; the loader dims the cards and shows its bar only past 150ms', async ({
  page,
  context,
}) => {
  test.setTimeout(2 * 60_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await twoPublic(context, page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tactics');
  await waitFilterReady(page);
  await expectTitles(page, [SECOND, FIRST]);
  const listPage = page.locator('main .list-page');
  const bar = page.locator('main .list-progress');
  const opacity = (where: Locator) => where.evaluate((node) => getComputedStyle(node).opacity);
  const isList = (url: URL) => url.pathname === '/api/v1/tactics' && url.search !== '';
  await expect(bar).toHaveAttribute('aria-hidden', 'true');
  expect(await opacity(bar)).toBe('0');

  // A slow answer (direction.md 39.2): the request goes at the press, the cards dim at once, and
  // the bar comes past 150ms; all goes when the answer is drawn.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(isList, async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest((request) => isList(new URL(request.url())));
  const pressed = Date.now();
  await page.getByRole('button', { name: '야외' }).click();
  await asked;
  // Well inside the 0.5s a select box waits: the button did not wait.
  expect(Date.now() - pressed).toBeLessThan(450);
  await expect(page).toHaveURL('/tactics?terrain=outdoor');
  await expect(listPage).toHaveAttribute('data-pending', 'true');
  expect(await opacity(listOf(page))).toBe('0.6');
  await expect.poll(() => opacity(bar)).toBe('1');
  // The results head is not dimmed.
  expect(await opacity(page.locator('main .list-bar'))).toBe('1');
  release();
  await expect(listPage).not.toHaveAttribute('data-pending');
  expect(await opacity(bar)).toBe('0');
  expect(await opacity(page.locator('main :is(.board-list, .list-empty)'))).toBe('1');
  await page.unroute(isList);

  // A fast answer never flashes the bar: its opacity is watched on every frame until drawn.
  const indoor = await page.request.get('/api/v1/tactics?terrain=indoor');
  const body = await indoor.text();
  await page.route(isList, (route) => route.fulfill({ contentType: 'application/json', body }));
  await bar.evaluate((node) => {
    const seen = { max: 0 };
    (window as unknown as { barSeen: typeof seen }).barSeen = seen;
    const watch = () => {
      seen.max = Math.max(seen.max, Number(getComputedStyle(node).opacity));
      requestAnimationFrame(watch);
    };
    watch();
  });
  await page.getByRole('button', { name: '실내' }).click();
  await expect(page).toHaveURL('/tactics?terrain=indoor');
  await expect(listPage).not.toHaveAttribute('data-pending');
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 300)));
  expect(
    await page.evaluate(() => (window as unknown as { barSeen: { max: number } }).barSeen.max),
  ).toBe(0);
});

// The panel is drawn at first paint while its students and bosses load (direction.md 5.9 "While
// waiting", 2026-12-12): the cards do not drop when the pickers come alive.
test('the cards stay put when the filter panel finishes loading, at 1280 and 390', async ({
  page,
  context,
}) => {
  test.setTimeout(2 * 60_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await twoPublic(context, page);
  const isBase = (url: URL) =>
    url.pathname === '/api/v1/students' || url.pathname === '/api/v1/bosses';
  // The base answers wait at a gate, opened once the cards are measured: no timing.
  let release = () => {};
  let gate = Promise.resolve();
  await page.route(isBase, async (route) => {
    await gate;
    await route.continue();
  });
  const boss = page.getByRole('combobox', { name: '보스' });
  const firstCard = listOf(page).locator(':scope > li').first();
  const top = async () => (await firstCard.boundingBox())?.y ?? Number.NaN;
  for (const width of [1280, 390]) {
    gate = new Promise((resolve) => {
      release = () => resolve();
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tactics');
    await expect(firstCard).toBeVisible();
    // The list is drawn before the base data, and the panel's folds already open: the boss
    // picker is there and still off.
    if (width < 768) await page.locator('details.filter-fold > summary').click();
    await page.getByRole('button', { name: /^상세 조건/ }).click();
    await expect(boss).toHaveAttribute('aria-disabled', 'true');
    const before = await top();
    release();
    await expect(boss).not.toHaveAttribute('aria-disabled');
    const after = await top();
    expect(Math.abs(after - before), `${width}: the first card moved`).toBeLessThanOrEqual(2);
  }
});

// Every control of the filter is 44px at every width and in both themes, the top row and the
// 상세 조건 fold alike (direction.md 40.1b, 51.2c "One height"); "↺ 초기화" stays a text action.
test('every filter control is 44px, and each toggle group is one row on a phone', async ({
  page,
}) => {
  for (const width of [320, 390, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tactics?minParties=2');
    await waitFilterReady(page);
    await hideAriaReflection(page);
    if (width < 768) await page.locator('details.filter-fold > summary').click();
    const detail = page.getByRole('button', { name: /^상세 조건/ });
    if ((await detail.getAttribute('aria-expanded')) !== 'true') await detail.click();
    const controls = [
      page.getByRole('combobox', { name: '보스' }),
      page.getByRole('combobox', { name: '난이도' }),
      page.getByRole('combobox', { name: '파티 수 최소' }),
      page.getByRole('combobox', { name: '파티 수 최대' }),
      page.getByRole('button', { name: '포함 학생 선택' }),
      page.getByRole('button', { name: '제외 학생 선택' }),
      page.getByRole('button', { name: '조력자 선택' }),
      detail,
      ...['콘텐츠', '지형', '방어 타입'].flatMap((name) => [
        page.getByRole('group', { name }),
        page.getByRole('group', { name }).getByRole('button').first(),
      ]),
      page.getByRole('radiogroup', { name: '등급 기준' }),
      page.locator('.filter-section label.segment', { hasText: '이하' }),
    ];
    for (const theme of ['light', 'dark']) {
      await page.evaluate(
        (theme) => document.documentElement.setAttribute('data-theme', theme),
        theme,
      );
      for (const control of controls) {
        expect(
          (await control.boundingBox())?.height,
          `${width} ${theme} ${await control.textContent()}`,
        ).toBeCloseTo(44, 2);
      }
    }
    // The reset is not a control of the row: a 44px text action (49).
    expect((await page.locator('.filter-reset').boundingBox())?.height).toBeCloseTo(44, 2);
    // No value sits alone on a row (40.6).
    for (const name of ['콘텐츠', '지형', '방어 타입']) {
      const tops = await page
        .getByRole('group', { name })
        .getByRole('button')
        .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top));
      expect(new Set(tops).size, `${width} ${name}`).toBe(1);
    }
  }
});

// The 1px edge stays inside the chips (C7): a picked student is 44px, 52px with the star group's
// two lines (40.7), and a folded condition 36px, in both themes. The chips on one line at 1280,
// the condition chips under the phone's fold.
test('the picked student chip is 44px (52 with stars) and the condition chip 36px (C7)', async ({
  page,
}) => {
  for (const [width, selector, height] of [
    [1280, '.picked:has(.star-pick)', 52],
    [1280, '.picked:not(:has(.star-pick))', 44],
    [390, '.cond', 36],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tactics?include=20001&exclude=20002&minParties=2');
    await waitFilterReady(page);
    const chip = page.locator(selector).first();
    await expect(chip).toBeVisible();
    for (const theme of ['light', 'dark']) {
      await page.evaluate(
        (theme) => document.documentElement.setAttribute('data-theme', theme),
        theme,
      );
      expect
        .soft((await chip.boundingBox())?.height, `${width} ${theme} ${selector}`)
        .toBeCloseTo(height, 2);
    }
  }
});

// The panel's "택틱 조건" heading is hidden and found even with the phone's fold closed; its reset
// is a quiet button at the end of the 상세 조건 row, drawn only while a condition is set (49).
test('the filter reset sits on the detail row, only with a condition, at 1280 and 390', async ({
  page,
}) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/tactics?minParties=2');
    await waitFilterReady(page);
    await expect(page.getByRole('heading', { level: 2, name: '택틱 조건' })).toHaveCount(1);
    if (width < 768) await page.locator('details.filter-fold > summary').click();
    const panel = page.getByRole('region', { name: '택틱 조건' });
    const reset = panel.locator('.filter-detail-bar').getByRole('button', { name: '조건 초기화' });
    await expect(reset).toHaveText('초기화');
    expect((await reset.boundingBox())?.height, `${width}: reset height`).toBeGreaterThanOrEqual(
      44,
    );
    await pressByKeyboard(page, reset);
    await expect(page).toHaveURL('/tactics');
    await expect(reset).toHaveCount(0);
    await expect(panel.getByRole('button', { name: /^상세 조건/ })).toBeFocused();
  }
});

// A list that opens under a pointer resting where it opens keeps the keyboard's row: only a real
// pointer move takes the row, not the row appearing under it. QA's case: 상세 조건 pressed, the
// mouse left there, 난이도 opened by ↓, and Enter picked the row under the pointer.
test('a list opening under a resting pointer keeps the keyboard row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/tactics');
  await waitFilterReady(page);
  await page.locator('details.filter-fold > summary').click();
  for (const name of ['난이도', '보스']) {
    const box = page.getByRole('combobox', { name });
    await box.scrollIntoViewIfNeeded();
    const at = await box.boundingBox();
    if (!at) throw new Error(`${name}: the box is not drawn`);
    // The pointer rests over where the list's second row will be, then the keys open the list.
    const x = at.x + at.width / 2;
    const y = at.y + at.height + 80;
    await page.mouse.move(x, y);
    await box.focus();
    await page.keyboard.press('ArrowDown');
    const list = page.getByRole('listbox', { name });
    await expect(list).toBeVisible();
    // Two frames: the browser updates what is under the pointer after the list is drawn.
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    const options = list.getByRole('option');
    const under = await page.evaluate(
      ([px, py]) => document.elementFromPoint(px, py)?.closest('[role="option"]')?.id ?? null,
      [x, y],
    );
    expect(under, `${name}: the pointer is over the second row`).toBe(
      await options.nth(1).getAttribute('id'),
    );
    await expect(box).toHaveAttribute(
      'aria-activedescendant',
      (await options.nth(0).getAttribute('id')) ?? '',
    );
    // Enter picks the row the keys opened at, "전체": nothing changes.
    await page.keyboard.press('Enter');
    await expect(list).toBeHidden();
    await expect(box).toContainText('전체');
    await expect(page).toHaveURL('/tactics');
  }
});

test('the liked filter holds the liked tactics, with no remove button on the cards', async ({
  page,
  context,
}) => {
  test.setTimeout(2 * 60_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [first] = await twoPublic(context, page);
  // twoPublic() liked the first one as this member.

  // The list's toggle, under its conditions (direction.md 5.9 "좋아요한 택틱 filter").
  await page.goto('/tactics');
  const toggle = page.getByRole('button', { name: '좋아요한 택틱' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(page).toHaveURL('/tactics?liked=true');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expectTitles(page, [FIRST]);
  // The board card with its ♡ count; unliking is done on the read screen, so the card has no
  // button of its own (spec 14 item 74).
  const card = listOf(page).locator('li.mine-item', { hasText: FIRST });
  await expect(card.locator('.mine-likes.is-liked')).toHaveText('좋아요 1, 내가 누름');
  await expect(card.getByRole('button')).toHaveCount(0);

  // An old bookmark link is the public list now: `bookmarked` is no condition any more.
  await page.goto('/tactics?bookmarked=true');
  await expectTitles(page, [SECOND, FIRST]);
  await expect(page.getByRole('button', { name: '좋아요한 택틱' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  // Unliked: gone at the next fetch, with the filter's own empty lines.
  await send(context, page, 'DELETE', `/api/v1/tactics/${first}/like`);
  await page.goto('/tactics?liked=true');
  await expect(page.getByText('아직 좋아요한 택틱이 없습니다.')).toBeVisible();
  await expect(page.getByText('택틱 페이지의 "좋아요"를 누르면 여기에 모입니다.')).toBeVisible();
});

test("a visitor gets the public list for a liked link, and the sidebar's 로그인", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tactics?liked=true');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('택틱 목록');
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: '좋아요한 택틱' })).toHaveCount(0);
  await expect(main.locator('.list-empty')).toContainText('아직 전체 공개한 택틱이 없습니다.');
  const sidebar = page.locator('.frame-side');
  await expect(sidebar.getByRole('button', { name: '로그인' })).toBeVisible();
  await expect(sidebar.getByRole('link', { name: '택틱', exact: true })).toHaveAttribute(
    'href',
    '/tactics',
  );
  await expect(sidebar.getByRole('link', { name: '시즌 정보' })).toHaveAttribute('href', '/raids');
  await expect(sidebar.getByRole('link', { name: '북마크' })).toHaveCount(0);
  await expectFits(page, 1280, 'the liked link of a visitor');
});

test('the home, the 총력전·대결전 screen, the list and the liked filter fit 1280, 1024 and 390px in both themes', async ({
  page,
  context,
}) => {
  test.setTimeout(4 * 60_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [first] = await twoPublic(context, page);
  await send(context, page, 'PUT', `/api/v1/tactics/${first}/like`);
  const dark = await context.newPage();
  await applyDarkTheme(dark);

  for (const [theme, each] of [
    ['light', page],
    ['dark', dark],
  ] as const) {
    for (const width of [1280, 1024, 390]) {
      const at = `${theme}, ${width}px`;
      await each.setViewportSize({ width, height: 900 });

      await each.goto('/');
      await expect(each.locator('.home-ongoing-head')).toBeVisible();
      await expectFits(each, width, `the home, ${at}`);
      await shot(each, `${theme}-home-${width}`);

      await each.goto('/raids');
      await expect(each.getByRole('heading', { level: 1 })).toHaveText('시즌 정보');
      await expectFits(each, width, `the 총력전·대결전 screen, ${at}`);
      await shot(each, `${theme}-raids-${width}`);

      await each.goto(`/tactics?boss=${READ_BOSS.key}&include=20001&sort=likes`);
      await waitFilterReady(each);
      await expectTitles(each, [FIRST]);
      if (width < 768) {
        // Folded on a phone: the count in the summary, the picked conditions under it.
        const fold = each.locator('details.filter-fold');
        await expect(fold.locator('summary')).toHaveText('조건 선택 · 2개 선택');
        await expect(
          each.getByRole('list', { name: '선택한 조건' }).getByRole('listitem'),
        ).toHaveCount(2);
        await expectFits(each, width, `the list, folded, ${at}`);
        await shot(each, `${theme}-list-${width}-folded`);
        await fold.locator('summary').click();
        await expect(each.getByRole('combobox', { name: '보스' })).toBeVisible();
        // The detail fold inside it, opened on arrival by the student condition.
        const detail = fold.getByRole('button', { name: /^상세 조건/ });
        await expect(detail).toHaveAttribute('aria-expanded', 'true');
        await expect(detail).toHaveText('상세 조건 · 1개 선택');
        await expect(fold.getByRole('button', { name: '포함 학생 선택' })).toBeVisible();
        await expectFits(each, width, `the list, opened, ${at}`);
        await shot(each, `${theme}-list-${width}-opened`);
        await detail.click();
        await expect(detail).toHaveText('상세 조건 · 1개 선택');
        await expect(fold.getByRole('button', { name: '포함 학생 선택' })).toBeHidden();
        await shot(each, `${theme}-list-${width}-opened-detail-closed`);
        await detail.click();
        // A row of boxes wraps instead of running under its own clipped edge.
        const cut = await each.locator('.filter-fold .segments').evaluateAll((rows) =>
          rows.flatMap((row) => {
            const edge = row.getBoundingClientRect();
            return [...row.querySelectorAll('.segment')]
              .filter((box) => box.getBoundingClientRect().right > edge.right + 0.5)
              .map((box) => box.textContent ?? '');
          }),
        );
        expect(cut, `boxes past their row, ${at}`).toEqual([]);
      }
      await expectFits(each, width, `the list, ${at}`);
      await shot(each, `${theme}-list-${width}`);
      if (width >= 768) {
        const detail = each.getByRole('button', { name: /^상세 조건/ });
        await expect(detail).toHaveText('상세 조건 · 1개 선택');
        await detail.click();
        await expect(detail).toHaveText('상세 조건 · 1개 선택');
        await expectFits(each, width, `the list, detail fold closed, ${at}`);
        await shot(each, `${theme}-list-${width}-detail-closed`);
      }

      await each.goto('/tactics?liked=true');
      await expect(each.locator('main .board-list > li.mine-item')).toHaveCount(1);
      await expectFits(each, width, `the liked filter, ${at}`);
      await shot(each, `${theme}-liked-${width}`);
    }
  }
});

// The empty party 1 preview: the dashed box sits in the middle of its plate, as far from the top
// as from the bottom, at both widths and in both themes. Only My tactics shows it: a tactic with
// nobody in party 1 cannot be made public, so it is never on the list.
test('the empty party 1 box sits in the middle of its plate', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await createTactic(context, page, {
    document: { schemaVersion: 2, parties: [{ members: [], startSkills: [], steps: [] }] },
  });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/tactics');
    for (const theme of ['light', 'dark']) {
      await page.evaluate(
        (theme) => document.documentElement.setAttribute('data-theme', theme),
        theme,
      );
      const box = page.locator('.mine-item .mine-party .party-none');
      await expect(box).toHaveText('파티1에 아직 학생이 없습니다.');
      const gaps = await box.evaluate((box) => {
        const inner = box.getBoundingClientRect();
        const plate = (box.parentElement as HTMLElement).getBoundingClientRect();
        return {
          top: inner.top - plate.top,
          bottom: plate.bottom - inner.bottom,
          left: inner.left - plate.left,
          right: plate.right - inner.right,
        };
      });
      const at = `${width} ${theme}: ${JSON.stringify(gaps)}`;
      expect.soft(Math.abs(gaps.top - gaps.bottom), at).toBeLessThanOrEqual(0.5);
      expect.soft(Math.abs(gaps.left - gaps.right), at).toBeLessThanOrEqual(0.5);
    }
  }
});

// The word toggles are parts of a joined plate (direction.md 51.2c): at 320 every part keeps its
// words on one line inside itself (링크 공유, 최근 작성순, 대결전), on My tactics, the list and 새 택틱.
// So do the parts with icons once their pictures are in, with 대결전's 방어 타입 in 새 택틱 and in the
// editor's 보스 조건 바꾸기 dialog, at 390 too, and nothing makes the page or the dialog scroll sideways.
for (const width of [320, 390]) {
  test(`every plate part holds its words on one line at ${width}`, async ({ page, context }) => {
    await signUp(page, MEMBER_SUBJECT, '작성자');
    await page.setViewportSize({ width, height: 900 });
    const pills = async (where: string) => {
      const found = await page.locator('.segments.is-plate > .segment:visible').evaluateAll((all) =>
        all.map((pill) => {
          // The words and the icon, not scrollWidth: the leaned inset reaches past the part by design.
          const ink = document.createRange();
          ink.selectNodeContents(pill);
          const words = ink.getBoundingClientRect();
          const part = pill.getBoundingClientRect();
          // A picture's empty side is pulled out by its negative margin: no ink there (40.8).
          const icon = pill.querySelector('.game-icon');
          const pulled = icon ? Number.parseFloat(getComputedStyle(icon).marginInlineStart) : 0;
          return {
            text: pill.textContent ?? '',
            fits:
              words.left >= part.left + pulled - 0.5 &&
              words.right <= part.right + 0.5 &&
              words.height < 40,
            // At the plate's top: every part in the plate's one row.
            inset: Math.round(
              pill.getBoundingClientRect().top -
                (pill.parentElement as HTMLElement).getBoundingClientRect().top,
            ),
            track: Math.round((pill.parentElement as HTMLElement).getBoundingClientRect().right),
            right: Math.round(pill.getBoundingClientRect().right),
          };
        }),
      );
      expect(found.length, where).toBeGreaterThan(0);
      for (const pill of found) {
        expect(pill.fits, `${where} ${pill.text}`).toBe(true);
        expect(pill.right, `${where} ${pill.text}`).toBeLessThanOrEqual(pill.track);
        expect(pill.inset, `${where} ${pill.text}`).toBe(0);
      }
      return found.map((pill) => pill.text);
    };

    await page.goto('/me/tactics');
    await waitFilterReady(page);
    await page.locator('details.filter-fold > summary').click();
    expect(await pills('My tactics')).toEqual(
      expect.arrayContaining(['비공개', '링크 공유', '전체 공개', '최근 작성순']),
    );

    // A set party count opens 상세 조건 with its count: the widest the fold's row gets.
    await page.goto('/tactics?minParties=2');
    await waitFilterReady(page);
    await page.locator('details.filter-fold > summary').click();
    await expect(page.getByRole('radiogroup', { name: '등급 기준' })).toBeVisible();
    // The member-only 좋아요한 택틱 comes with the member: wait for it before reading the pills.
    await expect(page.locator('main .segment', { hasText: '좋아요한 택틱' })).toBeVisible();
    // The pictures widen the 방어 타입 and 지형 parts.
    await expect(page.locator('main .segment .type-icon')).toHaveCount(4);
    await expect(page.locator('main .segment .terrain-icon')).toHaveCount(3);
    expect(await pills('list')).toEqual(
      expect.arrayContaining(['최신 공개순', '좋아요한 택틱', '정확히']),
    );
    await expectFits(page, width, 'list', { axe: false });
    // The two rows as wide as their words (14px sides) stay inside the panel and the list's bar.
    for (const [name, around] of [
      ['등급 기준', 'section.filter'],
      ['정렬', '.list-bar'],
    ]) {
      const row = await page.getByRole('radiogroup', { name }).boundingBox();
      const room = await page.locator(`main ${around}`).boundingBox();
      if (!row || !room) throw new Error(`${name} is not drawn`);
      expect(row.x, name).toBeGreaterThanOrEqual(room.x);
      expect(row.x + row.width, name).toBeLessThanOrEqual(room.x + room.width + 0.5);
    }

    await page.goto('/tactics/new');
    await expect(page.getByRole('group', { name: '콘텐츠' })).toBeVisible();
    await hideAriaReflection(page);
    await expectArmorRow(page);
    expect(await pills('새 택틱')).toEqual(expect.arrayContaining(['총력전', '대결전', '야외']));
    await expectFits(page, width, '새 택틱', { axe: false });

    await page.route('**/api/v1/bosses', async (route) => {
      const response = await route.fetch();
      const { bosses } = (await response.json()) as { bosses: object[] };
      for (const boss of bosses) Object.assign(boss, { supportsGrandAssault: true });
      await route.fulfill({ response, json: { bosses } });
    });
    await openEditor(page, await createTactic(context, page));
    await hideAriaReflection(page);
    await page.getByRole('button', { name: '보스 조건 바꾸기' }).click();
    const dialog = page.getByRole('dialog', { name: '보스 조건 바꾸기' });
    await expectArmorRow(dialog);
    await pills('보스 조건 바꾸기');
    await expectFits(page, width, '보스 조건 바꾸기', { axe: false });
  });
}

/**
 * Picks 대결전 in [scope], then waits for the 방어 타입 and 지형 pictures, which widen the parts. The
 * four armor types are one row of equal columns on a phone: 탄력 is never alone on a second row.
 */
async function expectArmorRow(scope: Page | Locator): Promise<void> {
  await scope.getByRole('group', { name: '콘텐츠' }).getByText('대결전', { exact: true }).click();
  const armor = scope.getByRole('group', { name: '방어 타입' });
  await expect(armor.locator('.type-icon')).toHaveCount(4);
  await expect(scope.getByRole('group', { name: '지형' }).locator('.terrain-icon')).toHaveCount(3);
  const parts = await armor.locator('.segment').evaluateAll((all) =>
    all.map((part) => {
      const { top, width } = part.getBoundingClientRect();
      return { top, width };
    }),
  );
  for (const part of parts) {
    expect(part.top).toBeCloseTo(parts[0].top, 0);
    expect(part.width).toBeCloseTo(parts[0].width, 0);
  }
}

// The plate's edge is the state (51.2c): darker under the pointer, 2px blue at the keyboard's focus.
test('a plate shows the pointer and the keyboard focus on its edge', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/tactics');
  await waitFilterReady(page);
  const edge = (box: Locator) =>
    box.evaluate((element) => getComputedStyle(element, '::before').boxShadow);
  for (const box of [
    page.getByRole('combobox', { name: '난이도' }),
    page.getByRole('group', { name: '콘텐츠' }),
  ]) {
    await page.mouse.move(0, 0);
    const rest = await edge(box);
    await box.hover();
    expect(await edge(box)).not.toBe(rest);
  }

  // An unpicked boss is marked invalid and takes the focus: the blue edge, not the red one.
  await page.goto('/tactics/new');
  await page.getByRole('group', { name: '콘텐츠' }).getByText('총력전', { exact: true }).click();
  // By Tab, not by script: Firefox gives a script's focus no :focus-visible after a mouse click.
  const next = page.getByRole('button', { name: '파티 편성으로' });
  for (
    let tabs = 0;
    tabs < 40 && !(await next.evaluate((el) => el === document.activeElement));
    tabs++
  )
    await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  await page.keyboard.press('Enter');
  const boss = page.getByRole('combobox', { name: '보스' });
  await expect(boss).toHaveAttribute('aria-invalid', 'true');
  await expect(boss).toBeFocused();
  expect(await edge(boss)).toContain('rgb(11, 111, 214)');
});

// My tactics with the list's filter (direction.md 41): 공개 범위 narrows, the sort is its own, the
// count sits in the results head, and an empty answer with conditions says so with 조건 초기화.
test('My tactics filters by 공개 범위 and sorts by likes, the conditions in the address', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [first] = await twoPublic(context, page);
  await send(context, page, 'PATCH', `/api/v1/tactics/${first}/visibility`, {
    visibility: 'link',
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/me/tactics');
  await expectTitles(page, [SECOND, FIRST]);
  await expect(page.locator('main .list-count')).toHaveText('2개');
  await expect(page.getByRole('button', { name: /좋아요한 택틱/ })).toHaveCount(0);

  const range = page.getByRole('group', { name: '공개 범위' });
  await range.getByRole('button', { name: '링크 공유' }).click();
  await expect(page).toHaveURL(/\/me\/tactics\?visibility=link$/);
  await expectTitles(page, [FIRST]);
  await expect(page.locator('main .list-count')).toHaveText('1개');

  await range.getByRole('button', { name: '링크 공유' }).click();
  await expect(page).toHaveURL(/\/me\/tactics$/);
  await page.locator('main label.segment', { hasText: '좋아요순' }).click();
  await expect(page).toHaveURL(/\/me\/tactics\?sort=likes$/);
  await expectTitles(page, [FIRST, SECOND]);

  await page.goto('/me/tactics?visibility=private');
  await expect(page.getByText('조건에 맞는 택틱이 없습니다.')).toBeVisible();
  await page
    .locator('main .list-empty')
    .getByRole('button', { name: /조건 초기화/ })
    .click();
  await expect(page).toHaveURL(/\/me\/tactics$/);
  await expectTitles(page, [SECOND, FIRST]);
});

test('My tactics tags each card with its range at the top right, over the art', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [first] = await twoPublic(context, page);
  await send(context, page, 'PATCH', `/api/v1/tactics/${first}/visibility`, {
    visibility: 'link',
  });
  await createTactic(context, page, FIRST_FIELDS);
  // The hardest card: the longest boss name and difficulty word, three parties, hidden, a long title.
  await page.route('**/api/v1/me/tactics*', async (route) => {
    const answer = await route.fetch();
    const body = await answer.json();
    Object.assign(body.items[0], {
      title: 'KAITEN FX Mk.0 루나틱 3파티 시가지 경장 저점 안정 클리어 편성, 설명이 긴 제목',
      difficulty: 'lunatic',
      partyCount: 3,
      score: '138,425,770',
      hidden: true,
    });
    body.items[0].boss.name = 'KAITEN FX Mk.0';
    // No boss picture on any card: the boss's name stands in for it (direction.md 5.8).
    for (const item of body.items) item.boss.portraitUrl = null;
    await route.fulfill({ response: answer, json: body });
  });
  await page.goto('/me/tactics');

  const cards = listOf(page).locator('.mine-link');
  await expect(cards.locator('.plate-tag')).toHaveText(['비공개', '전체 공개', '링크 공유']);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const card of await cards.all()) {
      const tag = card.locator(':scope > .plate-tag');
      const outer = (await card.boundingBox()) as Box;
      const box = (await tag.boundingBox()) as Box;
      // 8px from the top and 10px from the right, inside the 1px border; one line, 18px.
      expect(box.y - outer.y, `top at ${width}`).toBeCloseTo(9, 0);
      expect(outer.x + outer.width - box.x - box.width, `right at ${width}`).toBeCloseTo(11, 0);
      expect(box.height, `one line at ${width}`).toBeCloseTo(18, 0);
      // Below 40rem the tag and the missing picture's name share the band's top right.
      const name = (await card.locator('.ig-none').boundingBox()) as Box;
      const touching =
        box.x < name.x + name.width &&
        box.x + box.width > name.x &&
        box.y < name.y + name.height &&
        box.y + box.height > name.y;
      expect
        .soft(touching, `tag ${JSON.stringify(box)} and name ${JSON.stringify(name)} at ${width}`)
        .toBe(false);
      // Below 40rem the name starts under the tag and still ends inside the art band; from
      // 40rem it stands at the card's foot as before.
      if (width < 640) {
        await expect(card.locator('.ig-none')).toHaveCSS('top', '30px');
        const art = (await card.locator('.ig-art').boundingBox()) as Box;
        expect
          .soft(name.y + name.height, `name inside the art band at ${width}`)
          .toBeLessThanOrEqual(art.y + art.height);
      } else {
        await expect(card.locator('.ig-none')).toHaveCSS('bottom', '8px');
      }
      // It covers none of the card's words, the missing picture's name included.
      const covered = await card.evaluate((link) => {
        const mark = link.querySelector(':scope > .plate-tag') as Element;
        const a = mark.getBoundingClientRect();
        const words = document.createTreeWalker(link, NodeFilter.SHOW_TEXT);
        const hit: string[] = [];
        for (let node = words.nextNode(); node; node = words.nextNode()) {
          const parent = node.parentElement as Element;
          if (mark.contains(parent) || parent.closest('.visually-hidden')) continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const b of range.getClientRects()) {
            if (b.left < a.right && b.right > a.left && b.top < a.bottom && b.bottom > a.top) {
              hit.push(node.textContent ?? '');
            }
          }
        }
        return hit;
      });
      expect.soft(covered, `covered at ${width}`).toEqual([]);
    }
    await expectFits(page, width, 'My tactics', { axe: false });
    for (const theme of ['light', 'dark']) {
      await page.evaluate(
        (name) => document.documentElement.setAttribute('data-theme', name),
        theme,
      );
      await shot(page, `mine-${width}-${theme}`);
    }
  }

  // The public list has no range tag, and its missing picture's name keeps its place.
  await page.route(/\/api\/v1\/tactics(\?.*)?$/, async (route) => {
    const answer = await route.fetch();
    const body = await answer.json();
    for (const item of body.items) item.boss.portraitUrl = null;
    await route.fulfill({ response: answer, json: body });
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/tactics');
  await expectTitles(page, [SECOND]);
  await expect(listOf(page).locator('.plate-tag')).toHaveCount(0);
  await expect(listOf(page).locator('.ig-none')).toHaveCSS('top', '20px');
});
