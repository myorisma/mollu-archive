import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TERMS_VERSION } from './legal';

/** A legal text as it ships, read from its file (a path, not a URL: jsdom's URL is not node's). */
const text = (name: 'terms' | 'privacy') =>
  readFileSync(join(import.meta.dirname, 'pages/legal', `${name}.md`), 'utf8');

describe('TERMS_VERSION', () => {
  it("is the server's mollu.auth.terms-version", () => {
    const settings = readFileSync(
      join(import.meta.dirname, '../../server/src/main/resources/application.yml'),
      'utf8',
    );
    const lines = [...settings.matchAll(/^\s*terms-version:\s*(\d+)\s*$/gm)];

    expect(lines).toHaveLength(1);
    expect(Number(lines[0][1])).toBe(TERMS_VERSION);
  });

  it('lives in code only: neither text has a version line', () => {
    for (const name of ['terms', 'privacy'] as const) {
      expect(text(name)).not.toMatch(/^- [^:\n]+: \d+$/m);
    }
  });
});

// The texts were published with blanks (〔…〕) that were filled from the account or the user's
// decision before release (legal-draft-notes.md, section 1). Released, none is left.
describe('the blanks in the legal texts', () => {
  it('are all filled', () => {
    expect(text('terms').match(/〔[^〕]*〕/g)).toBeNull();
    expect(text('privacy').match(/〔[^〕]*〕/g)).toBeNull();
  });
});
