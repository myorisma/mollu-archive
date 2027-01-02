import { expect, type Page, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { expectFits, expectNamesOneLine } from './editor';
import { applyDarkTheme } from './theme-attribute';

// 쿠폰 in the browser (direction.md 89.10): the card's parts, the 32-character code on one line,
// the grid's columns and the how-to column, the picture's box and its fallback, both themes from
// 320 to 1920 with no sideways scroll and no axe finding, and a member's mark that a reload keeps.
// The coupons are made up: served by the test, or written to the run's schema for the member.

const main = (page: Page) => page.getByRole('main');
const cards = (page: Page) => main(page).locator('.cp-card');

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

// 32 characters (89.2: a code is at most 32), capitals and digits mixed as notices write them.
const LONG_CODE = 'K7QM2WX9'.repeat(4);
// A reward label of the most our words allow (89.7: 1 to 20 characters).
const LONG_LABEL = '가나다라마바사아자차카타파하가나다라마바';

const COUPONS = [
  {
    code: LONG_CODE,
    rewards: [
      { item: 'pyroxene', amount: 1200 },
      { item: 'credit', amount: 1_000_000 },
      { item: 'other', amount: 20, label: LONG_LABEL },
    ],
    startsAt: '2026-12-20T05:00:00+09:00',
    endsAt: '2026-12-31T23:59:00+09:00',
    sourceUrl: 'https://example.test/notice/1',
    pictureUrl: '/e2e-coupon/picture.png',
  },
  {
    code: 'SHORTCODE1',
    rewards: [{ item: 'pyroxene', amount: 300 }],
    startsAt: '2026-12-20T05:00:00+09:00',
    endsAt: '2027-01-05T23:59:00+09:00',
    sourceUrl: 'https://example.test/notice/2',
    pictureUrl: null,
  },
  {
    code: 'MIDDLECODEABCDEFGHIJKL',
    rewards: [{ item: 'credit', amount: 50_000 }],
    startsAt: '2026-12-20T05:00:00+09:00',
    endsAt: '2027-01-10T23:59:00+09:00',
    sourceUrl: 'https://example.test/notice/3',
    pictureUrl: null,
  },
];

/** The made-up coupons for a guest, on 2026-12-28 12:00 in Korea. */
async function serve(page: Page, coupons: unknown[] = COUPONS) {
  await page.clock.setFixedTime(new Date('2026-12-28T03:00:00Z'));
  await page.route('**/api/v1/coupons', (route) => route.fulfill({ json: coupons }));
  await page.route('**/api/v1/login-gifts', (route) => route.fulfill({ json: [] }));
  await page.route('**/e2e-coupon/*.png', (route) =>
    route.fulfill({ contentType: 'image/png', body: PIXEL }),
  );
}

async function openCoupons(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/coupons');
  await expect(cards(page).first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test('a guest sees each card whole, the 로그인 line, and no checkbox', async ({ page }) => {
  await serve(page);
  await openCoupons(page, 390);
  await expect(main(page).locator('h1 + *')).toHaveText('beta');
  await expect(main(page).locator('.cp-guest')).toContainText(
    '로그인하면 등록한 쿠폰을 표시해 둘 수 있어요.',
  );
  await expect(
    main(page).locator('.cp-guest').getByRole('button', { name: '로그인' }),
  ).toBeVisible();
  await expect(main(page).getByRole('checkbox')).toHaveCount(0);

  const first = cards(page).first();
  await expect(first.getByRole('img', { name: '쿠폰 안내 그림' })).toBeVisible();
  await expect(first.getByRole('button', { name: '쿠폰 코드 복사' })).toBeVisible();
  await expect(first.locator('.cp-until')).toHaveText('2026.12.31 23:59까지 · 3일 남음');
  await expect(first.getByRole('link', { name: '공지 보기 (새 탭)' })).toHaveAttribute(
    'target',
    '_blank',
  );
  // A card with no picture: the hidden CSS card in the same box.
  await expect(cards(page).nth(1).locator('.cp-fallback')).toHaveAttribute('aria-hidden', 'true');
});

/** The code's box, its line height and its copy icon's box, and the card body's inner right edge. */
async function codeBoxes(page: Page, at: number) {
  const card = cards(page).nth(at);
  const code = await card.locator('.cp-code').evaluate((each) => {
    const box = each.getBoundingClientRect();
    return {
      top: box.top,
      height: box.height,
      line: Number.parseFloat(getComputedStyle(each).lineHeight),
      size: getComputedStyle(each).fontSize,
      left: box.left,
      width: box.width,
      right: box.right,
      clipped: each.scrollWidth > each.clientWidth + 1,
    };
  });
  const copy = await card.getByRole('button', { name: '쿠폰 코드 복사' }).evaluate((each) => {
    const box = each.getBoundingClientRect();
    return {
      y: box.top,
      left: box.left,
      right: box.right,
      bottom: box.bottom,
      width: box.width,
      height: box.height,
      // The drawn icon: the 44px press box reaches into the card's padding by its negative margin.
      faceRight: (each.querySelector('.copy-face') as Element).getBoundingClientRect().right,
      whole: each.scrollWidth <= each.clientWidth + 1 && each.scrollHeight <= each.clientHeight + 1,
    };
  });
  // The card hides what runs past it, so the code's own edge is measured against the body's.
  const inner = await card.locator('.cp-body').evaluate((body) => {
    const box = body.getBoundingClientRect();
    return box.right - Number.parseFloat(getComputedStyle(body).paddingRight);
  });
  return { code, copy, inner };
}

// 390 and 1440 hold a 32-character code on one line; at 320 none of the steps does (2xs is about
// 20px too wide), so it breaks there, inside the card (AI pick, see the PR).
for (const [width, size, oneLine] of [
  [390, '14px', true],
  [320, '12px', false],
  [1440, '14px', true],
] as const)
  test(`a 32-character code stays inside the card body at ${width}${oneLine ? ', on one line' : ''}`, async ({
    page,
  }) => {
    await serve(page);
    await openCoupons(page, width);
    const { code, copy, inner } = await codeBoxes(page, 0);
    expect(code.clipped, 'not cut').toBe(false);
    expect(code.right, 'inside the card body').toBeLessThanOrEqual(inner + 0.5);
    expect(code.size).toBe(size);
    if (oneLine) {
      expect(code.height, 'one line').toBeLessThanOrEqual(code.line + 1);
      // The icon follows on the code's line.
      expect(Math.abs(copy.y - code.top)).toBeLessThan(code.line);
    }
  });

// 89.2 promises one line up to 24 characters (17–24: md, xs at 320); 25 and more is the break case.
test('a 24-character code stays on one line at 320', async ({ page }) => {
  await serve(page, [{ ...COUPONS[0], code: 'K7QM2WX9H4RT8PZ3N6VB5JC1' }]);
  await openCoupons(page, 320);
  const { code, copy, inner } = await codeBoxes(page, 0);
  const widths = `code ${code.width}px at ${code.size}, row ${inner - code.left}px`;
  expect(code.height, `one line (${widths})`).toBeLessThanOrEqual(code.line + 1);
  expect(code.right, widths).toBeLessThanOrEqual(inner + 0.5);
  expect(copy.faceRight, 'icon inside the card body').toBeLessThanOrEqual(inner + 0.5);
  expect([copy.width, copy.height], 'press box').toEqual([44, 44]);
});

// At 320 a 32-character code breaks (89.2 as amended): at most 2 lines, and the copy button is whole
// inside the card, on the code's last line or on its own row under it.
test('a 32-character code takes at most 2 lines at 320, its copy button whole', async ({
  page,
}) => {
  await serve(page);
  await openCoupons(page, 320);
  const { code, copy, inner } = await codeBoxes(page, 0);
  expect(code.height, 'at most 2 lines').toBeLessThanOrEqual(code.line * 2 + 1);
  expect(copy.whole, 'button not clipped').toBe(true);
  expect(copy.faceRight, 'icon inside the card body').toBeLessThanOrEqual(inner + 0.5);
  expect([copy.width, copy.height], 'press box').toEqual([44, 44]);
  const sameRow =
    copy.y < code.top + code.height && code.top + code.height - code.line < copy.bottom;
  const ownRow = copy.y >= code.top + code.height - 0.5;
  expect(sameRow || ownRow, 'on the code row or its own').toBe(true);
});

// The worst code: 32 of the widest capitals fits no size step, so it breaks inside the card body
// instead of being cut by the card (review F3).
for (const width of [320, 390, 1440])
  test(`a 32-character code of the widest capitals stays inside the card body at ${width}`, async ({
    page,
  }) => {
    await serve(page, [{ ...COUPONS[0], code: 'WM'.repeat(16) }]);
    await openCoupons(page, width);
    const { code, inner } = await codeBoxes(page, 0);
    expect(code.right).toBeLessThanOrEqual(inner + 0.5);
    expect(code.clipped).toBe(false);
  });

test('rewards break only between rewards; a label longer than the card ends in "…", its amount always whole', async ({
  page,
}) => {
  await serve(page, [
    {
      ...COUPONS[0],
      rewards: [
        { item: 'pyroxene', amount: 1200 },
        { item: 'other', amount: 1_000_000, label: LONG_LABEL },
      ],
    },
  ]);
  for (const width of [320, 390, 1440]) {
    await openCoupons(page, width);
    const card = cards(page).first();
    const inner = await card.locator('.cp-body').evaluate((body) => {
      const box = body.getBoundingClientRect();
      return box.right - Number.parseFloat(getComputedStyle(body).paddingRight);
    });
    for (const reward of await card.locator('.cp-rewards > li').all()) {
      // The card hides what runs past it, so each reward's own edge is held to the body's.
      const shown = await reward.evaluate((each, edge) => {
        const word = each.querySelector('.reward-word') as HTMLElement;
        const amount = each.querySelector('.reward-amount') as HTMLElement;
        const style = getComputedStyle(word);
        const rect = each.getBoundingClientRect();
        return {
          inside: rect.right <= edge + 0.5,
          oneLine: new Set([...each.getClientRects()].map((r) => Math.round(r.top))).size === 1,
          word:
            word.scrollWidth <= word.clientWidth + 1 ||
            (style.textOverflow === 'ellipsis' &&
              each.getAttribute('title') === `${word.textContent} ${amount.textContent}`),
          amount:
            amount.scrollWidth <= amount.clientWidth + 1 &&
            amount.getBoundingClientRect().right <= rect.right + 0.5,
        };
      }, inner);
      expect(shown, `${width}`).toEqual({ inside: true, oneLine: true, word: true, amount: true });
    }
  }
});

test('the picture box is exactly 39:22 with a hairline under it', async ({ page }) => {
  await serve(page);
  await openCoupons(page, 1920);
  const box = await cards(page)
    .first()
    .locator('.cp-picture')
    .evaluate((each) => {
      const rect = each.getBoundingClientRect();
      return {
        ratio: rect.width / rect.height,
        width: rect.width,
        edge: getComputedStyle(each).borderBottomWidth,
      };
    });
  // The hairline is inside the box's height.
  expect(Math.abs(box.ratio - 39 / 22)).toBeLessThan(0.02);
  expect(box.width).toBeLessThanOrEqual(780);
  expect(box.edge).toBe('1px');
});

for (const [width, columns, side] of [
  [320, 1, false],
  [390, 1, false],
  [1280, 2, false],
  [1440, 2, true],
  [1920, 3, true],
] as const)
  test(`at ${width} the grid has ${columns} column(s) and the how-to is ${side ? 'at the right' : 'under the list'}`, async ({
    page,
  }) => {
    await serve(page);
    await openCoupons(page, width);
    const tracks = await main(page)
      .locator('.cp-grid')
      .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
    expect(tracks).toBe(columns);
    const list = await main(page).locator('.cp-main').boundingBox();
    const howTo = await main(page).locator('.cp-howto').boundingBox();
    if (side) {
      expect(howTo?.x ?? 0).toBeGreaterThan((list?.x ?? 0) + (list?.width ?? 0) - 1);
      expect(Math.round(howTo?.width ?? 0)).toBe(24 * 16);
    } else {
      expect(howTo?.y ?? 0).toBeGreaterThan((list?.y ?? 0) + (list?.height ?? 0) - 1);
    }
  });

test('an empty list says so in the dotted box and keeps the how-to', async ({ page }) => {
  await serve(page, []);
  await page.goto('/coupons');
  await expect(main(page).locator('.list-empty')).toContainText('지금 쓸 수 있는 쿠폰이 없습니다.');
  await expect(main(page).getByRole('link', { name: '공식 공지 보기 (새 탭)' })).toBeVisible();
  await expect(main(page).getByRole('heading', { level: 2, name: '쿠폰 등록 방법' })).toBeVisible();
});

for (const theme of ['light', 'dark'] as const)
  test(`/coupons fits from 320 to 1920 with no wrapped name, ${theme}`, async ({ page }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serve(page);
    await openCoupons(page);
    for (const width of [320, 390, 1280, 1440, 1920]) {
      await expectFits(page, width, `/coupons ${theme}`);
      await expectNamesOneLine(page, `/coupons ${theme} ${width}`);
      const sideways = await page.evaluate(() => {
        window.scrollTo(9999, window.scrollY);
        const x = window.scrollX;
        window.scrollTo(0, window.scrollY);
        return x;
      });
      expect.soft(sideways, `/coupons ${theme} ${width}: sideways scroll`).toBe(0);
    }
  });

// An ended coupon (89.2): its unticked box is off and sends nothing; a member is stubbed, as the
// server lists no ended coupon.
for (const theme of ['light', 'dark'] as const)
  test(`in ${theme} an ended coupon keeps its unticked box off: focusable, no request, the reason told, its word muted at 4.5:1`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await page.route('**/api/v1/me', (route) =>
      route.fulfill({
        json: {
          displayName: '테스트선생',
          role: 'member',
          joinedAt: '2026-11-27T01:00:00Z',
          identities: [{ provider: 'google' }],
          namecardBackground: 'sky',
          namecardLineMode: 'official',
        },
      }),
    );
    await serve(page, [{ ...COUPONS[1], endsAt: '2026-12-28T11:59:00+09:00', redeemed: false }]);
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/api/v1/me/coupons/')) sent.push(request.method());
    });
    await openCoupons(page, 390);
    const card = cards(page).first();
    await expect(card.locator('.cp-until')).toHaveClass(/is-ended/);
    await expect(card.locator('.plate-tag', { hasText: '종료' })).toBeVisible();
    const box = card.getByRole('checkbox', { name: '등록했어요' });
    await expect(box).toHaveAttribute('aria-disabled', 'true');
    await expect(box).toHaveAccessibleDescription('SHORTCODE1 · 기간이 끝나 표시할 수 없어요');
    await box.focus();
    await expect(box).toBeFocused();
    // Off by aria-disabled, so Playwright would wait for it to turn on: the press is forced.
    await box.click({ force: true });
    await expect(box).not.toBeChecked();
    expect(sent).toEqual([]);
    // The word reads muted (rules "Disabled") and still 4.5:1 against the ground under it.
    const ratio = await card.locator('.check > span').evaluate((each) => {
      const rgb = (value: string) => {
        const parts = value.match(/[\d.]+/g)?.map(Number) ?? [];
        const scale = value.startsWith('color(') ? 255 : 1;
        return { channels: parts.slice(0, 3).map((part) => part * scale), alpha: parts[3] ?? 1 };
      };
      let ground: Element | null = each;
      while (ground && rgb(getComputedStyle(ground).backgroundColor).alpha === 0)
        ground = ground.parentElement;
      const back = rgb(getComputedStyle(ground ?? document.body).backgroundColor).channels;
      const fore = rgb(getComputedStyle(each).color).channels;
      const light = (channels: number[]) => {
        const [r, g, b] = channels.map((channel) => {
          const c = channel / 255;
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const [high, low] = [light(fore), light(back)].sort((a, b) => b - a);
      return (high + 0.05) / (low + 0.05);
    });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });

test.describe('a member', () => {
  const CODE = 'E2EMEMBER1';

  test.beforeEach(async () => {
    await resetAccounts();
    await setSignupOpen(true);
    // Open now on the server's clock, for three more days.
    await withDatabase((db) =>
      db.query(
        `insert into ${table('coupons')}
          (source_url, notice_date, code, rewards, starts_at, ends_at, created_at)
         values ('https://example.test/notice/e2e', current_date, $1,
           '[{"item":"pyroxene","amount":300}]', now() - interval '1 day',
           now() + interval '3 days', now())`,
        [CODE],
      ),
    );
  });

  test.afterEach(async () => {
    await withDatabase(async (db) => {
      await db.query(`delete from ${table('member_coupon_checks')} where code = lower($1)`, [CODE]);
      await db.query(`delete from ${table('coupons')} where code = $1`, [CODE]);
    });
    await setSignupOpen(false);
    await resetAccounts();
  });

  test('marks a coupon, sees 등록함, and a reload keeps it', async ({ page }) => {
    test.setTimeout(120_000);
    await signUp(page, MEMBER_SUBJECT, '쿠폰회원');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/coupons');
    const card = cards(page).filter({ hasText: CODE });
    const box = card.getByRole('checkbox', { name: '등록했어요' });
    await expect(box).not.toBeChecked();
    // Its whole label row is the 44px target.
    expect((await card.locator('label.check').boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(
      44,
    );
    await expect(
      main(page).getByText('내 정보에 회원 코드를 저장하면 여기서 복사할 수 있어요.'),
    ).toBeVisible();

    await box.click();
    await expect(page.locator('.toast-live')).toHaveText('등록함으로 표시했습니다.');
    await expect(card.locator('.plate-tag', { hasText: '등록함' })).toBeVisible();
    await page.reload();
    await expect(cards(page).filter({ hasText: CODE }).getByRole('checkbox')).toBeChecked();

    await cards(page).filter({ hasText: CODE }).getByRole('checkbox').click();
    await expect(page.locator('.toast-live')).toHaveText('등록 표시를 지웠습니다.');
    await page.reload();
    await expect(cards(page).filter({ hasText: CODE }).getByRole('checkbox')).not.toBeChecked();
  });
});
