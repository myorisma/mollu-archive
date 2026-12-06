import type { TacticContent, TacticError, Visibility } from '../api';

// The share window (plan step 11, section 3.4; direction.md 5.10 "공유 창").

/** The three ranges in the window's order, with their names and what they mean. */
export const VISIBILITIES: readonly { value: Visibility; name: string; description: string }[] = [
  { value: 'private', name: '비공개', description: '나만 봅니다.' },
  {
    value: 'link',
    name: '링크 공유',
    description: '링크를 아는 사람만 봅니다. 택틱 목록에는 나오지 않습니다.',
  },
  { value: 'public', name: '전체 공개', description: '누구나 봅니다. 택틱 목록과 홈에 나옵니다.' },
];

export function visibilityName(visibility: Visibility): string {
  return VISIBILITIES.find((each) => each.value === visibility)?.name ?? visibility;
}

/** The done line after a change: "전체 공개로 바꿨습니다." */
export function changedText(visibility: Visibility): string {
  return `${visibilityName(visibility)}로 바꿨습니다.`;
}

/** What the saved content lacks for a range other than private (spec 6.5). */
export type PublishBlockers = { title: boolean; students: boolean };

const NONE: PublishBlockers = { title: false, students: false };

/**
 * What [content] lacks: a title (not blank) and a party with a student. The server checks the
 * saved content the same way (`publishConditionErrors`), so the window can turn the rows off first.
 */
export function publishBlockers(content: TacticContent): PublishBlockers {
  return {
    title: content.title.trim() === '',
    students: !content.document.parties.some((party) => party.members.length > 0),
  };
}

/**
 * What a 400's `publishConditionUnmet` said is missing, by its paths (plan 3.1: the save's own,
 * `/tactic/title` and `/tactic/document/parties`). Null when it said neither.
 */
export function blockersOf(errors: readonly TacticError[]): PublishBlockers | null {
  const unmet = errors.filter((error) => error.reason === 'publishConditionUnmet');
  if (unmet.length === 0) return null;
  const title = unmet.some((error) => error.path === '/tactic/title');
  const students = unmet.some((error) => error.path.startsWith('/tactic/document'));
  // A path the screen does not know still says that the content is short of something.
  return title || students ? { title, students } : { title: true, students: true };
}

/** Both at once: what either says is missing. */
export function joinBlockers(a: PublishBlockers, b: PublishBlockers | null): PublishBlockers {
  if (!b) return a;
  return { title: a.title || b.title, students: a.students || b.students };
}

const SCOPE: Record<Exclude<Visibility, 'private'>, string> = {
  link: '링크로 공유하려면',
  public: '전체 공개하려면',
};

/**
 * Why [visibility]'s row is off, or null when it is not: private never is, and the others need
 * what [blockers] says is missing (direction.md 5.10, worded by the server's two paths).
 */
export function blockedReason(
  visibility: Visibility,
  blockers: PublishBlockers = NONE,
): string | null {
  if (visibility === 'private') return null;
  const needs =
    blockers.title && blockers.students
      ? '제목을 쓰고 학생을 한 명 이상 편성해'
      : blockers.title
        ? '제목을 써서'
        : blockers.students
          ? '학생을 한 명 이상 편성해'
          : null;
  return needs ? `${SCOPE[visibility]} ${needs} 저장하세요.` : null;
}

/** The tactic's address as the person hands it on. */
export function tacticLink(publicId: string, origin = window.location.origin): string {
  return `${origin}/tactics/${encodeURIComponent(publicId)}`;
}
