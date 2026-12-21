import { type RefObject, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router';
import {
  ApiError,
  type Boss,
  fetchBosses,
  fetchStudent,
  fetchStudentStats,
  type StudentDetail,
  type StudentStats,
  type StudentStatsRow,
} from '../api';
import { useGameButton } from '../components/GameButton';
import { maskStyle, RoleName, useIcons } from '../components/GameIcons';
import { GoHome } from '../components/Guards';
import { EnglishWords, POSITIONS, RoleIcon } from '../components/mystudents/StudentFilters';
import { useFace, usePicture } from '../components/StudentFace';
import { BandArt, BandDifficulty, BandWhere } from '../components/tactic/ArtBand';
import { FormPlate } from '../components/tactic/FormationCard';
import { errorMessage } from '../errorMessages';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  CONTENT_LABELS,
  TACTIC_ROLE_LABELS,
  TYPE_COLORS,
} from '../labels';
import { BOOK_PATH } from '../studentBook';
import {
  aliasLine,
  allTacticsHref,
  formParts,
  openedFromBook,
  type PictureView,
  parseStudentId,
  pictureView,
  ROW_STEP,
  rowHref,
  sampleLine,
  sortRows,
} from '../studentDetail';
import { bossPictures } from '../tactic/editor/preview';
import { splitStudentName } from '../tactic/studentName';

/**
 * `/students/{id}` (spec 7 "Student"; Step 12 plan 5.2, 5.3; direction.md 68.2, 68.3). An address
 * that is no student id is the not-found page, as an unknown student is.
 */
export function StudentDetailPage() {
  const id = parseStudentId(useParams().studentId);
  if (id === null) return <GoHome notice="missing" />;
  return <StudentDetailView id={id} />;
}

type Profile = { student: StudentDetail; other: StudentDetail | null };
type Lookup = { stats: StudentStats; bosses: ReadonlyMap<string, Boss> };

/**
 * The page. A 폼 swap only changes [id]: the shown profile and rows stay until the new ones arrive
 * (plan 5.3), then follow the new 폼.
 */
function StudentDetailView({ id }: { id: number }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [lookupFailed, setLookupFailed] = useState<unknown>(null);
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const bosses = useRef<Promise<ReadonlyMap<string, Boss>> | null>(null);

  // The student, and the other 폼 for the plate's words. Without the other 폼 the plate is left out.
  // biome-ignore lint/correctness/useExhaustiveDependencies: 다시 시도 (attempt) asks again
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(null);
    fetchStudent(id, signal)
      .then(async (student) => {
        const linked = student.linkedStudentId;
        const other = linked == null ? null : await fetchStudent(linked, signal).catch(() => null);
        if (!signal.aborted) setProfile({ student, other });
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setFailed(error);
      });
    return () => controller.abort();
  }, [id, attempt]);

  // The rows, with the boss names and pictures of `GET /bosses` (asked once), in parallel.
  // biome-ignore lint/correctness/useExhaustiveDependencies: 다시 시도 (lookupAttempt) asks again
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLookupFailed(null);
    if (bosses.current === null) {
      bosses.current = fetchBosses().then(
        (list) => new Map(list.bosses.map((boss) => [boss.key, boss])),
      );
      // A failed list is asked again by the next try.
      bosses.current.catch(() => {
        bosses.current = null;
      });
    }
    Promise.all([fetchStudentStats(id, signal), bosses.current])
      .then(([stats, map]) => {
        if (!signal.aborted) setLookup({ stats, bosses: map });
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setLookupFailed(error);
      });
    return () => controller.abort();
  }, [id, lookupAttempt]);

  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocusOnData(heading, profile !== null);

  if (failed instanceof ApiError && failed.status === 404) return <GoHome notice="missing" />;
  const name = profile?.student.name;

  return (
    <div className="sd">
      <title>{name ? `${name} · 학생부 · 몰루 아카이브` : '학생부 · 몰루 아카이브'}</title>
      <BackLink />
      {failed ? (
        <div role="alert" className="error">
          <p>{errorMessage(failed, '학생 정보를 불러오지 못했습니다.')}</p>
          <p>
            <button type="button" className="text-action" onClick={() => setAttempt(attempt + 1)}>
              다시 시도
            </button>
          </p>
        </div>
      ) : (
        <div className="sd-body">
          <div className="sd-profile">
            {profile ? (
              <ProfileView profile={profile} currentId={id} heading={heading} />
            ) : (
              <p role="status" className="sd-loading">
                불러오는 중입니다.
              </p>
            )}
          </div>
          <LookupView
            lookup={lookup}
            failed={lookupFailed}
            retry={() => setLookupAttempt(lookupAttempt + 1)}
          />
        </div>
      )}
    </div>
  );
}

/**
 * A detail reached by a link inside the app takes the focus to its h1, as [useArrivalFocus] does,
 * once the h1 is drawn: it waits for the student.
 */
function useArrivalFocusOnData(heading: RefObject<HTMLElement | null>, drawn: boolean) {
  const pushed = useRef(useNavigationType() === 'PUSH');
  useEffect(() => {
    if (!drawn || !pushed.current) return;
    pushed.current = false;
    heading.current?.focus();
  }, [drawn, heading]);
}

/**
 * "‹ 학생부" (68.2): opened from 학생부's grid it goes back to that entry, its filters and scroll
 * place, as the browser's Back; otherwise to 학생부.
 */
function BackLink() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <p className="sd-back">
      <Link
        to={BOOK_PATH}
        onClick={(event) => {
          if (!openedFromBook(location.state)) return;
          event.preventDefault();
          navigate(-1);
        }}
      >
        <span aria-hidden="true">‹ </span>학생부
      </Link>
    </p>
  );
}

/** The profile column (68.2), top to bottom: switch, full body, head row, 폼 row, facts. */
function ProfileView({
  profile,
  currentId,
  heading,
}: {
  profile: Profile;
  currentId: number;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const { student, other } = profile;
  // Starts at 상반신 on every student (5.11, plan 5.2), the other 폼's too.
  const [chosen, setChosen] = useState<{ id: number; view: PictureView }>({
    id: student.id,
    view: 'upper',
  });
  const upper = useFace(student.collectionUrl);
  const full = useFace(student.portraitUrl);
  const { view, both } = pictureView(
    chosen.id === student.id ? chosen.view : 'upper',
    upper.src !== null,
    full.src !== null,
  );
  const switchBox = useRef<HTMLSpanElement>(null);
  const names = (
    <div className="sd-names">
      <StudentHeading student={student} heading={heading} />
      <Aliases aliases={student.shortAliases} />
    </div>
  );

  return (
    <>
      {both && (
        <PictureSwitch
          box={switchBox}
          view={view ?? 'upper'}
          onChange={(next) => setChosen({ id: student.id, view: next })}
        />
      )}
      {view === 'full' && (
        <img
          key={full.src}
          className="sd-full"
          src={full.src ?? undefined}
          alt=""
          onError={() => {
            // Missing for this visit (plan 5.3): back to 상반신, the switch goes, and a focus that
            // was on it goes to the name.
            const onSwitch = switchBox.current?.contains(document.activeElement) ?? false;
            full.fail();
            if (onSwitch) heading.current?.focus();
          }}
        />
      )}
      <div className={view === 'upper' ? 'sd-head has-picture' : 'sd-head'}>
        {view === 'upper' && (
          <img
            key={upper.src}
            className="sd-upper"
            src={upper.src ?? undefined}
            width={200}
            height={226}
            alt=""
            onError={upper.fail}
          />
        )}
        {names}
      </div>
      {other && <FormRow student={student} other={other} currentId={currentId} />}
      <Facts student={student} />
    </>
  );
}

/** "상반신 | 전신" (5.11): two radios on the joined plate, the group named "학생 그림". */
function PictureSwitch({
  box,
  view,
  onChange,
}: {
  box: RefObject<HTMLSpanElement | null>;
  view: PictureView;
  onChange: (view: PictureView) => void;
}) {
  const options: { value: PictureView; label: string }[] = [
    { value: 'upper', label: '상반신' },
    { value: 'full', label: '전신' },
  ];
  return (
    <span
      ref={box}
      className="segments toggle-segments is-plate sd-switch"
      role="radiogroup"
      aria-label="학생 그림"
    >
      {options.map((option) => (
        <label key={option.value} className={option.value === view ? 'segment is-on' : 'segment'}>
          <input
            type="radio"
            className="choice-input"
            name="sd-picture"
            checked={option.value === view}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </span>
  );
}

/**
 * The h1 (68.2 "Name"): the base name Bold and the variant smaller and muted, each on one line, and
 * '일본' for a Japan-only student. Read as the whole name, "안나, 일본".
 */
function StudentHeading({
  student,
  heading,
}: {
  student: StudentDetail;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const [base, variant] = splitStudentName(student.name);
  return (
    <h1 ref={heading} tabIndex={-1} className="sd-name">
      <span className="visually-hidden">{student.name}</span>
      <span className="sd-base" aria-hidden="true">
        {base}
      </span>
      {variant && (
        <>
          <span aria-hidden="true"> </span>
          <span className="sd-variant" aria-hidden="true">
            {variant.slice(1, -1)}
          </span>
        </>
      )}
      {!student.releasedGlobal && (
        <>
          <span className="visually-hidden">,</span> <span className="sd-jp">일본</span>
        </>
      )}
    </h1>
  );
}

/** "별칭 수시노 · 무시노" (5.11): read as "별칭 수시노, 무시노"; "외 N개" after eight. */
function Aliases({ aliases }: { aliases: readonly string[] }) {
  const line = aliasLine(aliases);
  if (!line) return null;
  return (
    <p className="sd-aliases">
      별칭{' '}
      {line.shown.map((alias, index) => (
        <span key={alias}>
          {index > 0 && (
            <>
              <span className="visually-hidden">,</span>
              <span aria-hidden="true"> · </span>
            </>
          )}
          <span className="sd-alias">{alias}</span>
        </span>
      ))}
      {line.more > 0 && ` 외 ${line.more}개`}
    </p>
  );
}

/**
 * The 폼 row (68.2 "폼 swap"): the 폼 icon and "폼", then both 폼 as the parts of one joined plate,
 * links, the current one `aria-current`. The other replaces this entry (Back leaves the detail) and
 * keeps the entry's state; the pressed part keeps the focus and is the current one at once.
 */
function FormRow({
  student,
  other,
  currentId,
}: {
  student: StudentDetail;
  other: StudentDetail;
  currentId: number;
}) {
  const location = useLocation();
  return (
    <div className="sd-form">
      <span className="sd-form-label" id="sd-form-label">
        <FormPlate formNo={null} />폼
      </span>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of links, not of form controls */}
      <span
        className="segments toggle-segments is-plate sd-form-plate"
        role="group"
        aria-labelledby="sd-form-label"
      >
        {formParts(student, other).map((part) => {
          const current = part.id === currentId;
          return (
            <Link
              key={part.id}
              to={`${BOOK_PATH}/${part.id}`}
              className={current ? 'segment is-on' : 'segment'}
              aria-current={current ? 'page' : undefined}
              replace
              state={location.state}
            >
              {part.tacticRole && <RoleIcon role={part.tacticRole} />}
              {part.label}
            </Link>
          );
        })}
      </span>
    </div>
  );
}

/** A student's type badge (2.5): the type's fill, its icon and word on it. */
function TypeBadge({ color, icon, word }: { color: string; icon: string | null; word: string }) {
  const url = usePicture(icon);
  return (
    <span className={`sd-badge type-${color}`}>
      {url && (
        <span className="game-icon sd-badge-icon" style={maskStyle(url)} aria-hidden="true" />
      )}
      {word}
    </span>
  );
}

/** The facts (68.2 "Facts"): a definition list; a row without a value is left out. */
function Facts({ student }: { student: StudentDetail }) {
  const icons = useIcons();
  const position = POSITIONS.find((each) => each.value === student.position);
  return (
    <dl className="sd-facts">
      <div>
        <dt>클래스</dt>
        <dd>
          <RoleName role={student.role} />
        </dd>
      </div>
      {student.tacticRole && (
        <div>
          <dt>역할</dt>
          <dd className="sd-role">
            <RoleIcon role={student.tacticRole} />
            {TACTIC_ROLE_LABELS[student.tacticRole]}
          </dd>
        </div>
      )}
      {position && (
        <div>
          <dt>포지션</dt>
          <dd>
            <EnglishWords en={position.en} ko={position.ko} />
          </dd>
        </div>
      )}
      <div>
        <dt>공격 타입</dt>
        <dd>
          <TypeBadge
            color={BOSS_ATTACK_COLORS[student.attackType]}
            icon={icons?.type.attack ?? null}
            word={BOSS_ATTACK_LABELS[student.attackType]}
          />
        </dd>
      </div>
      <div>
        <dt>방어 타입</dt>
        <dd>
          <TypeBadge
            color={TYPE_COLORS[student.defenseType]}
            icon={icons?.type.defense ?? null}
            word={ARMOR_TYPE_LABELS[student.defenseType]}
          />
        </dd>
      </div>
    </dl>
  );
}

/**
 * "이 학생이 쓰인 보스" (68.3): the sample line, the rows ten at a time, and the link to every tactic
 * with the student. While loading only the h2, so nothing jumps; a failure is this block's alone.
 */
function LookupView({
  lookup,
  failed,
  retry,
}: {
  lookup: Lookup | null;
  failed: unknown;
  retry: () => void;
}) {
  const studentId = lookup?.stats.studentId ?? null;
  const rows = lookup ? sortRows(lookup.stats.rows) : [];
  // Ten rows on each student; 더 보기 adds ten and takes the focus to the first new one.
  const [shown, setShown] = useState({ studentId, count: ROW_STEP });
  const count = shown.studentId === studentId ? shown.count : ROW_STEP;
  const list = useRef<HTMLUListElement>(null);
  const focusAt = useRef<number | null>(null);
  const more = useGameButton('sub', { small: true, className: 'sd-more-button' });
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when 더 보기 shows more rows
  useEffect(() => {
    const at = focusAt.current;
    if (at === null) return;
    focusAt.current = null;
    list.current?.querySelectorAll<HTMLElement>('.sd-row')[at]?.focus();
  }, [count]);

  return (
    <section className="sd-lookup" aria-labelledby="sd-lookup-title">
      <h2 id="sd-lookup-title">이 학생이 쓰인 보스</h2>
      {failed ? (
        <div role="alert" className="error">
          <p>{errorMessage(failed, '이 학생이 쓰인 보스를 불러오지 못했습니다.')}</p>
          <p>
            <button type="button" className="text-action" onClick={retry}>
              다시 시도
            </button>
          </p>
        </div>
      ) : lookup && studentId !== null ? (
        rows.length === 0 ? (
          <p className="sd-muted">아직 이 학생이 나오는 공개 택틱이 없습니다.</p>
        ) : (
          <>
            <p className="sd-muted">{sampleLine(lookup.stats.tacticCount)}</p>
            <ul ref={list} className="sd-rows">
              {rows.slice(0, count).map((row) => (
                <LookupRow
                  key={`${row.bossKey}-${row.content}-${row.terrain}-${row.armorType}-${row.difficulty}`}
                  row={row}
                  boss={lookup.bosses.get(row.bossKey)}
                  studentId={studentId}
                />
              ))}
            </ul>
            {count < rows.length && (
              <p className="sd-more">
                <button
                  type="button"
                  className={more.className}
                  style={more.style}
                  onClick={() => {
                    focusAt.current = count;
                    setShown({ studentId, count: count + ROW_STEP });
                  }}
                >
                  더 보기
                </button>
              </p>
            )}
            <p className="sd-all">
              <Link to={allTacticsHref(studentId)}>
                이 학생이 나오는 택틱 전체 보기({lookup.stats.tacticCount}개)
                <span aria-hidden="true"> ›</span>
              </Link>
            </p>
          </>
        )
      ) : null}
    </section>
  );
}

/** The in-game 조력자 badge (27), or the CSS "A" box while the sprite is missing. */
function AssistBadge() {
  const sprite = usePicture(useIcons()?.card?.assist);
  return sprite ? (
    <span className="sd-assist-badge is-sprite" style={maskStyle(sprite)} aria-hidden="true" />
  ) : (
    <span className="sd-assist-badge" aria-hidden="true">
      A
    </span>
  );
}

/**
 * One row (68.3): the board card's band, short, one link to the list with its five filters and the
 * student. Line 1 the boss and the difficulty, line 2 the content, the terrain and the types; the
 * count at the right end with the 조력자 mark.
 */
function LookupRow({
  row,
  boss,
  studentId,
}: {
  row: StudentStatsRow;
  boss: Boss | undefined;
  studentId: number;
}) {
  const name = boss?.name ?? row.bossKey;
  const pictures = bossPictures(boss, row.difficulty, row.terrain);
  return (
    <li>
      <Link className="sd-row" to={rowHref(row, studentId)}>
        <BandArt boss={{ name, ...pictures }} terrain={row.terrain} />
        <span className="ig-text">
          <span className="ig-top">
            <span className="ig-boss-name">{name}</span>{' '}
            <BandDifficulty difficulty={row.difficulty} />
          </span>
          <span className="ig-meta">
            <span className="sd-content">{CONTENT_LABELS[row.content]}</span>{' '}
            <BandWhere
              armorTypes={[row.armorType]}
              terrain={row.terrain}
              attackType={pictures.attackType}
            />
          </span>
        </span>
        <span className="sd-count">
          <span className="sd-count-n">
            <b>{row.tacticCount}</b>
            <small>개</small>
          </span>
          {row.assistOnlyCount > 0 && (
            <span className="sd-assist">
              <AssistBadge />
              <span aria-hidden="true">조력자 {row.assistOnlyCount}</span>
              <span className="visually-hidden">
                , 조력자로만 쓰인 택틱 {row.assistOnlyCount}개
              </span>
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
