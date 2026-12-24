import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RecruitmentWarning } from './api';
import { countedHalfFailures, derive, type PityTag, pityWarnings } from './recruitmentPity';

// The port of the server's 천장 rule (recruitment record plan 5.2 to 5.4, 12.7) against the file
// the server's RecruitmentPityVectorsTest reads: the server is the reference.

type Vectors = {
  derive: {
    name: string;
    s: number;
    n: number;
    e: number;
    k: number;
    expect: { tags: PityTag[]; halfFailures: number } | null;
  }[];
  counted: {
    name: string;
    s: number | null;
    n: number;
    e: number | null;
    tags: (PityTag | null)[];
    expect: number;
  }[];
  warnings: {
    name: string;
    s: number;
    n: number;
    e: number;
    k: number;
    others: number | null;
    expect: RecruitmentWarning[];
  }[];
};

// A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
const VECTORS = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../server/src/test/resources/recruitment/pity-vectors.json'),
    'utf8',
  ),
) as Vectors;

describe('the 천장 rule, as the server derives it', () => {
  it.each(VECTORS.derive)('$name', ({ s, n, e, k, expect: expected }) => {
    expect(derive(s, n, e, k)).toEqual(expected);
  });
});

describe('a manual record’s 반천장 실패 counted from its tags, as the server counts it (94.3)', () => {
  it.each(VECTORS.counted)('$name', ({ s, n, e, tags, expect: expected }) => {
    expect(countedHalfFailures(s, n, e, tags)).toBe(expected);
  });
});

describe('the warnings of one record, as the server gives them', () => {
  it.each(VECTORS.warnings)('$name', ({ s, n, e, k, others, expect: expected }) => {
    expect(pityWarnings(s, n, e, k, others)).toEqual(expected);
  });
});
