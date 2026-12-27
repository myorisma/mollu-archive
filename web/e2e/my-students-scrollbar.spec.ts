import { expect, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';

// The popup's star rows beside a scrollbar that takes width. Headless Chromium hides scrollbars,
// and launchOptions only goes at the top of a file, so this is apart from my-students.spec.ts.
// Chromium only: WebKit has no such switch, and its testMatch leaves this file out.
test.use({
  launchOptions: {
    // These replace the config's: keep its rule that reaches no other host, and its text widths.
    args: [
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1',
      '--font-render-hinting=none',
    ],
    ignoreDefaultArgs: ['--hide-scrollbars'],
  },
});

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

test('the popup keeps five stars in its body at 320 and on one line at 390, the fold open', async ({
  page,
}) => {
  const student = {
    id: 94_000,
    name: '이오리(수영복)',
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
  };
  const mine = {
    studentId: 94_000,
    spec: { star: 5, weaponStar: 2, weaponLevel: 40, level: 80 },
    recruitedOn: '2025-03-01',
    updatedAt: '2026-12-20T00:00:00Z',
  };
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students: [student], anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({ json: { students: [mine] } }),
  );
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/me/students');
    await page.locator('.mys-card-button').first().click();
    const popup = page.getByRole('dialog', { name: student.name });
    const more = popup.getByRole('button', { name: /더 보기|접기/ });
    if ((await more.getAttribute('aria-expanded')) === 'false') await more.click();
    const got = await popup.evaluate((root) => {
      const body = root.querySelector('.mys-dialog-body') as HTMLElement;
      const style = getComputedStyle(body);
      const end =
        body.getBoundingClientRect().left + body.clientWidth - parseFloat(style.paddingRight);
      return {
        scrollbar: body.offsetWidth - body.clientWidth,
        sideways: [root, body].map((box) => box.scrollWidth - box.clientWidth),
        stars: [...body.querySelectorAll('.mys-pop-stars')].map((stars) => {
          const all = [...stars.querySelectorAll('.star-pick-s')].map((star) =>
            star.getBoundingClientRect(),
          );
          const head = stars.parentElement?.querySelector('.mys-pop-head') as HTMLElement;
          return {
            past: Math.max(0, Math.round((all.at(-1) as DOMRect).right - end)),
            size: [...new Set(all.map((star) => `${star.width}x${star.height}`))].join(),
            stacked: head.getBoundingClientRect().bottom <= stars.getBoundingClientRect().top + 1,
          };
        }),
      };
    });
    // Without a scrollbar that takes width the checks below prove nothing.
    expect(got.scrollbar, `scrollbar at ${width}`).toBeGreaterThan(0);
    const row = { past: 0, size: '44x44', stacked: width < 384 };
    expect.soft(got.stars, `star rows at ${width}`).toEqual([row, row]);
    expect.soft(got.sideways, `sideways scroll at ${width}`).toEqual([0, 0]);
    await page.keyboard.press('Escape');
    await expect(popup).toBeHidden();
  }
});
