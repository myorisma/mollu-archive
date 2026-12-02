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
  addPanel,
  createTactic,
  expectBreaksAtSpaces,
  findStudent,
  lineBreaks,
  openEditor,
  seriousViolations,
} from './editor';

// A long student name in the student picker at 320px breaks where a person would (direction.md
// 3.4 "긴 글자 줄바꿈 규칙"): at the spaces of the name, and before the
// variant's bracket ("호시노 / (수영복)"), never inside a word. The students are
// this test's only, taken out again at its end.

const SPACED = { id: 9701, name: '아주 긴 이름을 가진 시험 학생(수영복)' } as const;
// A picker row at 320px holds about six letters of a name: the name before the bracket fits a
// line, the name with the variant does not, so it must fold, and only before the bracket.
const ONE_WORD = { id: 9702, name: '시험호시노(수영복)' } as const;
const ALIAS = '수시노큐에이시험';

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
  await withDatabase(async (db) => {
    for (const student of [SPACED, ONE_WORD]) {
      await db.query(
        `insert into ${table('students')}
           (id, origin, name, role, tactic_role, attack_type, defense_type, released_jp,
            released_global, image_key, form_no, created_at, updated_at)
         values ($1, 'manual', $2, 'striker', null, 'explosion', 'light', true, true, null, null,
                 now(), now())`,
        [student.id, student.name],
      );
    }
    await db.query(
      `insert into ${table('student_aliases')} (student_id, alias, source, enabled)
       values ($1, $2, 'file', true)`,
      [ONE_WORD.id, ALIAS],
    );
  });
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await withDatabase((db) =>
    db.query(`delete from ${table('students')} where id = any($1)`, [[SPACED.id, ONE_WORD.id]]),
  );
});

test.afterAll(async () => {
  await resetAccounts();
});

test('a long student name breaks at its spaces and before the variant at 320px', async ({
  context,
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const empty = await createTactic(context, page, {
    document: { schemaVersion: 1, parties: [] },
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await openEditor(page, empty);
  const compose = page.getByRole('dialog', { name: '파티1 편성' });
  await compose.getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 고르기' }).click();
  const picker = addPanel(compose);

  const spaced = (await findStudent(picker, SPACED.name)).locator('.student-name');
  await expect(spaced).toBeVisible();
  await expectBreaksAtSpaces(spaced);

  // A name with no space in front of its variant breaks, if at all, before the bracket, not inside
  // the name. In the add panel the row's buttons go under the name, which may then fit a line.
  const oneWord = (await findStudent(picker, ONE_WORD.name)).locator('.student-name');
  await expect(oneWord).toBeVisible();
  expect(['노|(']).toEqual(expect.arrayContaining(await lineBreaks(oneWord)));

  // A row found by an alias keeps its two buttons inside the row (320px).
  await findStudent(picker, ALIAS);
  const aliasRow = picker.locator('.picker-row.has-alias');
  await expect(aliasRow).toBeVisible();
  const rowBox = await aliasRow.boundingBox();
  const pillBox = await aliasRow.locator('.add-acts').boundingBox();
  if (!rowBox || !pillBox) throw new Error('no row or buttons');
  expect(pillBox.x + pillBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width);
  expect(['노|(']).toEqual(
    expect.arrayContaining(await lineBreaks(aliasRow.locator('.student-name'))),
  );
  // Its name holds the words it shows, in their order (WCAG 2.5.3).
  expect(await seriousViolations(page)).toEqual([]);
});

const START_HP_UNITS = ['만', '줄'];

/** The names Chromium's own accessibility tree gives the elements of [role]. */
async function chromiumNames(page: Page, role: string): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as {
    nodes: { ignored?: boolean; role?: { value?: string }; name?: { value?: string } }[];
  };
  await cdp.detach();
  return (
    nodes
      .filter((node) => !node.ignored && node.role?.value === role)
      .map((node) => String(node.name?.value ?? ''))
      // The start health unit's choices ("만", "줄") are in the composition window with the panel.
      .filter((name) => role !== 'option' || !START_HP_UNITS.includes(name))
  );
}

// What a screen reader hears, from Chromium's own tree: Playwright's ariaSnapshot and jsdom compute
// names their own way, and both missed a space Chromium put before the comma and the bracket.
// The alias row's name is its visible words, with no comma.
test('the student picker rows are named without stray spaces', async ({
  browserName,
  context,
  page,
}) => {
  test.skip(browserName !== 'chromium', 'the accessibility tree is read over CDP');
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const empty = await createTactic(context, page, {
    document: { schemaVersion: 1, parties: [] },
  });
  await openEditor(page, empty);
  const compose = page.getByRole('dialog', { name: '파티1 편성' });
  await compose.getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 고르기' }).click();
  const picker = addPanel(compose);

  await findStudent(picker, ALIAS);
  await expect(picker.locator('.picker-row.has-alias')).toBeVisible();
  expect(await chromiumNames(page, 'option')).toEqual([`${ONE_WORD.name} 별칭 ${ALIAS}`]);

  await findStudent(picker, ONE_WORD.name);
  await expect(picker.locator('.picker-row:not(.has-alias)')).toBeVisible();
  expect(await chromiumNames(page, 'option')).toEqual([ONE_WORD.name]);
});
