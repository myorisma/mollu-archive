import { type BrowserContext, expect, type Page, type TestInfo, test } from '@playwright/test';
import { LONG_NAME, MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import {
  addPanel,
  BUSY_TACTIC,
  createTactic,
  expectFits,
  openEditor,
  openPreview,
  pickStudent,
  titleBox,
} from './editor';
import { readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// The screens step 9 adds, in both themes at 1280 and 1024 px: no horizontal overflow and axe, in
// all three browsers (plan step 9, section 6, test 16): the editor with a draft offered and
// continued, with a draft that failed and a value to fix, its windows (discard, spec,
// composition), the preview and the read screen with specs. The screens in the middle of a drag
// are not checked (test 16 leaves them out). Nothing waits for a fixed time: every step waits for
// what it shows.
//
// With MOLLU_SCREENSHOTS=1, as e2e/screens.spec.ts, every screen is also taken for the review by
// eye, the two drags too. The files land in this test's folder under test-results/:
//
//   $env:MOLLU_SCREENSHOTS = '1'; .\mollu e2e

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

const SHOTS = Boolean(process.env.MOLLU_SCREENSHOTS);
const WIDTHS = [1280, 1024];

/** Every value at the top of its range: the longest words a pill, a chip line and a row hold. */
const FULL_SPEC = {
  star: 5,
  weaponStar: 4,
  weaponLevel: 60,
  skills: { ex: 5, basic: 10, enhanced: 10, sub: 10 },
  equipmentTiers: [10, 10, 10],
  uniqueItemTier: 2,
  bondRank: 100,
  potential: { maxHp: 25, attack: 25, healing: 25 },
};

/** Values left out between written ones, which the table draws as "—". */
const PART_SPEC = { weaponLevel: 30, skills: { ex: 5 }, potential: { maxHp: 25 } };

type TestMember = { slot: string; studentId: number; assist: boolean; spec?: object };
type TestParty = { members: TestMember[] };

/**
 * [BUSY_TACTIC] with specs: in its first party full, in part, a star alone and none (the fourth
 * striker, 9001), and one for the second party's assist.
 */
function specTactic() {
  const tactic = structuredClone(BUSY_TACTIC);
  const [first, second] = tactic.document.parties as TestParty[];
  const give = (party: TestParty, slot: string, spec: object) => {
    const member = party.members.find((each) => each.slot === slot);
    if (!member) throw new Error(`no member at ${slot}`);
    member.spec = spec;
  };
  give(first, 'striker1', FULL_SPEC);
  give(first, 'striker2', PART_SPEC);
  give(first, 'striker3', FULL_SPEC);
  give(first, 'special1', { star: 3 });
  give(second, 'striker3', FULL_SPEC);
  return tactic;
}

/**
 * The page as `[browser]-[theme]-[name].png`: the whole page, or with a window open only the
 * screen, made tall for the moment so that the window shows whole.
 */
async function shoot(page: Page, testInfo: TestInfo, theme: string, name: string): Promise<void> {
  const size = page.viewportSize();
  const windowOpen = (await page.locator('dialog[open]').count()) > 0;
  if (windowOpen && size) await page.setViewportSize({ width: size.width, height: 1500 });
  else await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({
    path: testInfo.outputPath(`${testInfo.project.name}-${theme}-${name}.png`),
    fullPage: !windowOpen,
    animations: 'disabled',
  });
  if (windowOpen && size) await page.setViewportSize(size);
}

/** Checks the screen at each width, and takes it when screenshots are asked for. */
function looker(testInfo: TestInfo, theme: string) {
  return async (page: Page, what: string, { widths = WIDTHS, axe = true } = {}) => {
    for (const width of widths) {
      await expectFits(page, width, what, { axe });
      if (SHOTS) await shoot(page, testInfo, theme, `${what.replaceAll(' ', '-')}-${width}`);
    }
  };
}

const growth = (page: Page) => page.locator('.party-panel:not([hidden]) .growth');
const draftLine = (page: Page) => page.locator('.draft-note');

/** The two drags as they look on the way, for the screenshots only; both are given up. */
async function shootDrags(page: Page, testInfo: TestInfo, theme: string): Promise<void> {
  // A tall window: neither drag scrolls the page (as e2e/editor-dnd.spec.ts).
  await page.setViewportSize({ width: 1280, height: 2400 });
  const take = (name: string) =>
    page.screenshot({
      path: testInfo.outputPath(`${testInfo.project.name}-${theme}-${name}-1280.png`),
    });
  const settled = () =>
    expect(page.locator('[data-dnd-dragging], [data-dnd-placeholder], .drag-copy')).toHaveCount(0);

  await page.getByRole('button', { name: 'Auto 카드 드래그, 1번째', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(page.locator('li.tactic-card[data-dnd-dragging]')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await expect(
    page.getByRole('button', { name: 'Auto 카드 드래그, 2번째', exact: true }),
  ).toHaveCount(1);
  await take('dragging-a-card');
  await page.keyboard.press('Escape');
  await settled();

  await page.locator('#card-eb-s1 .card-toggle').click();
  const block = page.locator('#card-eb-s1 .block-press').first();
  const from = await block.boundingBox();
  const to = await page.locator('#card-eb-s3').boundingBox();
  if (!from || !to) throw new Error('not drawn');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
  await expect(page.locator('#card-eb-s3 .block-slot')).toHaveCount(1);
  await take('dragging-a-block');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await settled();
}

/** That [page] opened in [theme]: dark is the attribute, light is the page without it. */
async function expectTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  const html = page.locator('html');
  if (theme === 'dark') await expect(html).toHaveAttribute('data-theme', 'dark');
  else await expect(html).not.toHaveAttribute('data-theme');
}

/** The preview at the editor's channel, in a page of this theme, and the read screen. */
async function lookAtReaders(
  context: BrowserContext,
  editor: Page,
  publicId: string,
  theme: 'light' | 'dark',
  look: ReturnType<typeof looker>,
): Promise<void> {
  const popup = await openPreview(editor);
  const address = popup.url();
  await popup.close();
  const screens = [
    // The preview also at its popup's own width.
    { name: 'preview', path: address, widths: [...WIDTHS, 520] },
    { name: 'read screen', path: readPath(publicId), widths: WIDTHS },
  ];
  // A page for each screen.
  for (const screen of screens) {
    const reader = await context.newPage();
    if (theme === 'dark') await applyDarkTheme(reader);
    await reader.goto(screen.path);
    await expect(reader.locator('li.tactic-card').first()).toBeVisible();
    await expect(reader.locator('.fcard-stars').first()).toBeVisible();
    await expectTheme(reader, theme);
    await look(reader, `${screen.name} with specs`, { widths: screen.widths });
    const details = reader.locator('.party-panel:not([hidden]) .spec-details');
    await details.locator('summary').click();
    await expect(details).toHaveAttribute('open');
    await look(reader, `${screen.name} with the spec table`, { widths: screen.widths });
    await reader.close();
  }
}

for (const theme of ['light', 'dark'] as const) {
  test(`step 9's screens fit and pass axe in ${theme}`, async ({ page, context }, testInfo) => {
    test.setTimeout(4 * 60_000);
    if (theme === 'dark') await applyDarkTheme(page);
    const look = looker(testInfo, theme);
    await signUp(page, MEMBER_SUBJECT, LONG_NAME);
    const publicId = await createTactic(context, page, specTactic());
    await page.setViewportSize({ width: 1280, height: 800 });
    await openEditor(page, publicId);
    await expect(page.locator('li.tactic-card').first()).toBeVisible();
    await expectTheme(page, theme);
    if (SHOTS) await shootDrags(page, testInfo, theme);

    // An edit kept as a draft, then the editor opened again: the saved tactic with the draft
    // offered, locked (spec 6.1, from 2026-12-06), its discard window, and the draft continued.
    await titleBox(page).fill('임시로 둔 제목');
    await expect(draftLine(page)).toHaveText(/^임시저장됨 /);
    page.once('dialog', (dialog) => void dialog.accept());
    await page.reload();
    await expect(page.locator('.draft-notice')).toContainText('아래는 저장된 내용입니다.');
    await look(page, 'editor with a draft offered');

    await page.locator('.draft-notice').getByRole('button', { name: '버리기' }).click();
    const discard = page.getByRole('dialog', { name: '임시저장본을 버릴까요?' });
    await expect(discard).toBeVisible();
    await look(page, 'discard window');
    await discard.getByRole('button', { name: '취소' }).click();
    await expect(discard).toBeHidden();

    await page.locator('.draft-notice').getByRole('button', { name: '이어서 편집' }).click();
    await expect(draftLine(page)).toHaveText(/^임시저장됨 /);
    await look(page, 'editor continuing a draft');

    // The growth table with every value written. The first striker: a long name with its form
    // number.
    const table = growth(page);
    await table.scrollIntoViewIfNeeded();
    await expect(table.getByRole('textbox', { name: /치유력 0~25$/ }).first()).toHaveValue('25');
    await look(page, 'growth table with every value');

    // A value out of its range, and the equipment slots that wait for the one before them. It goes
    // into the draft, which the last editor of this test opens.
    const kept = page.waitForResponse(
      (response) => response.url().endsWith('/draft') && response.status() === 200,
    );
    const ex = table.getByRole('textbox', { name: '학생9001 EX 스킬 1~5' });
    await ex.fill('6');
    await expect(ex).toHaveAttribute('aria-invalid', 'true');
    await expect(
      table.getByRole('textbox', { name: '학생9001 장비 2칸 티어 1~10' }),
    ).toHaveAccessibleDescription('1칸을 먼저 입력하세요.');
    await look(page, 'growth table with a value to fix');
    await kept;

    // The preview draws the editor's tactic; the read screen the saved one.
    await lookAtReaders(context, page, publicId, theme, look);

    await page.close();

    // A tactic with no student: nothing opens by itself; the 학생 편성 panel opened from a slot.
    const composer = await context.newPage();
    const empty = await createTactic(context, composer, {
      document: { schemaVersion: 2, parties: [] },
    });
    if (theme === 'dark') await applyDarkTheme(composer);
    await composer.setViewportSize({ width: 1280, height: 800 });
    await openEditor(composer, empty);
    const compose = composer.locator('.party-panel:not([hidden])');
    await compose.getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 선택' }).click();
    await pickStudent(addPanel(compose), '학생10001');
    await expect(compose.getByRole('button', { name: '학생10001 빼기' })).toBeVisible();
    await look(composer, 'party board with the student panel');

    // The longest the editor bar gets: the draft continued, its notice, the failed draft and "수정할 곳".
    // In a page of its own, the last one. Firefox once crashed in axe here: hideAriaReflection in
    // e2e/editor.ts keeps it alive (Mozilla bug 2090055).
    const failing = await context.newPage();
    if (theme === 'dark') await applyDarkTheme(failing);
    await failing.setViewportSize({ width: 1280, height: 800 });
    await openEditor(failing, publicId);
    await expect(failing.locator('.draft-notice')).toContainText('아래는 저장된 내용입니다.');
    await failing.locator('.draft-notice').getByRole('button', { name: '이어서 편집' }).click();
    await failing.route('**/api/v1/tactics/*/draft', (route) =>
      route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
    );
    await titleBox(failing).fill('임시저장이 실패한 제목');
    await expect(failing.locator('.draft-failed')).toContainText('뒤 다시 합니다');
    await expect(failing.getByRole('button', { name: '수정할 곳 1곳' })).toBeVisible();
    await look(failing, 'editor with a failed draft');
  });
}
