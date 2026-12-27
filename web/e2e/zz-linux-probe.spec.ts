import { test } from '@playwright/test';

// Temporary probe (removed before merge): which font draws the text and how wide, at DPR 1 and 2.
const SAMPLES = [
  ['500 12px', '가나다라마바사아자차카타파하가나'],
  ['500 12px', 'WWWWWWWWWWWWWWWW'],
  ['500 14px', '공유 설정'],
  ['500 14px', '미리보기'],
  ['700 16px', '참고 영상'],
];

for (const scale of [1, 2]) {
  test.describe(`DPR ${scale}`, () => {
    test.use({ deviceScaleFactor: scale });
    test('font probe', async ({ page, context }) => {
      await page.goto('/');
      await page.evaluate(async (samples) => {
        await document.fonts.ready;
        for (const [font, text] of samples) {
          await document.fonts.load(`${font} GyeonggiTitle`, text);
          const span = document.createElement('span');
          span.className = 'probe';
          span.style.cssText = `font: ${font} var(--font-text); white-space: nowrap; position: absolute; top: 0; left: 0.3px;`;
          span.textContent = text;
          document.body.append(span);
        }
      }, SAMPLES);
      const cdp = await context.newCDPSession(page);
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', {
        nodeId: root.nodeId,
        selector: '.probe',
      });
      const widths = await page.evaluate((samples) => {
        const canvas = document
          .createElement('canvas')
          .getContext('2d') as CanvasRenderingContext2D;
        return [...document.querySelectorAll('.probe')].map((span, at) => {
          canvas.font = `${samples[at][0]} GyeonggiTitle`;
          return {
            dom: span.getBoundingClientRect().width,
            canvas: canvas.measureText(samples[at][1]).width,
          };
        });
      }, SAMPLES);
      for (const [at, nodeId] of nodeIds.entries()) {
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        console.log(
          `PROBE dpr=${scale} ${SAMPLES[at][0]} "${SAMPLES[at][1]}" dom=${widths[at].dom} canvas=${widths[at].canvas} fonts=${JSON.stringify(fonts)}`,
        );
      }
      console.log(`PROBE dpr=${scale} ua=${await page.evaluate(() => navigator.userAgent)}`);
    });
  });
}
