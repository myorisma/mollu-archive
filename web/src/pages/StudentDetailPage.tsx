import {
  type CSSProperties,
  Fragment,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Link, useLocation, useNavigationType, useParams, useSearchParams } from 'react-router';
import { useAccount } from '../account';
import {
  ApiError,
  fetchMyStudents,
  fetchStudent,
  type MemberSpec,
  type StudentDetail,
} from '../api';
import { BackLink } from '../components/BackLink';
import { Dialog } from '../components/Dialog';
import { maskStyle, RoleName, TerrainIcon, useIcons } from '../components/GameIcons';
import { GoHome } from '../components/Guards';
import { EnglishWords, POSITIONS, RoleIcon } from '../components/mystudents/StudentFilters';
import { useFace, usePicture } from '../components/StudentFace';
import { ProfileTab, SchoolEmblem } from '../components/student/ProfileTab';
import { RankingTab } from '../components/student/RankingTab';
import { SkillTab, WeaponTab } from '../components/student/SkillTab';
import { StatTab } from '../components/student/StatTab';
import { ZoomFrame } from '../components/student/ZoomFrame';
import { KindTag } from '../components/Tag';
import { errorMessage } from '../errorMessages';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  TACTIC_ROLE_LABELS,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../labels';
import { BOOK_PATH } from '../myStudents';
import { schoolName } from '../studentBook';
import {
  aliasLine,
  allTacticsHref,
  bookEntry,
  calculatorStudent,
  clubShown,
  costumeFaces,
  detailHref,
  formParts,
  fullName,
  growthFromMyStudent,
  maxGrowth,
  type PageGrowth,
  parseStudentId,
  parseTab,
  schoolColour,
  soonDate,
  TABS,
  type Tab,
} from '../studentDetail';
import { splitStudentName } from '../tactic/studentName';

/**
 * `/students/{id}` (spec 7 "Student"; Step 12 plan A2.2, A6a; direction.md 68.6–68.8). An address
 * that is no student id is the not-found page, as an unknown student is.
 */
export function StudentDetailPage() {
  const id = parseStudentId(useParams().studentId);
  if (id === null) return <GoHome notice="missing" />;
  return <StudentDetailView id={id} />;
}

type Profile = { student: StudentDetail; other: StudentDetail | null };

/**
 * The page. A 폼 swap or a costume only changes [id]: the shown student and rows stay until the new
 * ones arrive (plan 5.3), then follow; the growth state goes back to the maximum (plan A2.2, AI).
 */
function StudentDetailView({ id }: { id: number }) {
  const profile = useProfile(id);
  const [query, setQuery] = useSearchParams();
  const location = useLocation();
  const page = useRef<HTMLDivElement>(null);
  const wide = useWide(page);
  // On a wide screen 능력치 is always drawn, so the tabs start at 스킬 (user 2026-12-22).
  const tabs = wide ? TABS.filter((each) => each.value !== 'stat') : TABS;
  const asked = parseTab(query);
  const tab = wide && asked === 'stat' ? 'skill' : asked;
  // With replace, as the filters and the 폼 swap (68.6); the entry's state (from 학생부) stays.
  const setTab = (next: Tab) =>
    setQuery(next === 'stat' ? {} : { tab: next }, { replace: true, state: location.state });

  const student = profile.data?.student ?? null;
  const calc = useMemo(() => (student ? calculatorStudent(student) : null), [student]);
  const [chosen, setChosen] = useState<{ id: number; growth: PageGrowth } | null>(null);
  const growth = student && chosen?.id === student.id ? chosen.growth : maxGrowth(calc);
  const setGrowth = (next: PageGrowth) => student && setChosen({ id: student.id, growth: next });
  const mine = useMyStudent(student);

  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocusOnData(heading, student !== null);
  // In state, not a ref: an error branch takes the part away and a retry draws a new one.
  const [part1, setPart1] = useState<HTMLDivElement | null>(null);
  const fits = usePart1Fits(part1, wide);

  // Under 40rem the tab row scrolls sideways: the chosen tab fully in view, also on load (106.6).
  // Only the row's own scrollLeft, as 보스 통계: scrollIntoView would move the page too.
  // A failed 폼 swap takes the row away; its retry draws it again and runs this again.
  const tabsShown = student !== null && !profile.failed;
  useEffect(() => {
    const chosen = tabsShown ? document.getElementById(`sd-tab-${tab}`) : null;
    const row = chosen?.parentElement;
    if (!chosen || !row) return;
    const shown = chosen.getBoundingClientRect();
    const room = row.getBoundingClientRect();
    if (shown.left < room.left) row.scrollLeft -= room.left - shown.left;
    else if (shown.right > room.right) row.scrollLeft += shown.right - room.right;
  }, [tabsShown, tab]);

  if (profile.failed instanceof ApiError && profile.failed.status === 404) {
    return <GoHome notice="missing" />;
  }
  const name = student?.name;
  const panelId = 'sd-panel';
  // Wide, 능력치 sits beside the tabs and its "능력치에서 바꾸기" has nowhere to go.
  const openStat = wide ? null : () => setTab('stat');
  const statTab = student && (
    <StatTab
      student={student}
      growth={growth}
      setGrowth={setGrowth}
      reset={() => setGrowth(maxGrowth(calc))}
      mine={
        mine && student.releasedGlobal
          ? () => setGrowth(growthFromMyStudent(calc, growth, mine))
          : null
      }
    />
  );
  return (
    <div className={wide ? 'sd is-wide' : 'sd'} ref={page}>
      <title>{name ? `${name} · 학생부 · 몰루 아카이브` : '학생부 · 몰루 아카이브'}</title>
      {(profile.failed || !profile.data || !student) && <BookLink />}
      {profile.failed ? (
        <div role="alert" className="error">
          <p>{errorMessage(profile.failed, '학생 정보를 불러오지 못했습니다.')}</p>
          <p>
            <button type="button" className="text-action" onClick={profile.retry}>
              다시 시도
            </button>
          </p>
        </div>
      ) : !profile.data || !student ? (
        <p role="status" className="sd-loading">
          불러오는 중입니다.
        </p>
      ) : (
        <div className="sd-parts">
          {/* Part 1, the student, with the back link: fixed on a wide screen while it fits. */}
          <div ref={setPart1} className={wide && fits ? 'sd-part1 is-sticky' : 'sd-part1'}>
            <BookLink />
            <Header profile={profile.data} currentId={id} tab={asked} heading={heading} />
          </div>
          {wide && <div className="sd-part2">{statTab}</div>}
          <div className="sd-part3">
            <TabList tabs={tabs} tab={tab} onSelect={setTab} panelId={panelId} />
            <div
              className="sd-panel"
              role="tabpanel"
              id={panelId}
              aria-labelledby={`sd-tab-${tab}`}
            >
              {tab === 'stat' && statTab}
              {tab === 'skill' && (
                <SkillTab
                  student={student}
                  growth={growth}
                  setSkills={(skills) => setGrowth({ ...growth, skills })}
                  openStat={openStat}
                />
              )}
              {tab === 'weapon' && (
                <WeaponTab student={student} growth={growth} openStat={openStat} />
              )}
              {tab === 'profile' && <ProfileTab student={student} />}
              {tab === 'raids' && <RankingTab studentId={student.id} />}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 96rem of content width: the three parts (user 2026-12-22); below it, the tabs alone. */
const WIDE_REM = 96;

/** Whether [element] is at least WIDE_REM wide, followed as it resizes. */
function useWide(element: RefObject<HTMLElement | null>): boolean {
  // The first paint guesses from the window: 96rem of content is about 1856px of it (68.10).
  const [wide, setWide] = useState(() => window.innerWidth >= 1856);
  useLayoutEffect(() => {
    const node = element.current;
    if (!node || typeof ResizeObserver === 'undefined') return;
    const rem = () => Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const check = () => setWide(node.getBoundingClientRect().width >= WIDE_REM * rem());
    check();
    const observer = new ResizeObserver(check);
    observer.observe(node);
    return () => observer.disconnect();
  }, [element]);
  return wide;
}

/** The window height part 1 leaves when fixed (68.17), as in student-detail.css. */
const STICKY_LESS = 48;
/** The least height of the 전신 frame in the fixed part, in rem. */
const FRAME_MIN_REM = 15;

/**
 * Whether [node] fits the window with its 전신 frame at least FRAME_MIN high; while it does not
 * (a window under about 660px), it scrolls with the page (68.17). Followed as either resizes.
 * Not the shared [useFitsWindow]: fixed, part 1 has the window's height, so it is measured with
 * its frame at the least height instead.
 */
function usePart1Fits(node: HTMLElement | null, active: boolean): boolean {
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    if (!active || !node || typeof ResizeObserver === 'undefined') return;
    const check = () => {
      const frame = node.querySelector<HTMLElement>('.sd-zoom');
      const rest = node.scrollHeight - (frame?.offsetHeight ?? 0);
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setFits(rest + FRAME_MIN_REM * rem + STICKY_LESS <= window.innerHeight);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(node);
    // Fixed, the part keeps its height while a 폼 swap or a costume changes the identity block:
    // follow that block too, or a taller one would stay fixed and cut off.
    const identity = node.querySelector('.sd-identity');
    if (identity) observer.observe(identity);
    window.addEventListener('resize', check);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', check);
    };
  }, [node, active]);
  return fits;
}

// Data ------------------------------------------------------------------------------------------

type Loaded<T> = { data: T | null; failed: unknown; retry: () => void };

/** Loads [load] for [id]; the last data stays while the next loads. 다시 시도 asks again. */
function useLoad<T>(id: number, load: (id: number, signal: AbortSignal) => Promise<T>): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const loader = useRef(load);
  loader.current = load;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 다시 시도 (attempt) asks again
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setFailed(null);
    loader
      .current(id, signal)
      .then((value) => {
        if (!signal.aborted) setData(value);
      })
      .catch((error: unknown) => {
        if (!signal.aborted) setFailed(error);
      });
    return () => controller.abort();
  }, [id, attempt]);
  return { data, failed, retry: () => setAttempt((n) => n + 1) };
}

/** The student, and the other 폼 for the plate. Without the other 폼 the plate is left out. */
function useProfile(id: number): Loaded<Profile> {
  return useLoad(id, async (at, signal) => {
    const student = await fetchStudent(at, signal);
    const linked = student.linkedStudentId;
    const other = linked == null ? null : await fetchStudent(linked, signal).catch(() => null);
    return { student, other };
  });
}

/** The signed-in member's row of [student] in 내 학생, or null (no "내 학생 값", plan A2.2). */
function useMyStudent(student: StudentDetail | null): MemberSpec | null {
  const { account } = useAccount();
  const member = account.status === 'member';
  const [mine, setMine] = useState<ReadonlyMap<number, MemberSpec> | null>(null);
  useEffect(() => {
    if (!member) return;
    const controller = new AbortController();
    fetchMyStudents(controller.signal)
      .then((list) => {
        setMine(new Map(list.students.map((each) => [each.studentId, each.spec])));
      })
      // Without the list the button is not shown; nothing else depends on it.
      .catch(() => {});
    return () => controller.abort();
  }, [member]);
  if (!member || !student) return null;
  return mine?.get(student.id) ?? null;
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

// Header (68.17, 68.21) ------------------------------------------------------------------------

/**
 * "‹ 학생부" (68.17): the quiet text action at the top of part 1. Always a link to 학생부, never a
 * step back in history; opened from its grid, with that entry's filters and scroll place.
 */
function BookLink() {
  return (
    <BackLink path={BOOK_PATH} entry={bookEntry(useLocation().state)}>
      학생부
    </BackLink>
  );
}

function Header({
  profile,
  currentId,
  tab,
  heading,
}: {
  profile: Profile;
  currentId: number;
  tab: Tab;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const { student, other } = profile;
  const costumes = costumeFaces(student);
  return (
    <div className="sd-header">
      <FullPicture student={student} />
      <div className="sd-identity">
        <StudentHeading student={student} heading={heading} />
        {!student.releasedGlobal && <SoonLine releasedOn={student.releasedOn} />}
        <Aliases aliases={student.shortAliases} />
        <SchoolLine student={student} />
        <TypePair student={student} />
        <QuietLine student={student} />
        {student.terrain && <TerrainRow terrain={student.terrain} />}
        {other && <FormRow student={student} other={other} currentId={currentId} tab={tab} />}
        {costumes.length > 0 && (
          <div className="sd-row-field">
            <span className="sd-field-label" id="sd-costumes-label">
              다른 의상
            </span>
            <ul className="sd-costumes" aria-labelledby="sd-costumes-label">
              {costumes.map((costume) => (
                <Costume
                  key={costume.id}
                  costume={costume}
                  current={costume.id === currentId}
                  tab={tab}
                />
              ))}
            </ul>
          </div>
        )}
        {/* No tactic numbers here (user 2026-12-22): one plain link to the list. */}
        <p className="sd-tactic-link">
          <Link to={allTacticsHref(student.id)}>
            이 학생이 쓰인 택틱 보기<span aria-hidden="true"> ›</span>
          </Link>
        </p>
      </div>
    </div>
  );
}

/**
 * The 전신 frame (68.17): full body only, on the school's colour. Without a full-body picture the
 * frame keeps its size and ground and shows the face with one line.
 */
function FullPicture({ student }: { student: StudentDetail }) {
  const full = useFace(student.portraitUrl);
  const face = useFace(student.imageUrl);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  const art = full.src && {
    src: full.src,
    box: student.portraitBox ?? undefined,
    onError: full.fail,
  };
  return (
    <div
      className="sd-pictures"
      style={{ '--school': schoolColour(student.school) } as CSSProperties}
    >
      {art ? (
        <ZoomFrame
          key={art.src}
          {...art}
          onOpen={(from) => {
            opener.current = from;
            setOpen(true);
          }}
        />
      ) : (
        <div className="sd-zoom is-empty">
          {face.src && <img src={face.src} alt="" width={96} height={96} onError={face.fail} />}
          <p>전신 그림이 아직 없습니다</p>
        </div>
      )}
      {/* The large window (68.22), inside .sd-pictures for the school's ground. */}
      {open && art && (
        <Dialog
          className="sd-art"
          title={
            <>
              {student.name}
              <span className="visually-hidden"> 전신 그림</span>
            </>
          }
          closeButton
          initialFocus=".sd-zoom"
          returnFocus={opener}
          onClose={() => setOpen(false)}
        >
          <ZoomFrame {...art} />
        </Dialog>
      )}
    </div>
  );
}

/**
 * The h1 (68.21): the full name, the 이격 word muted, then the 모집 유형 tag; read without brackets
 * as "쿠로사키 코유키 수영복, 한정". The name on one line always: xl, then lg where it overflows, then "…"
 * with the full name in `title` (useNameFit); on the narrow page the size goes by the width and the
 * tag drops below the name when the two do not fit.
 */
function StudentHeading({
  student,
  heading,
}: {
  student: StudentDetail;
  heading: RefObject<HTMLHeadingElement | null>;
}) {
  const full = fullName(student);
  const [base, variant] = splitStudentName(full);
  const kind =
    student.recruitKind && student.recruitKind !== 'regular' ? student.recruitKind : null;
  useNameFit(heading, full);
  return (
    <h1 ref={heading} tabIndex={-1} className="sd-name">
      {/* The comma sits in the same hidden text: one after the tag box would gain a space. */}
      <span className="visually-hidden">
        {variant ? `${base} ${variant.slice(1, -1)}` : base}
        {kind && ', '}
      </span>
      {/* The name with its costume: one unit that never wraps; under 40rem the tag may go below. */}
      <span className="sd-full" aria-hidden="true">
        <span className="sd-base">{base}</span>
        {variant && <span className="sd-variant">{variant.slice(1, -1)}</span>}
      </span>
      {kind && (
        <span className="sd-tags">
          <KindTag kind={kind} />
        </span>
      )}
    </h1>
  );
}

/**
 * Keeps [heading] on one line (68.21, rules.md 6): from xl, one step to lg (`data-fit="step"`), then
 * the name cut with "…" and the full name in `title` (`data-fit="cut"`), measured on the drawn line
 * whenever its width changes. Attributes React does not own, so a render keeps them.
 */
function useNameFit(heading: RefObject<HTMLHeadingElement | null>, full: string) {
  useLayoutEffect(() => {
    const node = heading.current;
    if (!node) return;
    const over = () => node.scrollWidth > node.clientWidth + 1;
    let width = -1;
    const fit = () => {
      if (node.clientWidth === width) return;
      width = node.clientWidth;
      node.removeAttribute('data-fit');
      if (over()) node.setAttribute('data-fit', 'step');
      if (over()) node.setAttribute('data-fit', 'cut');
      if (node.dataset.fit === 'cut') node.title = full;
      else node.removeAttribute('title');
    };
    fit();
    // The font arrives late: measure again with it.
    document.fonts?.ready.then(() => {
      width = -1;
      fit();
    });
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(fit);
    observer.observe(node);
    return () => observer.disconnect();
  }, [heading, full]);
}

/** The 예정 line under the name (68.21): "출시 예정 {2027.01.14}", then what it means. */
function SoonLine({ releasedOn }: { releasedOn: string | null | undefined }) {
  const day = soonDate(releasedOn);
  return (
    <p className="sd-soon">
      <svg className="sd-soon-clock" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="7" />
        <path d="M9 5v4.5l3 1.5" />
      </svg>
      <span className="sd-soon-text">
        <b>출시 예정{day && ` ${day}`}</b>
        <span className="visually-hidden">, </span>
        <span title="한국 서버에 아직 없는 학생">한국 서버에 아직 없는 학생</span>
      </span>
    </p>
  );
}

/** "수시노 · 무시노", a quiet line under the name: read as "별칭 수시노, 무시노"; "외 N개" after eight. */
function Aliases({ aliases }: { aliases: readonly string[] }) {
  const line = aliasLine(aliases);
  if (!line) return null;
  return (
    <p className="sd-aliases">
      <span className="visually-hidden">별칭 </span>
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

/** The school row (68.21): the emblem, then the school over the club ("없음": no club). */
function SchoolLine({ student }: { student: StudentDetail }) {
  const school = schoolName(student.school) ?? student.school ?? null;
  const club = clubShown(student.clubName);
  if (!school) return null;
  return (
    <p
      className="sd-school-line"
      style={{ '--school': schoolColour(student.school) } as CSSProperties}
    >
      <SchoolEmblem url={student.schoolEmblemUrl} />
      <span className="sd-school-text">
        <b>{school}</b>
        {club && (
          <>
            <span className="visually-hidden">, </span>
            <span className="sd-club" title={club}>
              {club}
            </span>
          </>
        )}
      </span>
    </p>
  );
}

/**
 * A type badge (2.5): the type's fill, its icon and word on it; [hidden] names the kind ("부 방어
 * 타입 ") for a screen reader. An `li` in the 시즌·보스 정보 boss page's lists (88.3); a `span` in
 * the student's type pair (68.21), large there.
 */
export function TypeBadge({
  color,
  icon,
  word,
  hidden,
  as: Element = 'li',
}: {
  color: string;
  icon: string | null;
  word: string;
  hidden?: string;
  as?: 'li' | 'span';
}) {
  const url = usePicture(icon);
  return (
    <Element className={`sd-badge type-${color}`}>
      {url && (
        <span className="game-icon sd-badge-icon" style={maskStyle(url)} aria-hidden="true" />
      )}
      {hidden && <span className="visually-hidden">{hidden}</span>}
      {word}
    </Element>
  );
}

/** The type pair (68.21): 공격 and 방어 sharing the width. */
function TypePair({ student }: { student: StudentDetail }) {
  const icons = useIcons();
  return (
    <p className="sd-types">
      <TypeBadge
        color={BOSS_ATTACK_COLORS[student.attackType]}
        icon={icons?.type.attack ?? null}
        hidden="공격 타입 "
        word={BOSS_ATTACK_LABELS[student.attackType]}
        as="span"
      />
      <span className="visually-hidden">, </span>
      <TypeBadge
        color={TYPE_COLORS[student.defenseType]}
        icon={icons?.type.defense ?? null}
        hidden="방어 타입 "
        word={ARMOR_TYPE_LABELS[student.defenseType]}
        as="span"
      />
    </p>
  );
}

/**
 * The quiet line (68.21): the class lettering, the 전술 역할 icon and word, then the position, with
 * hairline dividers; a missing value leaves its part out.
 */
function QuietLine({ student }: { student: StudentDetail }) {
  const position = POSITIONS.find((each) => each.value === student.position);
  const parts = [
    <RoleName key="class" role={student.role} />,
    student.tacticRole && (
      <span key="role" className="sd-quiet-part">
        <RoleIcon role={student.tacticRole} />
        {TACTIC_ROLE_LABELS[student.tacticRole]}
      </span>
    ),
    position && (
      <span key="position" className="sd-quiet-part">
        <EnglishWords en={position.en} ko={position.ko} />
      </span>
    ),
  ].filter(Boolean);
  return (
    <p className="sd-quiet">
      {parts.map((part, index) => (
        <Fragment key={(part as ReactElement).key}>
          {index > 0 && (
            <>
              <span className="sd-quiet-rule" aria-hidden="true" />
              <span className="visually-hidden">, </span>
            </>
          )}
          {part}
        </Fragment>
      ))}
    </p>
  );
}

const TERRAIN_ORDER = ['street', 'outdoor', 'indoor'] as const;

/**
 * 지형 적성 (68.21): three tiles, each one centred unit, the terrain icon, the aptitude face and the
 * letter, the terrain word centred under them; read "시가지 A".
 */
function TerrainRow({ terrain }: { terrain: NonNullable<StudentDetail['terrain']> }) {
  const faces = useIcons()?.terrainAptitude;
  return (
    <ul className="sd-terrain" aria-label="지형 적성">
      {TERRAIN_ORDER.map((each) => (
        <TerrainTile
          key={each}
          terrain={each}
          grade={terrain[each]}
          faceUrl={faces?.[terrain[each]]}
        />
      ))}
    </ul>
  );
}

/** One tile: with the face (alt "": the letter says it) a plain letter; without, the letter by grade (68.17). */
function TerrainTile({
  terrain,
  grade,
  faceUrl,
}: {
  terrain: (typeof TERRAIN_ORDER)[number];
  grade: NonNullable<StudentDetail['terrain']>['street'];
  faceUrl: string | null | undefined;
}) {
  const face = usePicture(faceUrl, 'background');
  const picture = face
    ? ({ '--terrain-face': `url(${JSON.stringify(face)})` } as CSSProperties)
    : undefined;
  return (
    <li className="sd-terrain-tile">
      <span className="sd-terrain-word">{TERRAIN_LABELS[terrain]}</span>{' '}
      <TerrainIcon terrain={terrain} size={32} />
      {face && <span className="sd-terrain-face" style={picture} aria-hidden="true" />}
      <b className={face ? 'sd-grade' : `sd-grade is-${grade}`} lang="en">
        {grade.toUpperCase()}
      </b>
    </li>
  );
}

/**
 * The 폼 row (68.6): "폼", then "폼 1 | 폼 2" on one joined plate, links that replace this entry
 * (Back leaves the detail) and keep the tab and the entry's state.
 */
function FormRow({
  student,
  other,
  currentId,
  tab,
}: {
  student: StudentDetail;
  other: StudentDetail;
  currentId: number;
  tab: Tab;
}) {
  const location = useLocation();
  return (
    <div className="sd-row-field">
      <span className="sd-field-label" id="sd-form-label">
        폼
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
              to={detailHref(part.id, tab)}
              className={current ? 'segment is-on' : 'segment'}
              aria-current={current ? 'page' : undefined}
              replace
              state={location.state}
            >
              {part.tacticRole && <RoleIcon role={part.tacticRole} />}
              {part.label}
              {part.tacticRole && (
                <span className="visually-hidden"> {TACTIC_ROLE_LABELS[part.tacticRole]}</span>
              )}
            </Link>
          );
        })}
      </span>
    </div>
  );
}

/** A costume face (68.6), 44px, a link named by the student's name; the current one ringed. */
function Costume({
  costume,
  current,
  tab,
}: {
  costume: { id: number; name: string; imageUrl: string | null };
  current: boolean;
  tab: Tab;
}) {
  const face = useFace(costume.imageUrl);
  const location = useLocation();
  return (
    <li>
      <Link
        className={current ? 'sd-costume is-current' : 'sd-costume'}
        to={detailHref(costume.id, tab)}
        aria-current={current ? 'page' : undefined}
        aria-label={costume.name}
        state={location.state}
      >
        {face.src ? (
          <img src={face.src} alt="" onError={face.fail} />
        ) : (
          <span className="sd-costume-name" aria-hidden="true">
            {splitStudentName(costume.name)[0]}
          </span>
        )}
      </Link>
    </li>
  );
}

// Tabs (68.6) ----------------------------------------------------------------------------------

/**
 * The WAI-ARIA tabs (as `PartyTabs`): arrows, Home and End move and choose. Also the boss page's
 * (direction.md 88.16), with its own [label] and [idPrefix].
 */
export function TabList<T extends string>({
  tabs: shown,
  tab,
  onSelect,
  panelId,
  label = '학생 정보 탭',
  idPrefix = 'sd-tab',
}: {
  tabs: readonly { value: T; label: ReactNode }[];
  tab: T;
  onSelect: (tab: T) => void;
  panelId: string;
  label?: string;
  idPrefix?: string;
}) {
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = shown.findIndex((each) => each.value === tab);
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const last = shown.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? selected === last
          ? 0
          : selected + 1
        : event.key === 'ArrowLeft'
          ? selected === 0
            ? last
            : selected - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    onSelect(shown[next].value);
    tabs.current[next]?.focus();
  }
  return (
    <div className="sd-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {shown.map((each, index) => (
        <button
          key={each.value}
          ref={(element) => {
            tabs.current[index] = element;
          }}
          type="button"
          role="tab"
          id={`${idPrefix}-${each.value}`}
          className="sd-tab"
          aria-selected={index === selected}
          aria-controls={panelId}
          tabIndex={index === selected ? 0 : -1}
          onClick={() => onSelect(each.value)}
        >
          {each.label}
        </button>
      ))}
    </div>
  );
}
