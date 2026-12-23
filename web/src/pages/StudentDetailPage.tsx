import {
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
  useSearchParams,
} from 'react-router';
import { useAccount } from '../account';
import {
  ApiError,
  fetchMyStudents,
  fetchStudent,
  type MemberSpec,
  type StudentDetail,
} from '../api';
import { maskStyle, RoleName, TerrainIcon, useIcons } from '../components/GameIcons';
import { GoHome } from '../components/Guards';
import { EnglishWords, POSITIONS, RoleIcon } from '../components/mystudents/StudentFilters';
import { useFace, usePicture } from '../components/StudentFace';
import { ProfileTab } from '../components/student/ProfileTab';
import { SkillTab, WeaponTab } from '../components/student/SkillTab';
import { StatTab } from '../components/student/StatTab';
import { ZoomFrame } from '../components/student/ZoomFrame';
import { KindTag, SoonTag } from '../components/Tag';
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
import {
  aliasLine,
  allTacticsHref,
  calculatorStudent,
  costumeFaces,
  detailHref,
  formParts,
  growthFromMyStudent,
  maxGrowth,
  openedFromBook,
  type PageGrowth,
  type PictureView,
  parseStudentId,
  parseTab,
  pictureView,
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
  const fits = useFitsWindow(part1, wide);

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
      <BackLink />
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
          {/* Part 1, the student: sticky on a wide screen only while it fits the window. */}
          <div ref={setPart1} className={wide && fits ? 'sd-part1 is-sticky' : 'sd-part1'}>
            <Header
              profile={profile.data}
              currentId={id}
              tab={asked}
              heading={heading}
              wide={wide}
            />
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

/** The sticky part's top gap, as in student-detail.css. */
const STICKY_TOP = 16;

/**
 * Whether [element] fits the window below the sticky gap; while it does not, it scrolls with the
 * page (user 2026-12-22). Its 전신 frame takes the height left after the rest of it, 288–480px, set
 * as --zoom-h (68.13). Followed as either resizes.
 */
export function useFitsWindow(node: HTMLElement | null, active: boolean): boolean {
  const [fits, setFits] = useState(false);
  useLayoutEffect(() => {
    if (!active || !node || typeof ResizeObserver === 'undefined') return;
    let frameId = 0;
    const check = () => {
      const frame = node.querySelector<HTMLElement>('.sd-zoom');
      if (frame) {
        const rest = node.offsetHeight - frame.offsetHeight;
        const height = `${Math.min(480, Math.max(288, window.innerHeight - STICKY_TOP * 2 - rest))}px`;
        // Set in the next frame, not inside the observer's callback: resizing the observed part
        // there would be a "ResizeObserver loop". Only a new value is set, so it settles.
        if (node.style.getPropertyValue('--zoom-h') !== height) {
          cancelAnimationFrame(frameId);
          frameId = requestAnimationFrame(() => node.style.setProperty('--zoom-h', height));
        }
      }
      setFits(node.offsetHeight + STICKY_TOP * 2 <= window.innerHeight);
    };
    check();
    const observer = new ResizeObserver(check);
    observer.observe(node);
    window.addEventListener('resize', check);
    return () => {
      cancelAnimationFrame(frameId);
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

// Header (68.6) --------------------------------------------------------------------------------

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

function Header({
  profile,
  currentId,
  tab,
  heading,
  wide,
}: {
  profile: Profile;
  currentId: number;
  tab: Tab;
  heading: RefObject<HTMLHeadingElement | null>;
  wide: boolean;
}) {
  const { student, other } = profile;
  const costumes = costumeFaces(student);
  return (
    <div className="sd-header">
      <Pictures student={student} heading={heading} wide={wide} />
      <div className="sd-identity">
        <StudentHeading student={student} heading={heading} />
        <Aliases aliases={student.shortAliases} />
        <Badges student={student} />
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

/** The picture block (68.6): the switch over the picture; none when there is no picture. */
function Pictures({
  student,
  heading,
  wide,
}: {
  student: StudentDetail;
  heading: RefObject<HTMLHeadingElement | null>;
  wide: boolean;
}) {
  // Starts at 상반신 on every student (5.11, plan 5.2), the other 폼's too; on a wide screen at
  // 전신 (user 2026-12-22).
  const opening: PictureView = wide ? 'full' : 'upper';
  const [chosen, setChosen] = useState<{ id: number; view: PictureView } | null>(null);
  const upper = useFace(student.collectionUrl);
  const full = useFace(student.portraitUrl);
  const { view, both } = pictureView(
    chosen?.id === student.id ? chosen.view : opening,
    upper.src !== null,
    full.src !== null,
  );
  const switchBox = useRef<HTMLSpanElement>(null);
  if (view === null) return null;
  return (
    <div className="sd-pictures">
      {both && (
        <PictureSwitch
          box={switchBox}
          view={view}
          onChange={(next) => setChosen({ id: student.id, view: next })}
        />
      )}
      {view === 'full' && full.src ? (
        <ZoomFrame
          key={full.src}
          src={full.src}
          box={student.portraitBox ?? undefined}
          onError={() => {
            // Missing for this visit (plan 5.3): back to 상반신, the switch goes, and a focus that
            // was on it goes to the name.
            const onSwitch = switchBox.current?.contains(document.activeElement) ?? false;
            full.fail();
            if (onSwitch) heading.current?.focus();
          }}
        />
      ) : (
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
    </div>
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
 * The h1 (68.6): the base name Bold and the variant smaller and muted, each on one line, then the
 * tags. Read as the whole name and the tags, "안나, 예정, 한정".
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
      {/* The tags 12px after the name: 예정 first, then 획득 유형 (통상 has none). */}
      {(!student.releasedGlobal || (student.recruitKind && student.recruitKind !== 'regular')) && (
        <span className="sd-tags">
          {!student.releasedGlobal && (
            <>
              <span className="visually-hidden">, </span>
              <SoonTag />
            </>
          )}
          {student.recruitKind && student.recruitKind !== 'regular' && (
            <>
              <span className="visually-hidden">, </span>
              <KindTag kind={student.recruitKind} />
            </>
          )}
        </span>
      )}
    </h1>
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

/**
 * A type badge (2.5): the type's fill, its icon and word on it; also the 시즌·보스 정보 boss page's
 * (88.3), where [hidden] names the kind ("부 방어 타입 ") for a screen reader.
 */
export function TypeBadge({
  color,
  icon,
  word,
  hidden,
}: {
  color: string;
  icon: string | null;
  word: string;
  hidden?: string;
}) {
  const url = usePicture(icon);
  return (
    <li className={`sd-badge type-${color}`}>
      {url && (
        <span className="game-icon sd-badge-icon" style={maskStyle(url)} aria-hidden="true" />
      )}
      {hidden && <span className="visually-hidden">{hidden}</span>}
      {word}
    </li>
  );
}

const TERRAIN_ORDER = ['street', 'outdoor', 'indoor'] as const;

/**
 * The badge row (68.6): class lettering, role, attack and defense types and position; one wrapping
 * row, each a list item. A missing value leaves its chip out.
 */
function Badges({ student }: { student: StudentDetail }) {
  const icons = useIcons();
  const position = POSITIONS.find((each) => each.value === student.position);
  return (
    <ul className="sd-badges" aria-label="학생 정보">
      <li className="sd-class">
        <RoleName role={student.role} />
      </li>
      {student.tacticRole && (
        <li className="sd-chip">
          <RoleIcon role={student.tacticRole} />
          {TACTIC_ROLE_LABELS[student.tacticRole]}
        </li>
      )}
      <TypeBadge
        color={BOSS_ATTACK_COLORS[student.attackType]}
        icon={icons?.type.attack ?? null}
        word={BOSS_ATTACK_LABELS[student.attackType]}
      />
      <TypeBadge
        color={TYPE_COLORS[student.defenseType]}
        icon={icons?.type.defense ?? null}
        word={ARMOR_TYPE_LABELS[student.defenseType]}
      />
      {position && (
        <li className="sd-chip">
          <EnglishWords en={position.en} ko={position.ko} />
        </li>
      )}
    </ul>
  );
}

/**
 * "지형" (user 2026-12-22): a labelled row of three equal cells, each the terrain icon and the grade
 * letter; the terrain word is read out, the label names the row.
 */
function TerrainRow({ terrain }: { terrain: NonNullable<StudentDetail['terrain']> }) {
  return (
    <div className="sd-row-field">
      <span className="sd-field-label" id="sd-terrain-label">
        지형
      </span>
      <ul className="sd-terrain" aria-labelledby="sd-terrain-label">
        {TERRAIN_ORDER.map((each) => (
          <li key={each} className="sd-terrain-cell">
            <TerrainIcon terrain={each} size={20} />
            <span className="visually-hidden">{TERRAIN_LABELS[each]} </span>
            {/* shortcut: the in-game mood faces have no source yet (68.1); the letter alone. */}
            <b lang="en">{terrain[each].toUpperCase()}</b>
          </li>
        ))}
      </ul>
    </div>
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

/** The WAI-ARIA tabs (as `PartyTabs`): arrows, Home and End move and choose. */
function TabList({
  tabs: shown,
  tab,
  onSelect,
  panelId,
}: {
  tabs: readonly (typeof TABS)[number][];
  tab: Tab;
  onSelect: (tab: Tab) => void;
  panelId: string;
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
    <div className="sd-tabs" role="tablist" aria-label="학생 정보 탭" onKeyDown={onKeyDown}>
      {shown.map((each, index) => (
        <button
          key={each.value}
          ref={(element) => {
            tabs.current[index] = element;
          }}
          type="button"
          role="tab"
          id={`sd-tab-${each.value}`}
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
