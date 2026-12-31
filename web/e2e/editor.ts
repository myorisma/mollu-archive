import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import { csrfToken } from './accounts';
import { EDITOR_BASICS_DOCUMENT, LONG_DESCRIPTION, LONG_TITLE, READ_BOSS } from './tactics';

// What the editor's browser tests (e2e/editor.spec.ts) and the screenshots (e2e/screens.spec.ts)
// share: tactics of the logged-in member made through the API, the preview window, and a few
// looks at the page. Every tactic made here goes with its member (resetAccounts, on delete
// cascade); the seeded ones are not touched.

/** The boss conditions of the run's one boss (e2e/tactics.ts). */
const CONDITIONS = {
  bossKey: READ_BOSS.key,
  content: 'total_assault',
  terrain: READ_BOSS.terrain,
  armorType: READ_BOSS.armorType,
  difficulty: 'insane',
};

/** One party with a striker who has a face, one without, and a special; no card. */
export const SMALL_DOCUMENT = {
  schemaVersion: 2,
  parties: [
    {
      members: [
        { slot: 'striker1', studentId: 10001, assist: false },
        { slot: 'striker2', studentId: 9001, assist: false },
        { slot: 'special1', studentId: 20001, assist: false },
      ],
      startSkills: [10001, 20001],
      startHp: { bars: 111, man: 1000 },
      steps: [],
    },
  ],
};

/**
 * A tactic with much to draw, for the widths and axe: the read screen's editor-basics party (V6
 * blocks, both forms) and a second one with two students of one name, an assist, a divider, long
 * written-in words, a variant and a memo.
 */
export const BUSY_TACTIC = {
  title: LONG_TITLE,
  description: LONG_DESCRIPTION,
  videoUrl: 'https://www.youtube.com/watch?v=e2e-editor',
  score: '4006+',
  clearTime: '03:05.250',
  document: {
    schemaVersion: 2,
    parties: [
      ...JSON.parse(EDITOR_BASICS_DOCUMENT).parties,
      {
        name: '둘째 파티 이름이 조금 긴 편',
        members: [
          { slot: 'striker1', studentId: 10002, assist: false },
          { slot: 'striker2', studentId: 10003, assist: false },
          { slot: 'striker3', studentId: 10001, assist: true },
          { slot: 'special1', studentId: 20002, assist: false },
        ],
        startSkills: [10002],
        startHp: { bars: 111, man: 6000 },
        steps: [
          {
            kind: 'card',
            id: 'busy-s1',
            timing: { type: 'timeRemaining', value: '03:30.000' },
            blocks: [
              {
                type: 'ex',
                id: 'busy-b1',
                studentId: 10002,
                variant: '변형 이름',
                target: { kind: 'custom', label: '왼쪽에 있는 컨트롤러' },
              },
              { type: 'custom', id: 'busy-b2', label: '목록에 없어서 직접 적은 긴 블록 글' },
              {
                type: 'basic',
                id: 'busy-b3',
                studentId: 10003,
                target: { kind: 'student', studentId: 10001 },
              },
              { type: 'gimmick', id: 'busy-b4', gimmickId: 1 },
            ],
            memo: '치명타가 안 뜨면 다시 시작한다. '.repeat(4),
          },
          { kind: 'divider', id: 'busy-s2', label: '2페이즈' },
          { kind: 'card', id: 'busy-s3', timing: { type: 'none' }, blocks: [] },
        ],
      },
    ],
  },
};

/** The fields of a saved tactic that [createTactic] takes. */
export type TacticFields = Partial<
  Omit<typeof BUSY_TACTIC, 'document' | 'videoUrl' | 'score' | 'clearTime'>
> & {
  videoUrl?: string | null;
  score?: string | null;
  clearTime?: string | null;
  document?: unknown;
};

/**
 * A private tactic of the member logged in on [page], made and saved through the API (the editor
 * itself is what the tests then drive). Returns its public id.
 */
export async function createTactic(
  context: BrowserContext,
  page: Page,
  fields: TacticFields = {},
): Promise<string> {
  const headers = { 'X-XSRF-TOKEN': await csrfToken(context, page) };
  const made = await page.request.post('/api/v1/tactics', { headers, data: CONDITIONS });
  expect(made.status(), await made.text()).toBe(201);
  const { publicId, revision } = (await made.json()) as { publicId: string; revision: number };
  const saved = await page.request.put(`/api/v1/tactics/${publicId}`, {
    headers,
    data: {
      revision,
      tactic: {
        ...CONDITIONS,
        title: '편집할 택틱',
        description: '',
        seasonId: null,
        videoUrl: null,
        score: null,
        clearTime: null,
        document: SMALL_DOCUMENT,
        ...fields,
      },
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  return publicId;
}

/**
 * Picks [name] in the boss picker (step 11e, direction.md 20) inside [scope], as a person does: opens
 * the box and presses the row.
 */
export async function pickBoss(scope: Page | Locator, name: string): Promise<void> {
  await scope.getByRole('combobox', { name: '보스' }).click();
  await scope.getByRole('option', { name, exact: true }).click();
  await expect(scope.getByRole('combobox', { name: '보스' })).toContainText(name);
}

export const editPath = (publicId: string) => `/tactics/${publicId}/edit`;

export const titleBox = (page: Page) =>
  page.getByRole('textbox', { name: '택틱 제목', exact: true });

/**
 * Opens the editor of a tactic and waits until it is there. The first editor of a run waits on a
 * cold JAR and browser (the editor's code and data loaded for the first time), which took over
 * the default 5s in Chromium, so the wait is longer; a warm editor is there well within 5s.
 */
export async function openEditor(page: Page, publicId: string): Promise<void> {
  await page.goto(editPath(publicId));
  await expect(titleBox(page)).toBeVisible({ timeout: 15_000 });
}

/** Presses "미리보기" and gives the popup window it opens. */
export async function openPreview(page: Page): Promise<Page> {
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: /^미리보기/ }).click();
  return popup;
}

/** The student add panel of the party board (plan 3.2c) inside [root]. */
export const addPanel = (root: Page | Locator) => root.getByRole('region', { name: '학생 편성' });

/** The search box of a student picker (direction.md 5.8 "학생 고르기 창(검색)"). */
export const pickerSearch = (picker: Locator) =>
  picker.getByRole('combobox', { name: '이름으로 찾기' });

/**
 * The found row of [name] in a student picker, after typing the name: the picker lists no one
 * before a name is typed. A name that starts the row's name comes first, so the first is it.
 */
export async function findStudent(picker: Locator, name: string): Promise<Locator> {
  await pickerSearch(picker).fill(name);
  return picker.getByRole('option', { name: new RegExp(`^${escapeRegExp(name)}`) }).first();
}

/** Types [name] in a student picker and presses its row. */
export async function pickStudent(picker: Locator, name: string): Promise<void> {
  await (await findStudent(picker, name)).click();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** That an image is really drawn: loaded, with picture data (a broken one has no width). */
export async function expectDrawn(image: Locator): Promise<void> {
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate((element: HTMLImageElement) => (element.complete ? element.naturalWidth : 0)),
    )
    .toBeGreaterThan(0);
}

/**
 * That every face of the board cards' party 1 preview (.mine-party, drawn at 45% or 40%) fills its
 * card's height, as on the full-size card: a face is as tall as the box inside the card's rim.
 * WebKit once shrank the faces a second time under the preview's zoom (they were a share of the
 * card in container units), which left each one small at the top of its card.
 */
export async function expectPreviewFacesFill(page: Page, where: string): Promise<void> {
  const faces = page.locator('.mine-item .mine-party .fcard-face');
  await expect(faces.first(), where).toBeVisible();
  for (const face of await faces.all()) await expectDrawn(face);
  const shares = await faces.evaluateAll((all) =>
    all.map((face) => {
      const card = face.closest('.fcard-card')?.getBoundingClientRect();
      return card ? face.getBoundingClientRect().height / card.height : 0;
    }),
  );
  expect(shares.length, where).toBeGreaterThan(0);
  for (const share of shares) {
    expect(share, `${where}: face height over card height`).toBeGreaterThan(0.8);
  }
}

/**
 * Where the drawn text of [element] goes on to a new line, one "before|after" per break: the
 * character before the break, with any space the line end swallowed, then the first character of
 * the new line (direction.md 3.4 "긴 글자 줄바꿈 규칙"). Text only a screen reader says
 * (.visually-hidden) is left out.
 */
export async function lineBreaks(element: Locator): Promise<string[]> {
  return element.evaluate((root) => {
    let text = '';
    const drawn: { at: number; top: number; height: number }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest('.visually-hidden')) continue;
      const value = node.textContent ?? '';
      for (let index = 0; index < value.length; index++) {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        // A space at the end of a line may draw nothing: it stays in the text, not in the lines.
        const box = [...range.getClientRects()].find((rect) => rect.width > 0);
        if (box) drawn.push({ at: text.length + index, top: box.top, height: box.height });
      }
      text += value;
    }
    const breaks: string[] = [];
    for (let index = 1; index < drawn.length; index++) {
      const [before, after] = [drawn[index - 1], drawn[index]];
      if (after.top - before.top > before.height / 2) {
        breaks.push(`${text.slice(before.at, after.at)}|${text[after.at]}`);
      }
    }
    return breaks;
  });
}

/**
 * That every line break of [element] is at a space or, in a student's name, before the variant.
 * [lines], when given, is how many lines it takes; otherwise it takes two or more.
 */
export async function expectBreaksAtSpaces(element: Locator, lines?: number): Promise<void> {
  const breaks = await lineBreaks(element);
  if (lines === undefined) expect(breaks.length).toBeGreaterThan(0);
  else expect(breaks).toHaveLength(lines - 1);
  for (const at of breaks) expect(at, `a break inside a word: ${at}`).toMatch(/\s\||\|\(/);
}

/** The ARIA properties that give elements, which the Firefox of [hideAriaReflection] crashes on. */
const ARIA_ELEMENT_PROPERTIES = [
  'ariaActiveDescendantElement',
  'ariaControlsElements',
  'ariaDescribedByElements',
  'ariaDetailsElements',
  'ariaErrorMessageElements',
  'ariaFlowToElements',
  'ariaLabelledByElements',
  'ariaOwnsElements',
];

/**
 * The first Firefox major version with Mozilla bug 2090055 fixed. The workaround below was written
 * against 159, the Firefox of Playwright 1.65.
 */
const FIREFOX_FIXED_MAJOR = 163;

/** The major version of [page]'s browser, or null when it does not give one. */
function majorVersion(page: Page): number | null {
  const major = Number.parseInt(page.context().browser()?.version() ?? '', 10);
  return Number.isNaN(major) ? null : major;
}

/**
 * Call before axe runs in [page]. The Firefox of Playwright 1.65 (159.0) crashes the page when an
 * element's `ariaLabelledByElements` (or another property of [ARIA_ELEMENT_PROPERTIES]) is read
 * from two scripts' worlds: Playwright's own, by `getByRole` and the like, and the page's, by
 * axe-core 4.14 (microsoft/playwright#43967, Mozilla bug 2090055). Without the properties in the
 * page's world axe reads the `aria-*` attributes instead; the site sets no such reference from a
 * script. Base version 159; the bug is fixed in 163. From 163 on nothing is deleted, and a warning
 * says to remove this workaround.
 */
export async function hideAriaReflection(page: Page): Promise<void> {
  if (page.context().browser()?.browserType().name() !== 'firefox') return;
  const major = majorVersion(page);
  if (major !== null && major >= FIREFOX_FIXED_MAJOR) {
    const warning =
      `Firefox ${major} has Mozilla bug 2090055 fixed: remove hideAriaReflection from ` +
      'e2e/editor.ts (Mozilla bug 2090055).';
    console.warn(warning);
    test.info().annotations.push({ type: 'warning', description: warning });
    return;
  }
  await page.evaluate((names) => {
    for (const name of names)
      delete (Element.prototype as unknown as Record<string, unknown>)[name];
  }, ARIA_ELEMENT_PROPERTIES);
}

/** How long [animationsEnded] waits before it fails, naming what is still running. */
const ANIMATION_WAIT_MS = 5000;

/**
 * Waits until no animation or transition that ends is running: axe would read a toast half faded
 * in, or a link still on its way to the dark theme's colour. Before every look it waits two
 * animation frames (raced against 1s, so a page that draws none does not hang) and flushes style,
 * because a new element's animation, or a transition after a change, is not listed by
 * getAnimations() until a rendering update (WebKit in CI: a toast read mid fade-in, run
 * 50715521710). Running and pending ones count, on rendered elements only. It is done at the
 * second look in a row with none, 40ms apart, and fails after [ANIMATION_WAIT_MS], naming what
 * still runs.
 */
async function animationsEnded(page: Page): Promise<void> {
  // A page behind another one is not drawn, so its animations do not move on.
  await page.bringToFront();
  const still = await page.evaluate(async (limit) => {
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    // A change of the page starts its transitions at the next style update: force one before a look.
    const flush = () => {
      getComputedStyle(document.body).color;
      document.body.getBoundingClientRect();
    };
    // An element that is not rendered (inside a closed fold) is not drawn, so its transition never
    // moves on in Firefox and stays pending; nothing of it is on the screen for axe to read.
    const rendered = (animation: Animation) => {
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
      return !target || target.checkVisibility();
    };
    const running = () => {
      flush();
      return document
        .getAnimations()
        .filter(
          (animation) =>
            (animation.playState === 'running' || animation.pending) &&
            animation.effect?.getComputedTiming().endTime !== Infinity &&
            rendered(animation),
        );
    };
    const describe = (animation: Animation) => {
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null;
      const name =
        animation instanceof CSSAnimation
          ? animation.animationName
          : animation instanceof CSSTransition
            ? animation.transitionProperty
            : animation.id;
      return `${target?.tagName.toLowerCase()}.${target?.getAttribute('class')} ${name}`;
    };
    const deadline = performance.now() + limit;
    // Two frames before each look, so a look follows a rendering update: in the WebKit of CI a new
    // element's CSS animation is not listed by getAnimations() until one (a toast, seen mid fade-in
    // by axe, CI run 50715521710). The page is in front, so they come at once; the 1s keeps a page
    // that draws none from hanging.
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    for (let quiet = 0; quiet < 2; ) {
      await Promise.race([frame().then(frame), pause(1000)]);
      await pause(40);
      if (running().length === 0) quiet++;
      else if (performance.now() > deadline) return running().map(describe);
      else quiet = 0;
    }
    return [];
  }, ANIMATION_WAIT_MS);
  expect(still, `animations still running after ${ANIMATION_WAIT_MS}ms`).toEqual([]);
}

/**
 * Puts the pointer over every toast shown, or takes it away again, by events alone: the page's own
 * pointer stays where it is. A done toast goes by itself after 4s or more, and the pointer over it
 * holds that clock (direction.md 65.4).
 */
const pointToasts = (page: Page, type: 'pointerover' | 'pointerout') =>
  page.evaluate((type) => {
    for (const toast of document.querySelectorAll('.toast'))
      toast.dispatchEvent(new PointerEvent(type, { bubbles: true }));
  }, type);

/**
 * The serious and critical violations of the page as it is, its animations ended; a contrast one
 * with the colours and the ratio axe measured. A toast is held while axe reads: one whose time ran
 * out during the read was measured half faded out (CI run 52203386296).
 */
export async function seriousViolations(page: Page): Promise<string[]> {
  await pointToasts(page, 'pointerover');
  await animationsEnded(page);
  await hideAriaReflection(page);
  // The one allowed target-size miss: the block button a chosen block's open "+" plate lies over
  // (direction.md 56.1); a press on its free part raises it.
  await page.evaluate(() => {
    for (const open of document.querySelectorAll('.block-list > .block.is-pale.is-chosen')) {
      open.nextElementSibling
        ?.querySelector(':scope > .block-press')
        ?.setAttribute('data-covered', '');
    }
  });
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  await page.evaluate(() => {
    for (const element of document.querySelectorAll('[data-covered]')) {
      element.removeAttribute('data-covered');
    }
  });
  await pointToasts(page, 'pointerout');
  const allowed = (rule: { id: string }, node: { html: string }) =>
    rule.id === 'target-size' && node.html.includes('data-covered');
  return results.violations
    .filter((rule) => rule.impact === 'serious' || rule.impact === 'critical')
    .flatMap((rule) =>
      rule.nodes
        .filter((node) => !allowed(rule, node))
        .map((node) => {
          const seen = rule.id === 'color-contrast' ? node.any[0]?.data : null;
          const colours = seen
            ? ` (${seen.fgColor} on ${seen.bgColor}, ${seen.contrastRatio}:1)`
            : '';
          return `${rule.id}: ${node.target.join(' ')}${colours}`;
        }),
    );
}

/**
 * The page's layout width: the window's less the scrollbar's room, which `scrollbar-gutter:
 * stable` keeps even where the scrollbar is hidden (direction.md 33.2). The root's box, not its
 * clientWidth: headless Chromium hides the scrollbar and counts the gutter in clientWidth, while
 * layout (the root's box, a fixed box at inset 0) leaves it out in every browser.
 */
export const pageWidth = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.getBoundingClientRect().width);

/**
 * No horizontal overflow and no serious or critical violation, with the window [width] wide. An
 * open window (a modal `<dialog>`, which the page's own width does not see) has to be within the
 * page's width and not scroll sideways itself. [axe] false leaves the widths alone to be checked.
 */
export async function expectFits(
  page: Page,
  width: number,
  what: string,
  { axe = true }: { axe?: boolean } = {},
): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.getBoundingClientRect().width,
    dialogs: [...document.querySelectorAll('dialog[open]')].map((dialog) => {
      const box = dialog.getBoundingClientRect();
      const room = document.documentElement.getBoundingClientRect().width;
      const outside = Math.max(0, -box.left, box.right - room);
      return { spare: dialog.scrollWidth - dialog.clientWidth, outside };
    }),
  }));
  expect
    .soft(widths.scroll, `${what} at ${width}px: no horizontal overflow`)
    .toBeLessThanOrEqual(widths.client);
  for (const dialog of widths.dialogs) {
    expect.soft(dialog, `${what} at ${width}px: the window fits`).toEqual({ spare: 0, outside: 0 });
  }
  if (axe) {
    expect.soft(await seriousViolations(page), `${what} at ${width}px: axe`).toEqual([]);
  }
}

/**
 * The names and titles a screen shows, which never wrap (design rules 5, direction.md 36, 44,
 * 53): student, boss and account names, tactic titles, headings, the menu's items and tags. Taken
 * from the specs' own one-line checks (recruitment, 학생부, 내 학생, the student detail, the growth
 * table, the account plate). The read screen's h1 is left out: it wraps by rule (5.10c).
 */
const NAME_SELECTOR = [
  // Student names
  '.portrait-base',
  '.portrait-costume',
  '.student-name',
  '.growth-name-base',
  '.mys-table-name',
  '.sd-full',
  '.sd-base',
  '.sd-variant',
  '.rr-name',
  '.rr-pick-name',
  '.target-name',
  // Bosses, tactics, events and accounts
  '.ig-boss-name',
  '.boss-row-name',
  '.ig-title',
  '.future-name',
  '.future-lane-name',
  '.home-hero-name',
  '.ev-line',
  '.ev-stage-name',
  '.ev-stage-title',
  '.ev-reward-name',
  '.ev-cost-name',
  '.ev-pickup-line',
  '.rr-event-name',
  '.account-name',
  '.namecard-name',
  // Headings and the menu's items
  // The student detail h1 is told by its parts: its name (.sd-full) never wraps, and on the narrow
  // page its tag may go below the name (68.21).
  ':is(h1, h2, h3):not(.read-title, .sd-name)',
  '.frame-word',
  // Tags and tabs
  '.plate-tag',
  '.kind-tag',
  '.lock-tag',
  '.schedule-tag',
  '.sd-tab',
].join(', ');

/**
 * That every name of [NAME_SELECTOR] drawn on [page] keeps one line: no drawn text of it starts
 * below the bottom of another (the top count of its text's Range rects is 1). One cut shorter than
 * its text has to end in "…" with the full name in a `title`. Soft, so every name is told, as
 * "tag.class "text": what".
 */
export async function expectNamesOneLine(page: Page, where: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  const broken = await page.evaluate((selector) => {
    const found: string[] = [];
    for (const element of document.querySelectorAll<HTMLElement>(selector)) {
      if (element.closest('.visually-hidden') || !element.checkVisibility()) continue;
      // Hidden for the eye by its own CSS at this width (a 1px clipped box), read aloud only.
      if (element.getBoundingClientRect().width <= 1) continue;
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement?.closest('.visually-hidden') || !node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
      }
      if (rects.length === 0) continue;
      const wraps =
        Math.max(...rects.map((rect) => rect.top)) >=
        Math.min(...rects.map((rect) => rect.bottom)) - 1;
      // Inline boxes have no client width: only a box of its own can be cut.
      const cut = element.clientWidth > 0 && element.scrollWidth > element.clientWidth + 1;
      const told =
        getComputedStyle(element).textOverflow === 'ellipsis' &&
        element.closest('[title]') !== null;
      const what = wraps ? 'wraps' : cut && !told ? 'cut without a "…" and a title' : null;
      if (what === null) continue;
      const name = `${element.localName}${element.classList[0] ? `.${element.classList[0]}` : ''}`;
      found.push(`${name} "${element.textContent?.trim()}": ${what}`);
    }
    return found;
  }, NAME_SELECTOR);
  expect.soft(broken, `${where}: names on one line`).toEqual([]);
}

/**
 * A pair of actions (direction.md 5.2a "Narrow"): on one line with [partner] left of [yes], or
 * stacked with [partner] above, both the full width of the box the row sits in and 44px or more.
 */
export async function expectPairOnOneLineOrStacked(
  partner: Locator,
  yes: Locator,
  where: string,
): Promise<void> {
  const box = async (target: Locator) => {
    const found = await target.boundingBox();
    if (found === null) throw new Error(`${where}: not drawn`);
    return found;
  };
  const a = await box(partner);
  const b = await box(yes);
  if (Math.abs(a.y - b.y) < 1) {
    expect(b.x, `${where}: the yes right of its partner`).toBeGreaterThanOrEqual(a.x + a.width);
    return;
  }
  const full = await partner.evaluate((element) => {
    const outer = element.parentElement?.parentElement;
    if (!outer) return 0;
    const style = getComputedStyle(outer);
    return outer.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  });
  expect(b.y, `${where}: the yes below its partner`).toBeGreaterThanOrEqual(a.y + a.height);
  for (const [name, found] of [
    ['partner', a],
    ['yes', b],
  ] as const) {
    expect(found.width, `${where}: the ${name} the full width`).toBeCloseTo(full, 0);
    expect(found.height, `${where}: the ${name} 44px or more`).toBeGreaterThanOrEqual(44);
  }
}
