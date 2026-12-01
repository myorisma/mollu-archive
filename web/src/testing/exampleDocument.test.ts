import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXAMPLE_DOCUMENT } from './exampleDocument';

// A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take. The file is the
// server tests' own; the whole repository is there in CI too.
const JSON_FILE = join(
  import.meta.dirname,
  '../../../server/src/test/resources/tactic/spec-6.3-example.json',
);

describe('the example document', () => {
  it('is the JSON file the server tests save', () => {
    expect(EXAMPLE_DOCUMENT).toEqual(JSON.parse(readFileSync(JSON_FILE, 'utf8')));
  });
});
