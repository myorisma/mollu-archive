import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TERMS_VERSION } from './legal';

describe('TERMS_VERSION', () => {
  it("is the server's mollu.auth.terms-version", () => {
    // A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
    const settings = readFileSync(
      join(import.meta.dirname, '../../server/src/main/resources/application.yml'),
      'utf8',
    );
    const lines = [...settings.matchAll(/^\s*terms-version:\s*(\d+)\s*$/gm)];

    expect(lines).toHaveLength(1);
    expect(Number(lines[0][1])).toBe(TERMS_VERSION);
  });
});
