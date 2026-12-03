import { expect, type Page, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { createTactic, openEditor, seriousViolations, showNames } from './editor';
import { readPath } from './tactics';

// EX step tags on the screen (plan 2026-12-01 skill block revamp, 4.4; direction.md 4.2 "EX 단계
// 태그 표시", 5.8 "EX 단계 태그 단추"). A student of this test's own, with the test icon of 10001,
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
        steps,
      },
    ],
  };
}

test('puts an EX step tag in from the palette, and the read screen draws its badge', async ({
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
  const ex = page.getByRole('complementary', { name: '블록 넣기' }).getByRole('group', {
    name: 'EX 스킬',
  });
  const tagChips = ex.locator('.pal-ex-tag');
  await expect(tagChips).toHaveCount(3);
  await expect(tagChips.nth(0)).toHaveAccessibleName(`${TAGGED.name} 1충전`);
  await expect(tagChips.nth(1)).toHaveAccessibleName(`${TAGGED.name} 2충전`);
  await expect(tagChips.nth(2)).toHaveAccessibleName(`${TAGGED.name} 연사모드 진입`);
  await expect(ex.getByRole('button', { name: /꺼진 태그/ })).toHaveCount(0);
  await expect(tagChips.nth(0).locator('.ex-tag-badge')).toHaveText('충전1');
  await expect(tagChips.nth(0).locator('.ex-tag-badge')).toHaveAttribute('aria-hidden', 'true');

  await page.getByRole('button', { name: '+ 카드 더하기' }).click();
  await ex.getByRole('button', { name: `${TAGGED.name} 1충전`, exact: true }).click();
  const blocks = page.locator('.party-panel:not([hidden]) li.block-ex');
  // The tag's block alone: no plain EX comes after it by itself (spec 6.3).
  await expect(blocks).toHaveCount(1);
  await expect(blocks.locator('.block-spoken')).toHaveText(`EX 1충전 ${TAGGED.name}`);
  await expect(blocks.locator('.ex-tag-badge')).toHaveText('충전1');
  expect(await seriousViolations(page), 'the editor').toEqual([]);

  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();

  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('태그 택틱');
  const read = page.locator('li.block-ex');
  await expect(read).toHaveCount(1);
  await expect(read.locator('.ex-tag-badge')).toHaveText('충전1');
  await expect(read.locator('.block-spoken')).toHaveText(`EX 1충전 ${TAGGED.name}`);
  // The face's name bubble has the tag's full name too.
  await expect(read.locator('.face-tile')).toHaveAttribute('data-name', `${TAGGED.name} 1충전`);
  expect(await seriousViolations(page), 'the read screen').toEqual([]);
});

/** The boxes of the badges, the blocks and the name lines of the first card, by row. */
async function cardBoxes(page: Page) {
  return page
    .locator('.tactic-card .block-list')
    .first()
    .evaluate((list) => {
      const box = (element: Element) => {
        const { top, bottom, left, right } = element.getBoundingClientRect();
        return { top, bottom, left, right };
      };
      const blocks = [...list.querySelectorAll(':scope > li.block')];
      return {
        blocks: blocks.map((block) => ({
          box: box(block),
          badge: block.querySelector('.ex-tag-badge')
            ? box(block.querySelector('.ex-tag-badge') as Element)
            : null,
          names: [...block.querySelectorAll('.student-name')]
            .filter((name) => name.getClientRects().length > 0)
            .map(box),
        })),
      };
    });
}

// direction.md 4.2 "배지 자리": the 8px below a tile is within the gap between lines, so a badge
// never touches the next line's blocks; with the names on, a tagged card's name lines go 7px
// down, clear of the badges.
test('keeps a hanging badge off the next line and the names at 390px', async ({
  context,
  page,
}) => {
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
  const badges = page.locator('.tactic-card .ex-tag-badge');
  await expect(badges).toHaveCount(5);
  await expect(badges.nth(2)).toHaveText('ON');
  await expect(badges.nth(3)).toHaveText('기타');

  for (const names of ['off', 'on'] as const) {
    if (names === 'on') await showNames(page);
    const { blocks } = await cardBoxes(page);
    const rows = new Set(blocks.map((block) => Math.round(block.box.top)));
    expect(rows.size, `the card wraps at 390px (names ${names})`).toBeGreaterThan(1);
    for (const [at, block] of blocks.entries()) {
      const badge = block.badge;
      if (badge === null) continue;
      const below = blocks.filter((other) => other.box.top >= block.box.bottom - 0.5);
      for (const other of below) {
        expect(
          badge.bottom,
          `block ${at + 1}'s badge stays above the next line (names ${names})`,
        ).toBeLessThanOrEqual(other.box.top + 0.5);
      }
      for (const name of blocks.flatMap((each) => each.names)) {
        const apart =
          badge.bottom <= name.top ||
          name.bottom <= badge.top ||
          badge.right <= name.left ||
          name.right <= badge.left;
        expect(apart, `block ${at + 1}'s badge does not touch a name line`).toBe(true);
      }
    }
  }
});
