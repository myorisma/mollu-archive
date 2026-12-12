import { expect, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { createTactic } from './editor';
import { E2E_STUDENT } from './global-setup';
import { readPath } from './tactics';

// A formation card's names never wrap (direction.md 44): the label under the card, the variant
// line and the fallback text in place of a missing picture are one line each and stay inside the
// card. The students are this test's only, taken out again at its end. All but 9806 have no
// picture; 9806 has the run's test icon (E2E_STUDENT.imageKey), so its card draws the picture and
// not the fallback text (44.2: with and without pictures).

const STUDENTS = [
  { id: 9801, name: '미사카 미코토', form: null },
  { id: 9802, name: '시로코*테러', form: null },
  { id: 9803, name: '하나에(크리스마스)', form: null },
  { id: 9804, name: '호시노(무장)', form: 1 },
  { id: 9805, name: '쇼쿠호 미사키', form: null },
  { id: 9806, name: '아이리 알레프 제로(수영복)', form: 1, imageKey: E2E_STUDENT.imageKey },
] as const;

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
  await withDatabase(async (db) => {
    // A run that stopped early can leave them behind.
    await db.query(`delete from ${table('students')} where id = any($1)`, [
      STUDENTS.map((s) => s.id),
    ]);
    for (const student of STUDENTS) {
      await db.query(
        `insert into ${table('students')}
           (id, origin, name, role, tactic_role, attack_type, defense_type, released_jp,
            released_global, image_key, form_no, created_at, updated_at)
         values ($1, 'manual', $2, 'striker', null, 'explosion', 'light', true, true, $4, $3,
                 now(), now())`,
        [student.id, student.name, student.form, 'imageKey' in student ? student.imageKey : null],
      );
    }
  });
});

test.afterEach(async () => {
  await setSignupOpen(false);
  // The tactics hold the students, so their authors go first.
  await resetAccounts();
  await withDatabase((db) =>
    db.query(`delete from ${table('students')} where id = any($1)`, [STUDENTS.map((s) => s.id)]),
  );
});

test.afterAll(async () => {
  await resetAccounts();
});

const PARTY = {
  schemaVersion: 2,
  parties: [
    {
      members: [
        { slot: 'striker1', studentId: 9806, assist: false },
        { slot: 'striker2', studentId: 9801, assist: false },
        { slot: 'striker3', studentId: 9802, assist: false },
        { slot: 'striker4', studentId: 9804, assist: false },
        { slot: 'special1', studentId: 9803, assist: false },
        { slot: 'special2', studentId: 9805, assist: false },
      ],
      startSkills: [],
      startHp: { bars: 111, man: 1000 },
      steps: [],
    },
  ],
};

for (const width of [390, 768, 1280]) {
  test(`no name on a formation card wraps or leaves its card at ${width}px`, async ({
    context,
    page,
  }) => {
    await signUp(page, MEMBER_SUBJECT, '작성자');
    const id = await createTactic(context, page, { document: PARTY });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(readPath(id));
    await expect(page.locator('.fcard-base').first()).toBeVisible();
    // The long-named student with a picture shows it, not the fallback text.
    await expect(page.locator('.fcard-face').first()).toBeVisible();

    const bad = await page.evaluate(() => {
      const out: string[] = [];
      for (const card of document.querySelectorAll('.fcard')) {
        const edge = card.getBoundingClientRect();
        for (const part of card.querySelectorAll(
          '.fcard-base, .fcard-variant, .fcard-noface > span',
        )) {
          const text = part.textContent ?? '';
          const style = getComputedStyle(part);
          const lines = new Set<number>();
          const range = document.createRange();
          const walker = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            for (let at = 0; at < (node.textContent ?? '').length; at++) {
              range.setStart(node, at);
              range.setEnd(node, at + 1);
              const rect = [...range.getClientRects()].find((r) => r.width > 0);
              if (rect) lines.add(Math.round(rect.top));
            }
          }
          const box = part.getBoundingClientRect();
          if (lines.size > 1) out.push(`${text}: ${lines.size} lines`);
          if (box.height >= 2 * Number.parseFloat(style.fontSize))
            out.push(`${text}: box too tall`);
          if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5) {
            out.push(`${text}: outside its card`);
          }
        }
      }
      return out;
    });
    expect(bad).toEqual([]);
  });
}
