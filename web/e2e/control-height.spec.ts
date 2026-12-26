import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { hideAriaReflection } from './editor';
import { waitFilterReady } from './tactics';

// One control height (direction.md 96): every button, field and filter part keeps its 44px press
// box and draws its plate 36px tall inside it, on a 2px foot; action buttons and fields carry 16px
// words, filter parts 14px; stacked controls keep the visible gaps they had.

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

/** The press box, the drawn plate (the ::before) and its foot, read from the page. */
async function measure(control: Locator) {
  return control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const plate = getComputedStyle(element, '::before');
    return {
      box: box.height,
      plate: Number.parseFloat(plate.height),
      inset: Number.parseFloat(plate.top),
      foot: plate.boxShadow,
    };
  });
}

async function wordSize(locator: Locator) {
  return locator.evaluate((element) => getComputedStyle(element).fontSize);
}

async function openFilter(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/tactics');
  await waitFilterReady(page);
  await hideAriaReflection(page);
  if (width < 768) await page.locator('details.filter-fold > summary').click();
}

for (const width of [390, 1440]) {
  test(`buttons, fields and filter parts draw a 36px plate in a 44px box at ${width}`, async ({
    page,
  }) => {
    await signUp(page, MEMBER_SUBJECT, '작성자');
    await openFilter(page, width);
    const main = page.getByRole('main');
    const detail = main.getByRole('button', { name: /^상세 조건/ });
    const plates: [string, Locator, string][] = [
      ['작성 (ig-ok)', main.getByRole('link', { name: '작성' }), '16px'],
      ['상세 조건 (ig-sub is-filter)', detail, '14px'],
      ['보스 box', main.getByRole('combobox', { name: '보스' }), '14px'],
      ['난이도 dropdown', main.getByRole('combobox', { name: '난이도' }), '14px'],
      ['콘텐츠 toggle plate', main.getByRole('group', { name: '콘텐츠' }), '14px'],
    ];
    for (const [name, control, words] of plates) {
      const { box, plate, inset, foot } = await measure(control);
      expect(box, `${name} press box`).toBeCloseTo(44, 1);
      expect(plate, `${name} plate`).toBeCloseTo(36, 1);
      expect(inset, `${name} inset`).toBeCloseTo(4, 1);
      // The ig-ok's foot is its own 1.5px band and soft shadow (direction.md 5.2).
      if (!name.includes('ig-ok')) expect(foot, `${name} foot`).toContain('0px 2px 0px');
      // The boss box draws its words in the name span (the box itself keeps the field size), a toggle in its parts.
      const wordsOf = name.startsWith('보스')
        ? control.locator('.boss-row-name')
        : name.includes('toggle')
          ? control.getByRole('button').first()
          : control;
      expect(await wordSize(wordsOf), `${name} words`).toBe(words);
    }
    // A toggle part's words, and its pressed fill 30px tall inside the plate.
    const part = main.getByRole('group', { name: '콘텐츠' }).getByRole('button').first();
    expect(await wordSize(part)).toBe('14px');
    expect((await part.boundingBox())?.height).toBeCloseTo(44, 1);
    expect(await part.evaluate((element) => getComputedStyle(element, '::before').height)).toBe(
      '30px',
    );

    // The field: the picker's search, 16px words on the same 36px plate.
    if ((await detail.getAttribute('aria-expanded')) !== 'true') await detail.click();
    await main.getByRole('button', { name: '포함 학생 선택' }).click();
    const dialog = page.getByRole('dialog');
    const input = dialog.getByRole('combobox', { name: '이름으로 찾기' });
    const field = dialog.locator('.ig-field').filter({
      has: page.getByRole('combobox', { name: '이름으로 찾기' }),
    });
    const { box, plate, inset, foot } = await measure(field);
    expect([box, plate, inset]).toEqual([44, 36, 4]);
    expect(foot).toContain('0px 2px 0px');
    expect(await wordSize(input)).toBe('16px');
    expect((await input.boundingBox())?.height).toBeCloseTo(44, 1);
    // The dialog's own buttons are the 36px plate with 16px words too.
    const done = dialog.getByRole('button', { name: '선택 완료' });
    expect(await measure(done)).toMatchObject({ box: 44, plate: 36 });
    expect(await wordSize(done)).toBe('16px');
  });
}

// The stack rule (96.3): a plate meeting the next field's name shows the 12px it showed before, and
// the name sits 4px over its plate; the panel is shorter by the plates' insets only.
test('stacked filter fields keep a 12px gap under each plate and 4px over it, at 390', async ({
  page,
}) => {
  await openFilter(page, 390);
  const gaps = await page
    .locator('main .filter-row')
    .first()
    .evaluate((row) => {
      const plateOf = (item: Element) => {
        const plate = item.querySelector('.dropdown-box, .boss-picker-box, .segments.is-plate');
        if (!plate) return null;
        const box = plate.getBoundingClientRect();
        const inset = Number.parseFloat(getComputedStyle(plate, '::before').top);
        return { top: box.top + inset, bottom: box.bottom - inset };
      };
      const items = [...row.children].filter((item) => plateOf(item));
      const out: { under: number; over: number }[] = [];
      for (let i = 1; i < items.length; i++) {
        const above = plateOf(items[i - 1]);
        const label = items[i].firstElementChild?.getBoundingClientRect();
        const plate = plateOf(items[i]);
        if (!above || !label || !plate || label.top < above.bottom) continue;
        out.push({ under: label.top - above.bottom, over: plate.top - label.bottom });
      }
      return out;
    });
  expect(gaps.length).toBeGreaterThanOrEqual(2);
  for (const { under, over } of gaps) {
    expect(under).toBeCloseTo(12, 0);
    expect(over).toBeCloseTo(4, 0);
  }
});

// The game buttons keep their words on one line (nowrap) and stay inside the window at 320.
for (const path of [
  '/',
  '/tactics',
  '/me',
  '/me/students',
  '/me/recruitment',
  '/future',
  '/raids',
]) {
  test(`no game button runs past the window at 320 on ${path}`, async ({ page }) => {
    await signUp(page, MEMBER_SUBJECT, '작성자');
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    // Over: the box leaves the window, or its words leave the box (the leaned plate may bleed).
    const over = await page.evaluate(() =>
      [...document.querySelectorAll('.ig-sub, .ig-ok, .ig-final, .ig-danger')]
        .map((button) => {
          const box = button.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(button);
          const words = range.getBoundingClientRect();
          return { button, box, words };
        })
        .filter(
          ({ box, words }) =>
            box.width > 0 &&
            (box.right > window.innerWidth + 0.5 ||
              box.left < -0.5 ||
              words.right > box.right + 0.5 ||
              words.left < box.left - 0.5),
        )
        .map(
          ({ button, box, words }) =>
            `${button.className} "${button.textContent?.trim()}" box ${box.left.toFixed(1)}..${box.right.toFixed(1)} words ${words.left.toFixed(1)}..${words.right.toFixed(1)}`,
        ),
    );
    expect(over).toEqual([]);
  });
}

// A text action's ground under the pointer is a 32px tall rounded ::before in its 44px box (96.1).
test('a text action draws its pointer ground 32px tall in its 44px box', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/me');
  const action = page.getByRole('main').locator('.text-action:not(.is-compact)').first();
  await expect(action).toBeVisible();
  await action.hover();
  const found = await action.evaluate((element) => {
    const ground = getComputedStyle(element, '::before');
    return {
      box: element.getBoundingClientRect().height,
      ground: Number.parseFloat(ground.height),
      top: Number.parseFloat(ground.top),
      radius: ground.borderTopLeftRadius,
      fill: ground.backgroundColor,
    };
  });
  expect(found.box).toBeCloseTo(44, 1);
  expect(found.ground).toBeCloseTo(32, 1);
  expect(found.top).toBeCloseTo(6, 1);
  expect(found.radius).not.toBe('0px');
  expect(found.fill).not.toBe('rgba(0, 0, 0, 0)');
});
