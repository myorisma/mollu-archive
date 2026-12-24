import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ApiError, type Boss, fetchBossGimmicks, type Gimmick } from '../api';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import { Toggles } from '../components/list/FilterPanel';
import { PlayerHand } from '../components/PlayerHand';
import { RaidGroups } from '../components/raids/RaidRows';
import { Tag } from '../components/Tag';
import { ARMOR_TYPE_LABELS, CONTENT_LABELS, TERRAIN_LABELS, TYPE_COLORS } from '../labels';
import { bossTacticsHref, RAIDS_PATH, type RaidContent, raidRows } from '../raids';
import { bossPictures } from '../tactic/editor/preview';
import { useArrivalFocus } from '../useArrivalFocus';
import { useFitsWindow } from '../useFitsWindow';
import { RaidCardView } from './FuturePage';
import { type RaidData, RaidsFailed, useRaidData } from './RaidsPage';
import { TypeBadge } from './StudentDetailPage';

/**
 * `/raids/{bossKey}`, one boss of 시즌·보스 정보 (spec 7, direction.md 88.3, 88.6; beta): the title
 * row, the head card, the facts, the active gimmicks and the boss's seasons. No skill text, profile or
 * rules text (spec 11.1). An unknown key stays at its address with "없는 보스입니다.".
 */
export function RaidBossPage({ bossKey }: { bossKey: string }) {
  const [reloads, setReloads] = useState(0);
  const answer = useRaidData(reloads);
  const [gimmicks, setGimmicks] = useState<Gimmick[] | 'failed' | null>(null);

  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    setGimmicks(null);
    fetchBossGimmicks(bossKey, controller.signal)
      .then((list) => {
        if (!controller.signal.aborted) setGimmicks(list.gimmicks);
      })
      .catch((error) => {
        // An unknown boss is a 404: the page says so from the boss list.
        if (!controller.signal.aborted)
          setGimmicks(error instanceof ApiError && error.status === 404 ? [] : 'failed');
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
  if (answer === null || (answer.status === 'loaded' && gimmicks === null))
    return (
      <div className="raids">
        {back}
        <p role="status">불러오는 중입니다.</p>
      </div>
    );
  if (answer.status === 'failed' || gimmicks === 'failed' || gimmicks === null)
    return (
      <div className="raids">
        {back}
        <RaidsFailed onRetry={retry} />
      </div>
    );
  const boss = answer.data.bosses.find((each) => each.key === bossKey);
  if (!boss) return <MissingBoss back={back} />;
  return (
    <BossView
      boss={boss}
      data={answer.data}
      gimmicks={gimmicks.filter((each) => each.active)}
      back={back}
    />
  );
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
  gimmicks,
  back,
}: {
  boss: Boss;
  data: RaidData;
  gimmicks: Gimmick[];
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
  const contents = (Object.keys(CONTENT_LABELS) as RaidContent[]).filter((each) =>
    each === 'total_assault' ? boss.supportsTotalAssault : boss.supportsGrandAssault,
  );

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
          </dl>
          <p className="raid-boss-tactics">
            <Link className="text-action" to={bossTacticsHref(boss.key)}>
              이 보스 택틱 보기
            </Link>
          </p>
        </div>
        <div className="raid-main">
          {gimmicks.length > 0 && (
            <section className="surface raid-gimmicks">
              <h2>기믹</h2>
              <ul>
                {gimmicks.map((gimmick) => (
                  <li key={gimmick.id} className="block block-gimmick">
                    {gimmick.playerAction && (
                      <>
                        <span className="visually-hidden">플레이어 조작, </span>
                        <PlayerHand />
                      </>
                    )}
                    <span className="block-name">{gimmick.name}</span>
                  </li>
                ))}
              </ul>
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
