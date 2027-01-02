import type {
  PickupGroup,
  PickupGroupFigures,
  PickupRates,
  PickupRun,
  PickupRunStudent,
  RankingPickups,
} from './api';
import { ARMOR_TYPE_LABELS } from './labels';
import { dateText } from './tactic/format';

// 모집 추천 (spec 4.1; design standard 106; recruitment guide plan 4 and 5): what the page draws from
// `GET /ranking-stats/pickups` for one group. The server decides the verdicts; this file picks and
// words them. Pure.

export const GROUPS: readonly PickupGroup[] = ['top1000', 'platinum', 'lunatic', 'tormentUp'];

/** The group's words in the rule line and the plate (106.2); LUNATIC and TORMENT as game words there. */
export const GROUP_WORDS: Record<PickupGroup, string> = {
  top1000: '1,000위 안',
  platinum: '플래티넘 안',
  lunatic: 'LUNATIC',
  tormentUp: 'TORMENT 이상',
};

/**
 * `?group=`: one of the four, else the default: 플래티넘 안 once it is stored, TORMENT 이상 until then
 * (106.2). An unknown value opens the default.
 */
export function parseGroup(value: string | null, stored: readonly PickupGroup[]): PickupGroup {
  const named = GROUPS.find((group) => group === value);
  if (named) return named;
  return stored.includes('platinum') ? 'platinum' : 'tormentUp';
}

export function figuresOf(student: PickupRunStudent, group: PickupGroup): PickupGroupFigures {
  const found = student.groups.find((each) => each.group === group);
  if (!found) throw new Error(`the answer has no ${group}`);
  return found;
}

/** A share as the page writes it (106.3): one decimal, 「<0.1%」 above 0 and under 0.05%. */
export function shareText(fraction: number): string {
  if (fraction > 0 && fraction < 0.0005) return '<0.1%';
  return `${(Math.round(fraction * 1000) / 10).toFixed(1)}%`;
}

/** What a screen reader hears for [shareText]: 「0.1% 미만」 for 「<0.1%」. */
export function shareSpoken(fraction: number): string {
  return fraction > 0 && fraction < 0.0005 ? '0.1% 미만' : shareText(fraction);
}

/** 「조력자 x%」 under a share, only from 5% (106.3); else null. */
export function assistText(rates: PickupRates): string | null {
  return rates.assistRate >= 0.05 ? `조력자 ${shareText(rates.assistRate)}` : null;
}

/** The best season's boss, a 대결전's type after it: 「KAITEN FX Mk.0 경장」. */
export function bestBoss(
  best: NonNullable<PickupGroupFigures['best']>,
  bossNames: ReadonlyMap<string, string>,
): string {
  const name = bossNames.get(best.bossKey) ?? best.bossKey;
  return best.armorType ? `${name} ${ARMOR_TYPE_LABELS[best.armorType]}` : name;
}

/**
 * The reason line of a recommended student (106.3), in its parts: passing in two seasons or more,
 * one sentence; in one, the boss and share, then 「17시즌 중 1시즌」, which takes its own line when narrow.
 */
export function reasonParts(
  figures: PickupGroupFigures,
  bossNames: ReadonlyMap<string, string>,
): { lead: string; seasons: string | null } {
  if (figures.halfSeasons >= 2 || !figures.best)
    return {
      lead: `${figures.seasons}시즌 중 ${figures.halfSeasons}시즌에서 절반 이상 쓰였어요`,
      seasons: null,
    };
  const share = shareText(figures.best.ownClears / figures.best.base);
  return {
    lead: `${bestBoss(figures.best, bossNames)}에서 ${share}`,
    seasons: `${figures.seasons}시즌 중 1시즌`,
  };
}

/** A first run shows one share, 「나온 뒤」 (106.3); its range is the coming one, else the year. */
export function isFirstRun(student: PickupRunStudent): boolean {
  return student.student.runType === 'first';
}

/** A pickup block: the run and its recommended students; a run without one is not drawn (106.3). */
export type PickupBlock = { run: PickupRun; students: PickupRunStudent[] };

/** One line of a folded list (106.4): the student once, with its fact. */
export type FoldedLine = { student: PickupRunStudent; fact: string };

export type GroupView = {
  /** The group counts as stored (106.2); else the page shows its no-data box. */
  stored: boolean;
  blocks: PickupBlock[];
  /** 「추천 N명」 and 「픽업 학생 N명」: a student in two runs counts once (plan 5). */
  recommended: number;
  students: number;
  few: FoldedLine[];
  below: FoldedLine[];
};

export function groupView(answer: RankingPickups, group: PickupGroup): GroupView {
  const recommended = new Set<number>();
  const seen = new Set<number>();
  const few: FoldedLine[] = [];
  const below: FoldedLine[] = [];
  const blocks: PickupBlock[] = [];
  for (const run of answer.pickups) {
    const passing = run.students.filter(
      (student) => figuresOf(student, group).verdict === 'recommended',
    );
    if (passing.length > 0) blocks.push({ run, students: passing });
    for (const student of run.students) {
      const id = student.student.id;
      if (seen.has(id)) continue;
      seen.add(id);
      const figures = figuresOf(student, group);
      if (figures.verdict === 'recommended') recommended.add(id);
      else if (figures.verdict === 'below')
        below.push({ student, fact: belowFact(figures, run.startsAt) });
      else
        few.push({
          student,
          fact: figures.seasons === 0 ? '자료 없음' : `시즌 ${figures.seasons}개`,
        });
    }
  }
  return {
    stored: answer.storedGroups.includes(group),
    blocks,
    recommended: recommended.size,
    students: seen.size,
    few,
    below,
  };
}

/** 「2027.02.02 · 가장 높은 시즌 12.3%」, or 「조력자로 많이 써요 · 본인 22.4%」 (106.4). */
function belowFact(figures: PickupGroupFigures, startsAt: string): string {
  const own = figures.best ? shareText(figures.best.ownClears / figures.best.base) : '0.0%';
  const fact = figures.mostlyBorrowed
    ? `조력자로 많이 써요 · 본인 ${own}`
    : `가장 높은 시즌 ${own}`;
  return `${dateText(startsAt)} · ${fact}`;
}

/** The rule line under the plate (106.2). */
export function ruleLine(group: PickupGroup): string {
  return `최근 1년 일본 시즌 가운데 한 번이라도 ${GROUP_WORDS[group]} 클리어의 절반 이상에 쓰인 학생(조력자 제외)`;
}

/** The count line (106.2): 「추천 14명, 픽업 학생 40명 중 · 일본 기록 2027.01.02까지」. */
export function countLine(view: GroupView, recordsUntil: string | null | undefined): string {
  const counts = `추천 ${view.recommended}명, 픽업 학생 ${view.students}명 중`;
  return recordsUntil ? `${counts} · 일본 기록 ${dateText(recordsUntil)}까지` : counts;
}

/** The student's detail on its 「총력전·대결전」 tab (106.3; the tab's value in studentDetail.ts). */
export function raidsTabHref(id: number): string {
  return `/students/${id}?tab=raids`;
}
