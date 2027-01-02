import {
  type CSSProperties,
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type Boss,
  fetchBosses,
  fetchRankingSeasons,
  fetchRankingStudent,
  fetchSeasons,
  type RankingSeason,
  type RankingStudentSeasons,
  type Season,
} from '../../api';
import { seoulDay } from '../../forecast';
import { ARMOR_TYPE_LABELS, CONTENT_LABELS, TYPE_COLORS } from '../../labels';
import {
  buildCells,
  type RankingTab as Figures,
  GROUPS,
  type GroupKey,
  type GroupSummary,
  type Row,
  rankingTab,
  type SeasonEntry,
  shareText,
} from '../../studentRanking';
import { dateRangeText, dateText } from '../../tactic/format';
import { InlineHelp } from '../InlineHelp';
import { LoadFailed } from '../LoadFailed';
import { DifficultyWord } from '../raids/BossStats';

// The tab 「총력전·대결전」 of 학생 상세 (direction.md 106.6).

const HELP =
  '일본 서버 총력전·대결전의 최종 순위 기록 가운데 이 학생을 편성한 기록의 비율입니다. 본인은 직접 편성한 기록, 조력자는 빌려 쓴 기록입니다. 1,000위 안과 플래티넘 안은 그 순위 안의 기록만 셉니다. 자료가 없는 시즌과 진행 중인 시즌은 빼고, LUNATIC은 총력전만 셉니다.';

type Loaded = {
  answer: RankingStudentSeasons;
  rankings: RankingSeason[];
  seasons: Season[];
  bosses: ReadonlyMap<string, string>;
};

export function RankingTab({ studentId }: { studentId: number }) {
  const [state, setState] = useState<{ id: number; data: Loaded | 'failed' } | null>(null);
  const [loads, setLoads] = useState(0);
  const [retrying, setRetrying] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: loads asks again
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      fetchRankingStudent(studentId, signal),
      fetchRankingSeasons(signal),
      fetchSeasons({}, signal),
      fetchBosses(signal),
    ])
      .then(([answer, rankings, seasons, bosses]) => {
        setRetrying(false);
        setState({
          id: studentId,
          data: {
            answer,
            rankings: rankings.seasons,
            seasons: seasons.seasons,
            bosses: new Map(bosses.bosses.map((boss: Boss) => [boss.key, boss.name])),
          },
        });
      })
      .catch(() => {
        if (signal.aborted) return;
        setRetrying(false);
        setState({ id: studentId, data: 'failed' });
      });
    return () => controller.abort();
  }, [studentId, loads]);

  // Another 폼 keeps nothing of the last one, not even its failure.
  const shown = state?.id === studentId ? state.data : null;
  const data = shown === 'failed' ? null : shown;
  const figures = useMemo(
    () => data && rankingTab(data.answer, data.rankings, data.seasons, new Date()),
    [data],
  );
  if (shown === 'failed')
    return (
      <LoadFailed
        message="총력전·대결전 자료를 불러오지 못했습니다."
        retrying={retrying}
        onRetry={() => {
          setRetrying(true);
          setLoads((n) => n + 1);
        }}
        after={() => document.getElementById('sd-tab-raids')}
      />
    );
  if (!data || !figures)
    return (
      <p role="status" className="sd-loading">
        불러오는 중입니다.
      </p>
    );
  if (figures.counted === 0) {
    const { answer } = data;
    // The day only when no stored season has the student (106.6), and never one still to come.
    const day =
      answer.jpReleasedOn &&
      answer.seasons.length === 0 &&
      answer.rankGroups.length === 0 &&
      Date.parse(answer.jpReleasedOn) / DAY <= seoulDay(new Date())
        ? dateText(answer.jpReleasedOn)
        : null;
    return (
      <div className="list-empty sr-empty">
        <p className="list-empty-title">아직 일본 총력전·대결전 자료가 없습니다.</p>
        {day && (
          <p className="list-empty-hint">
            {day}부터 편성 자료가 있는 시즌이 없습니다. 시즌이 저장되면 여기에 나옵니다.
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="sr">
      <Summary figures={figures} />
      <SeasonTable figures={figures} bosses={data.bosses} />
    </div>
  );
}

const DAY = 86_400_000;

function Summary({ figures }: { figures: Figures }) {
  const range = dateRangeText(figures.from * DAY, figures.to * DAY);
  return (
    <section className="sr-summary" aria-labelledby="sr-summary-title">
      <div className="sr-title has-help">
        <h2 id="sr-summary-title">{figures.heading}</h2>
        <InlineHelp label={figures.heading} lines={[HELP]} />
      </div>
      <p className="sr-range">
        일본 서버 {range}, 시즌 {figures.counted}개
      </p>
      <ul className="sr-cards">
        {GROUPS.map((key) => (
          <li key={key} className="sr-card">
            <span className="sr-card-label">
              <GroupLabel group={key} />
            </span>
            <SummaryFigures
              group={figures.groups[key]}
              pending={key !== 'lunatic' && key !== 'tormentUp'}
              lunatic={key === 'lunatic'}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SummaryFigures({
  group,
  pending,
  lunatic,
}: {
  group: GroupSummary | null;
  /** 1,000위 안 and 플래티넘 안 come with the next read of the files. */
  pending: boolean;
  lunatic: boolean;
}) {
  if (!group) return <span className="stat-pending">{pending ? '자료 준비 중' : '자료 없음'}</span>;
  const bar = { '--share': `${Math.min(group.share, 1) * 100}%` } as CSSProperties;
  return (
    <>
      <ShareWord fraction={group.share} className="sr-card-share" />
      <span className="rank-usage-bar" style={bar} aria-hidden="true" />
      <span className="sr-card-split">
        <span className="sr-part">
          본인 <ShareWord fraction={group.own} />,
        </span>{' '}
        <span className="sr-part">
          조력자 <ShareWord fraction={group.assist} />
        </span>
      </span>
      <span className="sr-card-count">
        {lunatic ? '총력전' : '시즌'} {group.seasons}개
      </span>
    </>
  );
}

/** A share; 「<0.1%」 is read 「0.1% 미만」 (106.3). */
function ShareWord({ fraction, className }: { fraction: number; className?: string }) {
  const text = shareText(fraction);
  if (text !== '<0.1%') return <span className={className}>{text}</span>;
  return (
    <span className={className}>
      <span aria-hidden="true">{text}</span>
      <span className="visually-hidden">0.1% 미만</span>
    </span>
  );
}

function SeasonTable({
  figures,
  bosses,
}: {
  figures: Figures;
  bosses: ReadonlyMap<string, string>;
}) {
  const [open, setOpen] = useState<string | null>(null);
  // The pressed 육성 stays under the finger when a panel above it folds (scrolled back by the shift).
  const pressed = useRef<{ button: HTMLElement; top: number } | null>(null);
  const toggle = (key: string | null, button: HTMLElement) => {
    pressed.current = { button, top: button.getBoundingClientRect().top };
    setOpen(key);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new open is the trigger
  useLayoutEffect(() => {
    const was = pressed.current;
    pressed.current = null;
    if (!was) return;
    const shift = was.button.getBoundingClientRect().top - was.top;
    if (shift !== 0) window.scrollBy(0, shift);
  }, [open]);
  return (
    <section className="sr-seasons" aria-labelledby="sr-seasons-title">
      <h2 id="sr-seasons-title">시즌별</h2>
      <table className="sr-table">
        <thead>
          <tr>
            <th scope="col">시즌</th>
            <th scope="col">보스</th>
            {GROUPS.map((key) => (
              <th key={key} scope="col">
                <GroupLabel group={key} />
              </th>
            ))}
            <th scope="col">
              <span className="visually-hidden">육성</span>
            </th>
          </tr>
        </thead>
        {figures.seasons.map((entry) => (
          <SeasonRows
            key={entry.season.id}
            entry={entry}
            boss={bosses.get(entry.season.bossKey) ?? ''}
            open={open}
            toggle={toggle}
          />
        ))}
      </table>
    </section>
  );
}

function SeasonRows({
  entry,
  boss,
  open,
  toggle,
}: {
  entry: SeasonEntry;
  boss: string;
  open: string | null;
  toggle: (key: string | null, button: HTMLElement) => void;
}) {
  const { season } = entry;
  const kind = CONTENT_LABELS[season.content];
  const name = `${kind} 시즌 ${season.jp?.display ?? ''}`;
  const head = (
    <th scope="row" className="sr-season">
      <span className="sr-name">
        <span className={`sr-content is-${season.content === 'grand_assault' ? 'grand' : 'total'}`}>
          {kind}
        </span>{' '}
        시즌 {season.jp?.display}
      </span>{' '}
      <span className="sr-date">{season.jp ? dateText(season.jp.startsAt) : ''}</span>
    </th>
  );
  if (entry.state !== 'shown')
    return (
      <tbody>
        <tr className="sr-row is-none">
          {head}
          <td className="sr-boss">
            <span className="sr-boss-name">{boss}</span>
          </td>
          <td colSpan={5} className="sr-none">
            {entry.state === 'noFile'
              ? '자료 없음: 이 시즌의 파일이 없습니다.'
              : '자료 없음: 편성을 아는 기록이 없습니다.'}
          </td>
        </tr>
      </tbody>
    );
  return (
    <tbody>
      {entry.rows.map((row, at) => {
        const key = `${season.id}-${row.armor ?? 'all'}`;
        const builds = buildCells(row.builds);
        const isOpen = open === key;
        const panelId = `sr-builds-${key}`;
        return (
          <Fragment key={key}>
            <tr className={at === 0 ? 'sr-row' : 'sr-row is-more'}>
              {at === 0 ? (
                head
              ) : (
                <th scope="row" className="sr-season">
                  <span className="visually-hidden">{name}</span>
                </th>
              )}
              <td className="sr-boss">
                {at === 0 && <span className="sr-boss-name">{boss}</span>}
                {row.armor && (
                  <>
                    {' '}
                    <span className={`sr-type type-${TYPE_COLORS[row.armor]}`}>
                      {ARMOR_TYPE_LABELS[row.armor]}
                    </span>
                  </>
                )}
              </td>
              {GROUPS.map((group) => (
                <td key={group} className="sr-value">
                  <span className="sr-value-label">
                    <GroupLabel group={group} />
                  </span>
                  <span className="sr-share">
                    <RowShare row={row} group={group} />
                  </span>
                </td>
              ))}
              <td className="sr-grow">
                {builds.total > 0 && (
                  <button
                    type="button"
                    className="text-action sr-grow-button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={(event) => toggle(isOpen ? null : key, event.currentTarget)}
                  >
                    {isOpen ? '접기 ⌃' : '육성 ⌄'}
                  </button>
                )}
              </td>
            </tr>
            {isOpen && (
              <tr className="sr-builds-row" id={panelId}>
                <td colSpan={7}>
                  <p className="sr-builds-note">
                    본인 편성 {builds.total}개의 육성 (<DifficultyWord difficulty="torment" />{' '}
                    이상). 조력자는 빌려 온 학생이라 따로 셉니다.
                  </p>
                  <div className="sr-builds">
                    <BuildGroup title="성급" cells={builds.stars} />
                    <BuildGroup title="5성의 고유 무기" cells={builds.weapons} />
                  </div>
                </td>
              </tr>
            )}
          </Fragment>
        );
      })}
    </tbody>
  );
}

function RowShare({ row, group }: { row: Row; group: GroupKey }) {
  const share = row.shares[group];
  if (!share)
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="visually-hidden">없음</span>
      </>
    );
  return <ShareWord fraction={share.clears / share.base} />;
}

function BuildGroup({
  title,
  cells,
}: {
  title: string;
  cells: readonly { label: string; count: number; share: string }[];
}) {
  return (
    <div className="sr-build-group">
      <h3 className="sr-build-title">{title}</h3>
      <dl className="sr-build-cells">
        {cells.map((cell) => (
          <div key={cell.label} className="sr-build-cell">
            <dt>{cell.label}</dt>
            <dd>
              <span className="sr-build-share">{cell.share}</span>
              <span className="sr-build-count">{cell.count}개</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** A group's name; LUNATIC and TORMENT as the game's words, read in Korean (direction.md 100). */
function GroupLabel({ group }: { group: GroupKey }) {
  if (group === 'top1000') return <>1,000위 안</>;
  if (group === 'platinum') return <>플래티넘 안</>;
  if (group === 'lunatic') return <DifficultyWord difficulty="lunatic" />;
  return (
    <>
      <DifficultyWord difficulty="torment" /> 이상
    </>
  );
}
