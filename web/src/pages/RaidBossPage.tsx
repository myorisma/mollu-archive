import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, type Boss, type BossSkill, fetchBossSkills } from '../api';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import { Toggles } from '../components/list/FilterPanel';
import { RaidGroups } from '../components/raids/RaidRows';
import { Tag } from '../components/Tag';
import {
  ARMOR_TYPE_LABELS,
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  CONTENT_LABELS,
  DIFFICULTY_LABELS,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../labels';
import {
  bossTacticsHref,
  difficultyRows,
  RAIDS_PATH,
  type RaidContent,
  raidRows,
  secondsText,
} from '../raids';
import { describeSkill } from '../studentDetail';
import { bossPictures } from '../tactic/editor/preview';
import { useArrivalFocus } from '../useArrivalFocus';
import { useFitsWindow } from '../useFitsWindow';
import { RaidCardView } from './FuturePage';
import { type RaidData, RaidsFailed, useRaidData } from './RaidsPage';
import { TypeBadge } from './StudentDetailPage';

/** "—" for the eye, "없음" for a screen reader (rules §12). */
function None() {
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="visually-hidden">없음</span>
    </>
  );
}

/**
 * `/raids/{bossKey}`, one boss of 시즌·보스 정보 (spec 7, direction.md 88.3; beta): the head card,
 * the facts, the 난이도 table, the boss skills (88.6; spec 11.1 "Exception: boss skill text") and
 * the boss's seasons. No profile or rules text (spec 11.1). An unknown key stays at its address with "없는 보스입니다.".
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
      <Link className="text-action" to={RAIDS_PATH}>
        ‹ 시즌·보스 정보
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
        <Link className="text-action" to={RAIDS_PATH}>
          시즌·보스 정보로 가기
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
  const seasons = raidRows(
    data.seasons.filter((season) => season.bossKey === boss.key),
    data.bosses,
    now,
    data.forecast,
  ).filter((row) => content === null || row.season.content === content);
  const rows = difficultyRows(boss);
  const timed = boss.battleSeconds.length > 0;
  const contents = (Object.keys(CONTENT_LABELS) as RaidContent[]).filter((each) =>
    each === 'total_assault' ? boss.supportsTotalAssault : boss.supportsGrandAssault,
  );

  return (
    <div className="raids">
      <title>{`${boss.name} · 몰루 아카이브`}</title>
      {back}
      <div className="raid-boss">
        <div ref={setSide} className={fits ? 'raid-side is-sticky' : 'raid-side'}>
          <div className="raid-head">
            <RaidCardView
              heading={heading}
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
            <dd className="raid-inline">
              {contents.map((each) => (
                <Tag key={each} tone="info" look="soft">
                  {CONTENT_LABELS[each]}
                </Tag>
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
            <dt>최고 난이도</dt>
            <dd className="raid-inline raid-max">
              <span>
                한국{' '}
                <b>
                  {boss.maxDifficultyGlobal ? (
                    DIFFICULTY_LABELS[boss.maxDifficultyGlobal]
                  ) : (
                    <None />
                  )}
                </b>
              </span>
              <span>
                일본{' '}
                <b>{boss.maxDifficultyJp ? DIFFICULTY_LABELS[boss.maxDifficultyJp] : <None />}</b>
              </span>
            </dd>
          </dl>
          <p className="raid-boss-tactics">
            <Link className="text-action" to={bossTacticsHref(boss.key)}>
              이 보스 택틱 보기
            </Link>
          </p>
        </div>
        <div className="raid-main">
          {skills.length > 0 && (
            <section className="surface raid-skills">
              <h2>보스 스킬</h2>
              <ul>
                {skills.map((skill) => (
                  // Two skills may share a name, never a name and a text (the import drops twins).
                  <li key={`${skill.name}\n${skill.description}`}>
                    <h3 title={skill.name}>{skill.name}</h3>
                    {/* A mark as its word. A `<?n>` number slot is dropped: no Parameters are kept (spec
                        11.1); SchaleDB's boss texts have none today. */}
                    <p>
                      {describeSkill(skill.description, null, 1)
                        .map((part) => part.text)
                        .join('')}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {rows.length > 0 && (
            <section className="surface raid-difficulties">
              <h2>난이도</h2>
              <table className="raid-table">
                <thead>
                  <tr>
                    <th scope="col">난이도</th>
                    <th scope="col">공격 타입</th>
                    {timed && <th scope="col">제한 시간</th>}
                    <th scope="col">한국</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.difficulty}>
                      <th scope="row">{DIFFICULTY_LABELS[row.difficulty]}</th>
                      <td>
                        {row.attackType ? (
                          <ul className="raid-inline">
                            <TypeBadge
                              color={BOSS_ATTACK_COLORS[row.attackType]}
                              icon={icons?.type.attack ?? null}
                              word={BOSS_ATTACK_LABELS[row.attackType]}
                              hidden="공격 타입 "
                            />
                          </ul>
                        ) : (
                          <None />
                        )}
                      </td>
                      {timed && (
                        <td>{row.seconds === null ? <None /> : secondsText(row.seconds)}</td>
                      )}
                      <td>
                        {row.openInKorea ? (
                          <>
                            <svg
                              className="raid-check"
                              viewBox="0 0 12 12"
                              width="16"
                              height="16"
                              aria-hidden="true"
                            >
                              <path
                                d="M1.5 6.5 4.5 9.5 10.5 2.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                            <span className="visually-hidden">한국 서버 열림</span>
                          </>
                        ) : (
                          <None />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          <section className="raid-seasons">
            <h2>시즌</h2>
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
              <RaidGroups key={content ?? ''} rows={seasons} now={now} level="h3" onBoss />
            ) : (
              <p className="raid-muted">이 보스의 한국 시즌이 아직 없습니다.</p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
