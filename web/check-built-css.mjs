// Runs after `vite build` (package.json "build"): fails when the built CSS lost a line that the
// minifier could fold or drop for the browsers of build.cssTarget. styles.test.ts checks the source;
// this checks what ships.
//
// .num's stepped round() (direction.md 3.4) needs Chromium 125, and cssTarget names Chromium 123:
// Lightning CSS keeps it as written today. If it ever rewrites or drops it, digits go back to
// sitting up to 2px high with no other sign.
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
