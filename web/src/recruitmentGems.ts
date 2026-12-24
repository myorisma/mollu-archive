// The server's automatic 청휘석 (server RecruitmentGems.kt; old-rule banners plan 5.3 to 5.6),
// ported for the form's live line (plan 12.7: no preview endpoint). The server stays the
// reference: server/src/test/resources/recruitment/gem-vectors.json checks both.

/** 모집 마일리지 counts that give a 10회 모집 티켓 (server RecruitmentPity.MILEAGE_TICKETS). */
const MILEAGE_TICKETS = [70, 130, 150, 170, 270, 330, 350, 370];
const TICKET_PULLS = 10;
/** One pull's 청휘석; the web's only 120 (direction.md 95.2). */
export const GEMS_PER_PULL = 120;

/**
 * Whether a ticket left unused goes on to the member's next period (plan 5.4). The ticket's
 * validity is still open (plan 11 Q6); false makes every unused ticket left on its own period.
 */
const CARRY_TICKETS = true;

/** One banner's pulls: all of them, of them on other tickets, and free. */
export type GemBanner = { pulls: number; otherTicketPulls: number; freePulls: number };

/** One period's banners with the member's records. */
export type GemPeriod = { banners: GemBanner[] };

export type GemResult = {
  carriedIn: number;
  /** Carried-in and own mileage tickets used in this period. */
  ticketsUsed: number;
  mileageEarned: number;
  /** Unused tickets that go to the next period. */
  carriedOut: number;
  /** Unused tickets with no later period to go to. */
  leftTickets: number;
  paidPulls: number;
  gems: number;
  /** The other-ticket and free pulls were more than the pulls left to pay: paid shown as 0. */
  paidBelowZero: boolean;
};

/** [periods] in order (start, then ID); [carriedIn] tickets come into the first. */
export function periodGems(periods: GemPeriod[], carriedIn = 0): GemResult[] {
  let carry = carriedIn;
  return periods.map((period, index) => {
    const result = periodResult(period, carry, index === periods.length - 1);
    carry = result.carriedOut;
    return result;
  });
}

/** One period (plan 5.3): carried tickets on the first full blocks of 10, then the period's own. */
function periodResult(period: GemPeriod, carriedIn: number, last: boolean): GemResult {
  const sum = (part: (banner: GemBanner) => number) =>
    period.banners.reduce((total, banner) => total + part(banner), 0);
  const pulls = sum((banner) => banner.pulls);
  const carriedUsed = Math.min(carriedIn, Math.floor(pulls / TICKET_PULLS));
  const earned = MILEAGE_TICKETS.filter((t) => t <= pulls).length;
  const ownUsed = MILEAGE_TICKETS.filter((t) => t + TICKET_PULLS <= pulls).length;
  const used = carriedUsed + ownUsed;
  const unused = carriedIn - carriedUsed + earned - ownUsed;
  const carriedOut = CARRY_TICKETS && !last ? unused : 0;
  const paid =
    pulls - TICKET_PULLS * used - sum((banner) => banner.otherTicketPulls + banner.freePulls);
  const paidPulls = Math.max(paid, 0);
  return {
    carriedIn,
    ticketsUsed: used,
    mileageEarned: earned,
    carriedOut,
    leftTickets: unused - carriedOut,
    paidPulls,
    gems: paidPulls * GEMS_PER_PULL,
    paidBelowZero: paid < 0,
  };
}

/** A period's 청휘석, ticket and free pulls as the member typed them; need not add up to the pulls. */
export type GemSplit = { gemPulls: number; ticketPulls: number; freePulls: number };

/**
 * [periodGems] with the member's own splits (server RecruitmentSplits.kt; plan 5.7 P2): an
 * overridden period takes the tickets carried into it and passes none on. [computed] is the rule's
 * result either way; where [split] is set it replaces the computed one.
 */
export function periodSplits(
  periods: (GemPeriod & { split: GemSplit | null })[],
): { computed: GemResult; split: GemSplit | null }[] {
  const results: { computed: GemResult; split: GemSplit | null }[] = [];
  let start = 0;
  periods.forEach((period, index) => {
    // A run of periods ends at an overridden one, which takes the carry and passes none on.
    if (period.split === null && index < periods.length - 1) return;
    const run = periods.slice(start, index + 1);
    periodGems(run).forEach((computed, at) => {
      results.push({ computed, split: run[at].split });
    });
    start = index + 1;
  });
  return results;
}
