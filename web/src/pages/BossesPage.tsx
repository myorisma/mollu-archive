import { useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Boss } from '../api';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import { KindWord } from '../components/KindWord';
import { Toggles } from '../components/list/FilterPanel';
import { SoonTag, Tag } from '../components/Tag';
import { BandArt } from '../components/tactic/ArtBand';
import { ARMOR_TYPE_LABELS, CONTENT_LABELS, TERRAIN_LABELS, TYPE_COLORS } from '../labels';
import {
  bossPagePath,
  featuredRow,
  type RaidContent,
  type RaidRow,
  raidRows,
  spanText,
} from '../raids';
import { bossPictures } from '../tactic/editor/preview';
import { useArrivalFocus } from '../useArrivalFocus';
import { RaidsFailed, useRaidData } from './RaidsPage';
import { TypeBadge } from './StudentDetailPage';

const CONTENTS = (Object.keys(CONTENT_LABELS) as RaidContent[]).map((value) => ({
  value,
  label: CONTENT_LABELS[value],
}));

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
              return <BossCard key={boss.key} boss={boss} latest={latest} now={now} />;
            })}
        </ul>
      )}
    </div>
  );
}

function BossCard({ boss, latest, now }: { boss: Boss; latest?: RaidRow; now: Date }) {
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
                {spanText(latest.startsAt, latest.endsAt, now, true)}
              </span>
              {latest.forecast && <span className="raid-muted">예상</span>}
            </p>
          )}
        </div>
      </Link>
    </li>
  );
}
