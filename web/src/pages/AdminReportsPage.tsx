import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import {
  type AdminReport,
  type AdminReportedTactic,
  type AdminReports,
  fetchAdminReports,
  type ReportReason,
  type ReportStatus,
} from '../api';
import { Tag } from '../components/Tag';
import { shownTitle } from '../components/tactic/TacticHead';
import { errorMessage } from '../errorMessages';
import { shortClockText } from '../tactic/format';
import { REPORT_REASONS, reasonName } from '../tactic/reports';
import { useArrivalFocus } from '../useArrivalFocus';

const STATUSES: readonly { value: ReportStatus; label: string; empty: string }[] = [
  { value: 'pending', label: '대기', empty: '대기 중인 신고가 없습니다.' },
  { value: 'hidden', label: '숨김 처리', empty: '숨긴 택틱이 없습니다.' },
  { value: 'rejected', label: '기각', empty: '기각한 신고가 없습니다.' },
];

type List =
  | { status: 'loading' }
  | { status: 'loaded'; answer: AdminReports }
  | { status: 'failed'; error: unknown };

/** The reasons of [reports] with their counts, the most first, ties in the window's order. */
function reasonCounts(reports: readonly AdminReport[]): { reason: ReportReason; count: number }[] {
  return REPORT_REASONS.map(({ value }) => ({
    reason: value,
    count: reports.filter((each) => each.reason === value).length,
  }))
    .filter((each) => each.count > 0)
    .sort((a, b) => b.count - a.count);
}

const newestFirst = (reports: readonly AdminReport[]) =>
  reports.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

/**
 * `/admin/reports`, 지난 신고 (direction.md 59.2, 66.6; spec 11.3): the reports of Steps 14 to 11k,
 * read-only. Per status the reported tactics, each in its own section with its reports grouped,
 * newest first. New reports are 제안/문의; the admin hides and suspends on the read screen.
 * App.tsx lets only the admin reach it.
 */
export function AdminReportsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const ids = useId();
  const [status, setStatus] = useState<ReportStatus>('pending');
  const [pending, setPending] = useState<number | null>(null);
  const [list, setList] = useState<List>({ status: 'loading' });
  useEffect(() => {
    const controller = new AbortController();
    fetchAdminReports(status, controller.signal)
      .then((answer) => {
        setList({ status: 'loaded', answer });
        setPending(answer.pendingTactics);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setList({ status: 'failed', error });
      });
    return () => controller.abort();
  }, [status]);

  function pick(next: ReportStatus) {
    if (next === status) return;
    setStatus(next);
    setList({ status: 'loading' });
  }

  const shown = STATUSES.find((each) => each.value === status) ?? STATUSES[0];

  return (
    <div className="admin-schedule admin-reports">
      <title>지난 신고 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        지난 신고
      </h1>
      <p className="hint">새 신고는 문의로 받습니다. 지난 신고는 볼 수만 있습니다.</p>
      <span className="segment-field">
        <span id={`${ids}-status`} className="filter-label">
          상태
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: the segmented row (40.6); a fieldset's legend is no flex item */}
        <span
          className="segments toggle-segments is-plate"
          role="group"
          aria-labelledby={`${ids}-status`}
          style={{ '--columns': STATUSES.length } as CSSProperties}
        >
          {STATUSES.map((each) => (
            <button
              key={each.value}
              type="button"
              className={each.value === status ? 'segment is-on' : 'segment'}
              aria-pressed={each.value === status}
              onClick={() => pick(each.value)}
            >
              {each.value === 'pending' && pending !== null
                ? `${each.label} ${pending}`
                : each.label}
            </button>
          ))}
        </span>
      </span>
      {list.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {list.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(list.error, '신고 목록을 불러오지 못했습니다.')}
        </p>
      )}
      {list.status === 'loaded' &&
        (list.answer.tactics.length === 0 ? (
          <p className="hint">{shown.empty}</p>
        ) : (
          list.answer.tactics.map((tactic) => (
            <ReportedTactic key={tactic.publicId} tactic={tactic} status={status} />
          ))
        ))}
    </div>
  );
}

function ReportedTactic({ tactic, status }: { tactic: AdminReportedTactic; status: ReportStatus }) {
  const headingId = useId();
  const reports = newestFirst(tactic.reports);
  const noted = reports.filter((each) => each.note);
  const first = reports[0];
  // Private now: the server sends no title, boss, author or pictures (spec 11.4, design 59.2).
  const isPrivate = tactic.visibility === 'private';

  return (
    <section className="admin-section report-tactic" aria-labelledby={headingId}>
      <h2 id={headingId} className="report-title">
        {isPrivate ? (
          tactic.publicId
        ) : (
          <a className="standalone-link" href={`/tactics/${encodeURIComponent(tactic.publicId)}`}>
            {shownTitle(tactic.title ?? '')}
          </a>
        )}
      </h2>
      <p className="report-meta">
        {isPrivate ? (
          <span className="report-meta-part">비공개로 바뀐 택틱</span>
        ) : (
          <>
            <span className="report-meta-part">{tactic.bossName}</span> ·{' '}
            <span className="report-meta-part">작성자 {tactic.authorName} 선생님</span>
          </>
        )}
        {/* A tactic hidden from the 기각 tab has no hidden report: its hide reason says it all. */}
        {reports.length > 0 && (
          <>
            {' '}
            · <span className="report-meta-part">신고 {reports.length}건</span>
          </>
        )}
        {first && (
          <>
            {' '}
            · <span className="report-meta-part">마지막 {shortClockText(first.createdAt)}</span>
          </>
        )}
      </p>
      {status === 'hidden' && tactic.hiddenAt && (
        <p className="report-hidden">
          {shortClockText(tactic.hiddenAt)} 숨김 · {tactic.hiddenReason}
        </p>
      )}
      {reports.length > 0 && (
        <ul className="report-chips">
          {reasonCounts(reports).map(({ reason, count }) => (
            <li key={reason}>
              <Tag tone="muted" look="soft">
                {reasonName(reason)} {count}
              </Tag>
            </li>
          ))}
        </ul>
      )}
      {noted.length > 0 && (
        <ul className="report-quotes">
          {noted.map((report) => (
            <li key={report.id} className="report-quote">
              “{report.note}”{' '}
              <time dateTime={report.createdAt}>{shortClockText(report.createdAt)}</time>
            </li>
          ))}
        </ul>
      )}
      {tactic.pictures.length > 0 && (
        <ul className="report-pictures">
          {tactic.pictures.map((picture, index) => (
            <li key={picture.pictureId} className="report-picture">
              <img src={picture.thumbUrl} alt={`카드 그림 ${index + 1}`} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
