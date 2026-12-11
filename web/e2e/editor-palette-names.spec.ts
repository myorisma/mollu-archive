import { expect, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { createTactic, openEditor } from './editor';
import { READ_BOSS } from './tactics';

// The docked palette is 18rem and no name in it wraps (direction.md 36): the longest real student
// names on their EX, 기본 and EX step-tag rows, and the longest gimmick, each on one line and not
// cut, at 768, 1024 (the editor's rail) and 1280 (the sidebar open); then the same with every name
// one Hangul syllable longer (36.1 "+10% name test"). This test's own students, with the test face
// of 10001, and its gimmick go again at its end.

const LONG = [
  { id: 9811, name: '하나에(크리스마스)', slot: 'striker1' },
  { id: 9812, name: '세리나(크리스마스)', slot: 'striker2' },
  { id: 9813, name: '스미레(아르바이트)', slot: 'striker3' },
  { id: 9814, name: '사쿠라코(아이돌)', slot: 'striker4' },
  { id: 9815, name: '주리(아르바이트)', slot: 'special1' },
] as const;
const IDS = LONG.map((student) => student.id);
const GIMMICK = { id: 9811, name: '오른쪽 컨트롤러' } as const;

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
  await withDatabase(async (db) => {
    for (const student of LONG) {
      await db.query(
        `insert into ${table('students')}
           (id, origin, name, role, tactic_role, attack_type, defense_type, released_jp,
            released_global, image_key, form_no, created_at, updated_at)
         select $1, 'manual', $2, $3, null, 'explosion', 'light', true, true, image_key, null,
                now(), now()
           from ${table('students')} where id = 10001`,
        [student.id, student.name, student.slot.startsWith('special') ? 'special' : 'striker'],
      );
      await db.query(
        `insert into ${table('student_ex_tags')}
           (student_id, name, mark, number, mode_state, display_order, enabled, created_at,
            updated_at)
         values ($1, '연사모드 진입', 'mode', null, 'on', 1, true, now(), now())`,
        [student.id],
      );
    }
    await db.query(
      `insert into ${table('gimmicks')}
         (id, boss_key, name, category, player_action, arrow_before, display_order, active,
          created_at, updated_at)
       values ($1, $2, $3, 'field_object', true, false, 999, true, now(), now())`,
      [GIMMICK.id, READ_BOSS.key, GIMMICK.name],
    );
  });
});

test.afterEach(async () => {
  await setSignupOpen(false);
  // The member's tactics first: they point at the students.
  await resetAccounts();
  await withDatabase(async (db) => {
    await db.query(`delete from ${table('gimmicks')} where id = $1`, [GIMMICK.id]);
    await db.query(`delete from ${table('student_ex_tags')} where student_id = any($1)`, [IDS]);
    await db.query(`delete from ${table('students')} where id = any($1)`, [IDS]);
  });
});

test('the longest names, and one syllable more, stay on one line in the palette', async ({
  context,
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    title: '긴 이름 택틱',
    document: {
      schemaVersion: 2,
      parties: [
        {
          members: LONG.map((student) => ({
            slot: student.slot,
            studentId: student.id,
            assist: false,
          })),
          startSkills: [],
          startHp: { bars: 111, man: 1000 },
          steps: [],
        },
      ],
    },
  });
  const palette = page.getByRole('complementary', { name: '블록 추가' });

  /** One syllable more, before the brackets: 하나에(크리스마스) → 하나에다(크리스마스). */
  const longer = (name: string) => name.replace(/^([^(]+)/, '$1다');
  for (const [variant, width] of [
    ['real', 768],
    ['real', 1024],
    ['real', 1280],
    ['+10%', 768],
    ['+10%', 1024],
    ['+10%', 1280],
  ] as const) {
    if (variant === '+10%' && width === 768) {
      await withDatabase(async (db) => {
        for (const student of LONG) {
          await db.query(`update ${table('students')} set name = $2 where id = $1`, [
            student.id,
            longer(student.name),
          ]);
        }
        await db.query(`update ${table('gimmicks')} set name = $2 where id = $1`, [
          GIMMICK.id,
          longer(GIMMICK.name),
        ]);
      });
    }
    await page.setViewportSize({ width, height: 900 });
    await openEditor(page, publicId);
    await expect(palette.locator('.pal-ex-tag')).toHaveCount(LONG.length);
    await expect(palette.getByText(GIMMICK.name)).toBeVisible();
    const names = palette.locator(
      [
        '.pal-ex .student-name',
        '.pal-basic .student-name',
        '.pal-ex-tag .student-name',
        '.pal-ex-tag-name',
        `.pal:not(.pal-skill) > span`,
      ].join(', '),
    );
    // Five EX, five 기본 and five step-tag rows (the name and the tag's name), and the gimmicks.
    expect(await names.count()).toBeGreaterThanOrEqual(5 * 4 + 1);
    const wrapped = await names.evaluateAll((elements) =>
      elements
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const fontSize = Number.parseFloat(getComputedStyle(element).fontSize);
          // One line: less than two font sizes high; not cut: nothing past its own box.
          return box.height >= 2 * fontSize || element.scrollWidth > element.clientWidth;
        })
        .map((element) => element.textContent),
    );
    expect(wrapped, `${variant} names at ${width}px`).toEqual([]);
  }
});
