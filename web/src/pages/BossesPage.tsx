import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { type ArmorType, type Boss, fetchDrills, fetchMultiFloorRaids, type Terrain } from '../api';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import { KindWord } from '../components/KindWord';
import { Toggles } from '../components/list/FilterPanel';
import { ForecastTag, SoonTag, Tag } from '../components/Tag';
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
import { useEntryState, useScrollPlace } from '../useScrollPlace';
import { RaidsFailed, StatsHeadLink, useRaidData } from './RaidsPage';
import { TypeBadge } from './StudentDetailPage';

const CONTENTS = (Object.keys(CONTENT_LABELS) as RaidContent[]).map((value) => ({
  value,
  label: CONTENT_LABELS[value],
}));

/** One list of /bosses (88.15), asked again when [reloads] changes; null while loading. */
function useList<T>(load: (signal: AbortSignal) => Promise<T[]>, reloads: number) {
  const [answer, setAnswer] = useState<T[] | 'failed' | null>(null);
  // [reloads] is in the list to ask again after a failure; [load] is a module function.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    setAnswer(null);
    load(controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setAnswer(list);
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer('failed');
      });
    return () => controller.abort();
  }, [reloads]);
  return answer;
}

/** A group of /bosses: its heading over its cards, or over the error panel for its own list. */
function Group<T>({
  id,
  title,
  list,
  onRetry,
  card,
}: {
  id: string;
  title: string;
  list: T[] | 'failed' | null;
  onRetry: () => void;
  card: (each: T) => ReactNode;
}) {
  if (list === null || (list !== 'failed' && list.length === 0)) return null;
  return (
    <section className="boss-group" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {list === 'failed' ? (
        <RaidsFailed onRetry={onRetry} />
      ) : (
        <ul className="boss-cards">{list.map(card)}</ul>
      )}
    </section>
  );
}

type Face = { x: number; y: number; scale: number };

/**
 * The pictures of their own shape on this list's band (88.18, the user's picks of 2027-01-02), by
 * boss key or drill kind: the face point and the height as a share of the band. The 미래시, the
 * home and the boss page keep their own placing.
 */
const BAND_FACES: Record<string, Face> = {
  set: { x: 50, y: 32, scale: 2.0 },
  chokmah: { x: 40, y: 52, scale: 2.3 },
  shooting: { x: 50, y: 42, scale: 1.5 },
  defense: { x: 50, y: 64, scale: 2.4 },
  destruction: { x: 50, y: 50, scale: 2.15 },
  escort: { x: 50, y: 40, scale: 2.15 },
};

/** A card's band placing: its own shape from the table, 티페레트 smaller in the raid rule (88.18). */
function bandFace(
  key: string,
  face: Face | null | undefined,
): { face: Face | null | undefined; ownShape: boolean } {
  const own = BAND_FACES[key];
  if (own) return { face: own, ownShape: true };
  if (key === 'tiphareth' && face) return { face: { ...face, scale: 1.2 }, ownShape: false };
  return { face, ownShape: false };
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
  const answer = useRaidData(reloads);
  // The two new lists load on their own: a failed one shows its error in its own group.
  const [floorReloads, setFloorReloads] = useState(0);
  const [drillReloads, setDrillReloads] = useState(0);
  const floors = useList(fetchMultiFloorRaids, floorReloads);
  const drills = useList(fetchDrills, drillReloads);
  // Back from a boss page finds the 콘텐츠 and the scroll place as they were, once the lists are in.
  const [content, setContent] = useEntryState<RaidContent | null>('bosses-content', null);
  useScrollPlace(answer?.status === 'loaded' && floors !== null && drills !== null);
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
        <StatsHeadLink />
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
          <Group
            id="boss-group-floor"
            title="제약해제결전"
            list={floors}
            onRetry={() => setFloorReloads((n) => n + 1)}
            card={(boss) => (
              <FloorDrillCard
                key={boss.bossKey}
                to={floorPagePath(boss.bossKey)}
                name={boss.name}
                band={{ ...boss, name: boss.name }}
                placeKey={boss.bossKey}
                terrain={boss.terrains[0] ?? 'street'}
                armors={boss.armorTypes}
                terrains={boss.terrains}
              />
            )}
          />
          <Group
            id="boss-group-drill"
            title="종합전술시험"
            list={drills}
            onRetry={() => setDrillReloads((n) => n + 1)}
            card={(drill) => {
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
                  placeKey={drill.dungeonType}
                  terrain="street"
                  armors={[]}
                  terrains={[]}
                />
              );
            }}
          />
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
              {/* One item of the wrapping line, so the tag never drops alone. */}
              <span className="boss-card-when">
                <span className="boss-card-date">
                  {dateRangeText(latest.startsAt, latest.endsAt)}
                </span>
                {latest.forecast && <ForecastTag />}
              </span>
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
  placeKey,
  terrain,
  armors,
  terrains,
}: {
  to: string;
  name: string;
  band: Parameters<typeof BandArt>[0]['boss'];
  /** The boss key or drill kind the band's placing goes by (88.18). */
  placeKey: string;
  terrain: Terrain;
  armors: readonly ArmorType[];
  terrains: readonly Terrain[];
}) {
  const icons = useIcons();
  const { face, ownShape } = bandFace(placeKey, band.portraitFace);
  return (
    <li className="boss-card">
      <Link className="boss-card-link" to={to}>
        <span className={ownShape ? 'boss-card-band is-own-shape' : 'boss-card-band'}>
          <BandArt boss={{ ...band, portraitFace: face }} terrain={terrain} />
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
