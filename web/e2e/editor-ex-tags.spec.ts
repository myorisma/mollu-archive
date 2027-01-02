import { expect, type Page, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import {
  createTactic,
  expectPairOnOneLineOrStacked,
  openEditor,
  seriousViolations,
} from './editor';
import { readPath } from './tactics';

// EX step tags on the screen (plan 2026-12-01 skill block revamp, 4.4; direction.md 4.2 "EX 단계
// 태그 표시", 5.8 "EX 단계 태그 버튼"). A student of this test's own, with the test icon of 10001,
// gets three switched-on tags and one switched-off one; both go again at the test's end.

const TAGGED = { id: 9801, name: '태그학생(무장)' } as const;

type Tags = { charge1: number; charge2: number; modeOn: number; off: number };
let tags: Tags;

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
  tags = await withDatabase(async (db) => {
    await db.query(
      `insert into ${table('students')}
         (id, origin, name, role, tactic_role, attack_type, defense_type, released_jp,
          released_global, image_key, form_no, created_at, updated_at)
       select $1, 'manual', $2, 'striker', null, 'explosion', 'light', true, true, image_key,
              null, now(), now()
         from ${table('students')} where id = 10001`,
      [TAGGED.id, TAGGED.name],
    );
    const tag = async (
      name: string,
      mark: string,
      number: number | null,
      modeState: string | null,
      order: number,
      enabled: boolean,
    ) => {
      const made = await db.query<{ id: string }>(
        `insert into ${table('student_ex_tags')}
           (student_id, name, mark, number, mode_state, display_order, enabled, created_at,
            updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, now(), now())
         returning id`,
        [TAGGED.id, name, mark, number, modeState, order, enabled],
      );
      return Number(made.rows[0].id);
    };
    // Made out of the admin's order, which the palette follows.
    const charge2 = await tag('2충전', 'charge', 2, null, 2, true);
    const charge1 = await tag('1충전', 'charge', 1, null, 1, true);
    const modeOn = await tag('연사모드 진입', 'mode', null, 'on', 3, true);
    const off = await tag('꺼진 태그', 'other', null, null, 4, false);
    return { charge1, charge2, modeOn, off };
  });
});

test.afterEach(async () => {
  await setSignupOpen(false);
  // The member's tactics first: they point at the student.
  await resetAccounts();
  await withDatabase((db) =>
    db.query(`delete from ${table('students')} where id = $1`, [TAGGED.id]),
  );
});

/** A party of the tagged student, 10001 and 10004 (all three with a face), with [steps]. */
function taggedDocument(steps: unknown[] = []) {
  return {
    schemaVersion: 2,
    parties: [
      {
        members: [
          { slot: 'striker1', studentId: TAGGED.id, assist: false },
          { slot: 'striker2', studentId: 10001, assist: false },
          { slot: 'striker3', studentId: 10004, assist: false },
        ],
        startSkills: [],
        startHp: { bars: 111, man: 1000 },
        steps,
      },
    ],
  };
}

test('puts an EX step tag in from the palette, and the read screen draws its tab', async ({
  context,
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    title: '태그 택틱',
    document: taggedDocument(),
  });
  await openEditor(page, publicId);

  // Under the student's EX chip, one chip for each switched-on tag, in the admin's order.
  const ex = page.getByRole('complementary', { name: '블록 추가' }).getByRole('group', {
    name: 'EX 스킬',
  });
  const tagChips = ex.locator('.pal-ex-tag');
  await expect(tagChips).toHaveCount(3);
  await expect(tagChips.nth(0)).toHaveAccessibleName(`${TAGGED.name} 1충전`);
  await expect(tagChips.nth(1)).toHaveAccessibleName(`${TAGGED.name} 2충전`);
  await expect(tagChips.nth(2)).toHaveAccessibleName(`${TAGGED.name} 연사모드 진입`);
  await expect(ex.getByRole('button', { name: /꺼진 태그/ })).toHaveCount(0);
  // The row ends in the EX kind tag; the class is in the name (direction.md 5.8 "Palette rows").
  await expect(tagChips.nth(0).locator('.plate-tag')).toHaveText('EX');
  await expect(tagChips.nth(0).locator('.plate-tag')).toHaveAttribute('aria-hidden', 'true');

  await page.locator('.steps-head').getByRole('button', { name: '카드 추가', exact: true }).click();
  await ex.getByRole('button', { name: `${TAGGED.name} 1충전`, exact: true }).click();
  const blocks = page.locator('.party-panel:not([hidden]) li.block-ex');
  // The tag's block alone: no plain EX comes after it by itself (spec 6.3).
  await expect(blocks).toHaveCount(1);
  await expect(blocks.locator('.block-spoken')).toHaveText(`EX 1충전 ${TAGGED.name}`);
  await expect(blocks.locator('.label-tab')).toHaveText('충전1');
  expect(await seriousViolations(page), 'the editor').toEqual([]);

  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();

  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('태그 택틱');
  const read = page.locator('li.block-ex');
  await expect(read).toHaveCount(1);
  await expect(read.locator('.label-tab')).toHaveText('충전1');
  await expect(read.locator('.block-spoken')).toHaveText(`EX 1충전 ${TAGGED.name}`);
  // The face's name bubble has the tag's full name too.
  await expect(read.locator('.face-tile')).toHaveAttribute('data-name', `${TAGGED.name} 1충전`);
  expect(await seriousViolations(page), 'the read screen').toEqual([]);
});

/** The boxes of the first card's face tiles and the label tabs in them. */
async function tabBoxes(page: Page) {
  return page
    .locator('.tactic-card .block-list')
    .first()
    .evaluate((list) =>
      [...list.querySelectorAll(':scope > li.block .face-tile.is-main')].map((tile) => {
        const box = (element: Element) => {
          const { top, bottom, left, right } = element.getBoundingClientRect();
          return { top, bottom, left, right };
        };
        const tab = tile.querySelector(':scope > .face-tab-layer > .label-tab');
        return { face: box(tile), tab: tab ? box(tab) : null };
      }),
    );
}

// direction.md 4.2 "Label tabs": a tab's right and bottom edges are the face's frame, so nothing
// hangs out of the face onto the next line or the frame of its plate.
test('keeps every tab inside its face at 390px', async ({ context, page }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const ex = (id: string, studentId: number, exTagId?: number) => ({
    type: 'ex',
    id,
    studentId,
    ...(exTagId === undefined ? {} : { exTagId }),
  });
  const publicId = await createTactic(context, page, {
    title: '태그 줄 택틱',
    document: taggedDocument([
      {
        kind: 'card',
        id: 's1',
        timing: { type: 'cost', value: 5 },
        blocks: [
          ex('t1', TAGGED.id, tags.charge1),
          ex('t2', 10001),
          ex('t3', TAGGED.id, tags.charge2),
          ex('t4', 10004),
          ex('t5', TAGGED.id, tags.modeOn),
          ex('t6', 10001),
          // A switched-off tag still has its badge on a tactic that points at it.
          ex('t7', TAGGED.id, tags.off),
          ex('t8', 10004),
          ex('t9', TAGGED.id, tags.charge1),
          ex('t10', 10001),
        ],
      },
    ]),
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('태그 줄 택틱');
  const badges = page.locator('.tactic-card .label-tab');
  await expect(badges).toHaveCount(5);
  await expect(badges.nth(2)).toHaveText('ON');
  await expect(badges.nth(3)).toHaveText('기타');

  const faces = await tabBoxes(page);
  expect(faces.filter((face) => face.tab !== null)).toHaveLength(5);
  for (const [at, { face, tab }] of faces.entries()) {
    if (tab === null) continue;
    const where = `block ${at + 1}'s tab`;
    expect(Math.abs(tab.right - face.right), `${where} ends at the face's right`).toBeLessThan(0.5);
    expect(Math.abs(tab.bottom - face.bottom), `${where} sits on the face's bottom`).toBeLessThan(
      0.5,
    );
    expect(tab.left, `${where} fits in the face`).toBeGreaterThanOrEqual(face.left);
    expect(tab.top, `${where} fits in the face`).toBeGreaterThanOrEqual(face.top);
    // 16px on a face, 2px less than elsewhere, so more of the face shows (direction.md 38.3).
    expect(tab.bottom - tab.top, `${where} is 16px high`).toBeCloseTo(16, 1);
  }
});

// Spec 6.3 "Second target of an EX block": a keyboard "−" on the second target, with the block not
// chosen and no pointer on it, leaves the focus in the block, on the first target's "−".
test('takes the second target out by keyboard and keeps the focus on the first "−"', async ({
  context,
  page,
}) => {
  const aim = await withDatabase(async (db) => {
    const made = await db.query<{ id: string }>(
      `insert into ${table('student_ex_tags')}
         (student_id, name, mark, display_order, enabled, target_count, created_at, updated_at)
       values ($1, '지정', 'designate', 5, true, 2, now(), now())
       returning id`,
      [TAGGED.id],
    );
    return Number(made.rows[0].id);
  });
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: taggedDocument([
      {
        kind: 'card',
        id: 's1',
        timing: { type: 'auto' },
        blocks: [
          {
            type: 'ex',
            id: 't1',
            studentId: TAGGED.id,
            exTagId: aim,
            target: { kind: 'student', studentId: 10001 },
            secondTarget: { kind: 'student', studentId: 10004 },
          },
        ],
      },
    ]),
  });
  await openEditor(page, publicId);
  await page.locator('#card-s1 .card-toggle').click();
  await page.mouse.move(0, 0);

  const minus = page.locator('#card-s1 .target-remove');
  await page.locator('[data-focus="block-t1"]').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(minus.nth(1)).toBeFocused();
  const first = (await minus.nth(0).getAttribute('aria-label')) ?? '';
  await page.keyboard.press('Enter');

  await expect(minus).toHaveCount(1);
  await expect(page.getByRole('button', { name: first, exact: true })).toBeFocused();

  // The second "+" (direction.md 56.3): open while the focus is in the block, the plate grown
  // 36px to hold it at its end; at rest unseen, the plate the one-target plate.
  const plus = page.locator('#card-s1 .target-add.is-second');
  const plate = page.locator('#card-s1 .block-list > li.block');
  const opacity = () => plus.evaluate((element) => getComputedStyle(element).opacity);
  const box = async (target: typeof plus) => {
    const found = await target.boundingBox();
    if (found === null) throw new Error('not drawn');
    return found;
  };
  await expect.poll(opacity).toBe('1');
  const open = await box(plate);
  const slot = await box(plus);
  expect(open.x + open.width - (slot.x + slot.width)).toBeCloseTo(6, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.poll(opacity).toBe('0');
  const rest = await box(plate);
  expect(rest.x).toBeCloseTo(open.x, 0);
  expect(open.width - rest.width).toBeCloseTo(36, 0);
});

// direction.md 5.2a "Narrow": at 390 the two-target picker's 닫기 and 「1명으로 정하기」 keep one
// line, or stack the full width with 닫기 above.
test('keeps the two-target picker’s pair on one line or stacked at 390', async ({
  context,
  page,
}) => {
  const aim = await withDatabase(async (db) => {
    const made = await db.query<{ id: string }>(
      `insert into ${table('student_ex_tags')}
         (student_id, name, mark, display_order, enabled, target_count, created_at, updated_at)
       values ($1, '지정', 'designate', 5, true, 2, now(), now())
       returning id`,
      [TAGGED.id],
    );
    return Number(made.rows[0].id);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: taggedDocument([
      {
        kind: 'card',
        id: 's1',
        timing: { type: 'auto' },
        blocks: [{ type: 'ex', id: 't1', studentId: TAGGED.id, exTagId: aim }],
      },
    ]),
  });
  await openEditor(page, publicId);
  await page.locator('#card-s1 .card-toggle').click();
  await page.locator('[data-focus="block-t1"]').click();
  await page.locator('#card-s1 .target-add').click();
  const picker = page.getByRole('dialog');
  await expect(picker).toBeVisible();
  await expectPairOnOneLineOrStacked(
    picker.getByRole('button', { name: '닫기', exact: true }),
    picker.getByRole('button', { name: '1명으로 정하기' }),
    'two-target picker at 390',
  );
});
