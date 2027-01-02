import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link, useLocation } from 'react-router';
import { ApiError, type Boss, type BossSkill, type Difficulty, fetchBossSkills } from '../api';
import { difficultyOptions, skillsFor, skillText } from '../bossStats';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import { KindWord } from '../components/KindWord';
import { Toggles } from '../components/list/FilterPanel';
import {
  BossRewards,
  hasBossRewards,
  type RewardsAnswer,
  useBossRewards,
} from '../components/raids/BossRewards';
import { BossSeasons } from '../components/raids/BossSeasons';
import {
  BossLayout,
  HeadPicture,
  SkillsAndStats,
  useAddressTab,
} from '../components/raids/BossShell';
import { BossStats, DifficultyWord } from '../components/raids/BossStats';
import { DifficultyPicker } from '../components/raids/DifficultyPicker';
import { japanNewestFirst, useRankingList } from '../components/raids/rankingSeasons';
import { usePicture } from '../components/StudentFace';
import { ForecastTag, SoonTag, Tag } from '../components/Tag';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  CONTENT_LABELS,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../labels';
import {
  BOSSES_PATH,
  bossTacticsHref,
  featuredRow,
  RAIDS_PATH,
  type RaidContent,
  type RaidRow,
  raidFilterQuery,
  raidRows,
  seasonDates,
} from '../raids';
import { numberText } from '../rankingCurve';
import { readSearch, searchAddress } from '../rankingSearch';
import { statsFrom } from '../statsOrigin';
import { describeSkill } from '../studentDetail';
import { bossPictures } from '../tactic/editor/preview';
import { dateRangeText } from '../tactic/format';
import { useArrivalFocus } from '../useArrivalFocus';
import { useScrollPlace } from '../useScrollPlace';
import { type RaidData, RaidsFailed, useRaidData } from './RaidsPage';
import { TabList, TypeBadge } from './StudentDetailPage';

/**
 * `/raids/{bossKey}`, one boss of 시즌·보스 정보 (spec 7, direction.md 88.3, 88.6, 88.16; beta): the
 * title row, the head card, the facts and links, 최근 시즌 and 플래티넘 컷, then the tabs: the boss
 * skills (spec 11.1 "Exception: boss skill text") with 능력치, the boss's seasons, and its 순위 보상
 * and 점수 보상 (88.8 to 88.10). No profile or rules text (spec 11.1). An unknown key stays at its address with
 * "없는 보스입니다.".
 */
export function RaidBossPage({ bossKey }: { bossKey: string }) {
  const [reloads, setReloads] = useState(0);
  const answer = useRaidData(reloads);
  const [skills, setSkills] = useState<BossSkill[] | 'failed' | null>(null);
  // Asked with the page. Only an address that opens on 보상, or 시즌 alone (below), waits for it;
  // elsewhere the tab joins the row when the answer comes (88.16).
  const rewards = useBossRewards(bossKey);
  const opensOnRewards = new URLSearchParams(useLocation().search).get('tab') === 'rewards';

  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    setSkills(null);
    fetchBossSkills(bossKey, controller.signal)
      .then((list) => {
        // Taken down (null) draws as none: the section is left out (88.6).
        if (!controller.signal.aborted) setSkills(list ?? []);
      })
      .catch((error) => {
        // An unknown boss is a 404: the page says so from the boss list.
        if (!controller.signal.aborted)
          setSkills(error instanceof ApiError && error.status === 404 ? [] : 'failed');
      });
    return () => controller.abort();
  }, [bossKey, reloads]);

  // With no skills and no 능력치, 시즌 would stand alone and the whole tab row would come above it
  // with 보상 (rules §12 "nothing jumps"): that page waits for 보상 too.
  const seasonsAlone =
    answer?.status === 'loaded' &&
    Array.isArray(skills) &&
    skills.length === 0 &&
    answer.data.bosses.find((each) => each.key === bossKey)?.stats.length === 0;
  const retry = () => setReloads((n) => n + 1);
  const back = (
    <p className="raid-back">
      <Link className="text-action" to={BOSSES_PATH}>
        ‹ 보스 정보
      </Link>
    </p>
  );
  if (
    answer === null ||
    (answer.status === 'loaded' &&
      (skills === null || ((opensOnRewards || seasonsAlone) && rewards.rewards === null)))
  )
    return (
      <div className="raids">
        {back}
        <p role="status">불러오는 중입니다.</p>
      </div>
    );
  if (answer.status === 'failed' || skills === 'failed' || skills === null)
    return (
      <div className="raids">
        {back}
        <RaidsFailed onRetry={retry} />
      </div>
    );
  const boss = answer.data.bosses.find((each) => each.key === bossKey);
  if (!boss) return <MissingBoss back={back} />;
  return <BossView boss={boss} data={answer.data} skills={skills} rewards={rewards} back={back} />;
}

function MissingBoss({ back }: { back: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  return (
    <div className="raids">
      <title>없는 보스 · 몰루 아카이브</title>
      {back}
      <h1 ref={heading} tabIndex={-1}>
        없는 보스입니다.
      </h1>
      <p>
        <Link className="text-action" to={BOSSES_PATH}>
          보스 정보로 가기
        </Link>
      </p>
    </div>
  );
}

/**
 * The boss page's tabs (88.16): 스킬·능력치 only when the boss has either, 보상 only when it has
 * rewards (rules §12: a panel with nothing in it is not drawn).
 */
const TABS = [
  { value: 'skills', label: '스킬·능력치' },
  { value: 'seasons', label: '시즌' },
  { value: 'rewards', label: '보상' },
] as const;

function BossView({
  boss,
  data,
  skills,
  rewards,
  back,
}: {
  boss: Boss;
  data: RaidData;
  skills: BossSkill[];
  rewards: RewardsAnswer;
  back: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const icons = useIcons();
  const location = useLocation();
  const [content, setContent] = useState<RaidContent | null>(null);
  const tall = usePicture(boss.portraitUrl, 'background');
  const ranking = useRankingList();
  // 보스 통계's 「‹ 보스 정보」 or Back comes to the same place (88.19), once the cut card is in.
  const restores = useScrollPlace(ranking !== null);
  useArrivalFocus(heading, restores);
  const now = new Date();
  const terrain = boss.terrains[0] ?? 'street';
  const pictures = bossPictures(boss, 'normal', terrain);
  const both = boss.supportsTotalAssault && boss.supportsGrandAssault;
  const own = data.seasons.filter((season) => season.bossKey === boss.key);
  const rows = raidRows(own, data.bosses, now, data.forecast);
  const seasons = rows.filter((row) => content === null || row.season.content === content);
  const contents = (Object.keys(CONTENT_LABELS) as RaidContent[]).filter((each) =>
    each === 'total_assault' ? boss.supportsTotalAssault : boss.supportsGrandAssault,
  );
  // One picker for 보스 스킬 and 상세 능력치, from the boss's highest difficulty (88.12).
  const options = difficultyOptions(boss.stats, skills);
  const [chosen, setChosen] = useState<Difficulty | null>(null);
  const picked = chosen ?? options.at(-1) ?? null;
  const shownSkills = skillsFor(skills, picked);
  const answer = rewards.rewards;
  // A load error keeps the tab, so its panel can ask again (rules §12).
  const withRewards = answer === 'failed' || (answer !== null && hasBossRewards(answer, rows));
  const withSkills = skills.length > 0 || boss.stats.length > 0;
  const tabs = TABS.filter(
    (each) => (each.value !== 'skills' || withSkills) && (each.value !== 'rewards' || withRewards),
  );
  const [tab, setTab] = useAddressTab(tabs);
  // A retry that answers with no rewards takes the tab and its panel away under the focus: the
  // focus goes to the first tab, or to the h1 when no tab row is left (rules §12).
  const hadRewards = useRef(withRewards);
  const firstTab = tabs[0]?.value;
  useLayoutEffect(() => {
    const lost = hadRewards.current && !withRewards;
    hadRewards.current = withRewards;
    if (lost && (document.activeElement === null || document.activeElement === document.body))
      (document.getElementById(`raid-tab-${firstTab}`) ?? heading.current)?.focus();
  }, [withRewards, firstTab]);
  const latest = featuredRow(rows);
  const cutSeason = japanNewestFirst(own).find((season) => ranking?.get(season.id)?.cut != null);
  const cut = cutSeason && ranking?.get(cutSeason.id);

  return (
    <div className="raids">
      <title>{`${boss.name} · 몰루 아카이브`}</title>
      {back}
      {/* The h1 and the beta tag in a title row above the card, full width (88.6). */}
      <div className="raid-title">
        <h1 ref={heading} tabIndex={-1} title={boss.name}>
          {boss.name}
        </h1>
        <Tag tone="info" look="soft" size="s">
          beta
        </Tag>
      </div>
      <BossLayout
        tall={tall !== null}
        head={
          <HeadPicture
            tall={tall}
            card={{
              tone: 'boss',
              name: boss.name,
              season: null,
              armorTypes: [boss.armorType, ...(boss.subArmorType ? [boss.subArmorType] : [])],
              subArmor: true,
              attackType: boss.attackTypeInsane ?? null,
              attackHint: '인세인 이상',
              terrain: boss.terrains,
              ground: terrain,
              boss: {
                name: boss.name,
                portraitUrl: pictures.portraitUrl,
                lobbyBgUrl: pictures.lobbyBgUrl,
                portraitFace: pictures.portraitFace,
              },
              rules: [],
            }}
          />
        }
        about={
          <>
            <dl className="details raid-facts">
              <dt>콘텐츠</dt>
              <dd className="raid-inline raid-contents">
                {contents.map((each) => (
                  <KindWord key={each} content={each} piece />
                ))}
              </dd>
              <dt>방어 타입</dt>
              <dd>
                <ul className="raid-inline">
                  <TypeBadge
                    color={TYPE_COLORS[boss.armorType]}
                    icon={icons?.type.defense ?? null}
                    word={ARMOR_TYPE_LABELS[boss.armorType]}
                  />
                  {boss.subArmorType && (
                    <TypeBadge
                      color={TYPE_COLORS[boss.subArmorType]}
                      icon={icons?.type.defense ?? null}
                      word={ARMOR_TYPE_LABELS[boss.subArmorType]}
                      hidden="부 방어 타입 "
                    />
                  )}
                </ul>
              </dd>
              <dt>지형</dt>
              <dd>
                <ul className="raid-inline">
                  {boss.terrains.map((each) => (
                    <li key={each} className="icon-name">
                      <TerrainIcon terrain={each} size={20} />
                      {TERRAIN_LABELS[each]}
                    </li>
                  ))}
                </ul>
              </dd>
              {/* Out of the card (88.16): the chip of 64.2 from Insane up. */}
              {boss.attackTypeInsane && (
                <>
                  <dt>공격 타입</dt>
                  <dd>
                    <TypeBadge
                      as="span"
                      color={BOSS_ATTACK_COLORS[boss.attackTypeInsane]}
                      icon={icons?.type.attack ?? null}
                      word={BOSS_ATTACK_LABELS[boss.attackTypeInsane]}
                    />
                    <span className="raid-attack-hint">(인세인 이상)</span>
                  </dd>
                </>
              )}
            </dl>
            <p className="raid-boss-links">
              <Link className="text-action" to={bossTacticsHref(boss.key)}>
                이 보스 택틱 보기
              </Link>
              <Link
                className="text-action"
                to={searchAddress({ ...readSearch(''), boss: boss.key })}
                state={statsFrom(location)}
              >
                보스 통계 ›
              </Link>
            </p>
          </>
        }
        glance={
          (latest || cut) && (
            <>
              {latest && <RecentSeason row={latest} />}
              {cut && cutSeason && (
                <div className="raid-glance-card">
                  <p className="raid-glance-label">플래티넘 컷</p>
                  <p className="raid-glance-cut">{numberText(cut.cut ?? 0)}점</p>
                  <p className="raid-glance-note">
                    {CONTENT_LABELS[cutSeason.content]} 시즌 {cutSeason.jp?.display} ·{' '}
                    {numberText(cut.platinumRank)}위
                  </p>
                </div>
              )}
            </>
          )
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
          {tab === 'skills' && (
            <>
              {picked && <DifficultyPicker options={options} value={picked} onChange={setChosen} />}
              <SkillsAndStats
                pick={picked}
                skills={
                  shownSkills.length > 0 && (
                    <section className="surface raid-skills">
                      <h2>보스 스킬</h2>
                      {/* Only where a text follows the difficulty (none before the next import). */}
                      {picked && skills.some((skill) => skill.descriptions.length > 0) && (
                        <p className="raid-basis">
                          <DifficultyWord difficulty={picked} /> 기준
                        </p>
                      )}
                      <ul>
                        {shownSkills.map((skill) => (
                          // Two skills may share a name, never a name and a text (the import drops twins).
                          <li key={`${skill.name}\n${skill.description}`}>
                            <SkillIcon url={skill.iconUrl} />
                            <div className="raid-skill-body">
                              <div className="raid-skill-name">
                                <h3 title={skill.name}>{skill.name}</h3>
                                {skill.kind && (
                                  <Tag tone="info" look="solid" size="s">
                                    {skill.kind === 'ex' ? 'EX' : '강화'}
                                  </Tag>
                                )}
                              </div>
                              {/* A mark as its word. A `<?n>` number slot is dropped: no Parameters are kept
                                  (spec 11.1); SchaleDB's boss texts have none today. */}
                              <p>
                                {describeSkill(skillText(skill, picked), null, 1)
                                  .map((part) => part.text)
                                  .join('')}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )
                }
                stats={boss.stats.length > 0 && <BossStats stats={boss.stats} picked={picked} />}
              />
            </>
          )}
          {tab === 'seasons' && (
            <section className="raid-seasons">
              <div className="raid-seasons-head">
                <h2>시즌</h2>
                <Link
                  className="text-action"
                  to={`${RAIDS_PATH}${raidFilterQuery({ content: null, boss: boss.key })}`}
                >
                  시즌 정보에서 보기
                </Link>
              </div>
              {both && (
                <div className="filter-row">
                  <Toggles
                    label="콘텐츠"
                    value={content}
                    options={contents.map((value) => ({ value, label: CONTENT_LABELS[value] }))}
                    onChange={setContent}
                  />
                </div>
              )}
              {seasons.length > 0 ? (
                <BossSeasons key={content ?? ''} rows={seasons} />
              ) : (
                <p className="raid-muted">이 보스의 한국 시즌이 아직 없습니다.</p>
              )}
            </section>
          )}
          {tab === 'rewards' && <BossRewards boss={boss} rows={rows} answer={rewards} />}
        </div>
      </BossLayout>
    </div>
  );
}

/** "—" for the eye, [word] for a screen reader (rules §12). */
function None({ word = '없음' }: { word?: string }) {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">{word}</span>
    </>
  );
}

/**
 * 「최근 시즌」 (88.16): the season the `/bosses` card names (88.12), its kind, number and state, then
 * the Korean and Japanese dates; a forecast carries 「예상」, a server with no date reads 「—」.
 */
function RecentSeason({ row }: { row: RaidRow }) {
  const { jp, kr } = seasonDates(row);
  return (
    <div className="raid-glance-card">
      <p className="raid-glance-label">최근 시즌</p>
      <p className="raid-glance-head">
        <KindWord content={row.season.content} piece />
        <b>{row.display ? `시즌 ${row.display}` : <None word="번호 없음" />}</b>
        {row.state === 'now' && (
          <Tag tone="good" look="soft" size="s">
            진행 중
          </Tag>
        )}
        {row.state === 'soon' && <SoonTag size="s" />}
      </p>
      <p className="raid-glance-date">
        <span>한국</span>
        {dateRangeText(kr.startsAt, kr.endsAt)}
        {kr.kind === 'forecast' && <ForecastTag />}
      </p>
      <p className="raid-glance-date">
        <span>일본</span>
        {jp ? dateRangeText(jp.startsAt, jp.endsAt) : <None />}
      </p>
    </div>
  );
}

/**
 * The 48px picture column (88.12): the icon whole, with its own colours (a background, not a mask),
 * or empty without one or once it fails to load.
 */
function SkillIcon({ url }: { url: string | null | undefined }) {
  const src = usePicture(url, 'background');
  const picture = src
    ? ({ '--skill-icon': `url(${JSON.stringify(src)})` } as CSSProperties)
    : undefined;
  return (
    <span
      className={src ? 'raid-skill-icon has-picture' : 'raid-skill-icon'}
      style={picture}
      aria-hidden="true"
    />
  );
}
