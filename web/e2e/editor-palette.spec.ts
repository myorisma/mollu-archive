import { expect, test } from '@playwright/test';
import {
  logInWithGoogle,
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUpOnScreen,
} from './accounts';
import { pickBoss } from './editor';
import { READ_BOSS } from './tactics';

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
  await expect(page).toHaveURL('/signup');
  await signUpOnScreen(page, '작성자');

  await page.goto('/tactics/new');
  await page.getByRole('group', { name: '콘텐츠' }).getByText('총력전').click();
  await pickBoss(page, READ_BOSS.name);
  await page.getByRole('group', { name: '지형' }).getByText('시가지').click();
  await page.getByRole('group', { name: '난이도' }).getByText('인세인').click();
  await page.getByRole('button', { name: '만들기' }).click();
  await expect(page).toHaveURL(/\/tactics\/[^/]+\/edit$/);
  const editPath = new URL(page.url()).pathname;
  await page.getByRole('button', { name: '다 넣었습니다' }).click();

  const palette = page.getByRole('complementary', { name: '블록 넣기' });
  const chips = palette.getByRole('group', { name: '보스 기믹' }).getByRole('button');
  await expect(chips).toHaveCount(1);
  await expect(chips).toHaveAccessibleName('플레이어 조작, 시험 장치');
  // The player's part is the hand mark, drawn for the eye only (direction.md 4.2).
  await expect(chips.locator('.player-hand')).toHaveCount(1);
  await expect(chips.locator('.player-hand')).toHaveAttribute('aria-hidden', 'true');
  // No card yet: the chip and the written-in field are off.
  const written = palette.getByRole('textbox', { name: '직접 입력 블록 글' });
  await expect(chips).toHaveAttribute('aria-disabled', 'true');
  await expect(written).toHaveAttribute('aria-disabled', 'true');
  await expect(written).toHaveAccessibleDescription('카드를 고르면 블록을 넣을 수 있습니다.');

  await page.getByRole('button', { name: '+ 카드 더하기' }).click();
  await expect(chips).not.toHaveAttribute('aria-disabled');
  const blocks = page.locator('.party-panel:not([hidden]) .block-gimmick.has-arrow');
  await chips.click();
  await expect(blocks).toHaveCount(1);
  await chips.focus();
  await page.keyboard.press('Enter');
  await expect(blocks).toHaveCount(2);
  await page.keyboard.press('Space');
  await expect(blocks).toHaveCount(3);

  await page.getByRole('textbox', { name: '택틱 제목' }).fill('보스 기믹 택틱');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();

  await page.goto(editPath.replace(/\/edit$/, ''));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('보스 기믹 택틱');
  await expect(blocks).toHaveCount(3);
  await expect(blocks.first().locator('.visually-hidden')).toHaveText('플레이어 조작,');
  await expect(blocks.first().locator('.player-hand')).toHaveCount(1);
  await expect(blocks.first().locator('.block-tag')).toHaveCount(0);
  await expect(blocks.first().locator('.block-name')).toHaveText('시험 장치');
});
