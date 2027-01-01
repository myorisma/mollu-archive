import { type CSSProperties, type ReactNode, useId } from 'react';
import { Link } from 'react-router';
import type { MemberSpec } from '../../api';
import { TACTIC_LIMITS } from '../../tactic/limits';
import type { NamedStudent } from '../../tactic/names';
import { readSpec } from '../../tactic/spec';
import { splitStudentName } from '../../tactic/studentName';
import { maskStyle, useIcons } from '../GameIcons';
import { useFace, usePicture } from '../StudentFace';

// The formation card of the editor's party board and the read screen's party line (plan 3.2b,
// direction.md 5.8 "편성 카드"): the in-game card, leaning 10°, with the student's face icon on the
// game's pale sky ground, the same for every attack type (the type colors the frame and the band).
// The ground, the star, its digit, the role tab and its icon, and the
// assist badge are game UI pictures from `GET /icons` (direction.md 27 "Pictures and fallbacks");
// while one has no address or fails to load, a CSS shape or letters draw that part instead.

/** The role box's letters: drawn when the role icon is missing, else only in the hidden text. */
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

/**
 * The one star a card shows (direction.md 5.8): the unique weapon's star when there is one (1 and
 * up), else the student's star. Nothing turns by itself.
 */
export function shownStar(
  spec: MemberSpec | null | undefined,
): { kind: 'star' | 'weapon'; value: number } | null {
  const weapon = readSpec(spec, 'weaponStar');
  if (weapon !== undefined && weapon >= 1) return { kind: 'weapon', value: weapon };
  const star = readSpec(spec, 'star');
  return star === undefined ? null : { kind: 'star', value: star };
}

/** "5성, 전무 4성": both stars for the screen reader, though the card draws one (plan 3.2b). */
export function starsText(spec: MemberSpec | null | undefined): string {
  const star = readSpec(spec, 'star');
  const weapon = readSpec(spec, 'weaponStar');
  const words: string[] = [];
  if (star !== undefined) words.push(`${star}성`);
  if (weapon !== undefined) words.push(`전무 ${weapon}성`);
  return words.join(', ');
}

/** The ground picture's address for the window's --card-ground (escaped as maskStyle does). */
function groundStyle(url: string): CSSProperties {
  return { '--card-ground': `url(${JSON.stringify(url)})` } as CSSProperties;
}

/**
 * The card's picture: the ground, the face (or the name where there is none) and the band. [over]
 * goes on a layer over the card that is not clipped, for what hangs over its edge.
 */
function CardFace({
  student,
  children,
  over,
}: {
  student: NamedStudent;
  children?: ReactNode;
  over?: ReactNode;
}) {
  const face = useFace(student.imageUrl);
  const ground = usePicture(useIcons()?.card?.ground, 'background');
  return (
    <>
      <span className="fcard-card">
        <span
          className={ground ? 'fcard-win has-ground' : 'fcard-win'}
          style={ground ? groundStyle(ground) : undefined}
          aria-hidden="true"
        >
          {face.src === null ? (
            <span className="fcard-noface">
              <span>{splitStudentName(student.name)[0]}</span>
            </span>
          ) : (
            <img className="fcard-face" src={face.src} alt="" loading="lazy" onError={face.fail} />
          )}
        </span>
        {children}
      </span>
      {over && <span className="fcard-over">{over}</span>}
    </>
  );
}

/**
 * Where digit [value] sits on the digit sheet (direction.md 27): 0 to 4 on the top row, 5 to 9 on
 * the bottom one, in equal cells. The sheet is a mask five cells wide and two high (500% by 200% of
 * the box), so a percentage position moves it by whole cells: x = column × 25%, y = row × 100%
 * (p% puts the sheet's p% point on the box's p% point). Null for anything but one digit.
 */
export function digitCell(value: number): { x: string; y: string } | null {
  if (!Number.isInteger(value) || value < 0 || value > 9) return null;
  return { x: `${(value % 5) * 25}%`, y: value < 5 ? '0%' : '100%' };
}

/**
 * The card's one star, bottom left: the game's gold or sky star with the digit cut from the digit
 * sheet, or the CSS star and the text digit while a picture is missing. The text value is always
 * there, hidden when the picture draws it. The read screen's spec table draws the same star in its
 * 성급 cell (direction.md 34.1), sized by its own box.
 */
export function CardStar({ spec }: { spec: MemberSpec | null | undefined }) {
  const icons = useIcons();
  const shown = shownStar(spec);
  const star = usePicture(
    shown && (shown.kind === 'weapon' ? icons?.spec.weaponStar : icons?.spec.star),
    'background',
  );
  const digits = usePicture(shown && icons?.card?.digits);
  if (shown === null) return null;
  const cell = digits === null ? null : digitCell(shown.value);
  const kind = shown.kind === 'weapon' ? 'is-weapon' : 'is-star';
  return (
    <span className={star ? 'fcard-stars has-sprite' : 'fcard-stars'} aria-hidden="true">
      <span
        className={`fcard-star ${kind}${star ? ' is-sprite' : ''}`}
        style={star ? maskStyle(star) : undefined}
      >
        {digits && cell ? (
          <span className="fcard-digit-img">
            <span
              className="fcard-digit-glyph"
              style={
                { ...maskStyle(digits), '--digit-x': cell.x, '--digit-y': cell.y } as CSSProperties
              }
            />
            <span className="visually-hidden">{shown.value}</span>
          </span>
        ) : (
          <span className="fcard-digit slant">{shown.value}</span>
        )}
      </span>
    </span>
  );
}

/**
 * The role tab, bottom right: the game's tab shape in white with the role icon in #2d4664
 * (direction.md 27 "Role tab and role icons"). Without the shape a white CSS box takes its place;
 * without the icon the letters are drawn, and with it they stay only as hidden text.
 */
function RoleTab({ role }: { role: NonNullable<NamedStudent['tacticRole']> }) {
  const icons = useIcons();
  const tab = usePicture(icons?.card?.roleTab);
  const icon = usePicture(icons?.tacticRole?.[role]);
  const classes = ['fcard-role', tab ? 'has-tab' : '', icon ? 'has-icon' : '']
    .filter(Boolean)
    .join(' ');
  return (
    <span className={classes} style={tab ? maskStyle(tab) : undefined} aria-hidden="true">
      {icon ? (
        <>
          <span className="fcard-role-icon" style={maskStyle(icon)} />
          <span className="visually-hidden">{ROLE_LETTERS[role]}</span>
        </>
      ) : (
        ROLE_LETTERS[role]
      )}
    </span>
  );
}

/**
 * The assist badge that hangs from the card's top (direction.md 27 "Hanging 조력자 badge"): the
 * game's badge, or the CSS "A" box while it is missing. [named] gives it its own name (the read
 * screen); in the editor the card's description says it.
 */
function AssistBadge({ named }: { named: boolean }) {
  const sprite = usePicture(useIcons()?.card?.assist, 'background');
  const className = sprite ? 'fcard-assist is-sprite' : 'fcard-assist';
  const style = sprite ? maskStyle(sprite) : undefined;
  const letter = sprite ? null : 'A';
  return named ? (
    <span className={className} style={style} role="img" aria-label="조력자">
      {letter && <span aria-hidden="true">{letter}</span>}
    </span>
  ) : (
    <span className={className} style={style} aria-hidden="true">
      {letter}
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
 * ([form]) is never inside it. On the read screen nothing is pressed and [form] is the form mark.
 * [pick] is the member's place in the start order, which gives the glow (1 to 3 yellow, 4 and 5
 * sky). [target] marks the slot the editor's add panel puts the next student in (plan 3.2c).
 * [nameHref] makes the base name the link to the student (the read screen, 68.4); the editor's card
 * has none.
 */
export function FormationCard({
  student,
  spec,
  assist,
  pick,
  press,
  form,
  target = false,
  nameHref,
}: {
  student: NamedStudent;
  spec?: MemberSpec | null;
  assist: boolean;
  pick: number | null;
  press?: CardPress;
  form?: ReactNode;
  target?: boolean;
  nameHref?: string;
}) {
  const infoId = useId();
  const [base, variant] = splitStudentName(student.name);
  const stars = starsText(spec);
  // The read screen's assist badge is a picture with its own name; a button's inside is not read.
  const info = [assist && press ? '조력자' : '', stars].filter(Boolean).join(', ');
  const classes = ['fcard', pickClass(pick), form ? 'has-form' : '', target ? 'is-target' : '']
    .filter(Boolean)
    .join(' ');
  // Said in the card's description in the editor, as a picture of its own on the read screen.
  // It hangs from the card, a little above its top (direction.md 27).
  const badge = assist && <AssistBadge named={!press} />;
  const face = (
    <CardFace student={student} over={badge || undefined}>
      <CardStar spec={spec} />
      {student.tacticRole && <RoleTab role={student.tacticRole} />}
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
        {nameHref ? (
          // Named from the drawn name on, "호시노(무장) 학생 정보" (68.4), by a label, so the name lines
          // read as before. The clip is on the inner span: the link's 12px above and below is not cut.
          <Link className="fcard-name-link" to={nameHref} aria-label={`${student.name} 학생 정보`}>
            <span className={baseClass(base, form !== undefined)} title={base}>
              {base}
            </span>
          </Link>
        ) : (
          <span className={baseClass(base, form !== undefined)} title={base}>
            {base}
          </span>
        )}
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

// A name of seven characters or more is a size smaller; beside a form plate (from 48rem) the name
// has less room, so four do (direction.md 44.2). The CSS picks which of the two applies.
function baseClass(base: string, hasForm: boolean): string {
  return [
    'fcard-base',
    base.length >= 7 ? 'is-long' : '',
    hasForm && base.length >= 4 ? 'is-long-form' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * A card of the My tactics party preview (direction.md 5.8 "Party 1 preview"): the read screen's
 * formation card as a picture only, with the glow of its place in the start order and the
 * 조력자 badge, and no star, no role and no name lines. Its parent says the names.
 */
export function PreviewCard({
  student,
  assist,
  pick,
  spec,
}: {
  student: NamedStudent;
  assist: boolean;
  pick: number | null;
  /** The big card's star at the bottom left: 통계 검색's fewest card only (direction.md 88.14). */
  spec?: MemberSpec;
}) {
  return (
    <div
      className={['fcard', pickClass(pick)].filter(Boolean).join(' ')}
      data-type={student.attackType ?? undefined}
    >
      <div className="fcard-press">
        <CardFace student={student} over={assist ? <AssistBadge named={false} /> : undefined}>
          {spec && <CardStar spec={spec} />}
        </CardFace>
      </div>
    </div>
  );
}

/**
 * The form mark's picture: the white plate, the yellow icon ground and "n번" (plan 3.2b), or the
 * icon alone while the form number is unknown (direction.md 47).
 */
export function FormPlate({ formNo }: { formNo: number | null }) {
  return (
    <span className={formNo === null ? 'form-plate is-icon' : 'form-plate'} aria-hidden="true">
      <span className="form-icon" />
      {formNo !== null && <span className="form-no">{`${formNo}번`}</span>}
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
 * A card of the "시작 스킬 순서" row: the ground, the face and the attack type's band, with the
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

/** An empty place of the "시작 스킬 순서" row: an unfilled box with "EMPTY", not pressed. */
export function SkillEmpty() {
  return (
    <span className="fcard-mini skill-empty">
      <span className="skill-empty-box" aria-hidden="true" lang="en">
        <span className="num">EMPTY</span>
      </span>
      <span className="visually-hidden">시작 스킬 빈 자리</span>
    </span>
  );
}

/**
 * The read screen's "시작 스킬 순서" row (plan 3.5, named as the editor's, direction.md 27): the
 * start order from the left, then its empty places, and "n/5" in the band. Not dragged here.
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
            시작 스킬 순서 · {startSkills.length}/{TACTIC_LIMITS.START_SKILLS}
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
