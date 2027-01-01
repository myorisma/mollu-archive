import type { Block, Member, Party, Step, TacticContent } from '../../api';
import { partyName, timingText } from '../format';

// The editor's undo and redo (direction.md 29.8): a history of whole contents over the document
// (steps, members, growth, start skills, cover fields). The content is immutable, so an entry holds
// the content before and after as references; 100 entries of a 300-card tactic cost little.

/** How many entries the history keeps (direction.md 29.8). */
export const HISTORY_DEPTH = 100;

/** Typing in one field joins the entry before it unless it paused this long (direction.md 29.8). */
export const TYPING_PAUSE_MS = 1000;

/** Where an edit happened: the party it touched and the step in it, for the undo to go back to. */
export type EditPlace = { party: number | null; stepId: string | null };

/** One edit of the history: one press, one drop, one field visit of typing. */
export type HistoryEntry = EditPlace & {
  before: TacticContent;
  after: TacticContent;
  /** What it did, as the status line says it: "EX 에이미 추가 (03:10.000 카드)". */
  label: string;
  /**
   * The text field visit the edit came from. Edits of the same visit join into one entry: within
   * [TYPING_PAUSE_MS] of the last one, or for as long as the visit lasts when [untilBlur].
   */
  typing: { visit: number; untilBlur: boolean } | null;
  /** When the entry last changed, in ms. */
  at: number;
};

/** What [EditHistory.record] needs besides the two contents. */
export type RecordedEdit = EditPlace & {
  label: string;
  typing: HistoryEntry['typing'];
  at: number;
};

/**
 * The past and the future of the document's edits. Recording an edit drops the future; undo moves
 * the last past entry to the future, redo moves it back. The editor clears it when its content is
 * replaced ("이어서 편집", "버리기", a reload); a save keeps it.
 */
export class EditHistory {
  private past: HistoryEntry[] = [];
  private future: HistoryEntry[] = [];
  /** No later edit may join the last entry: set after an undo or a redo. */
  private sealed = false;

  get canUndo(): boolean {
    return this.past.length > 0;
  }

  get canRedo(): boolean {
    return this.future.length > 0;
  }

  /** The number of entries that can be undone (for the tests). */
  get depth(): number {
    return this.past.length;
  }

  /** Records one edit; one that changed nothing is left out. */
  record(before: TacticContent, after: TacticContent, edit: RecordedEdit): void {
    if (before === after) return;
    const last = this.past.at(-1);
    if (last && !this.sealed && joins(last, edit)) {
      // The joined entry keeps its first content and label: "제목 수정" for a whole visit.
      const joined = { ...last, after, at: edit.at };
      this.past[this.past.length - 1] = joined;
      this.future = [];
      return;
    }
    this.sealed = false;
    this.past.push({ ...edit, before, after });
    if (this.past.length > HISTORY_DEPTH) this.past.shift();
    this.future = [];
  }

  /** Takes the last edit back: its entry, whose [before] is the content to show. */
  undo(): HistoryEntry | null {
    const entry = this.past.pop();
    if (!entry) return null;
    this.future.push(entry);
    this.sealed = true;
    return entry;
  }

  /** Does the last undone edit again: its entry, whose [after] is the content to show. */
  redo(): HistoryEntry | null {
    const entry = this.future.pop();
    if (!entry) return null;
    this.past.push(entry);
    this.sealed = true;
    return entry;
  }

  /** The next edit starts an entry of its own, even in the same field visit. */
  seal(): void {
    this.sealed = true;
  }

  clear(): void {
    this.past = [];
    this.future = [];
    this.sealed = false;
  }
}

function joins(last: HistoryEntry, edit: RecordedEdit): boolean {
  if (last.typing === null || edit.typing === null) return false;
  if (last.typing.visit !== edit.typing.visit) return false;
  return edit.typing.untilBlur || edit.at - last.at < TYPING_PAUSE_MS;
}

// ---- what an edit did ----

/** The words [describeEdit] needs from the screen: a block's name ("EX 에이미"). */
export type EditWords = {
  block: (block: Block) => string;
  student: (studentId: number) => string;
};

/** A card's words: "03:10.000 카드", "시점 없는 카드" (as StepsEditor's cardWords). */
function cardName(step: Step): string {
  if (step.kind === 'divider') return step.label ? `구분선 ${step.label}` : '구분선';
  const shown = timingText(step.timing);
  return shown === null ? '시점 없는 카드' : `${shown} 카드`;
}

const COVER_WORDS: Partial<Record<keyof TacticContent, string>> = {
  title: '제목 수정',
  description: '설명 수정',
  videoUrl: '참고 영상 수정',
  score: '점수 수정',
  seasonId: '시즌 수정',
};

const BOSS_FIELDS: readonly (keyof TacticContent)[] = [
  'bossKey',
  'content',
  'terrain',
  'armorType',
  'difficulty',
];

/**
 * What changed from [before] to [after], in the status line's words, and where: the party and the
 * step the undo goes back to. It reads the two trees, so every edit gets a label without its
 * caller naming one; the first difference found names it.
 */
export function describeEdit(
  before: TacticContent,
  after: TacticContent,
  words: EditWords,
): EditPlace & { label: string } {
  const none = { party: null, stepId: null };
  const was = before.document.parties;
  const now = after.document.parties;
  if (was.length < now.length) {
    return { label: '파티 추가', party: now.length - 1, stepId: null };
  }
  if (was.length > now.length) {
    const at = was.findIndex((party, index) => now[index] !== party);
    const index = at < 0 ? was.length - 1 : at;
    // The undo shows the party brought back; a redo, the one now at its place (or the last).
    return { label: `파티 삭제 (${partyName(was[index], index)})`, party: index, stepId: null };
  }
  const index = now.findIndex((party, at) => party !== was[at]);
  if (index >= 0) {
    const found = describeParty(was[index], now[index], index, words);
    if (found) return { ...found, party: index };
  }
  for (const field of BOSS_FIELDS) {
    if (before[field] !== after[field]) return { label: '보스 조건 수정', ...none };
  }
  for (const [field, label] of Object.entries(COVER_WORDS)) {
    const key = field as keyof TacticContent;
    if ((before[key] ?? null) !== (after[key] ?? null)) return { label, ...none };
  }
  return { label: '편집', ...none };
}

function describeParty(
  was: Party,
  now: Party,
  index: number,
  words: EditWords,
): { label: string; stepId: string | null } | null {
  if (was.steps !== now.steps) {
    const found = describeSteps(was.steps, now.steps, words);
    if (found) return found;
  }
  if (was.members !== now.members) {
    return { label: describeMembers(was.members, now.members, words), stepId: null };
  }
  if (was.startSkills !== now.startSkills) return { label: '시작 스킬 수정', stepId: null };
  if (was.startHp !== now.startHp) return { label: '시작 체력 수정', stepId: null };
  if ((was.clearTime ?? null) !== (now.clearTime ?? null)) {
    return { label: '클리어 시간 수정', stepId: null };
  }
  if ((was.name ?? '') !== (now.name ?? '')) {
    return { label: `파티 이름 수정 (${partyName(now, index)})`, stepId: null };
  }
  return null;
}

function describeMembers(was: readonly Member[], now: readonly Member[], words: EditWords): string {
  const bySlot = (list: readonly Member[]) => new Map(list.map((member) => [member.slot, member]));
  const before = bySlot(was);
  const after = bySlot(now);
  const slots = new Set([...before.keys(), ...after.keys()]);
  const changes: string[] = [];
  for (const slot of slots) {
    const old = before.get(slot);
    const next = after.get(slot);
    if (old === next) continue;
    if (!old && next) changes.push(`${words.student(next.studentId)} 편성`);
    else if (old && !next) changes.push(`${words.student(old.studentId)} 빼기`);
    else if (old && next) {
      const name = words.student(next.studentId);
      if (old.studentId !== next.studentId) changes.push(`${name} 편성`);
      else if (Boolean(old.perfect) !== Boolean(next.perfect)) {
        changes.push(`${name} 퍼펙트 적용 ${next.perfect ? '켜기' : '끄기'}`);
      } else if (old.assist !== next.assist) changes.push(`${name} 조력자 수정`);
      else changes.push(`${name} 성장 수정`);
    }
  }
  return changes.length === 1 ? changes[0] : '편성 수정';
}

function describeSteps(
  was: readonly Step[],
  now: readonly Step[],
  words: EditWords,
): { label: string; stepId: string | null } | null {
  const ids = new Set(was.map((step) => step.id));
  if (now.length > was.length) {
    const added = now.find((step) => !ids.has(step.id));
    if (added) {
      return {
        label: added.kind === 'card' ? '카드 추가' : '구분선 추가',
        stepId: added.id,
      };
    }
  }
  if (now.length < was.length) {
    const kept = new Set(now.map((step) => step.id));
    const removed = was.find((step) => !kept.has(step.id));
    if (removed) {
      return {
        label: removed.kind === 'card' ? `카드 삭제 (${cardName(removed)})` : '구분선 삭제',
        stepId: removed.id,
      };
    }
  }
  const moved = now.findIndex((step, at) => step.id !== was[at]?.id);
  if (moved >= 0) {
    const step = now[moved];
    // The step that moved is the one out of its old place by more than the shift of the others.
    const from = was.findIndex((each) => each.id === step.id);
    const which = Math.abs(from - moved) > 1 ? step : (was[moved] ?? step);
    return {
      label: which.kind === 'card' ? `카드 옮기기 (${cardName(which)})` : '구분선 옮기기',
      stepId: which.id,
    };
  }
  const changed = now.filter((step, at) => step !== was[at]);
  if (changed.length === 2) {
    // A block that went from one card to another.
    const [first, second] = changed.map((step) => [
      was.find((each) => each.id === step.id),
      step,
    ]) as [Step, Step][];
    const into = [first, second].find(
      ([old, next]) =>
        old.kind === 'card' && next.kind === 'card' && next.blocks.length > old.blocks.length,
    );
    if (into) {
      const [old, next] = into as [Step & { kind: 'card' }, Step & { kind: 'card' }];
      const oldIds = new Set(old.blocks.map((block) => block.id));
      const block = next.blocks.find((each) => !oldIds.has(each.id));
      if (block) {
        return {
          label: `${words.block(block)} 옮기기 (${cardName(next)})`,
          stepId: next.id,
        };
      }
    }
  }
  const at = now.findIndex((step, index) => step !== was[index]);
  if (at < 0) return null;
  return { label: describeStep(was[at], now[at], words), stepId: now[at].id };
}

function describeStep(was: Step, now: Step, words: EditWords): string {
  if (was.kind === 'divider' || now.kind === 'divider') return '구분선 이름 수정';
  const card = cardName(now);
  if (now.blocks.length > was.blocks.length) {
    const ids = new Set(was.blocks.map((block) => block.id));
    const added = now.blocks.find((block) => !ids.has(block.id));
    if (added) return `${words.block(added)} 추가 (${card})`;
  }
  if (now.blocks.length < was.blocks.length) {
    const ids = new Set(now.blocks.map((block) => block.id));
    const removed = was.blocks.find((block) => !ids.has(block.id));
    if (removed) return `${words.block(removed)} 삭제 (${card})`;
  }
  if (was.blocks !== now.blocks) {
    const at = now.blocks.findIndex((block, index) => block.id !== was.blocks[index]?.id);
    if (at >= 0) return `${words.block(now.blocks[at])} 옮기기 (${card})`;
    const changed = now.blocks.find((block, index) => block !== was.blocks[index]);
    if (changed) {
      const old = was.blocks.find((block) => block.id === changed.id);
      const label =
        old?.type === 'custom' && changed.type === 'custom' && old.label !== changed.label
          ? '내용 수정'
          : '대상 수정';
      return `${words.block(changed)} ${label} (${card})`;
    }
  }
  if (was.timing !== now.timing) return `시점 수정 (${card})`;
  if ((was.picture?.id ?? null) !== (now.picture?.id ?? null)) {
    const what = !now.picture ? '그림 지우기' : was.picture ? '그림 바꾸기' : '그림 등록';
    return `${what} (${card})`;
  }
  return `메모 수정 (${card})`;
}
