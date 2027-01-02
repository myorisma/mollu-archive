import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import { resetAccounts, setSignupOpen, signUp, table, withDatabase } from './accounts';
import { seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// 내 정보 in the A form (direction.md 97, the user's decision of 2026-12-24) against the real JAR:
// the 97.4 checks at 1920, 1440 and 1280, the one column at 390 and 320, in light and dark, no
// sideways scroll, axe, names on one line, and forced colours. Made-up names and codes only.

const SUBJECT = 'e2e-my-info-layout';
// As long as a name may be (16 letters), with the made-up codes and a long own 대표 대사.
const NAME = '가나다라마바사아자차카타파하가나';
const LINE = '가나다라마바사아자차 카타파하가나다라 마바사아자차카타파하 가나다라마바사아자';
const THEMES = ['light', 'dark'] as const;
const WIDTHS = [320, 390, 1280, 1440, 1920] as const;

async function removeMember(): Promise<void> {
  await resetAccounts();
  await withDatabase(async (db) => {
    await db.query(
      `delete from ${table('users')} where id in
        (select user_id from ${table('user_identities')} where subject = $1)`,
      [SUBJECT],
    );
  });
}

test.beforeEach(async () => {
  await removeMember();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await removeMember();
});

/** Signs up with the long name, the two codes and an own 대표 대사, written in SQL. */
async function member(page: Page): Promise<void> {
  await signUp(page, SUBJECT, NAME);
  await withDatabase(async (db) => {
    await db.query(
      `update ${table('users')} set member_code = 'A1B2C3D4E5F6G',
        namecard_line_mode = 'custom', namecard_line = $2
        where id = (select user_id from ${table('user_identities')} where subject = $1)`,
      [SUBJECT, LINE],
    );
    // The 친구 코드 of 기본 정보 is the 한국 game profile's (plan 2026-12-22 14).
    await db.query(
      `insert into ${table('member_game_profiles')} (user_id, server, friend_code, updated_at)
        select user_id, 'kr', 'ABCDEFGH', now() from ${table('user_identities')} where subject = $1`,
      [SUBJECT],
    );
  });
}

type Box = { left: number; right: number; top: number; bottom: number; width: number };

/** What the checks read, in one pass. */
function measure(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string): Box | null => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const { left, right, top, bottom, width } = element.getBoundingClientRect();
      return { left, right, top, bottom, width };
    };
    const style = (selector: string) => {
      const element = document.querySelector(selector);
      return element ? getComputedStyle(element) : null;
    };
    // One line: every text box of the element starts within half a font size of the first one.
    const oneLine = (element: Element) => {
      const half = Number.parseFloat(getComputedStyle(element).fontSize) / 2;
      const tops: number[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) if (rect.width > 0) tops.push(rect.top);
      }
      return tops.every((top) => Math.abs(top - tops[0]) < half);
    };
    const wrapped = [
      ...document.querySelectorAll(
        '.namecard-name, .namecard-duty-label, .namecard-decorate > span, .me-field > label, .me-basic > h2, .me-security > h2, .account-name, .me-account > *',
      ),
    ]
      .filter((element) => !oneLine(element))
      .map((element) => element.textContent);
    window.scrollTo(9999, window.scrollY);
    const sideways = window.scrollX;
    window.scrollTo(0, window.scrollY);
    const body = style('.namecard-body');
    const security = style('.me-security');
    const account = style('.me-account');
    const basic = style('.me-basic');
    const accountRow = document.querySelector('.me-account') as HTMLElement;
    // One row: every part's middle within 4px of the first one's (a 44px button beside text).
    const middles = [...accountRow.children].map((child) => {
      const { top, height } = child.getBoundingClientRect();
      return top + height / 2;
    });
    return {
      sideways,
      wrapped,
      card: box('.me-card'),
      namecard: box('.namecard'),
      pair: box('.me-namecard'),
      basic: box('.me-basic'),
      securityRect: box('.me-security'),
      account: box('.me-account'),
      quote: box('.namecard-quote'),
      bodyBox: box('.namecard-body'),
      grid: style('.me-card')?.display,
      sticky: style('.namecard')?.position,
      bodyPad: body?.paddingBottom,
      basicRule: basic ? `${basic.borderTopWidth} ${basic.borderTopStyle}` : null,
      basicRuleColor: basic?.borderTopColor,
      security: {
        margin: security?.marginTop,
        rule: security ? `${security.borderTopWidth} ${security.borderTopStyle}` : null,
        padding: security?.paddingTop,
      },
      accountStyle: {
        margin: account?.marginTop,
        rule: account ? `${account.borderTopWidth} ${account.borderTopStyle}` : null,
        padding: account?.paddingTop,
      },
      accountOneRow: middles.every((middle) => Math.abs(middle - middles[0]) < 4),
      // A code is cut when its text is wider than the input shows.
      codesCut: [...document.querySelectorAll<HTMLInputElement>('.me-field-plate.is-code > input')]
        .filter((input) => input.scrollWidth > input.clientWidth)
        .map((input) => input.value),
      bodyInset: body ? Number.parseFloat(body.paddingLeft) : null,
      decorateRadius: style('.namecard-decorate > span')?.borderTopLeftRadius,
    };
  });
}

async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.MOLLU_SHOTS_DIR;
  if (dir) await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true });
}

for (const theme of THEMES) {
  test(`the A form at every width (${theme})`, async ({ page }) => {
    test.setTimeout(120_000);
    if (theme === 'dark') await applyDarkTheme(page);
    await member(page);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/me');
      await expect(page.getByRole('textbox', { name: '친구 코드' })).toHaveValue('ABCDEFGH');
      await expect(page.locator('.namecard-quote')).toBeVisible();
      await expect(page.getByRole('heading', { level: 3, name: '패스키' })).toBeVisible();
      const at = `at ${width} (${theme})`;
      const m = await measure(page);

      expect(m.sideways, `no sideways scroll ${at}`).toBe(0);
      expect(m.wrapped, `names and labels on one line ${at}`).toEqual([]);
      expect(m.decorateRadius, `명함 꾸미기 is a rounded rectangle, not a pill ${at}`).toBe('8px');
      // 24px under the 명함's line (97.2): the quote ends 24px above the 명함's content end.
      expect(m.bodyPad, `24px under the line ${at}`).toBe('24px');
      if (!m.quote || !m.bodyBox) throw new Error('no quote or 명함 body');
      expect(Math.round(m.bodyBox.bottom - m.quote.bottom), `24px under the line ${at}`).toBe(24);
      // At 320 the row may break between its parts, 회원 탈퇴 kept at the far end (AI pick).
      if (width >= 390) expect(m.accountOneRow, `the 계정 row on one line ${at}`).toBe(true);
      expect(m.sticky, `the 명함 is not sticky ${at}`).not.toBe('sticky');
      expect(m.codesCut, `each code whole in its field ${at}`).toEqual([]);

      if (!m.card || !m.namecard || !m.basic || !m.account || !m.pair) throw new Error('no parts');
      const security = m.securityRect;
      if (!security) throw new Error('no 인증 및 보안');
      if (width >= 1280) {
        // From 80rem: one card at most 64rem, 22rem | the rest with a 32px gap.
        expect(m.grid, `one grid card ${at}`).toBe('grid');
        expect(m.card.width, `at most 64rem ${at}`).toBeLessThanOrEqual(1024);
        expect(Math.round(m.namecard.width), `the 명함 cell is 22rem ${at}`).toBe(352);
        expect(Math.round(m.basic.left - m.namecard.right), `32px gap ${at}`).toBe(32);
        expect(m.basic.width, `the settings column at most 40rem ${at}`).toBeLessThanOrEqual(640);
        expect(
          Math.abs(m.basic.top - m.namecard.top),
          `the settings beside the 명함 ${at}`,
        ).toBeLessThan(1);
        // 24px + a 1px rule + 24px between 기본 정보, 인증 및 보안 and the 계정 row.
        for (const [what, part] of [
          ['인증 및 보안', m.security],
          ['the 계정 row', m.accountStyle],
        ] as const) {
          expect(part, `${what}: 24px, a rule, 24px ${at}`).toEqual({
            margin: '24px',
            rule: '1px solid',
            padding: '24px',
          });
        }
        expect(Math.round(security.top - m.basic.bottom), `24px above the rule ${at}`).toBe(24);
        expect(security.left, `인증 및 보안 in the right column ${at}`).toBe(m.basic.left);
        expect(m.account.left, `the 계정 row in the right column ${at}`).toBe(m.basic.left);
      } else {
        // Under 80rem: one column, 기본 정보 inside the 명함 under the 2px dotted line.
        expect(m.grid, `one column ${at}`).not.toBe('grid');
        expect(m.basicRule, `the dotted line ${at}`).toBe('2px dotted');
        expect(m.basic.top, `기본 정보 inside the 명함 ${at}`).toBeGreaterThan(m.namecard.top);
        expect(m.basic.bottom, `기본 정보 inside the 명함 ${at}`).toBeLessThanOrEqual(
          m.pair.bottom,
        );
        expect(m.basic.left, `기본 정보 inside the 명함 ${at}`).toBeGreaterThanOrEqual(m.pair.left);
        // The fields start where the name does.
        expect(m.basic.left - m.bodyBox.left, `기본 정보 at the 명함 body inset ${at}`).toBeCloseTo(
          m.bodyInset ?? 0,
          0,
        );
        expect(m.basic.right, `기본 정보 inside the 명함 ${at}`).toBeLessThanOrEqual(m.pair.right);
        expect(Math.round(security.top - m.pair.bottom), `인증 및 보안 24px under ${at}`).toBe(24);
        expect(m.account.top, `the 계정 row under it ${at}`).toBeGreaterThan(security.bottom);
      }

      expect(await seriousViolations(page), `axe ${at}`).toEqual([]);
      await shot(page, `me-${width}-${theme}`);
    }
  });
}

test('at 320, 저장하는 중 leaves the 13-letter 회원 코드 whole', async ({ page }) => {
  await member(page);
  await page.setViewportSize({ width: 320, height: 900 });
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me', async (route) => {
    if (route.request().method() === 'PATCH') await held;
    await route.continue();
  });
  await page.goto('/me');
  const code = page.getByRole('textbox', { name: '회원 코드' });
  await expect(code).toHaveValue('A1B2C3D4E5F6G');
  await code.fill('Z9Y8X7W6V5U4T');
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.locator('.me-field', { has: code }).getByText('저장하는 중')).toBeVisible();
  const cut = await code.evaluate(
    (input: HTMLInputElement) => input.scrollWidth > input.clientWidth,
  );
  release();
  await expect(page.locator('.me-field', { has: code }).getByText('저장하는 중')).toBeHidden();
  expect(cut, 'the code whole while it is sent').toBe(false);
});

test('forced colours keep the card edges, the rules and the field plates', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'WebKit has no forced colours mode to emulate');
  await member(page);
  await page.emulateMedia({ forcedColors: 'active' });
  for (const width of [390, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me');
    await expect(page.getByRole('textbox', { name: '친구 코드' })).toHaveValue('ABCDEFGH');
    const at = `at ${width}`;
    const edges = await page.evaluate(() => {
      const edge = (selector: string) => {
        const css = getComputedStyle(document.querySelector(selector) as Element);
        return `${css.borderTopStyle} ${css.borderTopColor === 'rgba(0, 0, 0, 0)' ? 'clear' : 'seen'}`;
      };
      window.scrollTo(9999, window.scrollY);
      const sideways = window.scrollX;
      window.scrollTo(0, window.scrollY);
      return {
        sideways,
        card: edge(innerWidth >= 1280 ? '.me-card' : '.me-namecard'),
        rule: edge(innerWidth >= 1280 ? '.me-security' : '.me-basic'),
      };
    });
    expect(edges.sideways, `no sideways scroll ${at}`).toBe(0);
    expect(edges.card, `the card edge survives ${at}`).toBe('solid seen');
    expect(edges.rule, `the rule survives ${at}`).toMatch(/^(solid|dotted) seen$/);
    expect(await seriousViolations(page), `axe ${at}`).toEqual([]);
    await shot(page, `me-${width}-forced`);
  }
});
