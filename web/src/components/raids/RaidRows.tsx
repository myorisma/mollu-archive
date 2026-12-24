import { useState } from 'react';
import { Link } from 'react-router';
import { ARMOR_TYPE_LABELS, CONTENT_LABELS, DIFFICULTY_LABELS } from '../../labels';
import { RaidCardView } from '../../pages/FuturePage';
import {
  bossPagePath,
  bossTacticsHref,
  groupRows,
  PAGE_SIZE,
  type RaidRow,
  rowArmors,
  spanText,
} from '../../raids';
import { bossPictures } from '../../tactic/editor/preview';
import { useGameButton } from '../GameButton';
import { BossArmorIcon } from '../GameIcons';
import { SoonTag, Tag } from '../Tag';

const GROUPS = [
  ['now', '진행 중'],
  ['soon', '예정'],
  ['past', '지난 시즌'],
] as const;

/**
 * The season rows of 시즌·보스 정보 (direction.md 88.2), shared by the list and a boss page (88.3):
 * 진행 중, 예정 and 지난 시즌, each under a month-head style heading ([level]); a group with no row
 * is not drawn; a lone 진행 중 row on the list is the hero card. 지난 시즌 shows 20 rows, then "더 보기" adds 20. [onBoss] leaves out the
 * links: the page has its own 「이 보스 택틱 보기」 (88.6).
 */
export function RaidGroups({
  rows,
  now,
  level,
  onBoss = false,
}: {
  rows: readonly RaidRow[];
  now: Date;
  level: 'h2' | 'h3';
  onBoss?: boolean;
}) {
  const [shown, setShown] = useState(PAGE_SIZE);
  const more = useGameButton('sub');
  const groups = groupRows(rows);
  const Heading = level;
  return (
    <>
      {GROUPS.map(([state, title]) => {
        const all = groups[state];
        if (all.length === 0) return null;
        const list = state === 'past' ? all.slice(0, shown) : all;
        return (
          <section key={state} className="raid-group" aria-label={title}>
            <Heading className="future-month">{title}</Heading>
            <ul
              className={`raid-list${!onBoss && state === 'now' && list.length === 1 ? ' is-single' : ''}`}
            >
              {list.map((row) => (
                <RaidRowView key={row.season.id} row={row} now={now} onBoss={onBoss} />
              ))}
            </ul>
            {list.length < all.length && (
              <p className="raid-more">
                <button
                  type="button"
                  className={more.className}
                  style={more.style}
                  onClick={() => setShown((count) => count + PAGE_SIZE)}
                >
                  더 보기
                </button>
                <span className="raid-count">
                  {list.length} / {all.length}
                </span>
              </p>
            )}
          </section>
        );
      })}
    </>
  );
}

function RaidRowView({ row, now, onBoss }: { row: RaidRow; now: Date; onBoss: boolean }) {
  const { season, boss } = row;
  const grand = season.content === 'grand_assault';
  const pictures = bossPictures(boss, 'normal', season.terrain);
  const classes = ['raid-row', grand ? 'k-grand' : 'k-total', row.forecast && 'is-forecast'];
  return (
    <li className={classes.filter(Boolean).join(' ')}>
      <p className="raid-kind">
        <Tag tone="info" look="soft" size="s">
          {CONTENT_LABELS[season.content]}
        </Tag>
        {row.state === 'now' && (
          <Tag tone="good" look="soft" size="s">
            진행 중
          </Tag>
        )}
        {row.state === 'soon' && <SoonTag size="s" />}
        <span className="raid-date">
          <span>{spanText(row.startsAt, row.endsAt, now)}</span>
          {row.forecast && <span className="raid-muted">예상</span>}
        </span>
      </p>
      {row.state === 'soon' && season.jp && (
        <p className="raid-jp raid-muted">
          일본{' '}
          {spanText(
            Date.parse(season.jp.startsAt),
            season.jp.endsAt ? Date.parse(season.jp.endsAt) : null,
            now,
          )}
        </p>
      )}
      <RaidCardView
        card={{
          tone: 'boss',
          name: boss.name,
          season: row.display,
          armorTypes: rowArmors(row),
          subArmor: !grand,
          attackType: boss.attackTypeInsane ?? null,
          attackHint: '인세인 이상',
          terrain: season.terrain,
          ground: season.terrain,
          boss: {
            name: boss.name,
            portraitUrl: pictures.portraitUrl,
            lobbyBgUrl: pictures.lobbyBgUrl,
            portraitFace: pictures.portraitFace,
          },
          rules: [],
        }}
      />
      {grand && season.armorTypes.length > 0 && (
        <ul className="raid-open" aria-label="방어 타입별 열린 난이도">
          {season.armorTypes.map((each) => (
            <li key={each.armorType}>
              <BossArmorIcon armorType={each.armorType} />
              {ARMOR_TYPE_LABELS[each.armorType]} <b>{DIFFICULTY_LABELS[each.openDifficulty]}</b>
            </li>
          ))}
        </ul>
      )}
      {!onBoss && (
        <p className="raid-actions">
          <Link className="text-action" to={bossPagePath(boss.key)}>
            보스 정보
          </Link>
          {/* By boss only (88.6). */}
          <Link className="text-action" to={bossTacticsHref(boss.key)}>
            이 보스 택틱 보기
          </Link>
        </p>
      )}
    </li>
  );
}
