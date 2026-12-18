// Test support: the site's style sheet as one text, for the unit tests that read the CSS. Not part
// of the app.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** styles.css with each of its @import lines replaced by that file, in their order. */
export function readStyles(): string {
  // A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
  const folder = join(import.meta.dirname, '..');
  return readFileSync(join(folder, 'styles.css'), 'utf8').replace(
    /^@import "\.\/(styles\/[^"]+)";$/gm,
    (_, file: string) => readFileSync(join(folder, file), 'utf8'),
  );
}
