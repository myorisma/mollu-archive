import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  ApiError,
  type ArmorType,
  type BossAttackType,
  type Drill,
  type DrillSeason,
  type FloorDrillRun,
  fetchDrill,
  fetchMultiFloorRaid,
  type MultiFloorRaid,
  type Terrain,
} from '../api';
import { useGameButton } from '../components/GameButton';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import {
  BossLayout,
  HeadPicture,
  SkillsAndStats,
  useAddressTab,
} from '../components/raids/BossShell';
import { usePicture } from '../components/StudentFace';
import { ForecastTag, SoonTag, Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import {
  attackFromLine,
  featuredSeason,
  floorRange,
  levelRange,
  noStepsLine,
  type PageSeason,
  readSeasonParam,
  seasonState,
  timeLimit,
} from '../floorDrill';
import { DRILL_FACES, type RaidCard, squareArtOf } from '../forecast';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  DRILL_NAMES,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../labels';
import { useMediaQuery } from '../navRail';
import { BOSSES_PATH, PAGE_SIZE } from '../raids';
import { describeSkill } from '../studentDetail';
import { dateRangeText, dateText } from '../tactic/format';
import { useArrivalFocus, useArrivalFocusOnData } from '../useArrivalFocus';
import { RuleTile } from './FuturePage';
import { RaidsFailed } from './RaidsPage';
import { TabList, TypeBadge } from './StudentDetailPage';

type Answer<T> = { status: 'loaded'; data: T } | { status: 'missing' } | { status: 'failed' };

/** One page's data, asked again when [reloads] goes up; a 404 is `missing`. */
function usePage<T>(load: (signal: AbortSignal) => Promise<T>, key: string, reloads: number) {
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  // [key] and [reloads] are the inputs; [load] is a new arrow each render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    setAnswer(null);
    load(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setAnswer({ status: 'loaded', data });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setAnswer({
          status: error instanceof ApiError && error.status === 404 ? 'missing' : 'failed',
        });
      });
    return () => controller.abort();
  }, [key, reloads]);
  return answer;
}

function Back() {
  return (
    <p className="raid-back">
      <Link className="text-action" to={BOSSES_PATH}>
        ‹ 보스 정보
      </Link>
    </p>
  );
}

/** Loading, the error panel and the not-found heading, as the 총력전·대결전 page (88.3). */
function PageState({ answer, onRetry }: { answer: Answer<unknown> | null; onRetry: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The heading comes after the answer, so the focus waits for it.
  useArrivalFocusOnData(heading, answer?.status === 'missing');
  return (
    <div className="raids">
      <Back />
      {answer === null && <p role="status">불러오는 중입니다.</p>}
      {answer?.status === 'failed' && <RaidsFailed onRetry={onRetry} />}
      {answer?.status === 'missing' && (
        <>
          <title>없는 보스 · 몰루 아카이브</title>
          <h1 ref={heading} tabIndex={-1}>
            없는 보스입니다.
          </h1>
          <p>
            <Link className="text-action" to={BOSSES_PATH}>
              보스 정보로 가기
            </Link>
          </p>
        </>
      )}
    </div>
  );
}

/** SchaleDB's marks as their words, as the 총력전·대결전 page reads boss texts (88.12). */
const plainText = (text: string) =>
  describeSkill(text, null, 1)
    .map((part) => part.text)
    .join('');

/** "—" for the eye, [word] for a screen reader (rules §12). */
function None({ word = '없음' }: { word?: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">{word}</span>
    </>
  );
}

function Title({ name, heading }: { name: string; heading: RefObject<HTMLHeadingElement | null> }) {
  return (
    <div className="raid-title">
      <h1 ref={heading} tabIndex={-1} title={name}>
        {name}
      </h1>
      <Tag tone="info" look="soft" size="s">
        beta
      </Tag>
    </div>
  );
}

function ArmorBadge({ armor, as }: { armor: ArmorType; as?: 'li' | 'span' }) {
  const icons = useIcons();
  return (
    <TypeBadge
      as={as}
      color={TYPE_COLORS[armor]}
      icon={icons?.type.defense ?? null}
      word={ARMOR_TYPE_LABELS[armor]}
    />
  );
}

function AttackBadge({ attack }: { attack: BossAttackType }) {
  const icons = useIcons();
  return (
    <TypeBadge
      as="span"
      color={BOSS_ATTACK_COLORS[attack]}
      icon={icons?.type.attack ?? null}
      word={BOSS_ATTACK_LABELS[attack]}
    />
  );
}

function TerrainList({ terrains }: { terrains: readonly Terrain[] }) {
  return (
    <ul className="raid-inline">
      {terrains.map((each) => (
        <li key={each} className="icon-name">
          <TerrainIcon terrain={each} size={20} />
          {TERRAIN_LABELS[each]}
        </li>
      ))}
    </ul>
  );
}

/**
 * 「단계」 over the joined plate (88.15), all parts on one row; at 320 five parts (「100~124」) do not
 * fit, so they go in rows of three, as the 총력전 난이도 picker breaks into rows there (88.12).
 */
function StepPicker<T extends string>({
  parts,
  value,
  onChange,
}: {
  parts: readonly { value: T; label: string; heard?: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  const narrow = useMediaQuery('(width < 22.5rem)');
  return (
    <div className="raid-picker">
      <span id={`${name}-label`} className="raid-picker-label">
        단계
      </span>
      <TogglePlate
        radio={name}
        role="radiogroup"
        aria-labelledby={`${name}-label`}
        perRow={narrow && parts.length > 4 ? 3 : parts.length}
        parts={parts.map((each) => ({
          value: each.value,
          label: (
            <>
              {each.label}
              {each.heard && <span className="visually-hidden">{each.heard}</span>}
            </>
          ),
        }))}
        isOn={(each) => each === value}
        onPress={onChange}
      />
    </div>
  );
}

/**
 * A skill or rule picture (88.15): a white boss skill glyph on its navy tile, or a rule icon whole
 * on its own plate; empty without one or once it fails.
 */
function Picture({ url, tile }: { url: string | null | undefined; tile: boolean }) {
  const src = usePicture(url, 'background');
  const style = src
    ? ({ '--skill-icon': `url(${JSON.stringify(src)})` } as CSSProperties)
    : undefined;
  const classes = ['raid-skill-icon', src && 'has-picture', src && tile && 'is-tile'];
  return <span className={classes.filter(Boolean).join(' ')} style={style} aria-hidden="true" />;
}

/** The 능력치 table (88.15): one row per 구간 or 단계, the picked one marked as 88.12. */
function StepTable({
  last,
  rows,
  picked,
}: {
  last: string;
  rows: readonly { key: string; word: string; level: string; value: ReactNode }[];
  picked: string;
}) {
  return (
    <section className="surface raid-stats" aria-labelledby="raid-stats-title">
      <h2 id="raid-stats-title">능력치</h2>
      <table className="raid-stat-table floor-drill-table">
        <caption className="visually-hidden">단계별 능력치</caption>
        <thead>
          <tr>
            <th scope="col">단계</th>
            <th scope="col">레벨</th>
            <th scope="col">{last}</th>
          </tr>
        </thead>
        {rows.map((row) => (
          <tbody key={row.key} className={row.key === picked ? 'is-picked' : undefined}>
            <tr>
              <th scope="row">
                {row.word}
                {row.key === picked && <span className="visually-hidden">, 고른 단계</span>}
              </th>
              <td className="floor-drill-num">{row.level}</td>
              <td className="floor-drill-num">{row.value}</td>
            </tr>
          </tbody>
        ))}
      </table>
    </section>
  );
}

const runText = (run: FloorDrillRun) =>
  dateRangeText(Date.parse(run.startsAt), run.endsAt ? Date.parse(run.endsAt) : null);

/**
 * [run]'s dates in two whole parts, the second from 「~」, so a narrow line breaks only there. A
 * forecast's 「예상」 is in the last part, so the tag is never alone on a line. In a range across two
 * years that part with the tag is too wide at 320: the tag is then in both parts, and the styles
 * show the first part's in the narrow form and the last part's elsewhere.
 */
function RunParts({ run }: { run: FloorDrillRun }) {
  const [from, to] = runText(run).split(' ~');
  // The end has its year only when it differs from the start's.
  const twoYears = /\d{4}/.test(to ?? '');
  const tag = run.forecast && (
    <>
      {' '}
      <ForecastTag />
    </>
  );
  return (
    <>
      <span>
        {from}
        {to === undefined && tag}
        {twoYears && <span className="floor-drill-at-start">{tag}</span>}
      </span>
      {to !== undefined && (
        <>
          {' '}
          <span>
            ~{to}
            {twoYears ? <span className="floor-drill-at-end">{tag}</span> : tag}
          </span>
        </>
      )}
    </>
  );
}

type ListSeason = PageSeason & { armorType: ArmorType; terrain: Terrain; id: string };

/**
 * 시즌 (88.6, 88.15): newest first as the server sends them, 20 rows then 더 보기. The 콘텐츠 cell is
 * the season's 방어 타입. With [onPick] each row is a button that shows that season.
 */
function SeasonList({
  seasons,
  picked,
  onPick,
}: {
  seasons: readonly ListSeason[];
  picked?: string;
  onPick?: (id: string, row: HTMLElement) => void;
}) {
  const at = picked ? seasons.findIndex((each) => each.id === picked) : -1;
  // A picked season past the first 20 opens the list far enough to show it (88.15).
  const [shown, setShown] = useState(() =>
    Math.max(PAGE_SIZE, Math.ceil((at + 1) / PAGE_SIZE) * PAGE_SIZE),
  );
  const more = useGameButton('sub');
  // The last 더 보기 goes away: focus moves to the first row it added (as BossSeasons).
  const [focusAt, setFocusAt] = useState<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (focusAt === null) return;
    (listRef.current?.children[focusAt] as HTMLElement | undefined)?.focus();
    setFocusAt(null);
  }, [focusAt]);
  const now = new Date();
  const list = seasons.slice(0, shown);
  const pick = onPick && seasons.length > 1 ? onPick : undefined;
  return (
    <section className="raid-seasons">
      <div className="raid-seasons-head">
        <h2>시즌</h2>
      </div>
      {pick && (
        <p className="raid-muted floor-drill-hint">
          시즌을 누르면 그 시즌의 규칙과 방어 타입·지형으로 바뀌어요.
        </p>
      )}
      <div className="raid-dated-head" aria-hidden="true">
        <span>시즌</span>
        <span>방어 타입</span>
        <span>지형</span>
        <span>일본</span>
        <span>한국</span>
      </div>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ol ref={listRef} className="raid-dated" role="list">
        {list.map((season) => {
          const state = seasonState(season, now, seasons);
          const cells = (
            <>
              <span className="raid-dated-season">
                <b>{season.season ? `시즌 ${season.season}` : <None word="번호 없음" />}</b>
                {state === 'now' && (
                  <Tag tone="good" look="soft" size="s">
                    진행 중
                  </Tag>
                )}
                {state === 'soon' && <SoonTag size="s" />}
              </span>
              <span className="raid-dated-kind">
                <ArmorBadge armor={season.armorType} as="span" />
              </span>
              <span className="raid-dated-terrain">
                <TerrainIcon terrain={season.terrain} />
                {TERRAIN_LABELS[season.terrain]}
              </span>
              <span className="raid-dated-jp">
                <span className="raid-dated-label">일본</span>
                <span className="raid-dated-date">{season.jp ? runText(season.jp) : <None />}</span>
              </span>
              <span className="raid-dated-kr">
                <span className="raid-dated-label">한국</span>
                <span className="raid-dated-date">{season.kr ? runText(season.kr) : <None />}</span>
                {season.kr?.forecast && <ForecastTag />}
              </span>
            </>
          );
          const classes = [
            'raid-dated-row',
            season.kr?.forecast && 'is-forecast',
            pick && 'is-pickable',
            pick && season.id === picked && 'is-picked',
          ];
          return (
            <li key={season.id} className={classes.filter(Boolean).join(' ')} tabIndex={-1}>
              {pick ? (
                <button
                  type="button"
                  className="floor-drill-row"
                  aria-pressed={season.id === picked}
                  onClick={(event) => pick(season.id, event.currentTarget)}
                >
                  {cells}
                </button>
              ) : (
                cells
              )}
            </li>
          );
        })}
      </ol>
      {list.length < seasons.length && (
        <p className="raid-more">
          <button
            type="button"
            className={more.className}
            style={more.style}
            onClick={() => {
              setShown(shown + PAGE_SIZE);
              if (shown + PAGE_SIZE >= seasons.length) setFocusAt(shown);
            }}
          >
            더 보기
          </button>
          <span className="raid-count">
            {list.length} / {seasons.length}
          </span>
        </p>
      )}
    </section>
  );
}

// -------------------------------------------------------------------------------------------------
// 제약해제결전
// -------------------------------------------------------------------------------------------------

/**
 * 제약해제결전 pages have the boss page's tabs, without 보상 (88.16); 스킬·능력치 only with 구간
 * (rules §12).
 */
const FLOOR_TABS = [
  { value: 'skills', label: '스킬·능력치' },
  { value: 'seasons', label: '시즌' },
] as const;

/** `/raids/floor/{bossKey}`, one 제약해제결전 boss (direction.md 88.15, 88.16; beta). */
export function MultiFloorRaidPage({ bossKey }: { bossKey: string }) {
  const [reloads, setReloads] = useState(0);
  const answer = usePage((signal) => fetchMultiFloorRaid(bossKey, signal), bossKey, reloads);
  if (answer?.status !== 'loaded')
    return <PageState answer={answer} onRetry={() => setReloads((n) => n + 1)} />;
  return <FloorView data={answer.data} />;
}

function FloorView({ data }: { data: MultiFloorRaid }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const { boss, sections } = data;
  const top = sections.at(-1);
  // The picker starts on the highest 구간 (88.15).
  const [chosen, setChosen] = useState<number | null>(null);
  const picked = chosen ?? sections.length - 1;
  const section = sections[picked];
  const featured = featuredSeason(data.seasons, new Date());
  const skills = section?.skills ?? null;
  const withPictures = sections.some((each) => each.skills?.some((skill) => skill.iconUrl));
  const fromLine = attackFromLine(sections);
  const tabs = sections.length > 0 ? FLOOR_TABS : FLOOR_TABS.slice(1);
  const [tab, setTab] = useAddressTab(tabs);
  const card: RaidCard = {
    tone: 'boss',
    name: boss.name,
    season: null,
    armorTypes: [featured?.armorType ?? boss.armorTypes[0] ?? 'light'],
    attackType: top?.attackType ?? null,
    attackHint: top ? floorRange(top.fromFloor, top.toFloor) : null,
    terrain: featured?.terrain ?? boss.terrains,
    ground: featured?.terrain ?? boss.terrains[0] ?? 'outdoor',
    boss: {
      name: boss.name,
      portraitUrl: boss.portraitUrl,
      lobbyBgUrl: boss.lobbyBgUrl,
      portraitFace: boss.portraitFace,
    },
    rules: [],
    ...squareArtOf(boss.bossKey, boss.portraitFace),
  };
  return (
    <div className="raids">
      <title>{`${boss.name} · 몰루 아카이브`}</title>
      <Back />
      <Title name={boss.name} heading={heading} />
      <BossLayout
        tall={false}
        head={<HeadPicture card={card} />}
        about={
          <dl className="details raid-facts">
            <dt>콘텐츠</dt>
            <dd>
              <span className="kind-word is-plain">제약해제결전</span>
            </dd>
            <dt>방어 타입</dt>
            <dd>
              <ul className="raid-inline">
                {boss.armorTypes.map((each) => (
                  <ArmorBadge key={each} armor={each} />
                ))}
              </ul>
            </dd>
            <dt>지형</dt>
            <dd>
              <TerrainList terrains={boss.terrains} />
            </dd>
            {top && (
              <>
                <dt>공격 타입</dt>
                <dd>
                  <AttackBadge attack={top.attackType} />
                  <span className="raid-attack-hint">
                    ({floorRange(top.fromFloor, top.toFloor)})
                  </span>
                  {fromLine && <span className="raid-muted floor-drill-note">{fromLine}</span>}
                </dd>
              </>
            )}
          </dl>
        }
      >
        {/* With 시즌 alone, no tab row: the panel stands alone as on 종합전술시험 (88.16). */}
        {tabs.length > 1 && (
          <TabList
            tabs={tabs}
            tab={tab}
            onSelect={setTab}
            panelId="raid-panel"
            label="보스 정보 탭"
            idPrefix="raid-tab"
          />
        )}
        <div
          className="raid-panel"
          {...(tabs.length > 1 && {
            role: 'tabpanel',
            id: 'raid-panel',
            'aria-labelledby': `raid-tab-${tab}`,
          })}
        >
          {tab === 'skills' && section && (
            <StepPicker
              parts={sections.map((each, at) => ({
                value: String(at),
                label: `${each.fromFloor}~${each.toFloor}`,
                heard: '단계',
              }))}
              value={String(picked)}
              onChange={(value) => setChosen(Number(value))}
            />
          )}
          {tab === 'skills' && section && (
            <SkillsAndStats
              pick={picked}
              skills={
                skills &&
                skills.length > 0 && (
                  <section className={`surface raid-skills${withPictures ? '' : ' no-pictures'}`}>
                    <h2>보스 스킬</h2>
                    <p className="raid-basis">
                      {floorRange(section.fromFloor, section.toFloor)} 기준
                    </p>
                    <ul>
                      {skills.map((skill, at) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: by place; names may repeat.
                        <li key={at}>
                          {withPictures && <Picture url={skill.iconUrl} tile />}
                          <div className="raid-skill-body">
                            <div className="raid-skill-name">
                              <h3 title={skill.name}>{skill.name}</h3>
                              {skill.kind && (
                                <Tag tone="info" look="solid" size="s">
                                  {skill.kind === 'ex' ? 'EX' : '강화'}
                                </Tag>
                              )}
                            </div>
                            <p>{plainText(skill.description)}</p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              }
              stats={
                sections.length > 0 && (
                  <StepTable
                    last="공격 타입"
                    picked={String(picked)}
                    rows={sections.map((each, at) => ({
                      key: String(at),
                      word: floorRange(each.fromFloor, each.toFloor),
                      level: levelRange(each.minLevel, each.maxLevel),
                      value: BOSS_ATTACK_LABELS[each.attackType],
                    }))}
                  />
                )
              }
            />
          )}
          {tab === 'seasons' &&
            (data.seasons.length > 0 ? (
              <SeasonList
                seasons={data.seasons.map((each, at) => ({
                  ...each,
                  id: String(each.season ?? `n${at}`),
                }))}
              />
            ) : (
              <section className="raid-seasons">
                <h2>시즌</h2>
                <p className="raid-muted">이 보스의 시즌이 아직 없습니다.</p>
              </section>
            ))}
        </div>
      </BossLayout>
    </div>
  );
}

// -------------------------------------------------------------------------------------------------
// 종합전술시험
// -------------------------------------------------------------------------------------------------

/** `/raids/drill/{dungeonType}`, one 종합전술시험 kind (direction.md 88.15, 88.16: no tabs; beta). */
export function DrillPage({ dungeonType }: { dungeonType: string }) {
  const [reloads, setReloads] = useState(0);
  const answer = usePage((signal) => fetchDrill(dungeonType, signal), dungeonType, reloads);
  if (answer?.status !== 'loaded')
    return <PageState answer={answer} onRetry={() => setReloads((n) => n + 1)} />;
  return <DrillView data={answer.data} />;
}

const seasonId = (season: DrillSeason, at: number) =>
  season.season ? String(season.season) : `n${at}`;

/** A season's name in a sentence: 「시즌 N」, else its start date (88.15). */
function seasonWord(season: DrillSeason): string {
  if (season.season) return `시즌 ${season.season}`;
  const run = season.kr ?? season.jp;
  return `${run ? dateText(run.startsAt) : ''} 시즌`;
}

function DrillView({ data }: { data: Drill }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const navigate = useNavigate();
  const location = useLocation();
  const name = DRILL_NAMES[data.drill.dungeonType];
  const seasons = data.seasons.map((each, at) => ({ ...each, id: seasonId(each, at) }));
  const wanted = readSeasonParam(location.search);
  // A season with no number has no id for the address, so the pick is also kept here.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const season =
    seasons.find((each) => each.id === pickedId) ??
    seasons.find((each) => wanted !== null && each.season === wanted) ??
    featuredSeason<(typeof seasons)[number]>(seasons, new Date());
  const [announce, setAnnounce] = useState('');
  // The picked 단계 stays when the season changes; it starts on the highest (88.15).
  const [chosen, setChosen] = useState<number | null>(null);
  const steps = season?.steps ?? [];
  const step = steps.find((each) => each.step === chosen) ?? steps.at(-1);
  // The pressed row stays where it was: the facts beside the head card change height with the
  // season (88.16), and WebKit has no scroll anchoring to make up for it.
  const kept = useRef<{ row: HTMLElement; top: number } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once the new season is drawn
  useLayoutEffect(() => {
    const keep = kept.current;
    kept.current = null;
    if (!keep) return;
    const moved = keep.row.getBoundingClientRect().top - keep.top;
    if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
  }, [season?.id]);
  const pick = (id: string, row: HTMLElement) => {
    const next = seasons.find((each) => each.id === id);
    if (!next) return;
    kept.current = { row, top: row.getBoundingClientRect().top };
    setPickedId(id);
    setAnnounce(
      next.steps.length === 0
        ? noStepsLine(seasonWord(next))
        : next.season
          ? `시즌 ${next.season} 규칙을 보여 줘요`
          : '번호 없는 시즌 규칙을 보여 줘요',
    );
    const query = next.season ? `?season=${next.season}` : '';
    navigate({ search: query }, { replace: true, preventScrollReset: true });
  };
  const top = steps.at(-1);
  const card: RaidCard = {
    tone: 'drill',
    name,
    season: null,
    armorTypes: season ? [season.armorType] : [],
    attackType: season?.attackType ?? null,
    terrain: season?.terrain ?? null,
    ground: season?.terrain ?? 'street',
    boss: {
      name,
      portraitUrl: data.drill.artUrl,
      lobbyBgUrl: null,
      portraitFace: { x: 50, y: 50, scale: 1 },
    },
    rules: top?.rules.map((rule) => ({ name: rule.name, iconUrl: rule.iconUrl })) ?? [],
    squareArt: DRILL_FACES[data.drill.dungeonType],
    drillGround: data.drill.groundUrl ?? null,
  };
  const seasonCell = season && (
    <>
      {season.season ? `시즌 ${season.season}` : <None word="번호 없음" />}
      {season.kr ? (
        <span className="floor-drill-note">
          {' '}
          <RunParts run={season.kr} />
        </span>
      ) : (
        season.jp && (
          <span className="floor-drill-note">
            {' '}
            일본 <RunParts run={season.jp} />
          </span>
        )
      )}
    </>
  );
  return (
    <div className="raids">
      <title>{`${name} · 몰루 아카이브`}</title>
      <Back />
      <Title name={name} heading={heading} />
      <p className="visually-hidden" aria-live="polite">
        {announce}
      </p>
      <BossLayout
        tall={false}
        head={<HeadPicture card={card} />}
        about={
          <dl className="details raid-facts">
            <dt>콘텐츠</dt>
            <dd>
              <span className="kind-word is-plain">종합전술시험</span>
            </dd>
            {season && (
              <>
                <dt>보는 시즌</dt>
                <dd>{seasonCell}</dd>
                <dt>방어 타입</dt>
                <dd>
                  <ul className="raid-inline">
                    <ArmorBadge armor={season.armorType} />
                  </ul>
                </dd>
                <dt>지형</dt>
                <dd>
                  <TerrainList terrains={[season.terrain]} />
                </dd>
              </>
            )}
            <dt>공격 타입</dt>
            <dd>
              <AttackBadge attack={season?.attackType ?? 'normal'} />
            </dd>
            {/* The card's rule icons, out of it (88.16), each named as there. */}
            {card.rules.length > 0 && (
              <>
                <dt>규칙</dt>
                <dd>
                  <ul className="raid-inline">
                    {card.rules.map((rule, at) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: two rules may share a name, and the list never reorders.
                      <li key={at}>
                        <RuleTile name={rule.name} url={rule.iconUrl} />
                      </li>
                    ))}
                  </ul>
                </dd>
              </>
            )}
          </dl>
        }
      >
        {/* No tabs (88.16), but the panel caps and columns all the same. */}
        <div className="raid-panel">
          {season && steps.length === 0 && (
            // One box where picker, rules and table stand (88.15); no 「단계」 label over it.
            <div className="list-empty floor-drill-empty">
              <p className="list-empty-title">이 시즌은 단계 정보가 아직 없어요.</p>
              {seasons.length > 1 && (
                <p className="list-empty-hint">
                  시즌 목록에서 다른 시즌을 누르면 그 시즌의 규칙을 볼 수 있어요.
                </p>
              )}
            </div>
          )}
          {step && (
            <StepPicker
              parts={steps.map((each) => ({ value: String(each.step), label: `${each.step}단계` }))}
              value={String(step.step)}
              onChange={(value) => setChosen(Number(value))}
            />
          )}
          {season && step && (
            <section className="surface raid-skills">
              <h2>시험 규칙</h2>
              <p className="raid-basis">
                {seasonWord(season)} · {step.step}단계 기준 · 지형과 방어 타입 말고
              </p>
              {step.rules.length > 0 ? (
                <ul className="floor-drill-rules">
                  {step.rules.map((rule, at) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: by place; names may repeat.
                    <li key={at}>
                      <Picture url={rule.iconUrl} tile={false} />
                      <div className="raid-skill-body">
                        <h3>{rule.name}</h3>
                        {rule.description && <p>{plainText(rule.description)}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="raid-muted">이 단계에는 지형과 방어 타입 말고 다른 규칙이 없어요.</p>
              )}
            </section>
          )}
          {step && (
            <StepTable
              last="제한 시간"
              picked={String(step.step)}
              rows={steps.map((each) => ({
                key: String(each.step),
                word: `${each.step}단계`,
                level: String(each.level),
                value: timeLimit(each.battleSeconds),
              }))}
            />
          )}
          {seasons.length > 0 ? (
            <SeasonList seasons={seasons} picked={season?.id} onPick={pick} />
          ) : (
            <section className="raid-seasons">
              <h2>시즌</h2>
              <p className="raid-muted">이 시험의 시즌이 아직 없습니다.</p>
            </section>
          )}
        </div>
      </BossLayout>
    </div>
  );
}
