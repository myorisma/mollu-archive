// Runs after `vite build` (package.json "build"): fails when the built CSS lost a line that the
// minifier could fold or drop for the browsers of build.cssTarget. the CSS unit tests (styles.test.ts, styles/*.test.ts) check the source;
// this checks what ships.
//
// .num's stepped round() (direction.md 3.4) needs Chromium 125, and cssTarget names Chromium 123:
// Lightning CSS keeps it as written today. If it ever rewrites or drops it, digits go back to
// sitting up to 2px high with no other sign.
//
// The same for the font's metric overrides (direction.md 3.5): both 경기천년제목 faces must keep
// all three, or Hangul goes back to sitting high in every box.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const folder = join(import.meta.dirname, 'dist', 'assets');
const css = readdirSync(folder)
  .filter((name) => name.endsWith('.css'))
  .map((name) => readFileSync(join(folder, name), 'utf8'))
  .join('\n');

const rule = /\.num\{[^}]*\btop:round\(\.075em - \.5px,\.5px\)[^}]*\}/;
if (!rule.test(css)) {
  const found = css.match(/\.num\{[^}]*\}/)?.[0] ?? '(no .num rule)';
  console.error(`dist CSS: .num lost top:round(.075em - .5px,.5px). Found: ${found}`);
  process.exit(1);
}
console.log('dist CSS: .num keeps top:round(.075em - .5px,.5px).');

const faces = (css.match(/@font-face{[^}]*}/g) ?? []).filter((face) =>
  face.includes('GyeonggiTitle'),
);
const overrides = ['ascent-override:83%', 'descent-override:17%', 'line-gap-override:0%'];
if (faces.length !== 2 || !faces.every((face) => overrides.every((part) => face.includes(part)))) {
  console.error(
    `dist CSS: the GyeonggiTitle faces lost their overrides. Found: ${faces.join(' ')}`,
  );
  process.exit(1);
}
console.log('dist CSS: both GyeonggiTitle faces keep their metric overrides.');
