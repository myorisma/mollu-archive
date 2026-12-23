import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type GemPeriod, type GemResult, periodGems } from './recruitmentGems';

// The port of the server's automatic 청휘석 (old-rule banners plan 5.3 to 5.6) against the file the
// server's RecruitmentGemsVectorsTest reads: the server is the reference.

type Vectors = {
  periods: { name: string; carriedIn: number; periods: GemPeriod[]; expect: GemResult[] }[];
};

// A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
const VECTORS = JSON.parse(
  readFileSync(
    join(import.meta.dirname, '../../server/src/test/resources/recruitment/gem-vectors.json'),
    'utf8',
  ),
) as Vectors;

describe('the 청휘석 of each period, as the server computes it', () => {
  it.each(VECTORS.periods)('$name', ({ carriedIn, periods, expect: expected }) => {
    expect(periodGems(periods, carriedIn)).toEqual(expected);
  });
});
