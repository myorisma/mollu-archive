import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
  test,
} from '@playwright/test';
import {
  fillSignUpForm,
  LONG_NAME,
  letGoAway,
  logInWithGoogle,
  MEMBER_SUBJECT,
  pressDown,
  resetAccounts,
  setSignupOpen,
  signUp,
  signUpOnScreen,
  signupDialog,
} from './accounts';
import {
  BUSY_TACTIC,
  createTactic,
  openEditor,
  openPreview,
  pickBoss,
  showNames,
  titleBox,
} from './editor';
import {
  READ_BOSS,
  READ_EDITOR_BASICS_ID,
  READ_EXAMPLE_ID,
  READ_LONG_TEXT_ID,
  READ_TWO_PARTIES_ID,
  readPath,
} from './tactics';
import { applyDarkTheme } from './theme-attribute';

// Screenshots for the review by eye (plan 9.4), not a test of anything: the screens of a visitor
// and of a member at three widths (the read screen at four, the editor's screens of step 8 at a PC's
// two and a phone's one), in light and dark, and in light with forced colors and with
// reduced motion, and the sign-up form's button and check box states in light and dark. The
// forced-colors files show what the site's forced-colors rules change; Chromium's emulation does
// not paint a system palette, so a real contrast theme is the user's to see (plan 9.4).
// Run them on purpose only:
//
//   $env:MOLLU_SCREENSHOTS = '1'; .\mollu e2e
//
// The files land in this test's folder under test-results/ (which Git ignores). The member's
// screens come from signing up with the fake provider (e2e/accounts.ts), so this changes the
// accounts of the run's schema as e2e/account.spec.ts does, and leaves sign-up closed again.

test.skip(
  !process.env.MOLLU_SCREENSHOTS,
  'Set MOLLU_SCREENSHOTS=1 to take the review screenshots.',
);

const SIZES = [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];

/**
 * How a page is opened. Dark is data-theme="dark" on <html> (e2e/theme-attribute.ts), the way the
 * site opens for the person who picked it; the OS setting never makes it dark.
 */
type Variant = 'light' | 'dark' | 'forced-colors' | 'reduced-motion';
const VARIANTS: Variant[] = ['light', 'dark', 'forced-colors', 'reduced-motion'];

/**
 * A page of [context] for each variant. The init script of dark holds for every screen its page
 * opens, so each variant has a page of its own. One context: a member's session holds for all.
 */
async function openPages(context: BrowserContext): Promise<Map<Variant, Page>> {
  const pages = new Map<Variant, Page>();
  for (const variant of VARIANTS) {
    const page = await context.newPage();
    if (variant === 'dark') await applyDarkTheme(page);
    if (variant === 'forced-colors') await page.emulateMedia({ forcedColors: 'active' });
    if (variant === 'reduced-motion') await page.emulateMedia({ reducedMotion: 'reduce' });
    pages.set(variant, page);
  }
  return pages;
}

/** The screen's heading, the account place as [menuItem] shows it, and no loading text. */
async function waitForScreen(page: Page, menuItem: 'visitor' | 'member'): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(
    page.locator(menuItem === 'visitor' ? '.site-nav-login' : '.site-nav-account').first(),
    // Attached: below 64rem the sidebar's copy is folded behind the menu button.
  ).toBeAttached();
  // Not the editor's drag library's own live regions, which stay on the page, empty, nor home's
  // notice for an address it sends home (spec 7), which stays with the screen.
  await expect(
    page
      .getByRole('status')
      .and(page.locator(':not([id^="dnd-kit-"]):not(.home-alert-line)'))
      .filter({ hasNotText: '표시 이름을 바꿨습니다.' }),
  ).toHaveCount(0);
}

/**
 * Takes the page as `[name]-[width]x[height]-[variant].png`, once the theme is right: the whole
 * page, or with [fullPage] false only the window, where a hover or a press stays as it is.
 */
async function shoot(
  page: Page,
  variant: Variant,
  name: string,
  testInfo: TestInfo,
  fullPage = true,
) {
  // Checked before every shot, so a dark file is never a light page.
  const attribute = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  expect(attribute, `data-theme on <html> for ${name} in ${variant}`).toBe(
    variant === 'dark' ? 'dark' : null,
  );
  // GyeonggiTitle comes with font-display: swap, so a shot taken too early shows a fallback the
  // browser picks (the system font in Chromium on Windows). Every screen draws both faces (a
  // heading and the footer), so both must have arrived.
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.fonts]
            .filter((face) => face.family.replace(/"/g, '') === 'GyeonggiTitle')
            .map((face) => `${face.weight} ${face.status}`)
            .sort(),
        ),
      { message: `GyeonggiTitle's two faces for ${name} in ${variant}` },
    )
    .toEqual(['500 loaded', '700 loaded']);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const size = page.viewportSize();
  const at = size === null ? 'default' : `${size.width}x${size.height}`;
  await page.screenshot({
    path: testInfo.outputPath(`${name}-${at}-${variant}.png`),
    fullPage,
    // A finite animation (the done notice's pop) is shown at its end, and a transition (the 1px
    // press) at its end. So the reduced-motion files look like the light ones: they show that
    // nothing else changes, while the missing pop and press are V15's to check
    // (e2e/account.spec.ts), not these files'.
    animations: 'disabled',
  });
}

/** Every variant's page at every size, [take] once for each. */
async function eachPage(
  pages: Map<Variant, Page>,
  take: (page: Page, variant: Variant) => Promise<void>,
): Promise<void> {
  for (const [variant, page] of pages) {
    for (const size of SIZES) {
      await page.setViewportSize(size);
      await take(page, variant);
    }
  }
}

const VISITOR_SCREENS = [
  ['home', '/'],
  ['raids', '/raids'],
  ['coming-soon', '/coupons'],
  // A member's page and an address not served: home with their notices (spec 7).
  ['me', '/me'],
  ['terms', '/terms'],
  ['privacy', '/privacy'],
  ['references', '/references'],
  ['not-found', '/nothing-here'],
] as const;

test("a visitor's screens", async ({ context }, testInfo) => {
  test.setTimeout(10 * 60_000);
  const pages = await openPages(context);
  await eachPage(pages, async (page, variant) => {
    for (const [name, path] of VISITOR_SCREENS) {
      await page.goto(path);
      await waitForScreen(page, 'visitor');
      await shoot(page, variant, `visitor-${name}`, testInfo);
    }
    // The login popup over the home, step 1 (direction.md 5.10a), and its failure line.
    await page.goto('/?login=error');
    await waitForScreen(page, 'visitor');
    await expect(page.getByRole('dialog', { name: '로그인' }).getByRole('alert')).toBeVisible();
    await shoot(page, variant, 'visitor-login-popup', testInfo);
  });
});

/** The read screen also at 320px, the reflow width (plan step 7, section 8, test 7). */
const READ_SIZES = [{ width: 320, height: 800 }, ...SIZES];

const READ_SCREENS = [
  ['read-example', READ_EXAMPLE_ID],
  ['read-two-parties', READ_TWO_PARTIES_ID],
  ['read-long-text', READ_LONG_TEXT_ID],
  // Step 8: Auto and 즉시, the arrow before a block and the form badge (direction.md 5.8).
  ['read-editor-basics', READ_EDITOR_BASICS_ID],
] as const;

// The read screen (plan step 7, section 8, test 7): what the user looks at by eye are the slant of
// the tags and numbers, a phone's first screen, the faces with their name lines (decision 12), the
// roles after a shared name, and the focus ring round a card. Each tactic as it opens, then with a
// card pressed, then the example with the focus on its first card (the window only), all with the
// names off as they start (direction.md 4.2), and last with the names turned on. That choice is
// kept in the context's storage, so it comes last and is turned off again at the end.
test('the read screen', async ({ context }, testInfo) => {
  test.setTimeout(15 * 60_000);
  const pages = await openPages(context);
  const each = async (take: (page: Page, variant: Variant) => Promise<void>) => {
    for (const [variant, page] of pages) {
      for (const size of READ_SIZES) {
        await page.setViewportSize(size);
        await take(page, variant);
      }
    }
  };

  await each(async (page, variant) => {
    for (const [name, publicId] of READ_SCREENS) {
      await page.goto(readPath(publicId));
      await waitForScreen(page, 'visitor');
      await shoot(page, variant, `visitor-${name}`, testInfo);
      await page.locator('.card-toggle').first().click();
      await expect(page.locator('.card-toggle').first()).toHaveAttribute('aria-pressed', 'true');
      await shoot(page, variant, `visitor-${name}-pressed`, testInfo);
    }
    await page.goto(readPath(READ_EXAMPLE_ID));
    await waitForScreen(page, 'visitor');
    await page.mouse.move(0, 0);
    // The stop before the first card is the spec table's "구성원 스펙 자세히" (closed); Tab from
    // there, so :focus-visible holds.
    await page.locator('.party-panel:not([hidden]) .spec-details summary').focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.card-toggle').first()).toBeFocused();
    await shoot(page, variant, 'visitor-read-example-focus', testInfo, false);
  });

  const light = pages.get('light');
  if (light === undefined) throw new Error('no light page');
  await light.goto(readPath(READ_EXAMPLE_ID));
  await waitForScreen(light, 'visitor');
  await showNames(light);
  try {
    await each(async (page, variant) => {
      for (const [name, publicId] of READ_SCREENS.slice(0, 2)) {
        await page.goto(readPath(publicId));
        await waitForScreen(page, 'visitor');
        await expect(page.getByRole('button', { name: '이름 보기' })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await shoot(page, variant, `visitor-${name}-names-on`, testInfo);
      }
    });
  } finally {
    await light.goto(readPath(READ_EXAMPLE_ID));
    await waitForScreen(light, 'visitor');
    await light.getByRole('button', { name: '이름 보기' }).click();
    await expect(light.getByRole('button', { name: '이름 보기' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  }
});

/**
 * The sizes for the states of the primary button and the check boxes (plan 9.4): a phone, and a
 * 1280×800 window at 200% zoom, which lays out as 640×400 CSS px.
 */
const STATE_SIZES = [
  { width: 390, height: 844 },
  { width: 640, height: 400 },
];

/** Moves the focus to [target] with the keyboard, so :focus-visible draws its ring. */
async function tabTo(page: Page, target: Locator): Promise<void> {
  await target.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(target).toBeFocused();
  expect(
    await target.evaluate((element) => element.matches(':focus-visible')),
    'the focus ring is drawn',
  ).toBe(true);
}

/**
 * The popup's sign-up step over the home: the flag the server puts on the return address opens it
 * for the login that waits in the session (spec 14 item 70).
 */
async function openSignUp(page: Page): Promise<void> {
  await page.goto('/?login=signup');
  await waitForScreen(page, 'visitor');
  await expect(signupDialog(page)).toBeVisible();
}

/**
 * The sign-up form's states on [page]: a check box with the keyboard focus, then the button on
 * with the mouse over it, held down, with the keyboard focus, and while the form is sent. The
 * sign-up request is held and then aborted, so it never reaches the server.
 */
async function shootSignUpStates(page: Page, variant: Variant, testInfo: TestInfo) {
  await openSignUp(page);
  const button = signupDialog(page).getByRole('button', { name: '가입하기' });
  await tabTo(
    page,
    signupDialog(page).getByRole('checkbox', { name: '이용약관과 개인정보처리방침에 동의합니다' }),
  );
  await shoot(page, variant, 'member-signup-focus-check', testInfo, false);

  await fillSignUpForm(page, LONG_NAME);
  await button.hover();
  await shoot(page, variant, 'member-signup-hover', testInfo, false);
  await pressDown(page, button);
  await shoot(page, variant, 'member-signup-pressed', testInfo, false);
  await letGoAway(page, button);
  await expect(button).toHaveAttribute('aria-disabled', 'false');
  await page.mouse.move(0, 0);
  await tabTo(page, button);
  await shoot(page, variant, 'member-signup-focus-button', testInfo, false);

  let hold: (route: Route) => void = () => {};
  const held = new Promise<Route>((resolve) => {
    hold = resolve;
  });
  await page.route('**/api/v1/signup', (route) =>
    route.request().method() === 'POST' ? hold(route) : route.fallback(),
  );
  await button.click();
  const request = await held;
  // While it is sent, the form is locked and the button off.
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await shoot(page, variant, 'member-signup-sending', testInfo, false);
  await request.abort();
  await page.unroute('**/api/v1/signup');
}

test("a member's screens", async ({ context }, testInfo) => {
  test.setTimeout(15 * 60_000);
  await resetAccounts();
  await setSignupOpen(true);
  try {
    const pages = await openPages(context);
    const first = pages.get('light');
    if (first === undefined) throw new Error('no light page');
    // A login that waits for sign-up: the session holds it until the form is sent.
    await logInWithGoogle(first, MEMBER_SUBJECT);
    await expect(signupDialog(first)).toBeVisible();

    // Right before sign-up: the form as it opens (the primary button off) and filled in (on).
    await eachPage(pages, async (page, variant) => {
      await openSignUp(page);
      await shoot(page, variant, 'member-signup-empty', testInfo);
      await fillSignUpForm(page, LONG_NAME);
      await shoot(page, variant, 'member-signup-filled', testInfo);
    });

    // The states of the primary button and the check boxes, in light and dark (plan 9.4).
    for (const variant of ['light', 'dark'] as const) {
      const page = pages.get(variant);
      if (page === undefined) throw new Error(`no ${variant} page`);
      for (const size of STATE_SIZES) {
        await page.setViewportSize(size);
        await shootSignUpStates(page, variant, testInfo);
      }
    }

    await openSignUp(first);
    await signUpOnScreen(first, LONG_NAME);

    await eachPage(pages, async (page, variant) => {
      await page.goto('/');
      await waitForScreen(page, 'member');
      await shoot(page, variant, 'member-home', testInfo);
      // The list's 작성, a member's only (direction.md 5.9). Its count is a status, so the
      // screen is ready once the count is there.
      await page.goto('/tactics');
      await expect(page.getByRole('main').getByRole('link', { name: '작성' })).toBeVisible();
      await expect(page.locator('.list-count')).toHaveText(/개$/);
      await shoot(page, variant, 'member-tactics', testInfo);
      await page.goto('/me');
      await waitForScreen(page, 'member');
      await shoot(page, variant, 'member-me', testInfo);
    });

    // Right after a rename, with the done notice. Each shot needs a rename of its own, and a new
    // name must differ from the one now.
    let renames = 0;
    await eachPage(pages, async (page, variant) => {
      renames += 1;
      await page.goto('/me');
      await waitForScreen(page, 'member');
      await page.getByRole('textbox', { name: '새 표시 이름' }).fill(`바뀐이름${renames}`);
      await page.getByRole('button', { name: '바꾸기' }).click();
      await expect(page.getByText('표시 이름을 바꿨습니다.')).toBeVisible();
      await shoot(page, variant, 'member-renamed', testInfo);
    });

    // The account place's logout fails: the band under the header band. The request never reaches the server,
    // so the member stays logged in.
    await eachPage(pages, async (page, variant) => {
      await page.route('**/logout', (route) =>
        route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
      );
      await page.goto('/me');
      await waitForScreen(page, 'member');
      // On a phone the logout is in the folded menu (direction.md 5.1 "폰 헤더").
      const menuButton = page.getByRole('banner').getByRole('button', { name: '메뉴' });
      if (await menuButton.isVisible()) await menuButton.click();
      await page
        .locator('.site-nav-account')
        .filter({ visible: true })
        .getByRole('button', { name: '로그아웃' })
        .click();
      await expect(page.getByRole('banner').getByRole('alert')).toBeVisible();
      await shoot(page, variant, 'member-logout-failed', testInfo);
      await page.unroute('**/logout');
    });
  } finally {
    await setSignupOpen(false);
  }
});

/** The editor is for a PC (plan step 8, section 6): its two widths, and a phone's narrow one. */
const EDITOR_SIZES = [
  { width: 390, height: 844 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
];

/**
 * The four screens of step 8 (plan step 8, section 7): the new tactic, the editor (as it opens
 * for an empty tactic, and with a card and its block chosen), my tactics (empty, then with a
 * page and a half) and the preview window, which is also taken at its popup's width.
 */
test("the editor's screens", async ({ context }, testInfo) => {
  test.setTimeout(15 * 60_000);
  await resetAccounts();
  await setSignupOpen(true);
  try {
    const pages = await openPages(context);
    const first = pages.get('light');
    if (first === undefined) throw new Error('no light page');
    await signUp(first, MEMBER_SUBJECT, '작성자');
    const each = async (
      sizes: typeof EDITOR_SIZES,
      take: (page: Page, variant: Variant) => Promise<void>,
    ) => {
      for (const [variant, page] of pages) {
        for (const size of sizes) {
          await page.setViewportSize(size);
          await take(page, variant);
        }
      }
    };

    await each(EDITOR_SIZES, async (page, variant) => {
      await page.goto('/me/tactics');
      await waitForScreen(page, 'member');
      await expect(page.getByText('아직 쓴 택틱이 없습니다.')).toBeVisible();
      await shoot(page, variant, 'member-my-tactics-empty', testInfo);
      await page.goto('/tactics/new');
      await waitForScreen(page, 'member');
      await expect(page.getByRole('button', { name: '파티 편성으로' })).toBeVisible();
      await shoot(page, variant, 'member-new-tactic', testInfo);
      await pickBoss(page, READ_BOSS.name);
      await shoot(page, variant, 'member-new-tactic-boss', testInfo);
    });

    for (let at = 0; at < 10; at += 1) {
      await createTactic(context, first, { title: `택틱 ${at}` });
    }
    const empty = await createTactic(context, first, {
      title: '',
      document: { schemaVersion: 2, parties: [] },
    });
    const publicId = await createTactic(context, first, BUSY_TACTIC);

    await each(EDITOR_SIZES, async (page, variant) => {
      await page.goto('/me/tactics');
      await waitForScreen(page, 'member');
      await expect(page.locator('.mine-item')).toHaveCount(10);
      await shoot(page, variant, 'member-my-tactics', testInfo);

      // A tactic with no student: nothing opens by itself; the 학생 편성 panel from a slot.
      await openEditor(page, empty);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 고르기' }).click();
      await expect(page.getByRole('region', { name: '학생 편성' })).toBeVisible();
      await shoot(page, variant, 'member-editor-add-panel', testInfo, false);

      await openEditor(page, publicId);
      await waitForScreen(page, 'member');
      await expect(page.locator('li.tactic-card').first()).toBeVisible();
      await shoot(page, variant, 'member-editor', testInfo);
      await page.locator('details.cover > summary').click();
      const panel = page.getByRole('tabpanel');
      await panel.locator('.card-toggle').nth(1).click();
      await panel.locator('.block-press').first().click();
      await expect(page.getByRole('group', { name: '고른 블록 도구' })).toBeVisible();
      await titleBox(page).blur();
      // The presses scrolled the page; at the top the sticky bar and palette are in their places.
      await page.evaluate(() => window.scrollTo(0, 0));
      await shoot(page, variant, 'member-editor-chosen', testInfo);
    });

    // The preview: the editor stays open in a page of its own, and each variant's page opens the
    // address of its window (the theme is that page's).
    const editor = await context.newPage();
    await openEditor(editor, publicId);
    const popup = await openPreview(editor);
    const address = popup.url();
    await popup.close();
    await each([{ width: 520, height: 800 }, ...EDITOR_SIZES.slice(1)], async (page, variant) => {
      await page.goto(address);
      await expect(page.locator('li.tactic-card').first()).toBeVisible();
      await shoot(page, variant, 'member-preview', testInfo);
    });
    await editor.close();
  } finally {
    await setSignupOpen(false);
  }
});
