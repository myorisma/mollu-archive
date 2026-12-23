import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type GemPeriod, type GemResult, periodGems, periodSplits } from './recruitmentGems';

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

// RecruitmentSplits.kt: an overridden period takes the tickets carried into it and passes none on.
describe('a period the member split by hand', () => {
  const banners = (pulls: number) => [{ pulls, otherTicketPulls: 0, freePulls: 0 }];

  it('keeps the typed split and takes the carried ticket, so the next period starts with none', () => {
    const split = { gemPulls: 40, ticketPulls: 10, freePulls: 0 };
    const [first, second, third] = periodSplits([
      { banners: banners(75), split: null },
      { banners: banners(50), split },
      { banners: banners(20), split: null },
    ]);
    expect(first.computed.carriedOut).toBe(1);
    expect(second).toMatchObject({ split, computed: { carriedIn: 1 } });
    expect(third.computed).toMatchObject({ carriedIn: 0, ticketsUsed: 0, paidPulls: 20 });
  });

  it('computes the periods with no split as periodGems does', () => {
    const periods = [{ banners: banners(70) }, { banners: banners(30) }];
    expect(periodSplits(periods.map((p) => ({ ...p, split: null }))).map((r) => r.computed)).toEqual(
      periodGems(periods),
    );
  });
});
