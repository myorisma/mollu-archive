import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  type ArmorType,
  type Boss,
  type DrillSummary,
  fetchDrills,
  fetchMultiFloorRaids,
  type MultiFloorRaidBoss,
  type Terrain,
} from '../api';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import { KindWord } from '../components/KindWord';
import { Toggles } from '../components/list/FilterPanel';
import { SoonTag, Tag } from '../components/Tag';
import { BandArt } from '../components/tactic/ArtBand';
import { drillPagePath, floorPagePath } from '../floorDrill';
import {
  ARMOR_TYPE_LABELS,
  CONTENT_LABELS,
  DRILL_NAMES,
  TERRAIN_LABELS,
  TYPE_COLORS,
} from '../labels';
import { bossPagePath, featuredRow, type RaidContent, type RaidRow, raidRows } from '../raids';
import { bossPictures } from '../tactic/editor/preview';
import { dateRangeText } from '../tactic/format';
import { useArrivalFocus } from '../useArrivalFocus';
import { RaidsFailed, useRaidData } from './RaidsPage';
import { TypeBadge } from './StudentDetailPage';

const CONTENTS = (Object.keys(CONTENT_LABELS) as RaidContent[]).map((value) => ({
  value,
  label: CONTENT_LABELS[value],
}));

type FloorDrill = { floors: MultiFloorRaidBoss[]; drills: DrillSummary[] };

/** The 제약해제결전 bosses and the drill kinds (88.15), asked again after a failure; null while loading. */
function useFloorDrill(reloads: number) {
  const [answer, setAnswer] = useState<FloorDrill | 'failed' | null>(null);
  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    setAnswer(null);
    Promise.all([fetchMultiFloorRaids(controller.signal), fetchDrills(controller.signal)])
      .then(([floors, drills]) => {
        if (!controller.signal.aborted) setAnswer({ floors, drills });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer('failed');
      });
    return () => controller.abort();
  }, [reloads]);
  return answer;
}

const supports = (boss: Boss, content: RaidContent) =>
  content === 'total_assault' ? boss.supportsTotalAssault : boss.supportsGrandAssault;

/**
 * `/bosses`, 보스 정보 (spec 7, direction.md 88.12; beta): every boss as a card that leads to its
 * page, filtered by 콘텐츠 (none pressed = both). Each card's 「최근 시즌」 is that content's running
 * season, else the nearest coming one, else the latest past one (design, PR 557).
 */
export function BossesPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [reloads, setReloads] = useState(0);
  const raids = useRaidData(reloads);
  const more = useFloorDrill(reloads);
  // One answer for the page: failed if either failed, loading until both came.
  const answer =
    raids?.status === 'failed' || more === 'failed'
      ? ({ status: 'failed' } as const)
      : raids && more
        ? { ...raids, more }
        : null;
  const [content, setContent] = useState<RaidContent | null>(null);
  const now = new Date();

  return (
    <div className="raids">
      <title>보스 정보 · 몰루 아카이브</title>
      <div className="raid-title">
        <h1 ref={heading} tabIndex={-1}>
          보스 정보
        </h1>
        <Tag tone="info" look="soft" size="s">
          beta
        </Tag>
      </div>
      <div className="filter-row raid-filters">
        <Toggles label="콘텐츠" value={content} options={CONTENTS} onChange={setContent} />
      </div>
      {answer === null && <p role="status">불러오는 중입니다.</p>}
      {answer?.status === 'failed' && <RaidsFailed onRetry={() => setReloads((n) => n + 1)} />}
      {answer?.status === 'loaded' && (
        <ul className="boss-cards">
          {answer.data.bosses
            .filter((boss) => content === null || supports(boss, content))
            .map((boss) => {
              const latest = featuredRow(
                raidRows(
                  answer.data.seasons.filter(
                    (season) =>
                      season.bossKey === boss.key &&
                      (content === null || season.content === content),
                  ),
                  answer.data.bosses,
                  now,
                  answer.data.forecast,
                ),
              );
              return <BossCard key={boss.key} boss={boss} latest={latest} />;
            })}
        </ul>
      )}
      {/* The two contents with no 콘텐츠 filter part: shown while none is pressed (88.15; AI). */}
      {answer?.status === 'loaded' && content === null && (
        <>
          {answer.more.floors.length > 0 && (
            <section className="boss-group" aria-labelledby="boss-group-floor">
              <h2 id="boss-group-floor">제약해제결전</h2>
              <ul className="boss-cards">
                {answer.more.floors.map((boss) => (
                  <FloorDrillCard
                    key={boss.bossKey}
                    to={floorPagePath(boss.bossKey)}
                    name={boss.name}
                    band={{ ...boss, name: boss.name }}
                    terrain={boss.terrains[0] ?? 'street'}
                    armors={boss.armorTypes}
                    terrains={boss.terrains}
                  />
                ))}
              </ul>
            </section>
          )}
          {answer.more.drills.length > 0 && (
            <section className="boss-group" aria-labelledby="boss-group-drill">
              <h2 id="boss-group-drill">종합전술시험</h2>
              <ul className="boss-cards">
                {answer.more.drills.map((drill) => {
                  const name = DRILL_NAMES[drill.dungeonType];
                  return (
                    <FloorDrillCard
                      key={drill.dungeonType}
                      to={drillPagePath(drill.dungeonType)}
                      name={name}
                      band={{
                        name,
                        portraitUrl: drill.artUrl ?? null,
                        lobbyBgUrl: drill.groundUrl ?? null,
                        portraitFace: { x: 50, y: 50, scale: 1 },
                      }}
                      terrain="street"
                      armors={[]}
                      terrains={[]}
                    />
                  );
                })}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function BossCard({ boss, latest }: { boss: Boss; latest?: RaidRow }) {
  const icons = useIcons();
  const terrain = boss.terrains[0] ?? 'street';
  const pictures = bossPictures(boss, 'normal', terrain);
  return (
    <li className="boss-card">
      <Link className="boss-card-link" to={bossPagePath(boss.key)}>
        <span className="boss-card-band">
          <BandArt
            boss={{
              name: boss.name,
              portraitUrl: pictures.portraitUrl,
              lobbyBgUrl: pictures.lobbyBgUrl,
              portraitFace: pictures.portraitFace,
            }}
            terrain={terrain}
          />
        </span>
        <div className="boss-card-body">
          <h2 className="boss-card-name" title={boss.name}>
            {boss.name}
          </h2>
          <p className="raid-inline">
            <TypeBadge
              as="span"
              color={TYPE_COLORS[boss.armorType]}
              icon={icons?.type.defense ?? null}
              word={ARMOR_TYPE_LABELS[boss.armorType]}
              hidden="방어 타입 "
            />
            {boss.terrains.map((each) => (
              <span key={each} className="icon-name">
                <TerrainIcon terrain={each} size={20} />
                {TERRAIN_LABELS[each]}
              </span>
            ))}
          </p>
          {latest && (
            <p className="boss-card-season">
              <span className="boss-card-label">최근 시즌</span>
              <KindWord content={latest.season.content} />
              {latest.display && <b>시즌 {latest.display}</b>}
              {latest.state === 'now' && (
                <Tag tone="good" look="soft" size="s">
                  진행 중
                </Tag>
              )}
              {latest.state === 'soon' && <SoonTag size="s" />}
              <span className="boss-card-date">
                {dateRangeText(latest.startsAt, latest.endsAt)}
              </span>
              {latest.forecast && <span className="raid-muted">예상</span>}
            </p>
          )}
        </div>
      </Link>
    </li>
  );
}

/**
 * A 제약해제결전 boss or a drill kind on /bosses (88.15): the boss card's form without 「최근
 * 시즌」 (its seasons are on its page). A drill shows no type line: its armour and terrain change
 * every season (AI).
 */
function FloorDrillCard({
  to,
  name,
  band,
  terrain,
  armors,
  terrains,
}: {
  to: string;
  name: string;
  band: Parameters<typeof BandArt>[0]['boss'];
  terrain: Terrain;
  armors: readonly ArmorType[];
  terrains: readonly Terrain[];
}) {
  const icons = useIcons();
  return (
    <li className="boss-card">
      <Link className="boss-card-link" to={to}>
        <span className="boss-card-band">
          <BandArt boss={band} terrain={terrain} />
        </span>
        <div className="boss-card-body">
          <h3 className="boss-card-name" title={name}>
            {name}
          </h3>
          {(armors.length > 0 || terrains.length > 0) && (
            <p className="raid-inline">
              {armors.map((each) => (
                <TypeBadge
                  key={each}
                  as="span"
                  color={TYPE_COLORS[each]}
                  icon={icons?.type.defense ?? null}
                  word={ARMOR_TYPE_LABELS[each]}
                  hidden="방어 타입 "
                />
              ))}
              {terrains.map((each) => (
                <span key={each} className="icon-name">
                  <TerrainIcon terrain={each} size={20} />
                  {TERRAIN_LABELS[each]}
                </span>
              ))}
            </p>
          )}
        </div>
      </Link>
    </li>
  );
}
