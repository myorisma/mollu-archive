import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, type Boss, type BossSkill, type Difficulty, fetchBossSkills } from '../api';
import { difficultyOptions, skillsFor, skillText } from '../bossStats';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import { KindWord } from '../components/KindWord';
import { Toggles } from '../components/list/FilterPanel';
import { BossRewards } from '../components/raids/BossRewards';
import { BossSeasons } from '../components/raids/BossSeasons';
import { BossStats, DifficultyWord } from '../components/raids/BossStats';
import { DifficultyPicker } from '../components/raids/DifficultyPicker';
import { RankingCard } from '../components/raids/RankingCard';
import { usePicture } from '../components/StudentFace';
import { Tag } from '../components/Tag';
import { ARMOR_TYPE_LABELS, CONTENT_LABELS, TERRAIN_LABELS, TYPE_COLORS } from '../labels';
import {
  BOSSES_PATH,
  bossTacticsHref,
  RAIDS_PATH,
  type RaidContent,
  raidFilterQuery,
  raidRows,
} from '../raids';
import { describeSkill } from '../studentDetail';
import { bossPictures } from '../tactic/editor/preview';
import { useArrivalFocus } from '../useArrivalFocus';
import { useFitsWindow } from '../useFitsWindow';
import { RaidCardView } from './FuturePage';
import { type RaidData, RaidsFailed, useRaidData } from './RaidsPage';
import { TypeBadge } from './StudentDetailPage';

/**
 * `/raids/{bossKey}`, one boss of 시즌·보스 정보 (spec 7, direction.md 88.3, 88.6; beta): the title
 * row, the head card, the facts, the boss skills (spec 11.1 "Exception: boss skill text"), the
 * boss's seasons and its 순위 보상 and 점수 보상 (88.8 to 88.10). No profile or rules text (spec 11.1). An unknown key stays at its address with
 * "없는 보스입니다.".
 */
export function RaidBossPage({ bossKey }: { bossKey: string }) {
  const [reloads, setReloads] = useState(0);
  const answer = useRaidData(reloads);
  const [skills, setSkills] = useState<BossSkill[] | 'failed' | null>(null);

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

  const retry = () => setReloads((n) => n + 1);
  const back = (
    <p className="raid-back">
      <Link className="text-action" to={BOSSES_PATH}>
        ‹ 보스 정보
      </Link>
    </p>
  );
  if (answer === null || (answer.status === 'loaded' && skills === null))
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
  return <BossView boss={boss} data={answer.data} skills={skills} back={back} />;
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

function BossView({
  boss,
  data,
  skills,
  back,
}: {
  boss: Boss;
  data: RaidData;
  skills: BossSkill[];
  back: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const icons = useIcons();
  const [content, setContent] = useState<RaidContent | null>(null);
  // The left part sticks only while it fits the window (88.3, as 68.10).
  const [side, setSide] = useState<HTMLDivElement | null>(null);
  const fits = useFitsWindow(side, true);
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
      <div className="raid-boss">
        <div ref={setSide} className={fits ? 'raid-side is-sticky' : 'raid-side'}>
          <div className="raid-head">
            <RaidCardView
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
          </div>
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
          </dl>
          <p className="raid-boss-tactics">
            <Link className="text-action" to={bossTacticsHref(boss.key)}>
              이 보스 택틱 보기
            </Link>
          </p>
        </div>
        <div className="raid-main">
          {picked && <DifficultyPicker options={options} value={picked} onChange={setChosen} />}
          {shownSkills.length > 0 && (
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
          )}
          <BossStats stats={boss.stats} picked={picked} />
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
          <BossRewards boss={boss} rows={rows} />
        </div>
      </div>
      {/* Across the page under both columns: the graph needs the width (88.13). */}
      <RankingCard seasons={own} rows={rows} />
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
