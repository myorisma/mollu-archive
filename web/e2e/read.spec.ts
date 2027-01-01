import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import {
  csrfToken,
  MEMBER_SUBJECT,
  READER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { whiteBossArt, wordsUnder45 } from './contrast';
import { expectFits, seriousViolations } from './editor';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';
import {
  EXAMPLE_DOCUMENT,
  LONG_TITLE,
  READ_AUTHOR_NAME,
  READ_BOSS,
  READ_EDITOR_BASICS_ID,
  READ_EXAMPLE_ID,
  READ_GIMMICKS,
  READ_LONG_TEXT_ID,
  READ_STUDENTS,
  READ_TACTICS,
  READ_TWO_PARTIES_ID,
  readPath,
  SEEDED_AT,
  V6_COMMON_BLOCKS,
} from './tactics';
import { applyDarkTheme } from './theme-attribute';

// The tactic read screen in the browser, against the built JAR (plan step 7, section 8, test 7).
// The four tactics global-setup.ts seeds are read-only here: a test that changes a tactic's
// visibility or hides it saves its own through the API as the test member, and resetAccounts()
// takes it away with the member (on delete cascade). afterAll checks the seeded rows are as they
// were, since theme.spec.ts, which runs after this file, opens them too.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
});

test.afterAll(async () => {
  const rows = await withDatabase((db) =>
    db.query<{ public_id: string; visibility: string; hidden_at: Date | null; updated_at: Date }>(
      `select public_id, visibility, hidden_at, updated_at from ${table('tactics')}
        where public_id = any($1::text[]) order by public_id`,
      [READ_TACTICS.map((tactic) => tactic.publicId)],
    ),
  );
  expect(
    rows.rows.map((row) => ({
      publicId: row.public_id,
      visibility: row.visibility,
      hiddenAt: row.hidden_at,
      updatedAt: row.updated_at.toISOString(),
    })),
    'the seeded tactics after the read tests',
  ).toEqual(
    READ_TACTICS.map((tactic) => ({
      publicId: tactic.publicId,
      visibility: 'link',
      hiddenAt: null,
      updatedAt: new Date(SEEDED_AT).toISOString(),
    })).sort((a, b) => a.publicId.localeCompare(b.publicId)),
  );
});

const student = (id: number) => {
  const found = READ_STUDENTS.find((each) => each.id === id);
  if (!found) throw new Error(`no read student ${id}`);
  return found;
};
const gimmick = (id: number) => {
  const found = READ_GIMMICKS.find((each) => each.id === id);
  if (!found) throw new Error(`no read gimmick ${id}`);
  return found;
};

/** Line 1 of every read tactic's head band: the boss, the difficulty (heard in Korean), the content. */
const TOP = `${READ_BOSS.name} INSANE인세인 총력전`;

/** Line 3 of the band without a season: the terrain, the 방어 타입 and the 공격 타입 at Insane (64.3). */
const WHERE = '시가지 방어 타입 특수 공격 타입 신비';

/** Opens a read screen and waits until the tactic is there, not the loading line. */
async function openTactic(page: Page, publicId: string): Promise<void> {
  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
}

/** The panel of the party that shows. The others are hidden and so not in the role tree. */
function shownPanel(page: Page): Locator {
  return page.getByRole('tabpanel');
}

/** The card (li.tactic-card) whose band button is [name]. */
function cardOf(page: Page, name: string): Locator {
  return page.locator('li.tactic-card').filter({ has: page.getByRole('button', { name }) });
}

async function expectNotFound(page: Page, publicId: string): Promise<void> {
  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('없거나 볼 수 없는 택틱입니다');
  await expect(page).toHaveTitle('없거나 볼 수 없는 택틱 · 몰루 아카이브');
}

// 5.8, 5.10c (2026-12-21): over a near-white picture the head band's colored type words pass
// 4.5:1. The text shadow is left out of the measure.
test('the head band keeps its type words at 4.5:1 over a white picture, at 1280 and 390', async ({
  page,
}) => {
  await whiteBossArt(page);
  const under: string[] = [];
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await openTactic(page, READ_EXAMPLE_ID);
    for (const word of await wordsUnder45(page, page.locator('header.read-band')))
      under.push(`${width}: ${word}`);
  }
  expect(under).toEqual([]);
});

// The 편성 card name link (68.4, rules 2): a press area of 44px or more both ways, centred on the
// name, all of it at and under the name (never over the picture), and painted over the picture so
// its focus ring is whole.
for (const width of [390, 1440]) {
  test(`at ${width} a 편성 card name link is a 44px press from the name down, its ring over the picture`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await openTactic(page, READ_EXAMPLE_ID);
    const link = page.locator('.fcard-name-link').first();
    await expect(link).toBeVisible();
    const m = await link.evaluate((element) => {
      // A one-letter name: the text alone is far under 44px wide.
      (element.querySelector('.fcard-base') as Element).textContent = '가';
      element.scrollIntoView({ block: 'center' });
      const box = element.getBoundingClientRect();
      const name = (element.querySelector('.fcard-base') as Element).getBoundingClientRect();
      const x = box.left + box.width / 2;
      // The press area: from the name's top, down 44px or more.
      let bottom = name.top;
      while (
        bottom < name.top + 80 &&
        document.elementFromPoint(x, bottom + 0.5)?.closest('a') === element
      )
        bottom += 1;
      const above = document.elementFromPoint(x, name.top - 1)?.closest('a') === element;
      const reach = (step: number) => {
        let at = x;
        while (
          Math.abs(at - x) < 80 &&
          document.elementFromPoint(at + step, name.top + 5)?.closest('a') === element
        )
          at += step;
        return at;
      };
      const [left, right] = [reach(-0.5), reach(0.5)];
      const style = getComputedStyle(element);
      return {
        across: right - left,
        offCentre: Math.abs((left + right) / 2 - (name.left + name.width / 2)),
        press: bottom - name.top,
        above,
        stacked: style.position !== 'static' && style.zIndex !== 'auto',
      };
    });
    expect(m.across, 'press width').toBeGreaterThanOrEqual(43);
    expect(m.offCentre, 'centred on the name').toBeLessThanOrEqual(1);
    expect(m.press, 'press height').toBeGreaterThanOrEqual(44);
    expect(m.above, 'no press above the name').toBe(false);
    expect(m.stacked, 'painted over the picture').toBe(true);
  });
}

test('a visitor reads a link-shared tactic', async ({ page }) => {
  const seeded = READ_TACTICS[0];
  await openTactic(page, READ_EXAMPLE_ID);

  await expect(page).toHaveTitle(`${seeded.title} · 몰루 아카이브`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(seeded.title);
  // The head band (direction.md 5.10c): the card's three lines, and the strip with the score, the
  // like and "▶ 참고 영상".
  const band = page.locator('header.read-band');
  await expect(band.locator('.ig-top')).toHaveText(TOP);
  await expect(band.locator('.ig-meta')).toHaveText(WHERE);
  await expect(band.locator('.read-strip .read-score')).toHaveText('점수 4006+');
  await expect(band.getByRole('button', { name: '좋아요, 0 개' })).toBeVisible();
  await expect(band.getByRole('button', { name: '참고 영상' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(page.locator('.read-byline')).toHaveText(
    `작성자 ${READ_AUTHOR_NAME} 선생님 · 수정일 2026.11.01`,
  );
  // Neither notice: a visitor, and not hidden.
  await expect(page.locator('.read-notice')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '택틱 정보' })).toHaveCount(0);
  await expect(page.locator('p.read-description')).toHaveText(seeded.description);
  // The clear time closes the shown party's cards.
  await expect(page.locator('.party-panel:not([hidden]) .read-clear-time')).toHaveText(
    '점수 4006+ 클리어 타임 03:05.250',
  );

  const tabs = page.getByRole('tablist', { name: '파티' }).getByRole('tab');
  await expect(tabs).toHaveText(['1파티']);
  const panel = shownPanel(page);
  // The formation cards: the name lines say the stars; the borrowed one has the "A" badge.
  await expect(panel.getByRole('list', { name: '스트라이커' }).locator('.fcard-label')).toHaveText([
    `${student(10001).name}, 5성, 전무 3성`,
  ]);
  const specials = panel.getByRole('list', { name: '스페셜' });
  await expect(specials.locator('.fcard-label')).toHaveText([student(20001).name]);
  // The name under each card is the way to the student (68.4).
  await expect(
    panel.getByRole('link', { name: `${student(10001).name} 학생 정보` }),
  ).toHaveAttribute('href', '/students/10001');
  await expect(specials.getByRole('img', { name: '조력자' })).toBeVisible();
  await expect(panel.getByRole('button', { name: /빼기$/ })).toHaveCount(0);
  // The "시작 스킬 순서" row, not dragged here.
  const skills = panel.getByRole('list', { name: '시작 스킬 순서 · 2/5' });
  await expect(skills.locator('.visually-hidden')).toHaveText([
    `1번 ${student(10001).name}`,
    `2번 ${student(20001).name}`,
    ...Array(3).fill('시작 스킬 빈 자리'),
  ]);
  await expect(skills.locator('[aria-roledescription], button')).toHaveCount(0);
  await expect(panel.locator('.start-hp')).toHaveText('시작 체력 111줄/1000만');

  await expect(panel.locator('li.tactic-card')).toHaveCount(3);
  // Each band's name holds the letters it shows (WCAG 2.5.3), said once.
  const bands = panel.locator('.card-toggle');
  const names = ['코스트 6.5', '남은 시간 3분 30초, 03:30.000', '시점 없음'];
  await expect(bands).toHaveCount(names.length);
  for (const [at, name] of names.entries()) {
    await expect(bands.nth(at)).toHaveAccessibleName(name);
  }
  await expect(bands.locator('.timing-value')).toHaveText(['6.5', '03:30.000']);
  await expect(panel.locator('li.step-divider')).toHaveText('2페이즈');
  await expect(cardOf(page, '코스트 6.5').locator('.step-memo')).toHaveText(
    '치명타가 안 뜨면 다시 시작',
  );
  // The four kinds of target, each with its hidden words.
  await expect(panel.locator('.target-spoken')).toHaveText([
    `, 대상 ${student(10001).name}`,
    ', 대상 보스',
    `, 대상 ${gimmick(32).name}, 기믹`,
    ', 대상 좌 컨트롤러, 직접 입력',
  ]);
  // The variant the example stores is kept in the document but neither drawn nor read
  // (direction.md 4.2 "스킬 이름(변형)").
  await expect(panel.locator('.block-variant')).toHaveCount(0);
  await expect(panel).not.toContainText('변형 이름');
  await expect(panel.locator('.block-custom')).toHaveText('직접 입력, 목록에 없는 기믹');
});

/**
 * Saves the spec 6.3 example as the logged-in member through the API, as the editor of step 8 will:
 * POST makes a private tactic, PUT saves its content. Returns the public id.
 */
async function saveExampleThroughApi(context: BrowserContext, page: Page): Promise<string> {
  const headers = { 'X-XSRF-TOKEN': await csrfToken(context, page) };
  const conditions = {
    bossKey: READ_BOSS.key,
    content: 'total_assault',
    terrain: READ_BOSS.terrain,
    armorType: READ_BOSS.armorType,
    difficulty: 'insane',
  };
  const made = await page.request.post('/api/v1/tactics', { headers, data: conditions });
  expect(made.status(), await made.text()).toBe(201);
  const { publicId, revision } = (await made.json()) as { publicId: string; revision: number };
  const saved = await page.request.put(`/api/v1/tactics/${publicId}`, {
    headers,
    data: {
      revision,
      tactic: {
        ...conditions,
        title: '저장한 택틱',
        description: '',
        seasonId: null,
        videoUrl: null,
        score: null,
        document: JSON.parse(EXAMPLE_DOCUMENT),
      },
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  return publicId;
}

/** Logs out from the sidebar's account place (direction.md 5.1a). */
async function logOut(page: Page): Promise<void> {
  const sidebar = page.locator('.frame-side');
  await sidebar.getByRole('button', { name: '로그아웃' }).click();
  await expect(sidebar.getByRole('button', { name: '로그인' })).toBeVisible();
}

function setTactic(publicId: string, set: string): Promise<void> {
  return withDatabase(async (db) => {
    const result = await db.query(`update ${table('tactics')} set ${set} where public_id = $1`, [
      publicId,
    ]);
    expect(result.rowCount, `the tactic ${publicId}`).toBe(1);
  });
}

const PRIVATE_NOTICE = '비공개 택틱입니다. 나만 볼 수 있습니다.';
const HIDDEN_NOTICE = '관리자가 숨긴 택틱입니다. 다른 사람에게는 보이지 않습니다.';

// Spec 10, step 7's criterion, run by itself: the example saved through the API reads back.
// The byline keeps a space on each side of the name, short or long (5.10, 53): the drawn gap
// before the name and before "선생님" is a space's width, and the text reads with its spaces.
for (const name of ['시험선생', '가나다라마바사아자차카타파하가나']) {
  test(`the byline draws a space on each side of a ${[...name].length}-letter name`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.route(`**/api/v1/tactics/${READ_EXAMPLE_ID}`, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.author.displayName = name;
      await route.fulfill({ response, json });
    });
    await openTactic(page, READ_EXAMPLE_ID);
    const by = page.locator('.read-by');
    await expect(by).toHaveText(`작성자 ${name} 선생님`);
    const gaps = await by.evaluate((element) => {
      const person = (element.querySelector('.read-person') as HTMLElement).getBoundingClientRect();
      const text = (node: Node, from: number, to: number) => {
        const range = document.createRange();
        range.setStart(node, from);
        range.setEnd(node, to);
        return range.getBoundingClientRect();
      };
      const nodes = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
      const first = nodes.find((node) => node.textContent?.includes('작성자')) as Node;
      const last = nodes.find((node) => node.textContent?.includes('선생님')) as Node;
      const start = (last.textContent ?? '').indexOf('선생님');
      const end = (first.textContent ?? '').indexOf('작성자') + 3;
      return {
        before: person.left - text(first, 0, end).right,
        after: text(last, start, start + 3).left - person.right,
      };
    });
    expect(gaps.before).toBeGreaterThan(2);
    expect(gaps.after).toBeGreaterThan(2);
  });
}

// The byline with the longest names (direction.md 53): 16 Hangul letters (the limit) and a
// 30-letter name with no space stored before the limit (and a wide one that cannot fit at 390).
// One line, 12px from 14 letters, and only the name cut with "…" so "선생님" stays; the full name
// in its title.
const LONG_AUTHORS = ['가나다라마바사아자차카타파하가나', 'a'.repeat(30), 'W'.repeat(30)];
for (const width of [320, 390, 1280]) {
  test(`at ${width} a long author name keeps the byline on one line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    for (const name of LONG_AUTHORS) {
      await page.route(`**/api/v1/tactics/${READ_EXAMPLE_ID}`, async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        json.author.displayName = name;
        await route.fulfill({ response, json });
      });
      await openTactic(page, READ_EXAMPLE_ID);
      const by = page.locator('.read-by');
      await expect(by).toHaveText(`작성자 ${name} 선생님`);
      await expect(by).toHaveClass('read-by is-long');
      const person = by.locator('.read-person');
      await expect(person).toHaveAttribute('title', name);
      const fit = await by.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const line = (element.parentElement as HTMLElement).getBoundingClientRect();
        const person = element.querySelector('.read-person') as HTMLElement;
        const last = document.createRange();
        last.selectNodeContents(element.lastChild as Node);
        return {
          size: getComputedStyle(element).fontSize,
          oneLine: box.height < 2 * Number.parseFloat(getComputedStyle(element).lineHeight),
          inside: box.right <= line.right + 0.5,
          tailInside: last.getBoundingClientRect().right <= line.right + 0.5,
          cut: person.scrollWidth > person.clientWidth,
        };
      });
      expect(fit).toMatchObject({ size: '12px', oneLine: true, inside: true, tailInside: true });
      // 16 Hangul letters fit at 320 at 12px; the 30-letter test name is cut where it does not.
      if (name.length === 16) expect(fit.cut).toBe(false);
      if (name.startsWith('W') && width < 1280) expect(fit.cut).toBe(true);
      await expectFits(page, width, `the byline at ${width} with ${name.length} letters`);
      await page.unrouteAll();
    }
  });
}

test('the tactic saved through the API reads back on the screen', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await saveExampleThroughApi(context, page);

  await openTactic(page, publicId);
  await expect(page.locator('.read-notice')).toHaveText(PRIVATE_NOTICE);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('저장한 택틱');
  await expect(page.locator('.read-band .ig-top')).toHaveText(TOP);
  await expect(page.locator('.read-by')).toHaveText('작성자 작성자 선생님');
  await expect(shownPanel(page).locator('li.tactic-card')).toHaveCount(3);
  await expect(shownPanel(page).locator('li.step-divider')).toHaveText('2페이즈');

  await logOut(page);
  await expectNotFound(page, publicId);

  await signUp(page, READER_SUBJECT, '다른회원');
  await expectNotFound(page, publicId);
  await logOut(page);

  await setTactic(publicId, `visibility = 'link', published_at = now()`);
  await openTactic(page, publicId);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('저장한 택틱');
  await expect(page.locator('.read-notice')).toHaveCount(0);
});

test('a hidden tactic shows its author and an admin the hidden notice', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await saveExampleThroughApi(context, page);
  await setTactic(publicId, `visibility = 'link', published_at = now(), hidden_at = now()`);

  await openTactic(page, publicId);
  await expect(page.locator('.read-notice')).toHaveText(HIDDEN_NOTICE);
  await logOut(page);

  await expectNotFound(page, publicId);

  await signUp(page, READER_SUBJECT, '다른회원');
  await expectNotFound(page, publicId);
  await logOut(page);

  // A name that looks like the operator's ("관리자") is refused, the admin's too.
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await openTactic(page, publicId);
  await expect(page.locator('.read-notice')).toHaveText(HIDDEN_NOTICE);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('저장한 택틱');
});

/** A point of [target]'s box: its middle, or [inset] px inside its bottom right corner. */
async function pointOf(target: Locator, where: 'middle' | { inset: number }) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (box === null) throw new Error('not on the screen');
  return where === 'middle'
    ? { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    : { x: box.x + box.width - where.inset, y: box.y + box.height - where.inset };
}

/** The value a color token takes on this page, as getComputedStyle writes a color. */
function tokenColor(page: Page, token: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement('div');
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, token);
}

// The mouse presses at a point, as a person does, so what is drawn on top there takes the press:
// the button's cover must lie over the blocks (z-index 1), or a press on a block would miss it.
// The face tiles lie above the cover (z-index 2) for their name bubbles, and hand a plain click to
// the card's button (NameBubble.tsx). jsdom does not lay anything out, so this is the browser's to
// check.
test('pressing anywhere on a card marks it alone', async ({ page }) => {
  await openTactic(page, READ_EXAMPLE_ID);
  const first = cardOf(page, '코스트 6.5');
  const second = cardOf(page, '남은 시간 3분 30초, 03:30.000');
  const firstButton = first.locator('.card-toggle');
  const secondButton = second.locator('.card-toggle');
  const pressed = page.locator('.card-toggle[aria-pressed="true"]');

  const presses: [string, Locator, 'middle' | { inset: number }][] = [
    ['the band', first.locator('.timing-band'), 'middle'],
    ['the middle of a block', first.locator('.block').first(), 'middle'],
    ['a face', first.locator('.face-tile').first(), 'middle'],
    ['the memo', first.locator('.step-memo'), 'middle'],
    ['the empty corner', first, { inset: 10 }],
    ['the band again', first.locator('.timing-band'), 'middle'],
  ];
  let on = false;
  for (const [what, target, where] of presses) {
    const point = await pointOf(target, where);
    await page.mouse.click(point.x, point.y);
    on = !on;
    await expect(firstButton, `after a press on ${what}`).toHaveAttribute(
      'aria-pressed',
      String(on),
    );
  }
  // The six presses let it go again.
  await expect(pressed).toHaveCount(0);

  await firstButton.click();
  await expect(first).toHaveClass(/\bis-pressed\b/);
  // The face changes color over 120ms: what it ends at.
  const sun = await tokenColor(page, '--sun');
  await expect
    .poll(
      () =>
        first
          .locator('.timing-band')
          .evaluate((element) => getComputedStyle(element, '::before').backgroundColor),
      { message: 'the pressed band' },
    )
    .toBe(sun);
  await expect(first).toHaveCSS('border-top-width', '2px');
  await expect(first).toHaveCSS('border-top-color', await tokenColor(page, '--sun-edge'));

  // Another card takes the mark: one at a time.
  await secondButton.click();
  await expect(secondButton).toHaveAttribute('aria-pressed', 'true');
  await expect(firstButton).toHaveAttribute('aria-pressed', 'false');
  await expect(pressed).toHaveCount(1);
  await expect(first).toHaveCSS('border-top-width', '1px');

  // axe with a card pressed: the sun band and its number (plan section 8), in both themes. This
  // file runs only in the light project, so the dark one opens here by the attribute.
  expect(
    await seriousViolations(page),
    'serious and critical violations with a card pressed',
  ).toEqual([]);

  await applyDarkTheme(page);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await secondButton.click();
  await expect(secondButton).toHaveAttribute('aria-pressed', 'true');
  expect(
    await seriousViolations(page),
    'serious and critical violations with a card pressed, dark',
  ).toEqual([]);
});

test('the party tabs answer the arrow keys', async ({ page }) => {
  await openTactic(page, READ_TWO_PARTIES_ID);
  const tabs = page.getByRole('tablist', { name: '파티' }).getByRole('tab');
  await expect(tabs).toHaveText(['앞 파티', '파티2']);
  const [front, second] = [tabs.nth(0), tabs.nth(1)];
  const frontCard = page.locator('#card-s1');
  const secondCard = page.locator('#card-s3');

  const expectChosen = async (chosen: Locator, other: Locator) => {
    await expect(chosen).toHaveAttribute('aria-selected', 'true');
    await expect(chosen).toHaveAttribute('tabindex', '0');
    await expect(chosen).toBeFocused();
    await expect(other).toHaveAttribute('aria-selected', 'false');
    await expect(other).toHaveAttribute('tabindex', '-1');
  };

  await front.focus();
  await expectChosen(front, second);
  await expect(frontCard).toBeVisible();
  await expect(secondCard).toBeHidden();

  await page.keyboard.press('ArrowRight');
  await expectChosen(second, front);
  await expect(frontCard).toBeHidden();
  await expect(secondCard).toBeVisible();
  await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'party-tab-2');

  // Round at the ends, and Home and End.
  await page.keyboard.press('ArrowRight');
  await expectChosen(front, second);
  await page.keyboard.press('ArrowLeft');
  await expectChosen(second, front);
  await page.keyboard.press('Home');
  await expectChosen(front, second);
  await page.keyboard.press('End');
  await expectChosen(second, front);
  await expect(secondCard).toBeVisible();
});

// The chosen party and the pressed card are screen state only (plan step 7, decision 10).
test('the address does not change while browsing parties and cards', async ({ page }) => {
  await openTactic(page, READ_TWO_PARTIES_ID);
  const address = page.url();
  const history = await page.evaluate(() => window.history.length);
  const tabs = page.getByRole('tablist', { name: '파티' }).getByRole('tab');

  await page.locator('#card-s1 .card-toggle').click();
  await tabs.nth(1).click();
  await page.locator('#card-s3 .card-toggle').click();
  await tabs.nth(0).click();
  // The first party kept its pressed card while the second showed.
  await expect(page.locator('#card-s1 .card-toggle')).toHaveAttribute('aria-pressed', 'true');

  expect(page.url()).toBe(address);
  expect(await page.evaluate(() => window.history.length)).toBe(history);

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.card-toggle[aria-pressed="true"]')).toHaveCount(0);
  expect(page.url()).toBe(address);
});

test('a student without an image shows the name', async ({ page }) => {
  await openTactic(page, READ_EXAMPLE_ID);
  const panel = shownPanel(page);
  const strikers = panel.getByRole('list', { name: '스트라이커' });
  const specials = panel.getByRole('list', { name: '스페셜' });

  // 10001 has the test icon, and it is drawn; 20001 has none, and its name stands in its place.
  const icon = strikers.locator('img');
  await expect(icon).toHaveCount(1);
  await expect
    .poll(() =>
      icon.evaluate((image: HTMLImageElement) => (image.complete ? image.naturalWidth : 0)),
    )
    .toBeGreaterThan(0);
  await expect(specials.locator('img')).toHaveCount(0);
  await expect(specials.locator('.fcard-noface')).toHaveText(student(20001).name);
  await expect(specials.locator('.fcard-noface')).toBeVisible();

  // In a block (20001's EX on 10001) no name is drawn under a face (direction.md 29.5, and
  // "이름 보기" was removed, 29.7): the name of the student without a face stands in its place, and
  // the other one's is never drawn.
  const block = cardOf(page, '코스트 6.5').locator('.block').first();
  const user = block.locator('.student-figure').first();
  const target = block.locator('.block-target .student-figure');
  await expect(user.locator('img')).toHaveCount(0);
  await expect(target.locator('img')).toHaveCount(1);
  await expect(page.getByRole('button', { name: '이름 보기' })).toHaveCount(0);
  await expect(user.getByText(student(20001).name)).toBeVisible();
  await expect(target.locator('.student-name')).toHaveCount(0);
  await expect(specials.locator('.fcard-noface')).toBeVisible();

  // A choice a browser stored before the removal is not read any more.
  await page.evaluate(() => window.localStorage.setItem('mollu-archive.names', 'shown'));
  await page.reload();
  await expect(cardOf(page, '코스트 6.5')).toBeVisible();
  await expect(target.locator('.student-name')).toHaveCount(0);
  await expect(user.getByText(student(20001).name)).toBeVisible();
});

// The name bubble (direction.md 4.2 "이름을 끈 채 누군지 알기"): with the names off, the mouse on a
// face shows its name over it, drawn by CSS from data-name; the page's text does not change.
test('a face shows its name in a bubble while the mouse is on it', async ({ page }) => {
  await openTactic(page, READ_EXAMPLE_ID);
  const tile = cardOf(page, '코스트 6.5').locator('.block-target .face-tile');
  await expect(tile).toHaveAttribute('data-name', student(10001).name);
  const bubble = () => tile.evaluate((element) => getComputedStyle(element, '::after').display);
  expect(await bubble()).toBe('none');
  await tile.hover();
  await expect(tile).toHaveAttribute('data-bubble', 'true');
  await expect.poll(bubble).toBe('block');
  // The bubble is drawn, not written: the card's button reads as before.
  await expect(cardOf(page, '코스트 6.5').locator('.card-toggle')).toHaveAccessibleName(
    '코스트 6.5',
  );
  // WCAG 1.4.13: the mouse may move onto the bubble, which stays, and Escape closes it in place.
  const box = await tile.boundingBox();
  if (box === null) throw new Error('the tile has no box');
  await page.mouse.move(box.x + box.width / 2, box.y - 12);
  await expect(tile).toHaveAttribute('data-bubble', 'true');
  await page.keyboard.press('Escape');
  await expect(tile).not.toHaveAttribute('data-bubble');
  await expect.poll(bubble).toBe('none');
  // Closed, it stays closed while the mouse stays: WebKit still counts the mouse as on the tile.
  // Off and on again, it shows.
  await page.mouse.move(0, 0);
  await tile.hover();
  await expect(tile).toHaveAttribute('data-bubble', 'true');
  await page.mouse.move(0, 0);
  await expect(tile).not.toHaveAttribute('data-bubble');
  await expect.poll(bubble).toBe('none');
});

// A block with a target fits its card on a phone (spec 10, step 7: no overflow at 390px): the
// target follows the face on the same line, or wraps under it, but never leaves the card.
test('a block with a target stays inside its card at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTactic(page, READ_EXAMPLE_ID);
  for (const name of ['코스트 6.5', '남은 시간 3분 30초, 03:30.000', '시점 없음']) {
    const card = cardOf(page, name);
    const cardBox = await card.boundingBox();
    if (cardBox === null) throw new Error(`no card ${name}`);
    const blocks = card.locator('.block:has(.block-target)');
    expect(await blocks.count(), `blocks with a target in ${name}`).toBeGreaterThan(0);
    for (const block of await blocks.all()) {
      const box = await block.boundingBox();
      if (box === null) throw new Error(`no block in ${name}`);
      expect(box.x, `the left of a block in ${name}`).toBeGreaterThanOrEqual(cardBox.x);
      expect(box.x + box.width, `the right of a block in ${name}`).toBeLessThanOrEqual(
        cardBox.x + cardBox.width,
      );
    }
  }
});

// direction.md 4.2 "Frame spacing": a block with a target is a 44px plate, so a row with a gimmick
// box, a plate and a bare face is one 44px line.
test('a plate is 44px high on the read screen, and a mixed row is one line', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTactic(page, READ_EDITOR_BASICS_ID);
  const card = cardOf(page, 'Auto, 자동 전투에 맡김');
  const boxes = await card.locator('.block-list > li.block').evaluateAll((blocks) =>
    blocks.map((block) => {
      const { y, height } = block.getBoundingClientRect();
      return { y, height, framed: block.classList.contains('is-framed') };
    }),
  );
  expect(boxes.some((each) => each.framed)).toBe(true);
  for (const each of boxes) {
    expect(each.height).toBeCloseTo(44, 1);
    expect(each.y).toBeCloseTo(boxes[0].y, 1);
  }
});

// Plan step 8: the timings Auto and 즉시, no arrow before a common block of V6 (direction.md 32.9)
// and the form badge, as the browser draws them (direction.md 5.8).
test("the read screen draws step 8's timings, no arrows and form numbers", async ({ page }) => {
  await openTactic(page, READ_EDITOR_BASICS_ID);
  const panel = shownPanel(page);

  const bands = panel.locator('.card-toggle');
  const names = ['Auto, 자동 전투에 맡김', '즉시, 앞 카드 바로 뒤', '코스트 4'];
  await expect(bands).toHaveCount(names.length);
  for (const [at, name] of names.entries()) {
    await expect(bands.nth(at)).toHaveAccessibleName(name);
  }
  await expect(bands.locator('.timing-value')).toHaveText(['Auto', '즉시', '4']);
  // The value is as wide as its text, not the editor's 7rem field.
  const widths = await bands
    .locator('.timing-value')
    .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().width));
  for (const width of widths) expect(width).toBeLessThan(112);

  // V6's common blocks by name, as the read answer gives them.
  const shown = ['퍼즈컨', '재장전 캔슬', '오토', '그로기'];
  await expect(panel.locator('.block-gimmick .block-name')).toHaveText(shown);
  // No arrow before a block, even where its gimmick has one (direction.md 32.9): a card's first
  // block has nothing before it and no room made, every other one the triangle.
  expect(V6_COMMON_BLOCKS.some((each) => shown.includes(each.name) && each.arrowBefore)).toBe(true);
  const looks = await panel.locator('.block-list > li').evaluateAll((blocks) =>
    blocks.map((block) => {
      const before = getComputedStyle(block, '::before');
      return {
        first: block.previousElementSibling === null,
        mask: before.content === 'none' ? null : before.maskImage,
        margin: getComputedStyle(block).marginLeft,
      };
    }),
  );
  const triangle = looks.find((look) => !look.first)?.mask;
  expect(triangle).toMatch(/^url\(/);
  for (const look of looks) {
    expect(look).toEqual({ first: look.first, mask: look.first ? null : triangle, margin: '0px' });
  }

  // The form badge on 10004's face, 16px at +2px on the face inside a framed plate; on the formation cards
  // the form mark after the name, not pressed, said as "폼 n번".
  const strikers = panel.getByRole('list', { name: '스트라이커' }).getByRole('listitem');
  await expect(strikers.locator('.form-mark .form-no')).toHaveText(['1번', '2번']);
  await expect(strikers.nth(0).locator('.form-mark')).toBeVisible();
  await expect(strikers.locator('.form-mark .visually-hidden')).toHaveText([
    ', 폼 1번',
    ', 폼 2번',
  ]);
  await expect(strikers.locator('button')).toHaveCount(0);
  const ex = cardOf(page, 'Auto, 자동 전투에 맡김').locator('.block-ex');
  const badge = await ex.locator('.form-badge').boundingBox();
  const face = await ex.locator('.face-frame-44 img').boundingBox();
  if (badge === null || face === null) throw new Error('no badge or face');
  expect([badge.width, badge.height, badge.x - face.x, badge.y - face.y]).toEqual([16, 16, 2, 2]);
  expect([face.width, face.height]).toEqual([44, 44]);
  expect((await ex.boundingBox())?.height).toBeCloseTo(44, 1);
  await expect(ex.locator('.block-spoken')).toHaveText(`EX ${student(10004).name} 폼 1`);

  // The five start skills in the row, the three in hand glowing yellow and the rest sky.
  const skills = panel.getByRole('list', { name: '시작 스킬 순서 · 5/5' });
  await expect(skills.locator('.visually-hidden')).toHaveText([
    `1번 ${student(10004).name} 폼 1`,
    `2번 ${student(10001).name}`,
    `3번 ${student(20001).name}`,
    `4번 ${student(10005).name} 폼 2`,
    `5번 ${student(9001).name}`,
  ]);
  const glow = skills.locator('.fcard-mini');
  await expect(glow.nth(2)).toHaveClass(/\bis-hand\b/);
  await expect(glow.nth(3)).toHaveClass(/\bis-next\b/);
});

test('a switched-off gimmick keeps its name', async ({ page }) => {
  await openTactic(page, READ_EXAMPLE_ID);
  const card = cardOf(page, '남은 시간 3분 30초, 03:30.000');
  // 32 is switched off (READ_GIMMICKS) and is the target here; 31 is on and a block.
  await expect(card.locator('.target-name.is-gimmick')).toHaveText(gimmick(32).name);
  await expect(card.locator('.target-name.is-gimmick')).toBeVisible();
  await expect(card.locator('.block-gimmick')).toHaveText(gimmick(31).name);
});

test('there is no theme switch on the read screen and the header one turns it dark', async ({
  page,
}) => {
  await openTactic(page, READ_EXAMPLE_ID);
  const toggle = page.getByRole('button', { name: '다크 모드' });
  await expect(toggle).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('button', { name: /모드$/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBeNull();
  await toggle.click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

// The read screen is the one place where the whole title must be readable (direction.md 5.10c):
// the h1 is never clipped, and the band grows with it.
test('a 100-letter title is never cut, and the band grows with it', async ({ page }) => {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await openTactic(page, READ_LONG_TEXT_ID);
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toHaveText(LONG_TITLE);
    const sizes = await title.evaluate((element) => ({
      scroll: element.scrollHeight,
      client: element.clientHeight,
      wide: element.scrollWidth - element.clientWidth,
      lines: Math.round(
        element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight),
      ),
    }));
    expect(sizes.scroll, `no cut at ${width}px`).toBeLessThanOrEqual(sizes.client);
    expect(sizes.wide, `no overflow at ${width}px`).toBeLessThanOrEqual(0);
    expect(sizes.lines, `wraps at ${width}px`).toBeGreaterThan(1);
    const band = await page.locator('header.read-band').boundingBox();
    const box = await title.boundingBox();
    if (band === null || box === null) throw new Error('not on the screen');
    expect(box.y + box.height, `inside the band at ${width}px`).toBeLessThanOrEqual(
      band.y + band.height,
    );
    // The picture formulas follow the band's measured height, inside its border (the padding
    // box, which the picture fills).
    const measured = await page
      .locator('header.read-band')
      .evaluate((element) => [element.style.getPropertyValue('--band-h'), element.clientHeight]);
    expect(measured[0]).toBe(`${measured[1]}px`);
    expect(Number(measured[1])).toBeLessThan(band.height);
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.getBoundingClientRect().width,
    }));
    expect(widths.scroll, `no page overflow at ${width}px`).toBeLessThanOrEqual(widths.client);
  }
});

/** The head band's picture box and strip, in page pixels, and what the picture formulas read. */
function bandGeometry(page: Page) {
  return page.locator('header.read-band').evaluate(async (band) => {
    // The band measures itself in the first frame it is drawn in, before the paint: two frames on,
    // that frame is over, and a value still missing is the page's fault.
    for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
    const rect = (selector: string) => band.querySelector(selector)?.getBoundingClientRect();
    const art = band.querySelector('.ig-art') as HTMLElement;
    return {
      band: band.getBoundingClientRect(),
      border: band.clientTop,
      art: art.getBoundingClientRect(),
      artPosition: getComputedStyle(art).position,
      strip: rect('.read-strip'),
      stripHeight: (band.querySelector('.read-strip') as HTMLElement | null)?.offsetHeight,
      stripVar: (band as HTMLElement).style.getPropertyValue('--strip-h'),
      textMinHeight: getComputedStyle(band.querySelector('.ig-text') as Element).minHeight,
    };
  });
}

// Layout O4b (direction.md 5.10c, user decision 2026-12-07): on a wide screen the boss's box starts
// 10rem before the info column's end and ends on the score strip, so the strip never covers it.
test('the boss picture box sits above the score strip, and the phone keeps its band', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  await openTactic(page, READ_EXAMPLE_ID);
  const wide = await bandGeometry(page);
  if (!wide.strip) throw new Error('the example has a strip');
  expect(wide.band.width).toBe(640);
  // The words' area is at least 9rem (a 144px boss), and the strip below it.
  expect(wide.art.height).toBeCloseTo(144, 0);
  expect(wide.band.height).toBeCloseTo(2 * wide.border + 144 + wide.strip.height, 0);
  expect(wide.art.left - wide.band.left - wide.border).toBeCloseTo(13 * 16, 0);
  expect(wide.art.right).toBeCloseTo(wide.band.right - wide.border, 0);
  expect(wide.art.bottom).toBeCloseTo(wide.strip.top, 0);
  expect(wide.stripVar).toBe(`${wide.stripHeight}px`);

  // No score and no video: no strip, and the box reaches the band's foot.
  await openTactic(page, READ_TWO_PARTIES_ID);
  const bare = await bandGeometry(page);
  expect(bare.strip).toBeUndefined();
  expect(bare.stripVar).toBe('0px');
  expect(bare.art.bottom).toBeCloseTo(bare.band.bottom - bare.border, 0);

  // 390: the card's phone layout, the picture as a band in the flow above the words, none of the
  // wide rules.
  await page.setViewportSize({ width: 390, height: 844 });
  await openTactic(page, READ_EXAMPLE_ID);
  const phone = await bandGeometry(page);
  expect(phone.artPosition).toBe('relative');
  expect(phone.textMinHeight).toBe('auto');
  expect(phone.art.left).toBeCloseTo(phone.band.left + phone.border, 0);
  expect(phone.art.top).toBeCloseTo(phone.band.top + phone.border, 0);
});

test('the card ring is an outline on the card', async ({ page }) => {
  await openTactic(page, READ_EXAMPLE_ID);
  // The stop before the first card is the spec table's "학생 상세 스펙" (closed); Tab from
  // there, so :focus-visible holds.
  await shownPanel(page).locator('.spec-details summary').focus();
  await page.keyboard.press('Tab');
  const button = cardOf(page, '코스트 6.5').locator('.card-toggle');
  await expect(button).toBeFocused();
  const card = cardOf(page, '코스트 6.5');
  await expect(card).toHaveCSS('outline-style', 'solid');
  await expect(card).toHaveCSS('outline-width', '2px');
  await expect(card).toHaveCSS('outline-color', await tokenColor(page, '--focus'));
  // The button draws none of its own.
  await expect(button).toHaveCSS('outline-style', 'none');
});

// A phone's first screen holds the head band with its strip, the score and the reference video
// (direction.md 5.10c; plan section 7.3), for a tactic of usual lengths. The longest one (a
// 100-letter title and a 16-letter name) may push them below, and that is left to the screenshots;
// it must still fit the width. The two-party tactic has neither a score nor a video, so only its
// width is checked (spec 10, step 7: no overflow at 390px).
test("the score and the reference video are on a phone's first screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const publicId of [READ_EXAMPLE_ID, READ_LONG_TEXT_ID, READ_TWO_PARTIES_ID]) {
    const firstScreen = publicId === READ_EXAMPLE_ID;
    await openTactic(page, publicId);
    if (publicId !== READ_TWO_PARTIES_ID) {
      const strip = page.locator('.read-strip');
      const score = strip.locator('.read-score');
      // The long tactic's address is not YouTube's: a link in the same place.
      const video = strip.locator('.read-play');
      for (const [what, target] of [
        ['the score', score],
        ['the reference video', video],
      ] as const) {
        const box = await target.boundingBox();
        if (box === null) throw new Error(`${what} is not on the screen`);
        if (firstScreen) {
          expect(box.y + box.height, `the bottom of ${what} of ${publicId}`).toBeLessThanOrEqual(
            844,
          );
        }
      }
    }
    const widths = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      pageWidth: document.documentElement.getBoundingClientRect().width,
    }));
    expect(widths.scrollWidth, `${publicId} at 390px`).toBeLessThanOrEqual(widths.pageWidth);
  }

  // The example's short description is a paragraph; the long one starts closed on a phone.
  await openTactic(page, READ_EXAMPLE_ID);
  await expect(page.locator('p.read-description')).toBeVisible();
  await expect(page.locator('details.read-description')).toHaveCount(0);
  await openTactic(page, READ_LONG_TEXT_ID);
  const details = page.locator('details.read-description');
  await expect(details).not.toHaveAttribute('open');
  await expect(page.locator('.read-description-text')).toBeHidden();
  await page.getByText('설명 보기').click();
  await expect(details).toHaveAttribute('open');
  await expect(page.locator('.read-description-text')).toBeVisible();
});

test('the long description starts open on a wide screen and closed on a phone', async ({
  page,
}) => {
  const details = page.locator('details.read-description');
  const expectScoreAndVideo = async () => {
    await expect(page.locator('.read-strip .read-score')).toBeVisible();
    await expect(page.locator('.read-strip .read-play')).toBeVisible();
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await openTactic(page, READ_LONG_TEXT_ID);
  await expect(details).not.toHaveAttribute('open');
  await expectScoreAndVideo();

  await page.setViewportSize({ width: 1280, height: 800 });
  await openTactic(page, READ_LONG_TEXT_ID);
  await expect(details).toHaveAttribute('open');
  await expectScoreAndVideo();

  // Closed by the person, it stays closed while the window changes.
  await page.getByText('설명 보기').click();
  await expect(details).not.toHaveAttribute('open');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(details).not.toHaveAttribute('open');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(LONG_TITLE);
});

// The band's color change is motion only for those who have not asked for less (direction.md 4.7).
test('with reduced motion the band changes color at once', async ({ page }) => {
  const durationOf = () =>
    page
      .locator('.timing-band')
      .first()
      .evaluate((element) => getComputedStyle(element, '::before').transitionDuration);

  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await openTactic(page, READ_EXAMPLE_ID);
  expect(await durationOf(), 'without a wish for less motion').toBe('0.12s');

  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await durationOf(), 'with reduced motion').toBe('0s');
});

// Wide screens (direction.md 33.2): below the full 100rem frame the cards take the frame's width
// under the 40rem head; once the page's content is the full frame, two panes, the cards on the
// right from the top.
test('the cards take the frame, and beside the head once the frame is full', async ({
  page,
  context,
}) => {
  const box = async (selector: string) => {
    const found = await page.locator(selector).first().boundingBox();
    if (!found) throw new Error(`${selector} is not drawn`);
    return found;
  };
  const steps = '.party-panel:not([hidden]) .step-list';
  await page.setViewportSize({ width: 1600, height: 900 });
  await openTactic(page, READ_EXAMPLE_ID);
  const head = await box('.read-head');
  expect(head.width).toBe(640);
  // The frame: the page column's content box, whatever room the scrollbar keeps.
  const frame = await page.locator('.site-frame > .page').evaluate((element) => {
    const style = getComputedStyle(element);
    return (
      element.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight)
    );
  });
  expect((await box(steps)).width).toBeCloseTo(frame, 0);
  expect((await box(steps)).y).toBeGreaterThan(head.y + head.height);

  await page.setViewportSize({ width: 1920, height: 900 });
  const left = await box('.read-head');
  const right = await box(steps);
  expect(right.x).toBe(left.x + 640 + 32);
  expect(right.y).toBe(left.y);
  expect((await box('.party-lineup')).width).toBe(640);
  // The clear time right under the cards, in their column, 24px after the last card (user
  // decision 2026-12-11).
  const last = await box(`${steps} > li:last-child`);
  const time = await box('.party-panel:not([hidden]) .read-clear-time');
  expect(time.x).toBe(right.x);
  expect(Math.abs(time.y - (last.y + last.height) - 24)).toBeLessThanOrEqual(1);

  // With the private notice first on the left, the notice and the cards still start together.
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await openTactic(page, await saveExampleThroughApi(context, page));
  const notice = await box('.read-notice');
  expect((await box(steps)).y).toBe(notice.y);
});

// A frame a fraction under 100rem (the content box can come out at 1599.99px) must still split in
// two panes: the cards stay on the right, never dropped below the head (user report 2026-12-11).
test('a frame a hair under 100rem keeps the cards in the right pane', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 900 });
  await openTactic(page, READ_EXAMPLE_ID);
  await page.addStyleTag({ content: '.site-frame { --frame: 1599.5px; }' });
  const steps = page.locator('.party-panel:not([hidden]) .step-list');
  await expect(steps).toBeVisible();
  const head = await page.locator('.read-head').first().boundingBox();
  const cards = await steps.boundingBox();
  if (!head || !cards) throw new Error('not drawn');
  expect(cards.x).toBeGreaterThanOrEqual(head.x + head.width);
  expect(cards.y).toBe(head.y);
});
