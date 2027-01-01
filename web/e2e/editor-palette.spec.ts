import { expect, test } from '@playwright/test';
import {
  logInWithGoogle,
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  signUpOnScreen,
  signupDialog,
} from './accounts';
import { addPanel, createTactic, openEditor, pickBoss, pickStudent } from './editor';
import { READ_BOSS, readPath } from './tactics';

// Plan step 10, section 7, test 6: the boss's gimmick goes from the editor's palette into a card,
// and reads back on the read screen. The boss and its gimmicks are global-setup.ts's (33 is on,
// done by the player and with the arrow before it; 32 is switched off).

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
});

test('puts a boss gimmick from the palette into a card, by mouse and by keyboard', async ({
  page,
}) => {
  await logInWithGoogle(page, MEMBER_SUBJECT);
  await expect(signupDialog(page)).toBeVisible();
  await signUpOnScreen(page, '작성자');

  await page.goto('/tactics/new');
  await page.getByRole('group', { name: '콘텐츠' }).getByText('총력전').click();
  await pickBoss(page, READ_BOSS.name);
  await page.getByRole('group', { name: '지형' }).getByText('시가지').click();
  await page.getByRole('group', { name: '난이도' }).getByText('INSANE', { exact: true }).click();
  await page.getByRole('button', { name: '파티 편성으로' }).click();
  await expect(page).toHaveURL(/\/tactics\/[^/]+\/edit$/);
  const editPath = new URL(page.url()).pathname;

  const palette = page.getByRole('complementary', { name: '블록 추가' });
  const chips = palette.getByRole('group', { name: '보스 기믹' }).getByRole('button');
  await expect(chips).toHaveCount(1);
  await expect(chips).toHaveAccessibleName('플레이어 조작, 시험 장치');
  // The player's part is the hand mark, drawn for the eye only (direction.md 4.2).
  await expect(chips.locator('.player-hand')).toHaveCount(1);
  await expect(chips.locator('.player-hand')).toHaveAttribute('aria-hidden', 'true');
  // No card yet: the chip and the written-in field are off.
  const written = palette.getByRole('textbox', { name: '직접 입력 블록 내용' });
  await expect(chips).toHaveAttribute('aria-disabled', 'true');
  await expect(written).toHaveAttribute('aria-disabled', 'true');
  await expect(written).toHaveAccessibleDescription(
    '카드를 고르면 눌러서 추가할 수 있습니다. 끌어서 카드 안이나 카드 사이에 놓을 수도 있습니다.',
  );

  await page.locator('.steps-head').getByRole('button', { name: '카드 추가', exact: true }).click();
  await expect(chips).not.toHaveAttribute('aria-disabled');
  const blocks = page.locator('.party-panel:not([hidden]) .block-gimmick');
  await chips.click();
  await expect(blocks).toHaveCount(1);
  await chips.focus();
  await page.keyboard.press('Enter');
  await expect(blocks).toHaveCount(2);
  await page.keyboard.press('Space');
  await expect(blocks).toHaveCount(3);

  await page.getByRole('textbox', { name: '택틱 제목', exact: true }).fill('보스 기믹 택틱');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();

  await page.goto(editPath.replace(/\/edit$/, ''));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('보스 기믹 택틱');
  await expect(blocks).toHaveCount(3);
  await expect(blocks.first().locator('.visually-hidden')).toHaveText('플레이어 조작,');
  await expect(blocks.first().locator('.player-hand')).toHaveCount(1);
  await expect(blocks.first().locator('.block-tag')).toHaveCount(0);
  await expect(blocks.first().locator('.block-name')).toHaveText('시험 장치');
});

// Spec 6.3 "사본 블록", direction.md 5.8 "사본 묶음" and "리오를 편성에서 빼면": the copy group
// shows once the party has the copier (20041, e2e/tactics.ts), its chip puts a copy block in, the
// read screen draws it with the 사본 tab, and taking the copier out leaves the block with the
// warning line, which does not stop the save.
test('puts a copy in a party with the copier, and warns once the copier is out', async ({
  context,
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  // One party of 10001, 9001 and 20001, no card.
  const publicId = await createTactic(context, page, { title: '사본 택틱' });
  await openEditor(page, publicId);

  const palette = page.getByRole('complementary', { name: '블록 추가' });
  const copies = palette.getByRole('group', { name: '사본' });
  await expect(copies).toHaveCount(0);

  await page.getByRole('button', { name: 'EMPTY, 스페셜 2번 빈 자리 선택' }).click();
  await pickStudent(addPanel(page), '학생20041');
  await expect(copies).toBeVisible();
  // One chip for each member but the copier, each ending in the 사본 kind tag for the eye only.
  await expect(copies.getByRole('button')).toHaveCount(3);
  await expect(copies.getByRole('button', { name: '학생20041' })).toHaveCount(0);
  await expect(copies.locator('.plate-tag.is-archive')).toHaveCount(3);
  await expect(copies.locator('.plate-tag.is-archive').first()).toHaveAttribute(
    'aria-hidden',
    'true',
  );

  await page.locator('.steps-head').getByRole('button', { name: '카드 추가', exact: true }).click();
  await copies.getByRole('button', { name: '학생10001' }).click();
  const block = page.locator('.party-panel:not([hidden]) li.block-copy');
  await expect(block).toHaveCount(1);
  await expect(block.locator('.block-spoken')).toHaveText('사본 학생10001');
  await expect(page.locator('.copy-warning')).toHaveCount(0);

  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();

  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('사본 택틱');
  const read = page.locator('li.block-copy');
  await expect(read).toHaveCount(1);
  await expect(read.locator('.label-tab.is-copy')).toHaveCount(1);
  await expect(read.locator('.block-spoken')).toHaveText('사본 학생10001');

  await openEditor(page, publicId);
  await page.getByRole('button', { name: '학생20041 빼기' }).click();
  await expect(copies).toHaveCount(0);
  // The block stays, and the card says why it will not work.
  await expect(block).toHaveCount(1);
  const warning = page.locator('.party-panel:not([hidden]) .copy-warning');
  await expect(warning).toHaveText('!이 파티에 리오가 없어 사본을 쓸 수 없습니다.');
  await expect(warning.locator('.copy-warning-mark')).toHaveAttribute('aria-hidden', 'true');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();

  // The read screen draws the copy as it is and has no warning.
  await page.goto(readPath(publicId));
  await expect(read.locator('.label-tab.is-copy')).toHaveCount(1);
  await expect(page.locator('.copy-warning')).toHaveCount(0);
});
