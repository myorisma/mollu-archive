// TEMPORARY probe: where the words (and icon + words) of every button-like label sit in its box.
// Never commit.
import * as fs from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { sampleForecast } from '../src/testing/forecastFixtures';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic } from './editor';
import { READ_EXAMPLE_ID, readPath, waitFilterReady } from './tactics';

const VARIANT = process.env.PROBE_VARIANT ?? 'on';
const TRIM = `:is(${''}button, a.button, .segment, .text-action, .link-button, [class*="chip"], [class*="badge"], [class*="-tag"], [class*="pill"], [class*="band"], [class*="-tab"], [class*="toggle"], [class*="plate"], [class*="label"]), :is(button, .segment, [class*="chip"], [class*="badge"], [class*="-tag"], [class*="pill"], [class*="band"], [class*="-tab"], [class*="plate"]) > span { text-box: trim-both cap alphabetic; }`;
const OUT = 'D:/workspace/scratch/mollu-archive/center-probe';

const SEL = [
  'button',
  'a.button',
  '[role="button"]',
  '[role="tab"]',
  '.segment',
  '.text-action',
  '.link-button',
  '[class*="chip"]',
  '[class*="badge"]',
  '[class*="-tag"]',
  '[class*="tag-"]',
  '[class*="pill"]',
  '[class*="band"]',
  '[class*="strip"]',
  '[class*="-tab"]',
  '[class*="toggle"]',
  '[class*="plate"]',
  '[class*="mark"]',
  '[class*="label"]',
  'summary',
].join(',');

type Row = Record<string, unknown>;

async function measure(page: Page, where: string, width: number): Promise<Row[]> {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(400);
  const items = await page.evaluate((sel) => {
    const out: Row[] = [];
    let n = 0;
    for (const element of document.querySelectorAll<HTMLElement>(sel)) {
      const rect = element.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4 || rect.height > 90 || rect.width > 500) continue;
      const style = getComputedStyle(element);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      if (element.closest('[hidden], .visually-hidden')) continue;
      const text = (element.innerText || '').trim();
      if (!text) continue;
      element.dataset.ck = String(n);
      out.push({
        i: n,
        tag: element.tagName.toLowerCase(),
        cls: element.getAttribute('class') ?? '',
        text: text.replace(/\s+/g, ' ').slice(0, 30),
        x: rect.left + scrollX,
        y: rect.top + scrollY,
        w: rect.width,
        h: rect.height,
        align: style.textAlign,
        justify: style.justifyContent,
        alignItems: style.alignItems,
        display: style.display,
        pad: style.padding,
        lh: style.lineHeight,
      });
      n++;
    }
    return out;
  }, SEL);
  const shot = async () => (await page.screenshot({ fullPage: true, animations: 'disabled' })).toString('base64');
  const a = await shot();
  const hideText = await page.addStyleTag({
    content:
      '[data-ck], [data-ck] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; text-decoration-color: transparent !important; caret-color: transparent !important; }',
  });
  const b = await shot();
  const hideAll = await page.addStyleTag({
    content: '[data-ck] svg, [data-ck] img, [data-ck] .icon { visibility: hidden !important; }',
  });
  const c = await shot();
  await hideAll.evaluate((node) => (node as Element).remove());
  await hideText.evaluate((node) => (node as Element).remove());
  const result = await page.evaluate(
    async ({ a, b, c, items }) => {
      const load = async (data: string) =>
        createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const [ia, ib, ic] = await Promise.all([load(a), load(b), load(c)]);
      const canvas = document.createElement('canvas');
      canvas.width = ia.width;
      canvas.height = ia.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('no canvas');
      const read = (img: ImageBitmap) => {
        ctx.clearRect(0, 0, ia.width, ia.height);
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, ia.width, ia.height).data;
      };
      const pa = read(ia);
      const pb = read(ib);
      const pc = read(ic);
      const scale = window.devicePixelRatio; // the shot includes a classic scrollbar, scrollWidth does not
      const bounds = (p: Uint8ClampedArray, item: Row) => {
        const x0 = Math.max(0, Math.floor((item.x as number) * scale));
        const y0 = Math.max(0, Math.floor((item.y as number) * scale));
        const x1 = Math.min(ia.width, Math.ceil(((item.x as number) + (item.w as number)) * scale));
        const y1 = Math.min(ia.height, Math.ceil(((item.y as number) + (item.h as number)) * scale));
        let top = -1;
        let bottom = -1;
        let left = 1e9;
        let right = -1;
        for (let row = y0; row < y1; row++) {
          for (let col = x0; col < x1; col++) {
            const at = (row * ia.width + col) * 4;
            const d = Math.abs(pa[at] - p[at]) + Math.abs(pa[at + 1] - p[at + 1]) + Math.abs(pa[at + 2] - p[at + 2]);
            if (d > 60) {
              if (top < 0) top = row;
              bottom = row;
              if (col < left) left = col;
              if (col > right) right = col;
            }
          }
        }
        if (top < 0) return null;
        return { top: top / scale, bottom: (bottom + 1) / scale, left: left / scale, right: (right + 1) / scale };
      };
      return items.map((item) => {
        const t = bounds(pb, item);
        const all = bounds(pc, item);
        const midY = (item.y as number) + (item.h as number) / 2;
        const midX = (item.x as number) + (item.w as number) / 2;
        return {
          ...item,
          dy: t ? +((t.top + t.bottom) / 2 - midY).toFixed(2) : null,
          dxText: t ? +((t.left + t.right) / 2 - midX).toFixed(2) : null,
          dx: all ? +((all.left + all.right) / 2 - midX).toFixed(2) : null,
          frac: +((item.y as number) % 1).toFixed(2),
        };
      });
    },
    { a, b, c, items },
  );
  await page.evaluate(() => {
    for (const element of document.querySelectorAll<HTMLElement>('[data-ck]')) delete element.dataset.ck;
  });
  return result.map((row) => ({ where, width, ...row }));
}

test('center probe', async ({ browser }, testInfo) => {
  test.setTimeout(20 * 60_000);
  fs.mkdirSync(OUT, { recursive: true });
  const rows: Row[] = [];
  for (const width of [1280, 390, 320]) {
    await resetAccounts();
    await setSignupOpen(true);
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    if (VARIANT !== 'on') {
      await page.route('**/*.css', async (route) => {
        const response = await route.fetch();
        let body = (await response.text()).replace(/(ascent|descent|line-gap)-override:[^;}]*;?/g, '');
        if (VARIANT === 'off-trim') body += TRIM;
        await route.fulfill({ response, body });
      });
    }
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: sampleForecast() }));
    await page.goto('/');
    await expect(page.locator('main')).toBeVisible();
    rows.push(...(await measure(page, 'home-guest', width)));
    await signUp(page, MEMBER_SUBJECT, '작성자');
    const id = await createTactic(context, page);
    const visits: [string, string, () => Promise<void>][] = [
      ['home', '/', async () => {}],
      ['list', '/tactics', async () => waitFilterReady(page)],
      ['mine', '/me/tactics', async () => waitFilterReady(page)],
      ['new', '/tactics/new', async () => {
        await expect(page.getByRole('group', { name: '콘텐츠' })).toBeVisible();
      }],
      ['editor', `/tactics/${id}/edit`, async () => {
        await expect(page.getByRole('textbox', { name: '택틱 제목' })).toBeVisible({ timeout: 15_000 });
      }],
      ['read', readPath(READ_EXAMPLE_ID), async () => {
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      }],
      ['future', '/future', async () => {
        await expect(page.locator('.portrait-badge').first()).toBeVisible();
      }],
      ['me', '/me', async () => {
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      }],
    ];
    for (const [where, path, ready] of visits) {
      await page.goto(path);
      await ready();
      rows.push(...(await measure(page, where, width)));
    }
    await context.close();
  }
  const supports = await browser.newPage().then(async (p) => { const v = await p.evaluate(() => CSS.supports('text-box', 'trim-both cap alphabetic')); await p.close(); return v; });
  rows.unshift({ meta: true, variant: VARIANT, textBox: supports });
  fs.writeFileSync(`${OUT}/${testInfo.project.name}-${VARIANT}.json`, JSON.stringify(rows, null, 1));
});
