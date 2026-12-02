import { type ReactNode, useId, useSyncExternalStore } from 'react';
import type { MemberSpec } from '../../api';
import { TACTIC_LIMITS } from '../../tactic/limits';
import type { NamedStudent } from '../../tactic/names';
import { readSpec } from '../../tactic/spec';
import { splitStudentName } from '../../tactic/studentName';
import { useFace } from '../StudentFace';

// The formation card of the editor's party board and the read screen's party line (plan 3.2b,
// direction.md 5.8 "편성 카드"): the in-game card, leaning 10°, with the student's face icon on a
// ground of the attack type's color. Game pictures for the stars, the role and the assist badge
// are not there yet, so CSS shapes and letters draw them.

/** How long one of the star and the unique weapon's star shows before the other (plan 3.2b). */
export const TURN_MS = 1200;

const REDUCE = '(prefers-reduced-motion: reduce)';

let weaponTurn = false;
const turnListeners = new Set<() => void>();
let turnTimer: ReturnType<typeof setInterval> | null = null;

/** One clock for every card on the page, so that their stars turn together, as in the game. */
function subscribeTurn(listener: () => void) {
  turnListeners.add(listener);
  if (turnTimer === null) {
    turnTimer = setInterval(() => {
      weaponTurn = !weaponTurn;
      for (const each of turnListeners) each();
    }, TURN_MS);
  }
  return () => {
    turnListeners.delete(listener);
    if (turnListeners.size === 0 && turnTimer !== null) {
      clearInterval(turnTimer);
      turnTimer = null;
    }
  };
}

function subscribeMotion(listener: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(REDUCE);
  media.addEventListener('change', listener);
  return () => media.removeEventListener('change', listener);
}

/** Whether the person asked for less motion. jsdom has no matchMedia: then motion is fine. */
function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(REDUCE).matches;
}

/**
 * Which of a card's stars shows now: they take turns every [TURN_MS] (0.2s fade in CSS), or both
 * stand side by side with reduced motion (WCAG 2.2.2: nothing moves by itself then).
 */
function useStarTurn(both: boolean): 'star' | 'weapon' | 'both' {
  const reduced = useSyncExternalStore(subscribeMotion, reducedMotion, () => false);
  const turning = both && !reduced;
  const weapon = useSyncExternalStore(
    turning ? subscribeTurn : subscribeMotion,
    () => (turning ? weaponTurn : false),
    () => false,
  );
  if (both && reduced) return 'both';
  return weapon ? 'weapon' : 'star';
}

/** The role box's letters until the game's role icons come: "탱", "딜", "힐", "서", "TS". */
const ROLE_LETTERS: Record<NonNullable<NamedStudent['tacticRole']>, string> = {
  tanker: '탱',
  dealer: '딜',
  healer: '힐',
  supporter: '서',
  vehicle: 'TS',
};

/** The start order's two parts: 1 to 3 in hand (yellow glow), the rest after (sky glow). */
export function pickClass(pick: number | null): string {
  if (pick === null) return '';
  return pick < TACTIC_LIMITS.START_SKILLS_IN_HAND ? 'is-hand' : 'is-next';
}

/** "2번째, 시작할 때 손에": a picked card's place in the start order, for the screen reader. */
export function pickText(pick: number): string {
  const part = pick < TACTIC_LIMITS.START_SKILLS_IN_HAND ? '시작할 때 손에' : '다음 순서';
  return `${pick + 1}번째, ${part}`;
}

/** "4성, 전무 2성": both stars always, whichever is drawn now (plan 3.2b). */
export function starsText(spec: MemberSpec | null | undefined): string {
  const star = readSpec(spec, 'star');
  const weapon = readSpec(spec, 'weaponStar');
  const words: string[] = [];
  if (star !== undefined) words.push(`${star}성`);
  if (weapon !== undefined) words.push(`전무 ${weapon}성`);
  return words.join(', ');
}

/** The card's picture: the ground, the face (or the name where there is none) and the band. */
function CardFace({ student, children }: { student: NamedStudent; children?: ReactNode }) {
  const face = useFace(student.imageUrl);
  return (
    <span className="fcard-card">
      <span className="fcard-win" aria-hidden="true">
        {face.src === null ? (
          <span className="fcard-noface">{splitStudentName(student.name)[0]}</span>
        ) : (
          <img className="fcard-face" src={face.src} alt="" loading="lazy" onError={face.fail} />
        )}
      </span>
      {children}
    </span>
  );
}

function Stars({ spec }: { spec: MemberSpec | null | undefined }) {
  const star = readSpec(spec, 'star');
  const weapon = readSpec(spec, 'weaponStar');
  const turn = useStarTurn(star !== undefined && weapon !== undefined);
  if (star === undefined && weapon === undefined) return null;
  const shown = star === undefined ? 'weapon' : weapon === undefined ? 'star' : turn;
  return (
    <span className="fcard-stars" data-shown={shown} aria-hidden="true">
      {star !== undefined && (
        <span className="fcard-star is-star">
          <span className="fcard-digit slant">{star}</span>
        </span>
      )}
      {weapon !== undefined && (
        <span className="fcard-star is-weapon">
          <span className="fcard-digit slant">{weapon}</span>
        </span>
      )}
    </span>
  );
}

/** What pressing a card does in the editor: its name, state and description, and the press. */
export type CardPress = {
  label: string;
  pressed?: boolean;
  describedBy?: string;
  focusKey: string;
  onPress: () => void;
};

/**
 * A member's formation card. In the editor one button covers the picture ([press]: remove, or
 * pick for the start skills); the name lines under it are not part of it, so the form button
 * ([form]) is never inside it. On the read screen nothing is pressed and [form] is the form mark. [pick] is
 * the member's place in the start order, which gives the glow (1 to 3 yellow, 4 and 5 sky).
 * [target] marks the slot the editor's add panel puts the next student in (plan 3.2c).
 */
export function FormationCard({
  student,
  spec,
  assist,
  pick,
  press,
  form,
  target = false,
}: {
  student: NamedStudent;
  spec?: MemberSpec | null;
  assist: boolean;
  pick: number | null;
  press?: CardPress;
  form?: ReactNode;
  target?: boolean;
}) {
  const infoId = useId();
  const [base, variant] = splitStudentName(student.name);
  const stars = starsText(spec);
  // The read screen's assist badge is a picture with its own name; a button's inside is not read.
  const info = [assist && press ? '조력자' : '', stars].filter(Boolean).join(', ');
  const classes = ['fcard', pickClass(pick), form ? 'has-form' : '', target ? 'is-target' : '']
    .filter(Boolean)
    .join(' ');
  const face = (
    <CardFace student={student}>
      <Stars spec={spec} />
      {student.tacticRole && (
        <span className="fcard-role" aria-hidden="true">
          {ROLE_LETTERS[student.tacticRole]}
        </span>
      )}
      {assist &&
        // Said in the card's description in the editor, as a picture of its own on the read screen.
        (press ? (
          <span className="fcard-assist" aria-hidden="true">
            A
          </span>
        ) : (
          <span className="fcard-assist" role="img" aria-label="조력자">
            <span aria-hidden="true">A</span>
          </span>
        ))}
    </CardFace>
  );
  return (
    <div className={classes} data-type={student.attackType ?? undefined}>
      <div className="fcard-press">
        {press && (
          // An empty button laid over the picture: the letters drawn on the card (stars, role,
          // a name in place of a face) are not its visible words, so its name can say what it does
          // (WCAG 2.5.3).
          <button
            type="button"
            className="fcard-hit"
            data-focus={press.focusKey}
            aria-label={press.label}
            aria-pressed={press.pressed}
            aria-describedby={
              [info ? infoId : '', press.describedBy ?? ''].join(' ').trim() || undefined
            }
            onClick={press.onPress}
          />
        )}
        {face}
      </div>
      <p className="fcard-label">
        <span className="fcard-base">{base}</span>
        {variant !== undefined && <span className="fcard-variant">{variant.slice(1, -1)}</span>}
        {form && <span className="fcard-form">{form}</span>}
        {info && (
          <span id={infoId} className="visually-hidden">
            {press ? info : `, ${info}`}
          </span>
        )}
      </p>
    </div>
  );
}

/** The form mark's picture: the white plate, the yellow icon ground and "n번" (plan 3.2b). */
export function FormPlate({ formNo }: { formNo: number | null }) {
  return (
    <span className="form-plate" aria-hidden="true">
      <span className="form-icon" />
      <span className="form-no">{formNo === null ? '폼' : `${formNo}번`}</span>
    </span>
  );
}

/** The read screen's form mark: the plate, not pressed, read as "폼 2번" after the name (3.5). */
export function FormMark({ formNo }: { formNo: number }) {
  return (
    <span className="form-mark">
      <FormPlate formNo={formNo} />
      <span className="visually-hidden">, 폼 {formNo}번</span>
    </span>
  );
}

/**
 * A card of the "선택된 스킬 카드" row: the ground, the face and the attack type's band, with the
 * glow of its place, and nothing else (plan 3.4b, 3.5).
 */
export function MiniCard({ student, pick }: { student: NamedStudent; pick: number }) {
  return (
    <span
      className={`fcard fcard-mini ${pickClass(pick)}`}
      data-type={student.attackType ?? undefined}
    >
      <CardFace student={student} />
    </span>
  );
}

/** An empty place of the "선택된 스킬 카드" row: an unfilled box with "EMPTY", not pressed. */
export function SkillEmpty() {
  return (
    <span className="fcard-mini skill-empty">
      <span className="skill-empty-box" aria-hidden="true" lang="en">
        EMPTY
      </span>
      <span className="visually-hidden">시작 스킬 빈 자리</span>
    </span>
  );
}

/**
 * The read screen's "선택된 스킬 카드" row (plan 3.5): the start order from the left, then its empty
 * places, and "n/5" in the band. Not dragged here.
 */
export function SkillRowRead({
  startSkills,
  student,
}: {
  startSkills: readonly number[];
  student: (id: number) => NamedStudent;
}) {
  const headId = useId();
  const empty = Math.max(0, TACTIC_LIMITS.START_SKILLS - startSkills.length);
  return (
    <div className="skill-area">
      <div className="skill-band-row">
        <p id={headId} className="skill-band">
          <span>
            선택된 스킬 카드 · {startSkills.length}/{TACTIC_LIMITS.START_SKILLS}
          </span>
        </p>
      </div>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ol className="skill-row" role="list" aria-labelledby={headId}>
        {startSkills.map((id, at) => {
          const named = student(id);
          return (
            // A document saved before step 8 may start with one student twice.
            // biome-ignore lint/suspicious/noArrayIndexKey: the order is the key
            <li key={at}>
              <MiniCard student={named} pick={at} />
              <span className="visually-hidden">
                {at + 1}번 {named.label}
              </span>
            </li>
          );
        })}
        {Array.from({ length: empty }, (_, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: empty places have no other key
          <li key={`empty-${at}`}>
            <SkillEmpty />
          </li>
        ))}
      </ol>
    </div>
  );
}
