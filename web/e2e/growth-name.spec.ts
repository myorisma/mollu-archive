import { expect, type Locator, type Page, test } from '@playwright/test';
import {
  table as dbTable,
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  withDatabase,
} from './accounts';
import { createTactic, openEditor } from './editor';
import { E2E_STUDENT } from './global-setup';
import { cueOf, scrollBox } from './table-cue';
import { readPath } from './tactics';

// A student's name in the 학생 상세 스펙 table never wraps (direction.md 32.2): line 1 is the base
// name with its form number (16px Bold, 14px from 7 characters), line 2 the variant (12px Medium)
// and then the 조력자 "A" badge (16 x 18, hidden from assistive tech, ", 조력자" in the text).
// The columns keep their widths (10rem from 48rem, 8.5rem below) and the rows stay 44px, so the
// room left for the scrolling columns does not change. The students are this test's only, taken
// out again at its end.

const STUDENTS = [
  { id: 9811, name: '미사카 미코토', form: null },
  { id: 9812, name: '시로코*테러', form: null },
  { id: 9813, name: '하나에(크리스마스)', form: null },
  { id: 9814, name: '호시노(무장)', form: 1 },
  { id: 9815, name: '쇼쿠호 미사키', form: null },
  { id: 9816, name: '스미레(아르바이트)', form: null },
  // Not a real name (10 characters): it reaches the guard, one line cut with an ellipsis.
  { id: 9817, name: '아이리 알레프 제로(수영복)', form: 1 },
] as const;

const DOCUMENT = {
  schemaVersion: 2,
  parties: [
    {
      members: [
        { slot: 'striker1', studentId: 9811, assist: false },
        { slot: 'striker2', studentId: 9812, assist: false },
        { slot: 'striker3', studentId: 9814, assist: false },
        { slot: 'striker4', studentId: 9816, assist: true },
        { slot: 'special1', studentId: 9813, assist: false },
        { slot: 'special2', studentId: 9815, assist: false },
      ],
      startSkills: [],
      startHp: { bars: 111, man: 1000 },
      steps: [],
    },
    {
      members: [{ slot: 'striker1', studentId: 9817, assist: false }],
      startSkills: [],
      startHp: { bars: 111, man: 1000 },
      steps: [],
    },
  ],
};

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
  await withDatabase(async (db) => {
    // A run that stopped early can leave them behind.
    await db.query(`delete from ${dbTable('students')} where id = any($1)`, [
      STUDENTS.map((s) => s.id),
    ]);
    for (const student of STUDENTS) {
      await db.query(
        `insert into ${dbTable('students')}
           (id, origin, name, role, tactic_role, attack_type, defense_type, released_jp,
            released_global, image_key, form_no, created_at, updated_at)
         values ($1, 'manual', $2, 'striker', null, 'explosion', 'light', true, true, $4, $3,
                 now(), now())`,
        [student.id, student.name, student.form, E2E_STUDENT.imageKey],
      );
    }
  });
});

test.afterEach(async () => {
  await setSignupOpen(false);
  // The tactics hold the students, so their authors go first.
  await resetAccounts();
  await withDatabase((db) =>
    db.query(`delete from ${dbTable('students')} where id = any($1)`, [STUDENTS.map((s) => s.id)]),
  );
});

test.afterAll(async () => {
  await resetAccounts();
});

const growth = (page: Page) => page.getByRole('group', { name: '학생 상세 스펙' });

const WIDTHS = [320, 390, 1024, 1280, 1920];

type Line = { text: string; size: number; weight: string; lines: number; cut: boolean };

/** What one drawn line of a student's name is: its text, size and weight, and how many lines it takes. */
function measure(line: Locator): Promise<Line> {
  return line.evaluate((element) => {
    const tops = new Set<number>();
    const range = document.createRange();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest('.visually-hidden, [aria-hidden="true"]')) continue;
      const value = node.textContent ?? '';
      text += value;
      for (let at = 0; at < value.length; at++) {
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const rect = [...range.getClientRects()].find((r) => r.width > 0);
        if (rect) tops.add(Math.round(rect.top));
      }
    }
    const style = getComputedStyle(element);
    return {
      text,
      size: Number.parseFloat(style.fontSize),
      weight: style.fontWeight,
      lines: tops.size,
      cut: element.scrollWidth > element.clientWidth,
    };
  });
}

const split = (name: string): [string, string | null] => {
  const match = /^(.+?)(\([^()]*\))$/.exec(name);
  return match ? [match[1], match[2]] : [name, null];
};

async function expectName(page: Page, name: string, assist: boolean, where: string) {
  const [base, variant] = split(name);
  const head = growth(page).getByRole('rowheader').filter({ hasText: base });
  await expect(head, where).toHaveCount(1);
  const line1 = head.locator('.growth-name-base');
  const line1Info = await measure(line1);
  const long = [...base].length >= 7;
  expect(line1Info.text, `${where}: line 1 text`).toContain(base);
  expect(line1Info.lines, `${where}: line 1 is one line`).toBe(1);
  expect(line1Info.size, `${where}: line 1 size`).toBe(long ? 14 : 16);
  expect(line1Info.weight, `${where}: line 1 weight`).toBe('700');
  expect(line1Info.cut, `${where}: a real name is not cut`).toBe(false);

  const line2 = head.locator('.growth-name-sub');
  if (variant === null && !assist) {
    await expect(line2, `${where}: no line 2`).toHaveCount(0);
  } else {
    const sub = await measure(line2);
    expect(sub.lines, `${where}: line 2 is one line`).toBe(1);
    expect(sub.cut, `${where}: line 2 is not cut`).toBe(false);
    if (variant !== null) {
      expect(sub.text, `${where}: line 2 text`).toContain(variant);
      const part = await measure(line2.locator('.growth-name-variant'));
      expect(part.size, `${where}: variant size`).toBe(12);
      expect(part.weight, `${where}: variant weight`).toBe('500');
    }
    const [top1, top2] = await Promise.all([line1.boundingBox(), line2.boundingBox()]);
    expect(top2?.y, `${where}: line 2 is under line 1`).toBeGreaterThanOrEqual(
      (top1?.y ?? 0) + (top1?.height ?? 0) - 1,
    );
  }

  const badge = head.locator('.growth-assist');
  if (assist) {
    await expect(badge, `${where}: the A badge`).toHaveCount(1);
    await expect(badge).toHaveAttribute('aria-hidden', 'true');
    const box = await badge.boundingBox();
    expect(box?.width, `${where}: badge width`).toBeCloseTo(16, 0);
    expect(box?.height, `${where}: badge height`).toBeCloseTo(18, 0);
    const sub = await line2.boundingBox();
    expect(box?.y, `${where}: the badge is on line 2`).toBeGreaterThanOrEqual((sub?.y ?? 0) - 1);
    expect(
      (box?.y ?? 0) + (box?.height ?? 0),
      `${where}: the badge is on line 2`,
    ).toBeLessThanOrEqual((sub?.y ?? 0) + (sub?.height ?? 0) + 1);
    expect(await head.textContent(), `${where}: cell text`).toContain(', 조력자');
  } else {
    await expect(badge, `${where}: no badge`).toHaveCount(0);
    expect(await head.textContent(), `${where}: cell text`).not.toContain('조력자');
  }
  // The name's own box stays within the 44px row (the row itself may be taller for another cell,
  // such as the wide star picker).
  const box = await head.locator('.growth-who-in').boundingBox();
  expect(box?.height, `${where}: name box height`).toBeLessThanOrEqual(44.5);
  // On a phone only the name could grow the row: it stays 44px (and the 1px line over it).
  if ((page.viewportSize()?.width ?? 0) < 768) {
    const row = await head.boundingBox();
    expect(row?.height, `${where}: row height`).toBeGreaterThanOrEqual(44);
    expect(row?.height, `${where}: row height`).toBeLessThanOrEqual(45);
  }
}

test('student names in the 학생 상세 스펙 table stay on one line at every width', async ({
  context,
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const id = await createTactic(context, page, { document: DOCUMENT });
  await openEditor(page, id);

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const where = `at ${width}px`;
    await expect(growth(page).getByRole('rowheader')).toHaveCount(6);
    await expectName(page, '미사카 미코토', false, `미사카 미코토 ${where}`);
    await expectName(page, '쇼쿠호 미사키', false, `쇼쿠호 미사키 ${where}`);
    await expectName(page, '시로코*테러', false, `시로코*테러 ${where}`);
    await expectName(page, '하나에(크리스마스)', false, `하나에(크리스마스) ${where}`);
    await expectName(page, '호시노(무장)', false, `호시노(무장) ${where}`);
    await expectName(page, '스미레(아르바이트)', true, `스미레(아르바이트) ${where}`);
  }
});

test('a name over the guard stays one line, is cut and keeps its full name in title', async ({
  context,
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const id = await createTactic(context, page, { document: DOCUMENT });
  await openEditor(page, id);
  await page.getByRole('tab').nth(1).click();
  const head = growth(page).getByRole('rowheader').filter({ hasText: '아이리 알레프 제로' });
  await expect(head).toHaveCount(1);
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const line1 = await measure(head.locator('.growth-name-base'));
    expect(line1.lines, `one line at ${width}px`).toBe(1);
    expect(line1.cut, `cut at ${width}px`).toBe(true);
    await expect(head.locator('.growth-name')).toHaveAttribute(
      'title',
      /아이리 알레프 제로\(수영복\)/,
    );
  }
});

test('the names do not widen the student column or take the scroll room of the table', async ({
  context,
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const id = await createTactic(context, page, { document: DOCUMENT });
  await openEditor(page, id);

  // The columns keep their widths (10rem from 48rem, 8.5rem below; the 퍼펙트 적용 column 89px), so
  // the room left for the scrolling columns is the same as before direction.md 32.2.
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await page.evaluate(() => {
      const scroll = document.querySelector('.growth-scroll') as HTMLElement;
      const who = scroll.querySelector('thead .growth-who') as HTMLElement;
      const perfect = scroll.querySelector('thead .growth-perfect-cell') as HTMLElement;
      const grid = scroll.querySelector('.growth-table') as HTMLElement;
      return {
        who: who.getBoundingClientRect().width,
        perfect: perfect.getBoundingClientRect().width,
        scroll: scroll.scrollWidth,
        inner: scroll.clientWidth,
        page: document.documentElement.scrollWidth,
        window: window.innerWidth,
        grid: Math.ceil(grid.getBoundingClientRect().width),
      };
    });
    expect(sizes.who, `student column at ${width}px`).toBe(width >= 768 ? 160 : 136);
    // Within 1px: the table's box is a fraction wider than its scroll width.
    expect(
      Math.abs(sizes.scroll - sizes.grid),
      `scroll width is the table's at ${width}px`,
    ).toBeLessThanOrEqual(1);
    expect(sizes.perfect).toBe(89);
    if (width <= 390) {
      // The table scrolls sideways inside its box, and the page does not.
      expect(sizes.scroll, `the box scrolls at ${width}px`).toBeGreaterThan(sizes.inner);
      expect(sizes.page, `the page does not scroll at ${width}px`).toBeLessThanOrEqual(
        sizes.window,
      );
    }
  }
});

test("the read screen's fixed names are whole, the 퍼펙트 tag on their line", async ({
  context,
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [party] = DOCUMENT.parties;
  const id = await createTactic(context, page, {
    document: {
      ...DOCUMENT,
      parties: [{ ...party, members: party.members.map((each) => ({ ...each, perfect: true })) }],
    },
  });
  await page.goto(readPath(id));
  const details = page.locator('.party-panel:not([hidden]) .spec-details');
  await details.locator('summary').click();
  const box = details.locator('.spec-table-wrap');
  // The longest names and the tag make it wider than the column of a wide screen too.
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    await scrollBox(box, 'end');
    await expect
      .poll(() => cueOf(box, 'thead th'), `at ${width}`)
      .toEqual({ start: 2, end: null, line: true });
    const heads = await box.evaluate((element) => {
      const left = element.getBoundingClientRect().left;
      return [...element.querySelectorAll('tbody th')].map((head) => {
        const cell = head.getBoundingClientRect();
        const tag = head.querySelector('.plate-tag')?.getBoundingClientRect();
        const name = head.querySelector('.start-skill-name')?.getBoundingClientRect();
        if (!tag || !name) return 'no tag';
        const seen = document.elementFromPoint(tag.right - 4, tag.top + tag.height / 2);
        return (
          Math.abs(cell.left - left) < 1 &&
          name.left >= cell.left &&
          tag.right <= cell.right &&
          tag.top < name.bottom &&
          name.top < tag.bottom &&
          (seen === null || head.contains(seen))
        );
      });
    });
    expect(heads, `names at ${width}`).toEqual(Array(6).fill(true));
  }
});
