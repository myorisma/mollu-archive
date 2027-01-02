import { type Dialog, expect, type Locator, type Page, test } from '@playwright/test';
import {
  LONG_NAME,
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import {
  addPanel,
  BUSY_TACTIC,
  createTactic,
  editPath,
  expectDrawn,
  expectFits,
  expectPairOnOneLineOrStacked,
  findStudent,
  openEditor,
  openPreview,
  pageWidth,
  pickBoss,
  pickerSearch,
  pickStudent,
  titleBox,
} from './editor';
import { bossBannerKey } from './global-setup';
import { READ_BOSS, READ_STUDENTS, readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// The editor in the browser, against the built JAR (plan step 8, section 7, tests 12 to 17). Each
// test signs up a member of its own and works on that member's tactics only, which resetAccounts()
// takes away with the member; the seeded tactics are not touched. Nothing waits for a fixed time:
// every step waits for what it shows.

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

const student = (id: number) => {
  const found = READ_STUDENTS.find((each) => each.id === id);
  if (!found) throw new Error(`no read student ${id}`);
  return found;
};
/** The one with the test icon, and one with no image. */
const DRAWN = student(10001).name;
const NAMED = student(9001).name;
const SPECIAL = student(20001).name;

/** The stored row of a tactic, or none when it is gone. */
async function storedTactic(publicId: string) {
  const found = await withDatabase((db) =>
    db.query<{ title: string; revision: string }>(
      `select title, revision from ${table('tactics')} where public_id = $1`,
      [publicId],
    ),
  );
  return found.rows[0];
}

const saveButton = (page: Page) => page.getByRole('button', { name: '저장', exact: true });

async function save(page: Page): Promise<void> {
  // Its own answer, not the toast alone: an earlier save's toast is still up for a while (PR 701),
  // and would let the test read the row before this save reaches it.
  await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        /^\/api\/v1\/tactics\/[^/]+$/.test(new URL(response.url()).pathname),
    ),
    saveButton(page).click(),
  ]);
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toHaveCount(0);
}

/** The card (li.tactic-card) whose band button is [name]. */
function cardOf(page: Page, name: string | RegExp): Locator {
  return page.locator('li.tactic-card').filter({ has: page.getByRole('button', { name }) });
}

const palette = (page: Page) => page.getByRole('complementary', { name: '블록 추가' });
const paletteGroup = (page: Page, name: string) => palette(page).getByRole('group', { name });

/** Picks the five boss conditions on the new tactic screen and makes the tactic. */
async function makeOnNewScreen(page: Page, videoUrl?: string): Promise<string> {
  // The radios are drawn as their labels' boxes: a person presses those.
  const pick = async (group: string, choice: string) => {
    const row = page.getByRole('group', { name: group });
    await row.getByText(choice, { exact: true }).click();
    await expect(row.getByRole('radio', { name: choice })).toBeChecked();
  };
  await pick('콘텐츠', '총력전');
  await pickBoss(page, READ_BOSS.name);
  await pick('지형', '시가지');
  await pick('난이도', 'INSANE');
  if (videoUrl) await page.getByRole('textbox', { name: /참고 영상/ }).fill(videoUrl);
  await page.getByRole('button', { name: '파티 편성으로' }).click();
  await expect(titleBox(page)).toBeVisible();
  const match = /^\/tactics\/([A-Za-z0-9_-]{22})\/edit$/.exec(new URL(page.url()).pathname);
  if (!match) throw new Error(`not an editor address: ${page.url()}`);
  return match[1];
}

/**
 * The one way into writing (direction.md 5.9): the sidebar's 택틱, then the list's 작성, which
 * opens the 보스 정보 screen.
 */
async function startWriting(page: Page): Promise<void> {
  await page
    .getByRole('navigation', { name: '사이트' })
    .getByRole('link', { name: '택틱', exact: true })
    .click();
  await expect(page).toHaveURL('/tactics');
  await page.getByRole('main').getByRole('link', { name: '작성' }).click();
  await expect(page).toHaveURL('/tactics/new');
}

// Test 12: a tactic written from nothing, saved, read, edited again and deleted. It also takes
// over what the home screen's student list checked (spec 10, step 3): an icon is really drawn,
// and a student without one shows by name.
test('a tactic is written, saved, read, edited again and deleted', async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await startWriting(page);
  const publicId = await makeOnNewScreen(page, 'https://www.youtube.com/watch?v=e2e-written');

  // Nothing opens by itself, though the tactic has no student (direction.md 27): the party board.
  const compose = page.locator('.party-panel:not([hidden])');
  await expect(compose.getByRole('button', { name: '시작 스킬 편집 모드' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(addPanel(page)).toHaveCount(0);

  const firstSlot = compose.getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 선택' });
  await firstSlot.click();
  const picker = addPanel(compose);
  // The panel lists no one until a name is typed (direction.md 5.8 "학생 선택 창(검색)").
  await expect(pickerSearch(picker)).toBeFocused();
  await expect(picker.getByRole('option')).toHaveCount(0);
  // Esc closes it and gives the focus back to the slot, in WebKit too, where the click did not
  // focus it.
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(firstSlot).toBeFocused();
  await firstSlot.click();
  // Without an image the row is the name alone: no image element, broken or not.
  const namedRow = await findStudent(picker, NAMED);
  await expect(namedRow.getByText(NAMED)).toBeVisible();
  await expect(namedRow.locator('img')).toHaveCount(0);
  const drawnRow = await findStudent(picker, DRAWN);
  await expectDrawn(drawnRow.locator('img'));
  await drawnRow.click();
  // The panel stays open, its target the next slot (plan 3.2c).
  await expect(picker).toBeVisible();
  await expectDrawn(compose.locator('.fcard', { hasText: DRAWN }).first().locator('img'));

  // A student already in is shown off, with where it is, and a press does nothing (plan 3.5).
  const drawnAgain = await findStudent(picker, DRAWN);
  await expect(drawnAgain).toHaveAttribute('aria-disabled', 'true');
  await expect(drawnAgain).toContainText('이 파티에 있습니다.');
  // A click (forced: Playwright waits for an aria-disabled row to turn on) and Enter do nothing.
  await drawnAgain.click({ force: true });
  await page.keyboard.press('Enter');
  await expect(picker).toBeVisible();
  await pickStudent(picker, NAMED);
  const namedSlot = compose.locator('.fcard', { hasText: NAMED }).first();
  await expect(namedSlot.locator('.fcard-noface')).toHaveText(NAMED);
  await expect(namedSlot.locator('.fcard-noface')).toBeVisible();
  await expect(namedSlot.locator('img')).toHaveCount(0);

  // Another empty slot pressed moves the target there.
  await compose.getByRole('button', { name: 'EMPTY, 스페셜 1번 빈 자리 선택' }).click();
  await pickStudent(picker, SPECIAL);

  // The start skills: the mode on, the cards pressed in order, the mode off.
  const startToggle = compose.getByRole('button', { name: '시작 스킬 편집 모드' });
  await startToggle.click();
  await expect(startToggle).toHaveAttribute('aria-pressed', 'true');
  for (const name of [DRAWN, SPECIAL]) {
    await compose.getByRole('button', { name: `${name} 시작 스킬` }).click();
  }
  await startToggle.click();
  await expect(compose.getByRole('button', { name: `${DRAWN} 빼기` })).toBeVisible();
  // 시작 체력 is required on save (Q17).
  await page.getByLabel('줄', { exact: true }).fill('111');
  await page.getByLabel('만', { exact: true }).fill('1000');

  // A card: its timing, three blocks, a target and a memo.
  await page.locator('.steps-head').getByRole('button', { name: '카드 추가', exact: true }).click();
  await page
    .getByRole('radiogroup', { name: '시점 종류' })
    .getByText('코스트', { exact: true })
    .click();
  await page.getByRole('textbox', { name: '코스트 값' }).fill('6.5');
  await expect(page.getByRole('button', { name: '코스트 6.5' })).toBeVisible();
  await paletteGroup(page, 'EX 스킬').getByRole('button', { name: DRAWN }).click();
  await paletteGroup(page, '공용 블록').getByRole('button', { name: '퍼즈컨' }).click();
  await palette(page).getByRole('textbox', { name: '직접 입력 블록 내용' }).fill('왼쪽 부위 먼저');
  await palette(page).getByRole('button', { name: '추가' }).click();
  const card = cardOf(page, '코스트 6.5');
  await expect(card.locator('li.block')).toHaveCount(3);
  await expectDrawn(card.locator('li.block-ex img').first());
  // A new block has no target: its "+" opens the picker (direction.md 29.6), shown on hover (56.1).
  await card.getByRole('button', { name: `EX ${DRAWN}`, exact: true }).hover();
  await card.getByRole('button', { name: `EX ${DRAWN} 대상 고르기` }).click();
  await page
    .getByRole('dialog', { name: '대상 선택' })
    .getByRole('button', { name: '보스' })
    .click();
  await page.getByRole('textbox', { name: '메모' }).fill('치명타가 안 뜨면 다시 시작');

  // The cover.
  await titleBox(page).fill('브라우저에서 쓴 택틱');
  await page.locator('details.cover > summary').click();
  await page.getByRole('textbox', { name: '설명' }).fill('끝까지 브라우저에서 썼습니다.');
  await page.getByRole('textbox', { name: '점수' }).fill('4006+');
  await page.getByRole('textbox', { name: /클리어 타임$/ }).fill('03:05.250');
  await save(page);

  // The read screen shows the same, reached by the list of the member's tactics.
  await page
    .getByRole('navigation', { name: '사이트' })
    .getByRole('link', { name: '내 택틱' })
    .click();
  // The card is one link to the read page with the like mark inside, and no other control
  // (direction.md 5.8, 2026-12-05).
  const listed = page.locator('.mine-item', { hasText: '브라우저에서 쓴 택틱' });
  await expect(listed.getByRole('button')).toHaveCount(0);
  await expect(listed.getByRole('link').locator('.ig-meta .mine-likes')).toHaveText('좋아요 0');
  await expect(listed.locator('.ig-score')).toHaveText('점수 4006+');
  await listed.getByRole('link').click();
  await expect(page).toHaveURL(`/tactics/${publicId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('브라우저에서 쓴 택틱');
  // The head band (direction.md 5.10c): the score and the video on its strip, the clear time at
  // the bottom of the tactic body.
  await expect(page.locator('.read-band .ig-top')).toContainText(READ_BOSS.name);
  await expect(page.locator('.read-byline')).toContainText('작성자 작성자 선생님 · 수정일 ');
  await expect(page.locator('.read-strip .read-score')).toHaveText('점수 4006+');
  await expect(
    page.locator('.read-strip').getByRole('button', { name: '참고 영상' }),
  ).toBeVisible();
  await expect(page.locator('.party-panel:not([hidden]) .read-clear-time')).toHaveText(
    '점수 4006+ 클리어 타임 03:05.250',
  );
  await expect(page.locator('p.read-description')).toHaveText('끝까지 브라우저에서 썼습니다.');
  const panel = page.getByRole('tabpanel');
  const strikers = panel.getByRole('list', { name: '스트라이커' }).getByRole('listitem');
  await expect(strikers.locator('.fcard-base')).toHaveText([DRAWN, NAMED]);
  await expectDrawn(strikers.nth(0).locator('img'));
  await expect(strikers.nth(1).locator('img')).toHaveCount(0);
  await expect(
    panel.getByRole('list', { name: '스페셜' }).getByRole('listitem').locator('.fcard-base'),
  ).toHaveText([SPECIAL]);
  await expect(panel.locator('.skill-row .visually-hidden')).toHaveText([
    `1번 ${DRAWN}`,
    `2번 ${SPECIAL}`,
    ...Array(3).fill('시작 스킬 빈 자리'),
  ]);
  await expect(panel.getByRole('button', { name: '코스트 6.5' })).toBeVisible();
  const read = cardOf(page, '코스트 6.5');
  await expect(read.locator('li.block')).toHaveCount(3);
  await expect(read.locator('li.block').nth(0)).toContainText(`EX ${DRAWN}`);
  await expect(read.locator('li.block').nth(0)).toContainText(', 대상 보스');
  await expect(read.locator('li.block').nth(1)).toContainText('퍼즈컨');
  await expect(read.locator('li.block').nth(1)).not.toHaveClass(/\bhas-arrow\b/);
  await expect(read.locator('li.block').nth(2)).toHaveText('직접 입력, 왼쪽 부위 먼저');
  await expect(read.locator('.step-memo')).toHaveText('치명타가 안 뜨면 다시 시작');

  // Edited again, from the read screen's 편집: what was saved is there, and no window opens by
  // itself.
  await page.getByRole('link', { name: '편집', exact: true }).click();
  await expect(titleBox(page)).toHaveValue('브라우저에서 쓴 택틱');
  await expect(cardOf(page, '코스트 6.5').locator('li.block')).toHaveCount(3);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toHaveCount(0);
  await titleBox(page).fill('다시 고친 택틱');
  await page.getByRole('button', { name: '코스트 6.5' }).click();
  await paletteGroup(page, '기본 스킬').getByRole('button', { name: NAMED }).click();
  await save(page);
  await page.goto(`/tactics/${publicId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('다시 고친 택틱');
  await expect(cardOf(page, '코스트 6.5').locator('li.block')).toHaveCount(4);
  await expect(cardOf(page, '코스트 6.5').locator('li.block').nth(3)).toContainText(
    `기본 스킬 ${NAMED}`,
  );

  // Deleted from the end of the read screen (direction.md 29.7): gone from the list and from its
  // address.
  await page.getByRole('button', { name: '택틱 삭제' }).click();
  await page
    .getByRole('dialog', { name: '택틱을 삭제할까요?' })
    .getByRole('button', { name: '삭제', exact: true })
    .click();
  await expect(page).toHaveURL('/me/tactics');
  await expect(page.locator('.toast', { hasText: '택틱을 삭제했습니다.' })).toBeVisible();
  await expect(page.getByText('아직 쓴 택틱이 없습니다.')).toBeVisible();
  await page.goto(`/tactics/${publicId}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('없거나 볼 수 없는 택틱입니다');
});

// Test 13: the preview window follows edits that are not saved, and sends the server nothing.
test('the preview window follows the unsaved edits', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);

  const writes: string[] = [];
  const fromPreview: string[] = [];
  context.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (!path.startsWith('/api/')) return;
    // The editor's automatic draft is not the preview's: it leaves the saved tactic alone.
    if (request.method() !== 'GET' && !path.endsWith('/draft')) {
      writes.push(`${request.method()} ${path}`);
    }
    if (request.frame().page() !== page) fromPreview.push(`${request.method()} ${path}`);
  });

  const preview = await openPreview(page);
  await expect(preview).toHaveURL(new RegExp(`/tactics/${publicId}/preview\\?channel=`));
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('편집할 택틱');
  await expect(
    preview.getByText('미리보기입니다. 저장하지 않은 편집 내용도 보입니다.'),
  ).toBeVisible();
  await expect(preview.locator('li.tactic-card')).toHaveCount(0);
  await expectDrawn(
    preview.getByRole('list', { name: '스트라이커' }).getByRole('listitem').first().locator('img'),
  );

  await titleBox(page).fill('저장 전 제목');
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('저장 전 제목');
  await expect(preview).toHaveTitle('저장 전 제목 미리보기 · 몰루 아카이브');
  await page.locator('.steps-head').getByRole('button', { name: '카드 추가', exact: true }).click();
  await expect(preview.locator('li.tactic-card')).toHaveCount(1);
  await paletteGroup(page, '공용 블록').getByRole('button', { name: '오토' }).click();
  await expect(preview.locator('li.tactic-card li.block')).toHaveText([/오토/]);
  await page.getByRole('textbox', { name: '메모' }).fill('저장 전 메모');
  await expect(preview.locator('.step-memo')).toHaveText('저장 전 메모');

  // None of it went to the server.
  expect(writes, 'writes while previewing').toEqual([]);
  expect(fromPreview, 'requests of the preview window').toEqual([]);
  expect((await storedTactic(publicId)).title, 'not saved').toBe('편집할 택틱');

  // The editor's tab closes (its leave question answered): the window keeps what it had.
  // The question is the browser's own: without it, closing the tab would lose the edits unasked.
  const asked = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  const dialog = await asked;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.accept();
  await expect(preview.getByText('편집기가 닫혔습니다. 마지막으로 받은 내용입니다.')).toBeVisible();
  await expect(preview.getByRole('heading', { level: 1 })).toHaveText('저장 전 제목');
  await expect(preview.locator('.step-memo')).toHaveText('저장 전 메모');
});

// The preview draws the read screen's boss pictures and follows the edited difficulty and terrain.
// The run's boss has a banner only, so the boss list is answered here with the other pictures too
// (the run's test PNG under other queries); GET /bosses itself is the server tests'.
test('the preview window draws the boss pictures of the edited conditions', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  const banner = `/images/${bossBannerKey(READ_BOSS.key)}`;
  await page.route('**/api/v1/bosses', async (route) => {
    const response = await route.fetch();
    const { bosses } = (await response.json()) as { bosses: { key: string }[] };
    for (const boss of bosses.filter((each) => each.key === READ_BOSS.key)) {
      Object.assign(boss, {
        terrains: ['street', 'outdoor'],
        insaneUrl: `${banner}?insane`,
        insaneFace: { x: 60, y: 20, scale: 0.8 },
        lobbyBackgrounds: [{ terrain: 'outdoor', url: `${banner}?outdoor` }],
      });
    }
    await route.fulfill({ response, json: { bosses } });
  });
  await openEditor(page, publicId);

  const preview = await openPreview(page);
  const band = preview.locator('header.read-band');
  const boss = band.locator('img.ig-boss');
  // Insane on the street: the Insane illustration, and the street's stand-in (it has no picture).
  await expect(boss).toHaveAttribute('src', `${banner}?insane`);
  await expectDrawn(boss);
  await expect(band.locator('.ig-bg')).toHaveClass(/is-fallback is-street/);

  await page.getByRole('button', { name: '보스 조건 바꾸기' }).click();
  const dialog = page.getByRole('dialog', { name: '보스 조건 바꾸기' });
  await dialog.getByRole('group', { name: '난이도' }).getByText('EXTREME', { exact: true }).click();
  await dialog.getByRole('group', { name: '지형' }).getByText('야외', { exact: true }).click();
  await dialog.getByRole('button', { name: '바꾸기' }).click();

  // Extreme outdoors: the banner, and the outdoor lobby background.
  await expect(boss).toHaveAttribute('src', banner);
  await expectDrawn(boss);
  await expect(band.locator('.ig-bg')).not.toHaveClass(/is-fallback/);
  await expect(band.locator('.ig-bg')).toHaveAttribute('style', /\?outdoor/);
});

// A press on the backdrop is "취소" (user, 2026-12-08); a drag out of the box is not, and a changed
// draft ignores the backdrop: only Esc and 취소 drop it.
test('a press beside 보스 조건 바꾸기 closes it unless the draft was changed', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);
  const line = page.locator('.boss-line');
  const before = await line.textContent();
  const opener = page.getByRole('button', { name: '보스 조건 바꾸기' });
  const dialog = page.getByRole('dialog', { name: '보스 조건 바꾸기' });

  // By the mouse: WebKit does not focus the pressed button, and the focus still comes back to it.
  await opener.click();
  const title = await dialog.getByRole('heading', { name: '보스 조건 바꾸기' }).boundingBox();
  if (!title) throw new Error('no title');
  await page.mouse.move(title.x + 4, title.y + title.height / 2);
  await page.mouse.down();
  await page.mouse.move(5, 5, { steps: 4 });
  await page.mouse.up();
  await expect(dialog).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('group', { name: '난이도' }).getByText('EXTREME', { exact: true }).click();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(line).toHaveText(before ?? '');
  await expect(opener).toBeFocused();
});

// The name row (direction.md 32.8): the tab takes the name only when the edit is finished.
test('the party name commits on Enter and goes back on Esc', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, BUSY_TACTIC);
  await openEditor(page, publicId);
  const firstTab = page.getByRole('tab').first();
  const before = await firstTab.textContent();
  const pencil = page.getByRole('button', { name: '파티 이름 바꾸기' }).first();
  const field = page.getByRole('textbox', { name: '파티 이름' });

  await pencil.click();
  await expect(field).toBeFocused();
  await field.fill('보스 앞');
  await expect(firstTab).toHaveText(before ?? '');
  await field.press('Enter');
  await expect(firstTab).toHaveText('보스 앞');
  await expect(pencil).toBeFocused();

  await pencil.click();
  await field.fill('버릴 이름');
  await field.press('Escape');
  await expect(field).toHaveCount(0);
  await expect(firstTab).toHaveText('보스 앞');
  await expect(page.locator('.party-panel:not([hidden]) .party-name-text')).toHaveText('보스 앞');
});

// A name never wraps (the no-wrap rule): the longest name, its pencil and "{n}파티 삭제" stay on
// one line, the name cut with an ellipsis and whole in its title.
test('the longest party name stays on one line with its pencil and the delete', async ({
  page,
  context,
}, testInfo) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, BUSY_TACTIC);
  await openEditor(page, publicId);
  const longest = '가나다라마바사아자차카타파하'.repeat(3).slice(0, 30);
  await page.getByRole('button', { name: '파티 이름 바꾸기' }).first().click();
  await page.getByRole('textbox', { name: '파티 이름' }).fill(longest);
  await page.getByRole('textbox', { name: '파티 이름' }).press('Enter');
  const row = page.locator('.party-panel:not([hidden]) .party-name-row');
  const name = row.locator('.party-name-text');
  const boxOf = async (locator: Locator) => {
    const found = await locator.boundingBox();
    expect(found).not.toBeNull();
    return found as NonNullable<typeof found>;
  };
  const pencil = row.getByRole('button', { name: '파티 이름 바꾸기' });
  const remove = row.locator('.party-remove');
  // One line: [first] and the controls share one row, the delete is whole inside it and the row
  // does not overflow sideways (design 32.8, docs PR 278).
  const oneLine = async (first: Locator, controls: Locator[], what: string) => {
    const head = await boxOf(first);
    for (const control of controls) {
      const at = await boxOf(control);
      expect(at.y, `${what}: same row`).toBeLessThan(head.y + head.height);
      expect(at.y + at.height, `${what}: same row`).toBeGreaterThan(head.y);
    }
    const [box, end] = [await boxOf(row), await boxOf(remove)];
    expect(end.x + end.width, `${what}: the delete in view`).toBeLessThanOrEqual(
      box.x + box.width + 0.5,
    );
    expect(
      await row.evaluate((element) => element.scrollWidth <= element.clientWidth),
      `${what}: no sideways overflow`,
    ).toBe(true);
    return head;
  };
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const lineHeight = await name.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).lineHeight),
    );
    const text = await oneLine(name, [pencil, remove], `${width} view`);
    const cut = await name.evaluate((element) => element.scrollWidth > element.clientWidth);
    testInfo.annotations.push({
      type: 'measure',
      description: `${width}: name box ${Math.round(text.width)}px, cut ${cut}, height ${text.height}`,
    });
    expect(text.height, `${width}: one line`).toBeLessThan(lineHeight * 1.5);
    // The whole name does not widen the page either (the row's contain; PR 150 review).
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.getBoundingClientRect().width,
      ),
      `${width}: no page overflow`,
    ).toBe(true);

    // Editing: the field takes the name's room, up to the delete, on the same line.
    await pencil.click();
    const field = row.getByRole('textbox', { name: '파티 이름' });
    await oneLine(field, [remove], `${width} edit`);
    // The field's plate (the ig-field round the input) reaches the delete.
    const plate = await boxOf(row.locator('.ig-field.party-name'));
    const gap = (await boxOf(remove)).x - (plate.x + plate.width);
    expect(gap, `${width} edit: the field reaches the delete`).toBeLessThanOrEqual(16);
    await field.press('Escape');
  }
  // The whole name, where it is cut.
  await expect(name).toHaveAttribute('title', longest);
});

// A party tab is one line (direction.md 4.4, docs PR 279): a long name is cut with "…" inside a
// tab of at most 14rem, whole in its title, in the editor and on the read screen, and the page
// does not overflow at 390.
test('a long party name keeps its tab on one line in the editor and the read screen', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const longest = '가나다라마바사아자차카타파하'.repeat(3).slice(0, 30);
  const tactic = structuredClone(BUSY_TACTIC);
  tactic.document.parties[0].name = longest;
  const publicId = await createTactic(context, page, tactic);
  await page.setViewportSize({ width: 390, height: 900 });
  for (const path of [editPath(publicId), readPath(publicId)]) {
    await page.goto(path);
    const tab = page.getByRole('tab').first();
    await expect(tab).toBeVisible();
    for (const each of await page.getByRole('tab').all()) {
      const box = await each.boundingBox();
      // One line: a tab is 44px, and a second line makes it taller.
      expect(box?.height, `${path}: one line`).toBeLessThanOrEqual(44.5);
    }
    await expect(tab).toHaveAccessibleName(longest);
    await expect(tab.locator('[title]')).toHaveAttribute('title', longest);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.getBoundingClientRect().width,
      ),
      `${path}: no page overflow`,
    ).toBe(true);
  }
});

// The yes-or-no windows name their opener too, so a mouse close in WebKit gives it the focus back.
test('파티 삭제 opened and closed by the mouse gives the focus back to its button', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, BUSY_TACTIC);
  await openEditor(page, publicId);
  const opener = page.getByRole('button', { name: '파티 삭제' }).first();
  const dialog = page.getByRole('dialog', { name: '파티 삭제' });

  await opener.click();
  await page.mouse.click(5, 5);
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('button', { name: '취소' }).click();
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();
});

// Here rather than in site-frame.spec, so WebKit runs it: after its native drag of a link out onto
// the scrim, the next press brings no pointerdown, and must still close the drawer.
test('the drawer closes on the scrim after a link was dragged out onto it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  const drawer = page.getByRole('dialog', { name: '메뉴' });
  await page.getByRole('button', { name: '메뉴', exact: true }).click();
  const home = await drawer.getByRole('link', { name: '홈' }).boundingBox();
  if (!home) throw new Error('no 홈');
  // Beside the drawer (3.5rem short of the screen), short of the scrollbar's room, which the scrim
  // leaves undimmed.
  const edge = await page
    .locator('.frame-drawer-dialog')
    .evaluate((element) => element.getBoundingClientRect().right);
  const scrim = (edge + (await pageWidth(page))) / 2;
  await page.mouse.move(home.x + 10, home.y + home.height / 2);
  await page.mouse.down();
  await page.mouse.move(scrim, 400, { steps: 6 });
  await page.mouse.up();
  await expect(drawer).toBeVisible();
  await page.mouse.click(scrim, 400);
  await expect(drawer).toBeHidden();
});

/** That [target] is on the screen and nothing (the sticky bar) lies over its middle. */
async function expectSeen(target: Locator): Promise<void> {
  await expect(target).toBeInViewport({ ratio: 1 });
  await expect
    .poll(() =>
      target.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return element.contains(top);
      }),
    )
    .toBe(true);
}

// Test 14: two tabs of one tactic. The second save is refused, nothing is written over, and
// "다시 불러오기" brings the other save.
test('the later of two tabs meets the conflict and reads again', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  const other = await context.newPage();
  await openEditor(page, publicId);
  await openEditor(other, publicId);

  await titleBox(other).fill('먼저 저장한 탭');
  await save(other);

  await titleBox(page).fill('늦게 저장하는 탭');
  await saveButton(page).click();
  const panel = page.locator('.conflict-panel');
  await expect(panel.getByText('다른 곳에서 먼저 저장했습니다.')).toBeVisible();
  expect((await storedTactic(publicId)).title).toBe('먼저 저장한 탭');

  const reload = panel.getByRole('button', { name: '다시 불러오기' });
  await reload.focus();
  await expect(titleBox(page)).toHaveValue('늦게 저장하는 탭');

  // Enter on the focused button: it asks, then reads the other tab's save.
  await page.keyboard.press('Enter');
  await page
    .getByRole('dialog', { name: '다시 불러오기' })
    .getByRole('button', { name: '다시 불러오기' })
    .click();
  await expect(titleBox(page)).toHaveValue('먼저 저장한 탭');
  await expect(panel).toHaveCount(0);
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toHaveCount(0);

  await titleBox(page).fill('다시 불러온 뒤 저장');
  await save(page);
  expect((await storedTactic(publicId)).title).toBe('다시 불러온 뒤 저장');
});

// direction.md 5.2a "Narrow": at 390 the conflict panel's pair keeps one line, or stacks the full
// width with 내 편집 내용 남기기 above.
test('keeps the conflict panel’s pair on one line or stacked at 390', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  const other = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page, publicId);
  await openEditor(other, publicId);
  await titleBox(other).fill('먼저 저장한 탭');
  await save(other);
  await titleBox(page).fill('늦게 저장하는 탭');
  await saveButton(page).click();
  const panel = page.locator('.conflict-panel');
  await expect(panel.getByText('다른 곳에서 먼저 저장했습니다.')).toBeVisible();
  await expectPairOnOneLineOrStacked(
    panel.getByRole('button', { name: '내 편집 내용 남기기' }),
    panel.getByRole('button', { name: '다시 불러오기' }),
    'conflict panel at 390',
  );
});

// QA of PR 89, case e: the other tab only kept a draft. The panel says so, not that it saved, and
// the draft notice under it does not say "…을 이어서 편집하고 있습니다" at the same time.
test('a tab that meets only another tab’s draft says it was edited, not saved', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  const other = await context.newPage();
  await openEditor(other, publicId);
  await titleBox(other).fill('다른 탭 초안');
  await expect(other.locator('.draft-note')).toHaveText(/^임시저장됨 /);

  await openEditor(page, publicId);
  await page.getByRole('button', { name: '이어서 편집' }).click();
  await expect(page.locator('.draft-notice')).toContainText(/을 이어서 편집하고 있습니다\./);
  const kept = other.waitForResponse(
    (answer) =>
      answer.request().method() === 'PUT' && answer.url().endsWith('/draft') && answer.ok(),
  );
  await titleBox(other).fill('다른 탭 초안 2');
  await kept;

  await titleBox(page).fill('늦은 탭 초안');
  const panel = page.locator('.conflict-panel');
  await expect(panel.locator('.panel-title')).toHaveText('다른 곳에서 먼저 편집했습니다.');
  await expect(panel).toContainText('다른 탭이나 기기에서 이 택틱의 임시저장본을 먼저 바꿨습니다.');
  await expect(page.locator('.draft-notice')).toHaveCount(0);
  expect((await storedTactic(publicId)).title).toBe('편집할 택틱');
});

/** The box of the one element [target]. */
async function boxOf(target: Locator) {
  const box = await target.boundingBox();
  if (!box) throw new Error('not drawn');
  return box;
}

// "저장" is pressed in the sticky bar, so it can be pressed far below the top, where the panel that
// says why it was refused appears (plan 4.5).
// A press gives WebKit's button no focus of its own: the panel must take it, or it is lost.
test('다시 불러오기 keeps the focus through a second failure, then puts it on 저장', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await startWriting(page);
  const publicId = await makeOnNewScreen(page);
  let reads = 0;
  await page.route(`**/api/v1/tactics/${publicId}/edit`, (route) =>
    reads++ < 2 ? route.fulfill({ status: 500 }) : route.continue(),
  );
  await page.reload();

  const retry = page.getByRole('button', { name: '다시 불러오기' });
  await retry.click();
  await expect.poll(() => reads).toBe(2);
  await expect(retry).toBeFocused();

  await retry.click();
  await expect(saveButton(page)).toBeFocused();
});

test('a save refused further down shows its panel', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, BUSY_TACTIC);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEditor(page, publicId);
  const toBottom = async () => {
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    expect(await page.evaluate(() => window.scrollY), 'scrolled down').toBeGreaterThan(600);
  };

  // No answer at all (a 5xx goes the same way): an error toast at the top, in sight wherever 저장
  // was pressed; no panel, and the focus is not moved (direction.md 65.5).
  const tactic = `**/api/v1/tactics/${publicId}`;
  await page.route(tactic, (route) =>
    route.request().method() === 'PUT' ? route.abort() : route.fallback(),
  );
  await titleBox(page).fill('답이 없는 저장');
  await toBottom();
  await saveButton(page).click();
  const failed = page.locator('.toast.is-error');
  await expect(failed).toContainText('저장하지 못했습니다. 잠시 뒤 다시 저장해 주세요.');
  await expect(page.locator('.editor-panel')).toHaveCount(0);
  await expectSeen(failed);
  await page.unroute(tactic);

  // 400: a title over the limit. The panel takes the focus.
  await titleBox(page).fill('가'.repeat(101));
  await toBottom();
  await saveButton(page).click();
  const rejected = page.locator('.editor-panel');
  await expect(rejected).toBeFocused();
  await expectSeen(rejected.locator('.panel-title'));

  // 409: another tab saved first. "다시 불러오기" takes the focus.
  await titleBox(page).fill('늦게 저장하는 탭');
  await expect(page.locator('.draft-note')).toHaveText(/^임시저장됨 /);
  const other = await context.newPage();
  await openEditor(other, publicId);
  // The first tab's draft waits there, so the second tab opens on the offer (direction.md 5.8).
  await other.getByRole('button', { name: '이어서 편집' }).click();
  await titleBox(other).fill('먼저 저장한 탭');
  await save(other);
  await other.close();
  await toBottom();
  await saveButton(page).click();
  const conflict = page.locator('.conflict-panel');
  await expect(conflict.getByRole('button', { name: '다시 불러오기' })).toBeFocused();
  await expectSeen(conflict.getByRole('button', { name: '다시 불러오기' }));
  await expectSeen(conflict.locator('.panel-title'));
});

// Places that jsdom, drawing no CSS, cannot see (direction.md 5.7, 5.8).
test('the window title, the fold and the preview line up', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, BUSY_TACTIC);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEditor(page, publicId);

  // A window's title starts at the window's padding (24px and the 1px edge): no h2 margin.
  await page.getByRole('button', { name: '파티 삭제' }).first().click();
  const dialog = page.getByRole('dialog', { name: '파티 삭제' });
  const title = dialog.getByRole('heading', { level: 2 });
  expect((await boxOf(title)).y - (await boxOf(dialog)).y).toBeCloseTo(25, 0);
  await dialog.getByRole('button', { name: '취소' }).click();

  // The fold's drawn chevron, 16px from the summary's right end, turns over when it opens
  // (direction.md 29.2).
  const summary = page.locator('details.cover > summary');
  const chevron = () =>
    summary.evaluate((node) => {
      const mark = getComputedStyle(node, '::after');
      return [mark.width, mark.height, mark.right, mark.rotate];
    });
  expect(await chevron()).toEqual(['16px', '16px', '16px', 'none']);
  await summary.click();
  await expect.poll(chevron).toEqual(['16px', '16px', '16px', '180deg']);

  // A field beside one with a hint keeps its input's own height.
  const cover = page.locator('details.cover');
  for (const name of ['참고 영상', '점수']) {
    const field = cover.getByLabel(name, { exact: true });
    // Firefox gives 43.99997.
    expect((await boxOf(field)).height, name).toBeCloseTo(44, 1);
  }
  // The season box is a field like them: 44px high and as wide as its row neighbour, 점수
  // (direction.md 29.2); the neighbour's width is its ig-field plate's (51.2a).
  const season = await boxOf(cover.getByRole('combobox', { name: '시즌' }));
  expect(season.height).toBeCloseTo(44, 0);
  expect(season.width).toBeCloseTo(
    (await boxOf(cover.getByLabel('점수', { exact: true }).locator('..'))).width,
    0,
  );

  // The preview's notice is as wide as what it stands over.
  const preview = await openPreview(page);
  await preview.setViewportSize({ width: 1280, height: 800 });
  await expect(preview.locator('li.tactic-card').first()).toBeVisible();
  const notice = await boxOf(preview.locator('.read-notice'));
  const band = await boxOf(preview.locator('header.read-band'));
  expect(notice.x).toBeCloseTo(band.x, 1);
  expect(notice.width).toBeCloseTo(band.width, 1);
});

// direction.md 5.8 "Edit bar buttons" (variant D2) and 29.1: 공유 설정 and 미리보기 on one joined
// plate split by a leaned line, 저장 apart as the yellow final, off while nothing is unsaved.
test('the edit bar joins 공유 설정 and 미리보기, and 저장 waits for an edit', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { title: '버튼을 볼 택틱' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEditor(page, publicId);

  const pair = page.locator('.editor-actions .edit-pair');
  await expect(pair.getByRole('button')).toHaveText(['공유 설정', /^미리보기/]);
  const preview = page.getByRole('button', { name: /^미리보기/ });
  const save = saveButton(page);
  for (const button of [page.getByRole('button', { name: '공유 설정' }), preview, save]) {
    expect((await boxOf(button)).height).toBeCloseTo(44, 0);
  }
  // 12px between the plate and 저장, both on one row.
  const plate = await boxOf(pair);
  const saveBox = await boxOf(save);
  expect(saveBox.x - (plate.x + plate.width)).toBeCloseTo(12, 0);
  expect(saveBox.y).toBeCloseTo(plate.y, 0);
  expect(saveBox.width).toBeGreaterThanOrEqual(104);
  // The leaned line: a 1px border on the second half, 13px off the press box's top and bottom (9px off the 36px plate); the
  // plate's edge holds 3:1 on light paper (29.1).
  const line = await preview.evaluate((button) => {
    const style = getComputedStyle(button, '::after');
    return [style.borderInlineStartWidth, style.top, style.bottom, style.borderInlineStartColor];
  });
  expect(line).toEqual(['1px', '13px', '13px', 'rgb(94, 134, 179)']);
  expect(await pair.evaluate((element) => getComputedStyle(element, '::after').boxShadow)).toBe(
    'rgb(94, 134, 179) 0px 0px 0px 1px inset',
  );

  // Nothing unsaved: the first state line is the quiet saved time, outside the live region (5.8
  // "Saved time when clean").
  const savedLine = page.locator('.editor-state .saved');
  await expect(savedLine).toHaveText(/^저장됨 \d\d:\d\d$/);
  expect(await savedLine.evaluate((line) => line.closest('[aria-live]'))).toBeNull();

  // Nothing unsaved: 저장 is off, says why, and a press sends nothing.
  await expect(save).toHaveClass(/(^| )ig-final( |$)/);
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  await expect(save).toHaveAccessibleDescription('저장할 편집 내용이 없습니다.');
  let puts = 0;
  page.on('request', (request) => {
    if (request.method() === 'PUT' && /\/tactics\/[^/]+$/.test(request.url())) puts += 1;
  });
  await save.click({ force: true });
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toHaveCount(0);
  expect(puts).toBe(0);

  await titleBox(page).fill('고친 제목');
  await expect(save).not.toHaveAttribute('aria-disabled', 'true');
  await expect(save).toHaveAccessibleDescription('');
  // The save's polite line goes "저장하는 중" and then quiet: never the unsaved line again before
  // the saved notice, which a screen reader would hear right after the save (5.8).
  const polite = page.locator('.editor-state > [aria-live="polite"]:not(.draft-failed)');
  await polite.evaluate((line) => {
    const records: MutationRecord[] = [];
    const observer = new MutationObserver((each) => records.push(...each));
    observer.observe(line, {
      childList: true,
      subtree: true,
      characterData: true,
      characterDataOldValue: true,
    });
    (window as unknown as { politeTexts: () => string[] }).politeTexts = () => {
      records.push(...observer.takeRecords());
      observer.disconnect();
      // Each mutation gives the text the line had before it; the line's text now ends the list.
      const before = records.map((record) =>
        record.type === 'characterData'
          ? (record.oldValue ?? '')
          : [...record.removedNodes].map((node) => node.textContent ?? '').join(''),
      );
      const texts: string[] = [];
      for (const text of [...before, line.textContent ?? '']) {
        if (text !== '' && texts.at(-1) !== text) texts.push(text);
      }
      return texts;
    };
  });
  await save.click();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();
  expect(puts).toBe(1);
  await expect(save).toHaveAttribute('aria-disabled', 'true');
  expect(
    await page.evaluate(() => (window as unknown as { politeTexts: () => string[] }).politeTexts()),
  ).toEqual(['저장하지 않은 편집 내용이 있습니다', '저장하는 중']);

  // 390: the plate and 저장 keep one row under the title.
  await page.setViewportSize({ width: 390, height: 844 });
  const narrowPlate = await boxOf(pair);
  const narrowSave = await boxOf(save);
  expect(narrowSave.y).toBeCloseTo(narrowPlate.y, 0);
  expect(narrowSave.x + narrowSave.width).toBeLessThanOrEqual(await pageWidth(page));
  // The state lines have a row of their own there, kept at two lines, the first holding the saved
  // time while nothing is unsaved: an edit, or a return to the saved content, does not move the
  // page under the bar.
  const bar = page.locator('.editor-bar');
  await expect(savedLine).toHaveText(/^저장됨 \d\d:\d\d$/);
  const state = await boxOf(page.locator('.editor-state'));
  const savedBox = await boxOf(savedLine);
  expect(savedBox.x).toBeCloseTo(state.x, 0);
  expect(savedBox.y).toBeCloseTo(state.y, 0);
  const savedHeight = (await boxOf(bar)).height;
  await titleBox(page).fill('다시 고친 제목');
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toBeVisible();
  await expect(savedLine).toHaveCount(0);
  expect((await boxOf(bar)).height).toBeCloseTo(savedHeight, 0);
  await titleBox(page).fill('고친 제목');
  await expect(savedLine).toHaveText(/^저장됨 \d\d:\d\d$/);
  expect((await boxOf(bar)).height).toBeCloseTo(savedHeight, 0);

  // 360 and 320: tighter padding keeps the plate and 저장 on one row, 44px high, inside the
  // screen, with no sideways scroll. The widths are the page's: a phone has no scrollbar gutter,
  // so the window is widened by the gutter this browser keeps (none on a phone, 15px headless).
  const gutter = await page.evaluate(
    () => window.innerWidth - document.documentElement.getBoundingClientRect().width,
  );
  for (const width of [360, 320]) {
    await page.setViewportSize({ width: width + gutter, height: 700 });
    const phonePlate = await boxOf(pair);
    const phoneSave = await boxOf(save);
    expect(phoneSave.y).toBeCloseTo(phonePlate.y, 0);
    expect(phoneSave.height).toBeCloseTo(44, 0);
    expect(phoneSave.x - (phonePlate.x + phonePlate.width)).toBeCloseTo(12, 0);
    const room = await pageWidth(page);
    expect(phoneSave.x + phoneSave.width).toBeLessThanOrEqual(room - 16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(room);
  }
});

// direction.md 32.8 "단축키" (Q5, Q24 가): a button in the head before 공유 설정 opens the keys of
// 32.4 under it; Esc (the focus back on it), a press outside and a press on it close it. A touch
// screen, where the keys do not apply, does not show it (AI proposal).
test('the 단축키 button lists the keys under it, and a touch screen leaves it out', async ({
  page,
  context,
  browserName,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { title: '단축키를 볼 택틱' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEditor(page, publicId);

  const button = page.getByRole('button', { name: '단축키' });
  const list = page.locator('.keys-menu-list');
  await expect(page.locator('.editor-actions').getByRole('button')).toHaveText([
    '단축키',
    '공유 설정',
    /^미리보기/,
    '저장',
  ]);
  // At 1280 the bar stays one row: the three controls share one y, so the sticky bar is no taller
  // than a panel's scroll-margin allows.
  const ys = await page
    .locator('.editor-actions')
    .getByRole('button')
    .evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().y)));
  expect(new Set(ys).size, `one row: ${ys}`).toBe(1);
  // An edited title adds the state lines to the bar; it still stays one row (a panel's
  // scroll-margin-top of 5.5rem only clears that).
  await titleBox(page).fill('고친 이름');
  await expect(page.locator('.editor-state')).toContainText('저장하지 않은 편집 내용이 있습니다');
  expect((await boxOf(page.locator('.editor-bar'))).height, 'bar height').toBeLessThan(88);
  await expect(list).toBeHidden();
  await button.click();
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(list.locator('dt')).toHaveText(['1–6', 'Esc', 'Ctrl+Z', 'Ctrl+Shift+Z', 'Ctrl+V']);
  // The list floats over the page under the button, inside the window.
  const under = await boxOf(list);
  expect(under.y).toBeGreaterThan((await boxOf(button)).y + 40);
  expect(under.x + under.width).toBeLessThanOrEqual(1280);
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(button).toBeFocused();
  await button.click();
  await titleBox(page).click();
  await expect(list).toBeHidden();
  await button.click();
  await button.click();
  await expect(list).toBeHidden();

  test.skip(browserName !== 'chromium', 'touch is emulated through the Chromium protocol');
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await expect(button).toBeHidden();
});

// On a phone-width window with a mouse the bar does not stick, and the list still opens under the
// button, inside the window (it once anchored to a farther ancestor and opened below the fold).
test('the 단축키 list opens next to its button at 390', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { title: '좁은 단축키' });
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page, publicId);
  const button = page.getByRole('button', { name: '단축키' });
  await button.click();
  const list = page.locator('.keys-menu-list');
  await expect(list).toBeVisible();
  const at = await boxOf(button);
  const under = await boxOf(list);
  expect(under.y - (at.y + at.height), 'list top under the button').toBeLessThan(24);
  expect(under.y, 'list top below the button top').toBeGreaterThan(at.y);
  expect(under.y + under.height, 'list bottom in the window').toBeLessThanOrEqual(844);
  expect(under.x, 'list left').toBeGreaterThanOrEqual(0);
  expect(under.x + under.width, 'list right').toBeLessThanOrEqual(390);
});

/**
 * Starts [leave] and gives the browser's own question that it raises, still open. The leave is
 * not waited for: it does not finish while the question is open.
 */
async function browserQuestion(page: Page, leave: () => Promise<unknown>): Promise<Dialog> {
  const asked = page.waitForEvent('dialog');
  const leaving = leave().catch(() => undefined);
  const dialog = await asked;
  void leaving;
  return dialog;
}

const leaveByScript = (page: Page, how: 'reload' | 'back') => () =>
  page.evaluate((way) => {
    setTimeout(() => (way === 'reload' ? window.location.reload() : window.history.back()), 0);
  }, how);

// Test 15: leaving with edits not saved. Which guard holds which way out (plan 4.7): a history
// move inside one page load is the router's (`useBlocker`, the site's own window); a link of the
// sidebar or the header (the editor has no footer), a reload, and back to another page load are
// the browser's (`beforeunload`).
test('the 보스 정보 screen saves the tactic under the typed name', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await startWriting(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('택틱');
  await expect(page.getByRole('heading', { level: 2, name: '보스 정보' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: '보스' })).toContainText('보스 선택');
  const create = page.getByRole('button', { name: '파티 편성으로' });
  await expect(create).toHaveAccessibleDescription(/택틱이 비공개로 바로 저장됩니다/);

  await page.getByRole('textbox', { name: /택틱 제목/ }).fill('비나 4006+ 택틱');
  const publicId = await makeOnNewScreen(page);
  await expect(titleBox(page)).toHaveValue('비나 4006+ 택틱');
  expect((await storedTactic(publicId)).title).toBe('비나 4006+ 택틱');
});

// A member who is not the author meets the server's 403 `notAuthor`: the editor says so.
test("the editor of another member's tactic says only the author edits it", async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = 'AAAAAAAAAAAAAAAAAAAAAA';
  await page.route(`**/api/v1/tactics/${publicId}/edit`, (route) =>
    route.fulfill({
      status: 403,
      contentType: 'application/problem+json',
      body: JSON.stringify({ status: 403, code: 'notAuthor' }),
    }),
  );
  await page.goto(editPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('이 택틱을 수정할 수 없습니다');
  await expect(page).toHaveTitle('수정할 수 없는 택틱 · 몰루 아카이브');
  await expect(page.getByText('작성자만 수정할 수 있습니다.')).toBeVisible();
  await expect(page.getByRole('link', { name: '택틱 페이지로 가기' })).toHaveAttribute(
    'href',
    `/tactics/${publicId}`,
  );
});

// Spec 8: an emptied title is saved as "{boss name} 택틱", and the editor shows what was saved.
test('a title emptied in the editor is saved as the temporary name', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);
  const temporary = `${READ_BOSS.name} 택틱`;
  await expect(titleBox(page)).toHaveAttribute(
    'placeholder',
    `비우면 '${temporary}'으로 저장됩니다.`,
  );

  await titleBox(page).fill('   ');
  await save(page);
  await expect(titleBox(page)).toHaveValue(temporary);
  await expect(page).toHaveTitle(`${temporary} 편집 · 몰루 아카이브`);
  expect((await storedTactic(publicId)).title).toBe(temporary);

  // A written title is kept as it is.
  await titleBox(page).fill('다시 쓴 제목');
  await save(page);
  expect((await storedTactic(publicId)).title).toBe('다시 쓴 제목');
});

test('leaving with edits not saved asks first', async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await startWriting(page);
  const publicId = await makeOnNewScreen(page);
  const editor = editPath(publicId);
  await titleBox(page).fill('나가기 전 편집');
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toBeVisible();

  const appQuestion = page.getByRole('dialog', { name: '편집기에서 나갈까요?' });
  const browserAsked: string[] = [];
  page.on('dialog', (dialog) => browserAsked.push(dialog.type()));
  const stillHere = async () => {
    await expect(page).toHaveURL(editor);
    await expect(titleBox(page)).toHaveValue('나가기 전 편집');
  };

  // Back to the new tactic screen, which the router came from, and a sidebar link (the router's
  // too): the site asks, the browser not.
  const routerWays: [string, () => Promise<unknown>][] = [
    ['back', leaveByScript(page, 'back')],
    [
      'the sidebar link',
      () =>
        page
          .getByRole('navigation', { name: '사이트' })
          .getByRole('link', { name: '내 택틱' })
          .click(),
    ],
  ];
  for (const [what, leave] of routerWays) {
    await leave();
    // The draft is sent as the window opens, and the window says that it stays.
    await expect(appQuestion, what).toContainText(/임시저장본\(\d\d:\d\d\)은 남아/);
    await appQuestion.getByRole('button', { name: '계속 편집' }).click();
    await expect(appQuestion).toHaveCount(0);
    await stillHere();
    expect(browserAsked, `the browser asked nothing for ${what}`).toEqual([]);
  }

  // A reload, the logo and the rail's mark load a new page: the browser asks, the site not. (The
  // editor has no footer, direction.md 5.8.)
  const ways: [string, () => Promise<unknown>][] = [
    ['a reload', leaveByScript(page, 'reload')],
    ['the logo', () => page.getByRole('link', { name: '몰루 아카이브' }).click()],
    [
      "the rail's mark",
      async () => {
        await page.getByRole('button', { name: '사이드 메뉴 접기' }).click();
        await page.getByRole('link', { name: '몰루 아카이브' }).click();
      },
    ],
  ];
  for (const [what, leave] of ways) {
    const question = await browserQuestion(page, leave);
    expect(question.type(), what).toBe('beforeunload');
    await question.dismiss();
    await stillHere();
    await expect(appQuestion, `no site window for ${what}`).toHaveCount(0);
  }
  // The sidebar open again, for its links below.
  await page.getByRole('button', { name: '사이드 메뉴 펼치기' }).click();

  // Leaving by the site's window goes; the edit is in the draft, and the saved tactic keeps the name
  // it was made with, after its boss.
  await leaveByScript(page, 'back')();
  await expect(appQuestion).toContainText(/임시저장본\(\d\d:\d\d\)은 남아/);
  await appQuestion.getByRole('button', { name: '나가기' }).click();
  await expect(page).toHaveURL('/tactics/new');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('택틱');
  expect((await storedTactic(publicId)).title).toBe('시험 보스 택틱');

  // An editor opened by its address: the tactic was never saved with a party, so its saved 편성 is
  // empty and the draft opens directly (spec 14 item 79). There are edits not saved, and back goes
  // to another page load, so the browser asks.
  await page.goto('/me');
  await openEditor(page, publicId);
  await expect(titleBox(page)).toHaveValue('나가기 전 편집');
  await expect(page.locator('.draft-notice')).toContainText('저장된 편성은 아직 비어 있습니다.');
  await titleBox(page).focus();
  await page.keyboard.press('End');
  await page.keyboard.type('!');
  await expect(page.locator('.draft-note')).toHaveText(/^임시저장됨 /);
  const back = await browserQuestion(page, leaveByScript(page, 'back'));
  expect(back.type(), 'back to another page load').toBe('beforeunload');
  await back.dismiss();
  await expect(titleBox(page)).toHaveValue('나가기 전 편집!');

  // A reload answered "leave" opens the draft again. (Playwright's reload, not the script's:
  // Firefox does not go on with a script's reload after the question is accepted.)
  page.once('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(page.locator('.draft-notice')).toContainText(/을 이어서 편집하고 있습니다\./);
  await expect(titleBox(page)).toHaveValue('나가기 전 편집!');

  // Once saved, nothing asks.
  await titleBox(page).fill('저장한 편집');
  await save(page);
  browserAsked.length = 0;
  await page
    .getByRole('navigation', { name: '사이트' })
    .getByRole('link', { name: '내 택틱' })
    .click();
  await expect(page).toHaveURL('/me/tactics');
  expect(browserAsked, 'nothing asks after a save').toEqual([]);
});

// The drawer and 로그아웃 ask too (direction.md 5.8 "떠나기 확인"), and a drawer that an item
// closed leaves the focus on the menu button whenever no new screen takes it (31.3).
test('the drawer and 로그아웃 ask before leaving edits not saved', async ({ page }) => {
  test.setTimeout(90_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await startWriting(page);
  const publicId = await makeOnNewScreen(page);
  await titleBox(page).fill('나가기 전 편집');
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toBeVisible();
  const appQuestion = page.getByRole('dialog', { name: '편집기에서 나갈까요?' });
  const header = page.getByRole('banner');
  const toggle = header.getByRole('button', { name: '메뉴' });
  const menu = page.getByRole('dialog', { name: '메뉴' });

  // At 390px: a drawer item, then 계속 편집. The drawer closed on the press, and the focus is back on
  // the menu button.
  await page.setViewportSize({ width: 390, height: 844 });
  await toggle.click();
  await menu.getByRole('link', { name: '내 택틱' }).click();
  await expect(appQuestion).toBeVisible();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await appQuestion.getByRole('button', { name: '계속 편집' }).click();
  await expect(appQuestion).toHaveCount(0);
  await expect(page).toHaveURL(editPath(publicId));
  await expect(toggle).toBeFocused();

  // 로그아웃 of the drawer, then 계속 편집: still a member in the editor, the focus on 로그아웃.
  await toggle.click();
  const menuLogout = menu.getByRole('button', { name: '로그아웃' });
  await menuLogout.focus();
  await page.keyboard.press('Enter');
  await expect(appQuestion).toContainText(/임시저장본\(\d\d:\d\d\)은 남아/);
  await appQuestion.getByRole('button', { name: '계속 편집' }).click();
  await expect(appQuestion).toHaveCount(0);
  await expect(menuLogout).toBeFocused();
  await expect(titleBox(page)).toHaveValue('나가기 전 편집');

  // At 1280px the sidebar's 로그아웃 asks the same; 떠나기 logs out and the visitor goes home.
  await page.setViewportSize({ width: 1280, height: 800 });
  const sidebar = page.locator('.frame-side');
  await sidebar.getByRole('button', { name: '로그아웃' }).click();
  await expect(appQuestion).toBeVisible();
  await appQuestion.getByRole('button', { name: '나가기' }).click();
  await expect(page).toHaveURL('/');
  await expect(sidebar.getByRole('button', { name: '로그인' })).toBeVisible();

  // The current page's item at 390px moves nowhere new: the focus stays on the menu button.
  await page.setViewportSize({ width: 390, height: 844 });
  await toggle.click();
  await menu.getByRole('link', { name: '홈' }).click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
});

/** Presses Tab (or Shift+Tab) until [target] has the focus: the keyboard can get there. */
async function tabTo(page: Page, target: Locator, key: 'Tab' | 'Shift+Tab' = 'Tab') {
  await expect(target).toBeVisible();
  // The cap only ends a walk that never arrives. Firefox also stops on the scrolling boxes (the
  // sidebar list, the palette), so it needs more presses than Chromium.
  for (let presses = 0; presses < 200; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      expect(
        await target.evaluate((element) => element.matches(':focus-visible')),
        'the focus ring is drawn',
      ).toBe(true);
      return;
    }
    await page.keyboard.press(key);
  }
  throw new Error(`${key} never reached ${target}`);
}

// Test 16: a card made, blocks put in from the palette, moved and removed, with the keyboard
// alone: no click and no focus() from the test.
test('the keyboard alone makes a card and works on its blocks', async ({ page, context }) => {
  // Tab walks past the party's growth table cells on the way, one press at a time.
  test.setTimeout(90_000);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);
  await expect(
    page.locator('.steps-add-slot').getByRole('button', { name: '맨 끝에 카드 추가', exact: true }),
  ).toBeVisible();

  const press = async (target: Locator, key?: 'Tab' | 'Shift+Tab') => {
    await tabTo(page, target, key);
    await page.keyboard.press('Enter');
  };
  const card = page.locator('li.tactic-card');
  const band = card.locator('.card-toggle');
  const blocks = card.locator('.block-press');
  const ex = card.getByRole('button', { name: `EX ${DRAWN}`, exact: true });
  const auto = blocks.filter({ hasText: '오토' });
  const expectOrder = async (...names: (string | RegExp)[]) => {
    await expect(blocks).toHaveCount(names.length);
    for (const [at, name] of names.entries()) {
      await expect(blocks.nth(at)).toHaveAccessibleName(name);
    }
  };

  await press(
    page.locator('.steps-add-slot').getByRole('button', { name: '맨 끝에 카드 추가', exact: true }),
  );
  await expect(band).toBeFocused();
  await expect(band).toHaveAttribute('aria-pressed', 'true');

  // The palette is before the party in the page: back to it.
  await press(paletteGroup(page, 'EX 스킬').getByRole('button', { name: DRAWN }), 'Shift+Tab');
  await press(paletteGroup(page, '공용 블록').getByRole('button', { name: '오토' }));
  await expectOrder(`EX ${DRAWN}`, /오토/);

  await press(ex);
  await expect(ex).toHaveAttribute('aria-pressed', 'true');
  // No arrows on the chosen block: a block is moved by dragging (user, 2026-12-28).
  await expect(card.getByRole('button', { name: '뒤로', exact: true })).toHaveCount(0);
  await expect(card.getByRole('button', { name: '앞으로', exact: true })).toHaveCount(0);

  // The block button has no keys of its own (T8): Alt+→ and Delete leave it as it is.
  await expect(ex).toBeFocused();
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Delete');
  await expectOrder(`EX ${DRAWN}`, /오토/);
  await expect(ex).toBeFocused();

  // The red × takes the focus to the next block, then the last block's × to the card's band.
  await press(card.getByRole('button', { name: `EX ${DRAWN} 블록 삭제` }));
  await expectOrder(/오토/);
  await expect(auto).toBeFocused();
  await press(card.getByRole('button', { name: '오토 블록 삭제' }));
  await expectOrder();
  await expect(band).toBeFocused();
  // A done toast, said once through its live region (29.8, C13, 65.5).
  await expect(page.locator('.toast-live')).toHaveText('블록을 삭제했습니다.');

  // Saved with the keyboard too; the bar is before everything else.
  await press(paletteGroup(page, '공용 블록').getByRole('button', { name: '그로기' }), 'Shift+Tab');
  await press(saveButton(page), 'Shift+Tab');
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();
  await page.goto(`/tactics/${publicId}`);
  await expect(page.locator('li.tactic-card li.block')).toHaveCount(1);
  await expect(page.locator('li.tactic-card li.block')).toContainText('그로기');
});

// Test 17: the four screens of step 8 in both themes at 1280 and 1024 px (plan 1, criterion 9).
for (const theme of ['light', 'dark'] as const) {
  test(`the editor's screens fit and pass axe in ${theme}`, async ({ page, context }) => {
    test.setTimeout(3 * 60_000);
    if (theme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, LONG_NAME);
    const widths = [1280, 1024];
    const opensIn = async (target: Page) => {
      if (theme === 'dark')
        await expect(target.locator('html')).toHaveAttribute('data-theme', 'dark');
      else await expect(target.locator('html')).not.toHaveAttribute('data-theme');
    };

    // My tactics with two pages, the first item with the longest title.
    for (let at = 0; at < 10; at += 1) await createTactic(context, page, { title: `택틱 ${at}` });
    const publicId = await createTactic(context, page, BUSY_TACTIC);
    await page.goto('/me/tactics');
    await expect(page.locator('.mine-item')).toHaveCount(10);
    await expect(page.getByRole('navigation', { name: '페이지 이동' })).toBeVisible();
    await opensIn(page);
    for (const width of widths) await expectFits(page, width, 'my tactics');

    await page.goto('/tactics/new');
    await expect(page.getByRole('button', { name: '파티 편성으로' })).toBeVisible();
    await pickBoss(page, READ_BOSS.name);
    await opensIn(page);
    for (const width of widths) await expectFits(page, width, 'new tactic');

    // The editor as it opens, then with the cover open and a card and its block chosen, for each
    // party.
    await openEditor(page, publicId);
    await expect(page.locator('li.tactic-card').first()).toBeVisible();
    await opensIn(page);
    for (const width of widths) await expectFits(page, width, 'editor');
    await page.locator('details.cover > summary').click();
    for (const party of [0, 1]) {
      await page.getByRole('tab').nth(party).click();
      const panel = page.getByRole('tabpanel');
      await panel.locator('.card-toggle').first().click();
      await panel.locator('.block-press').first().click();
      await expect(panel.locator('.block.is-chosen .block-delete')).toBeVisible();
      for (const width of widths) {
        await expectFits(page, width, `editor, party ${party + 1} with a chosen card`);
      }
    }

    // The preview, in a page of this theme at the editor's channel, and at the popup's own width.
    const popup = await openPreview(page);
    const address = popup.url();
    await popup.close();
    const preview = await context.newPage();
    if (theme === 'dark') await applyDarkTheme(preview);
    await preview.goto(address);
    await expect(preview.locator('li.tactic-card').first()).toBeVisible();
    await opensIn(preview);
    for (const width of [...widths, 720]) await expectFits(preview, width, 'preview');
  });
}
