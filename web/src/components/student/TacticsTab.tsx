import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { Boss, StudentStats, StudentStatsRow } from '../../api';
import { errorMessage } from '../../errorMessages';
import { CONTENT_LABELS } from '../../labels';
import {
  ASIDE_ROWS,
  allTacticsHref,
  detailHref,
  type PartnerRow,
  ROW_STEP,
  rateLine,
  rowHref,
  sampleLine,
  sortRows,
} from '../../studentDetail';
import { bossPictures } from '../../tactic/editor/preview';
import { useGameButton } from '../GameButton';
import { maskStyle, useIcons } from '../GameIcons';
import { useFace, usePicture } from '../StudentFace';
import { BandArt, BandDifficulty, BandWhere } from '../tactic/ArtBand';

// The student detail's 택틱 통계 tab and the 능력치 tab's aside (direction.md 68.3, 68.7, 68.8).

/** `GET /stats/students/{id}` with the boss names and pictures of `GET /bosses`. */
export type Lookup = { stats: StudentStats; bosses: ReadonlyMap<string, Boss> };

/** 함께 쓰는 학생: the partners named from the list, or null while loading. */
export type Partners = { tacticCount: number; rows: PartnerRow[] };

function ErrorLine({ failed, text, retry }: { failed: unknown; text: string; retry: () => void }) {
  return (
    <div role="alert" className="error">
      <p>{errorMessage(failed, text)}</p>
      <p>
        <button type="button" className="text-action" onClick={retry}>
          다시 시도
        </button>
      </p>
    </div>
  );
}

/** 택틱 통계 (68.8): 보스별 택틱 and, beside it from 64rem, 함께 쓰는 학생. */
export function TacticsTab({
  lookup,
  failed,
  retry,
  partners,
  partnersFailed,
  retryPartners,
}: {
  lookup: Lookup | null;
  failed: unknown;
  retry: () => void;
  partners: Partners | null;
  partnersFailed: unknown;
  retryPartners: () => void;
}) {
  const empty = lookup !== null && lookup.stats.rows.length === 0;
  return (
    <div className="sd-tactics">
      <BossRows lookup={lookup} failed={failed} retry={retry} />
      {/* No public tactic: 함께 쓰는 학생 is not drawn (A6a). */}
      {!empty && (
        <section className="sd-card sd-partners" aria-labelledby="sd-partners-title">
          <h2 id="sd-partners-title">함께 쓰는 학생</h2>
          {partnersFailed ? (
            <ErrorLine
              failed={partnersFailed}
              text="함께 쓰는 학생을 불러오지 못했습니다."
              retry={retryPartners}
            />
          ) : partners ? (
            <>
              <p className="sd-muted">
                공개 택틱 {partners.tacticCount}개 기준 · 같은 택틱에 나온 횟수
              </p>
              <ul className="sd-partner-list">
                {partners.rows.map((partner) => (
                  <PartnerItem key={partner.id} partner={partner} />
                ))}
              </ul>
            </>
          ) : null}
        </section>
      )}
    </div>
  );
}

function PartnerItem({ partner }: { partner: PartnerRow }) {
  const face = useFace(partner.imageUrl);
  return (
    <li>
      <Link className="sd-partner" to={detailHref(partner.id, 'stat')}>
        {face.src ? (
          <img className="sd-partner-face" src={face.src} alt="" onError={face.fail} />
        ) : (
          <span className="sd-partner-face" aria-hidden="true" />
        )}
        <span className="sd-partner-text">
          <span className="sd-partner-top">
            <span className="sd-partner-name">{partner.name}</span>
            <span className="sd-partner-count">
              <b>{partner.count}개</b> {partner.share}%
            </span>
          </span>
          <span className="sd-partner-bar" aria-hidden="true">
            <span style={{ width: `${partner.share}%` }} />
          </span>
        </span>
      </Link>
    </li>
  );
}

/**
 * 보스별 택틱 (68.3, 68.8): the sample line, the rows ten at a time, and the link to every tactic
 * with the student. While loading only the h2, so nothing jumps; a failure is this block's alone.
 */
function BossRows({
  lookup,
  failed,
  retry,
}: {
  lookup: Lookup | null;
  failed: unknown;
  retry: () => void;
}) {
  const studentId = lookup?.stats.studentId ?? null;
  const rows = lookup ? sortRows(lookup.stats.rows) : [];
  // Ten rows on each student; 더 보기 adds ten and takes the focus to the first new one.
  const [shown, setShown] = useState({ studentId, count: ROW_STEP });
  const count = shown.studentId === studentId ? shown.count : ROW_STEP;
  const list = useRef<HTMLUListElement>(null);
  const focusAt = useRef<number | null>(null);
  const more = useGameButton('sub', { small: true, className: 'sd-more-button' });
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when 더 보기 shows more rows
  useEffect(() => {
    const at = focusAt.current;
    if (at === null) return;
    focusAt.current = null;
    list.current?.querySelectorAll<HTMLElement>('.sd-row')[at]?.focus();
  }, [count]);

  return (
    <section className="sd-lookup" aria-labelledby="sd-lookup-title">
      <h2 id="sd-lookup-title">보스별 택틱</h2>
      {failed ? (
        <ErrorLine
          failed={failed}
          text="이 학생이 쓰인 보스를 불러오지 못했습니다."
          retry={retry}
        />
      ) : lookup && studentId !== null ? (
        rows.length === 0 ? (
          <p className="sd-muted">아직 이 학생이 나오는 공개 택틱이 없습니다.</p>
        ) : (
          <>
            <p className="sd-muted">{sampleLine(lookup.stats.tacticCount)}</p>
            <ul ref={list} className="sd-rows">
              {rows.slice(0, count).map((row) => (
                <LookupRow
                  key={rowKey(row)}
                  row={row}
                  boss={lookup.bosses.get(row.bossKey)}
                  studentId={studentId}
                />
              ))}
            </ul>
            {count < rows.length && (
              <p className="sd-more">
                <button
                  type="button"
                  className={more.className}
                  style={more.style}
                  onClick={() => {
                    focusAt.current = count;
                    setShown({ studentId, count: count + ROW_STEP });
                  }}
                >
                  더 보기
                </button>
              </p>
            )}
            <p className="sd-all">
              <Link to={allTacticsHref(studentId)}>
                이 학생이 나오는 택틱 전체 보기({lookup.stats.tacticCount}개)
                <span aria-hidden="true"> ›</span>
              </Link>
            </p>
          </>
        )
      ) : null}
    </section>
  );
}

const rowKey = (row: StudentStatsRow) =>
  `${row.bossKey}-${row.content}-${row.terrain}-${row.armorType}-${row.difficulty}`;

/**
 * 능력치's aside on a wide screen (68.7): "이 학생이 쓰인 보스", the first five rows, and the link that
 * opens 택틱 통계. Nothing until the rows are there, and nothing for a failure (the tab has it).
 */
export function AsideRows({
  lookup,
  openTactics,
}: {
  lookup: Lookup | null;
  openTactics: () => void;
}) {
  if (!lookup || lookup.stats.rows.length === 0) return null;
  const rows = sortRows(lookup.stats.rows);
  return (
    <aside className="sd-aside" aria-labelledby="sd-aside-title">
      <h2 id="sd-aside-title">이 학생이 쓰인 보스</h2>
      <p className="sd-muted">{sampleLine(lookup.stats.tacticCount)}</p>
      <ul className="sd-rows">
        {rows.slice(0, ASIDE_ROWS).map((row) => (
          <LookupRow
            key={rowKey(row)}
            row={row}
            boss={lookup.bosses.get(row.bossKey)}
            studentId={lookup.stats.studentId}
          />
        ))}
      </ul>
      <p className="sd-all">
        <button type="button" className="text-action" onClick={openTactics}>
          택틱 통계에서 {rows.length}개 보스 모두 보기<span aria-hidden="true"> ›</span>
        </button>
      </p>
    </aside>
  );
}

/** The in-game 조력자 badge (27), or the CSS "A" box while the sprite is missing. */
function AssistBadge() {
  const sprite = usePicture(useIcons()?.card?.assist);
  return sprite ? (
    <span className="sd-assist-badge is-sprite" style={maskStyle(sprite)} aria-hidden="true" />
  ) : (
    <span className="sd-assist-badge" aria-hidden="true">
      A
    </span>
  );
}

/**
 * One row (68.3): the board card's band, short, one link to the list with its five filters and the
 * student. Line 1 the boss and the difficulty, line 2 the content, the terrain and the types; the
 * count at the right end with 출전률 (68.8) and the 조력자 mark.
 */
function LookupRow({
  row,
  boss,
  studentId,
}: {
  row: StudentStatsRow;
  boss: Boss | undefined;
  studentId: number;
}) {
  const name = boss?.name ?? row.bossKey;
  const pictures = bossPictures(boss, row.difficulty, row.terrain);
  return (
    <li>
      <Link className="sd-row" to={rowHref(row, studentId)}>
        <BandArt boss={{ name, ...pictures }} terrain={row.terrain} />
        <span className="ig-text">
          <span className="ig-top">
            <span className="ig-boss-name">{name}</span>{' '}
            <BandDifficulty difficulty={row.difficulty} />
          </span>
          <span className="ig-meta">
            <span className="sd-content">{CONTENT_LABELS[row.content]}</span>{' '}
            <BandWhere
              armorTypes={[row.armorType]}
              terrain={row.terrain}
              attackType={pictures.attackType}
            />
          </span>
        </span>
        <span className="sd-count">
          <span className="sd-count-n">
            <b>{row.tacticCount}</b>
            <small>개</small>
          </span>
          <span className="sd-rate">
            <span className="visually-hidden">출전률 </span>
            {rateLine(row)}
          </span>
          {row.assistOnlyCount > 0 && (
            <span className="sd-assist">
              <AssistBadge />
              <span aria-hidden="true">조력자 {row.assistOnlyCount}</span>
              <span className="visually-hidden">
                , 조력자로만 쓰인 택틱 {row.assistOnlyCount}개
              </span>
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}
