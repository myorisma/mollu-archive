import type { MyStudent } from './api';
import { offReason, type SpecForm, withStar } from './myStudents';
import { objectOf } from './tactic/particles';

// 내 학생's selection mode and compact popup (direction.md 84.4, 84.5): the picks, the words and
// the popup's star presses, apart from the screen so the tests reach them.

/** The picks by kind, each in pick order: the 미보유 to register and the 보유 to take out. */
export function splitPicks(
  picks: readonly number[],
  owned: ReadonlyMap<number, MyStudent>,
): { add: number[]; remove: number[] } {
  return {
    add: picks.filter((id) => !owned.has(id)),
    remove: picks.filter((id) => owned.has(id)),
  };
}

/** 「보이는 학생 모두 선택」: [picks] and then every shown card not picked yet. */
export function withShown(picks: readonly number[], shown: readonly number[]): number[] {
  const have = new Set(picks);
  return [...picks, ...shown.filter((id) => !have.has(id))];
}

/** The bar's count: 「6명 선택 · 미보유 4 · 보유 2」, a kind with none left out. */
export function pickLine(add: number, remove: number): string {
  return [`${add + remove}명 선택`, add > 0 && `미보유 ${add}`, remove > 0 && `보유 ${remove}`]
    .filter(Boolean)
    .join(' · ');
}

/** The done toast of a final. */
export function doneLine(added: number, removed: number): string {
  if (removed === 0) return `${added}명을 보유로 등록했습니다.`;
  if (added === 0) return `${removed}명을 내 학생에서 뺐습니다.`;
  return `${added}명을 등록하고 ${removed}명을 뺐습니다.`;
}

/** The remove confirm's title: one student by name, more by count. */
export function removeTitle(names: readonly string[]): string {
  const who = names.length === 1 ? objectOf(names[0]) : `${names.length}명을`;
  return `${who} 내 학생에서 뺄까요?`;
}

const NAMES_SHOWN = 5;

/** The remove confirm's sentence: the first five names, then 「외 n명」. */
export function removeBody(names: readonly string[]): string {
  const rest = names.length - NAMES_SHOWN;
  const listed = names.slice(0, NAMES_SHOWN).join(', ') + (rest > 0 ? ` 외 ${rest}명` : '');
  return `${listed}의 레벨·스킬·장비 같은 성장 값도 함께 지워집니다. 되돌릴 수 없습니다.`;
}

const weaponOf = (form: SpecForm) => (form.star.startsWith('w') ? Number(form.star.slice(1)) : 0);
const atFive = (form: SpecForm) => form.star === '5' || form.star.startsWith('w');

/** [next] with 전무 레벨 emptied when the press took 전무's star away; a stored one is kept otherwise. */
function withWeaponLevel(before: SpecForm, next: SpecForm): SpecForm {
  return weaponOf(before) > 0 && weaponOf(next) === 0
    ? { ...next, texts: { ...next.texts, weaponLevel: '' } }
    : next;
}

/** The nth gold star pressed: ★n; ★5 pressed at ★5 keeps 전무. */
export function starPress(form: SpecForm, star: number): SpecForm {
  if (star === 5 && atFive(form)) return form;
  return withWeaponLevel(form, withStar(form, String(star)));
}

/** The nth blue star pressed (only at ★5): 전무 ★n; the set one lowers by one, ★1 clears. */
export function weaponPress(form: SpecForm, weapon: number): SpecForm {
  if (!atFive(form)) return form;
  const next = weaponOf(form) === weapon ? weapon - 1 : weapon;
  return withWeaponLevel(form, { ...form, star: next === 0 ? '5' : `w${next}` });
}

/** Why 전무 레벨 is off in the popup: under ★5, or 전무 without a star. */
export function weaponOff(form: SpecForm): string | null {
  return (
    offReason(form, 'weaponLevel', true) ??
    (weaponOf(form) === 0 ? '전무 ★1부터 입력할 수 있습니다.' : null)
  );
}
