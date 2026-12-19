import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  type AdminReport,
  type AdminReportedTactic,
  type AdminReports,
  ApiError,
  dismissReport,
  fetchAdminReports,
  hideTactic,
  type ReportReason,
  type ReportStatus,
  removeReportedPicture,
  suspendMember,
  unhideTactic,
} from '../api';
import { Announcer, useAnnounce } from '../components/Announcer';
import { Dialog } from '../components/Dialog';
import { IgTextArea } from '../components/IgField';
import { shownTitle } from '../components/tactic/TacticHead';
import { errorMessage } from '../errorMessages';
import { shortClockText } from '../tactic/format';
import { REASON_MAX, REPORT_REASONS, reasonName } from '../tactic/reports';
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

/** The most reported reason's name only, the prefill of the hide and suspension reasons (59.2). */
function topReason(reports: readonly AdminReport[]): string {
  const top = reasonCounts(reports)[0];
  return top ? reasonName(top.reason) : '';
}

const newestFirst = (reports: readonly AdminReport[]) =>
  reports.toSorted((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

/**
 * `/admin/reports`, 신고 (direction.md 59.2; spec 11.3): the reported tactics of one status, each
 * in its own section with its reports grouped, newest first. A pending or dismissed tactic can be
 * hidden and its author suspended, each after a dialog with a reason the author reads verbatim; a
 * pending one dismissed at once; a hidden one shown again. A card picture of a reported tactic is
 * removed from here as on 그림 지우기 (54). App.tsx lets only the admin reach it.
 */
export function AdminReportsPage() {
  return (
    <Announcer>
      <ReportsBody />
    </Announcer>
  );
}

function ReportsBody() {
  const announce = useAnnounce();
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const ids = useId();
  const [status, setStatus] = useState<ReportStatus>('pending');
  const [pending, setPending] = useState<number | null>(null);
  const [list, setList] = useState<List>({ status: 'loading' });
  const [reload, setReload] = useState(0);
  const [done, setDone] = useState<string | null>(null);

  // [reload] is in the list to load again after an action.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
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
  }, [status, reload]);

  function pick(next: ReportStatus) {
    if (next === status) return;
    setStatus(next);
    setList({ status: 'loading' });
    setDone(null);
  }

  /** After an action: the line, said, the list again, and the focus on the title (its section may go). */
  function acted(line: string) {
    setDone(line);
    announce(line);
    setReload((count) => count + 1);
    heading.current?.focus();
  }

  const shown = STATUSES.find((each) => each.value === status) ?? STATUSES[0];

  return (
    <div className="admin-schedule admin-reports">
      <title>신고 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        신고
      </h1>
      <p className="hint">
        택틱마다 신고를 모아 보여 줍니다. 숨기면 그 택틱의 대기 중인 신고가 모두 숨김 처리로
        바뀝니다.
      </p>
      <span className="segment-field">
        <span id={`${ids}-status`} className="filter-label">
          상태
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: the segmented row (40.6); a fieldset's legend is no flex item */}
        <span
          className="segments toggle-segments is-words"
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
      {done && <p className="done">{done}</p>}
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
            <ReportedTactic key={tactic.publicId} tactic={tactic} status={status} onDone={acted} />
          ))
        ))}
    </div>
  );
}

type Asking = 'hide' | 'suspend' | { picture: string } | null;

function ReportedTactic({
  tactic,
  status,
  onDone,
}: {
  tactic: AdminReportedTactic;
  status: ReportStatus;
  onDone: (line: string) => void;
}) {
  const headingId = useId();
  const reports = newestFirst(tactic.reports);
  const top = topReason(reports);
  const noted = reports.filter((each) => each.note);
  const [asking, setAsking] = useState<Asking>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hideButton = useRef<HTMLButtonElement>(null);
  const suspendButton = useRef<HTMLButtonElement>(null);
  const pictureButtons = useRef(new Map<string, HTMLButtonElement>());
  const pictureButton = useRef<HTMLElement | null>(null);
  const author = `${tactic.authorName} 선생님`;

  /** A press with no dialog (기각, 숨김 풀기): once at a time, its failure under the buttons. */
  async function now(action: () => Promise<void>, line: string, failed: string) {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await action();
      onDone(line);
    } catch (error: unknown) {
      setFailure(errorMessage(error, failed));
    } finally {
      setBusy(false);
    }
  }

  const first = reports[0];

  return (
    <section className="admin-section report-tactic" aria-labelledby={headingId}>
      <h2 id={headingId} className="report-title">
        <a className="standalone-link" href={`/tactics/${encodeURIComponent(tactic.publicId)}`}>
          {shownTitle(tactic.title)}
        </a>
      </h2>
      <p className="report-meta">
        <span className="report-meta-part">{tactic.bossName}</span> ·{' '}
        <span className="report-meta-part">작성자 {author}</span>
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
            <li key={reason} className="report-chip">
              {reasonName(reason)} {count}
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
      {tactic.pictures.length > 0 && first && (
        <ul className="report-pictures">
          {tactic.pictures.map((picture, index) => (
            <li key={picture.pictureId} className="report-picture">
              <img src={picture.thumbUrl} alt={`카드 그림 ${index + 1}`} />
              <button
                ref={(element) => {
                  if (element) pictureButtons.current.set(picture.pictureId, element);
                  else pictureButtons.current.delete(picture.pictureId);
                }}
                type="button"
                className="tool-button danger"
                aria-describedby={headingId}
                onClick={() => {
                  pictureButton.current = pictureButtons.current.get(picture.pictureId) ?? null;
                  setAsking({ picture: picture.pictureId });
                }}
              >
                그림 지우기
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="admin-actions report-actions">
        {status === 'hidden' ? (
          <button
            type="button"
            className="button"
            aria-describedby={headingId}
            aria-disabled={busy || undefined}
            onClick={() =>
              void now(
                () => unhideTactic(tactic.publicId),
                '숨김을 풀었습니다.',
                '숨김을 풀지 못했습니다.',
              )
            }
          >
            숨김 풀기
          </button>
        ) : (
          <>
            <button
              ref={hideButton}
              type="button"
              className="tool-button danger"
              aria-describedby={headingId}
              onClick={() => setAsking('hide')}
            >
              숨기기
            </button>
            {status === 'pending' && first && (
              <button
                type="button"
                className="button"
                aria-describedby={headingId}
                aria-disabled={busy || undefined}
                onClick={() =>
                  void now(() => dismissReport(first.id), '기각했습니다.', '기각하지 못했습니다.')
                }
              >
                기각
              </button>
            )}
            <button
              ref={suspendButton}
              type="button"
              className="tool-button danger"
              aria-describedby={headingId}
              onClick={() => setAsking('suspend')}
            >
              작성자 글쓰기 정지
            </button>
          </>
        )}
      </p>
      {failure && (
        <p role="alert" className="error">
          {failure}
        </p>
      )}
      {asking === 'hide' && (
        <ReasonDialog
          title="이 택틱을 숨길까요?"
          line={
            status === 'pending'
              ? `작성자 말고는 볼 수 없게 됩니다. 대기 중인 신고 ${reports.length}건은 숨김 처리로 바뀝니다.`
              : '작성자 말고는 볼 수 없게 됩니다.'
          }
          notes={noted}
          label="숨긴 이유 (작성자에게 그대로 보입니다)"
          missing="숨긴 이유를 적어 주세요."
          initial={top}
          confirm="숨기기"
          confirming="숨기는 중"
          returnFocus={hideButton}
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            try {
              await hideTactic(tactic.publicId, reason);
            } catch (error: unknown) {
              if (error instanceof ApiError && error.status === 404) {
                return '없거나 비공개인 택틱이라 숨길 수 없습니다.';
              }
              return errorMessage(error, '숨기지 못했습니다.');
            }
            setAsking(null);
            onDone('숨겼습니다.');
            return null;
          }}
        />
      )}
      {asking === 'suspend' && (
        <ReasonDialog
          title="이 회원의 글쓰기를 정지할까요?"
          label="정지 이유 (회원에게 그대로 보입니다)"
          missing="정지 이유를 적어 주세요."
          initial={top}
          confirm="정지"
          confirming="정지하는 중"
          returnFocus={suspendButton}
          onCancel={() => setAsking(null)}
          onConfirm={async (reason) => {
            try {
              await suspendMember(tactic.authorId, reason);
            } catch (error: unknown) {
              if (error instanceof ApiError && error.code === 'adminNotSuspendable') {
                return '관리자는 정지할 수 없습니다.';
              }
              return errorMessage(error, '정지하지 못했습니다.');
            }
            setAsking(null);
            onDone(`${author}의 글쓰기를 정지했습니다.`);
            return null;
          }}
        />
      )}
      {asking !== null && typeof asking === 'object' && first && (
        <RemovePictureDialog
          returnFocus={pictureButton}
          onCancel={() => setAsking(null)}
          onConfirm={async () => {
            try {
              const { removed } = await removeReportedPicture(first.id, asking.picture, top);
              setAsking(null);
              onDone(`${removed}장을 지웠습니다. CDN에서 사라지기까지 몇 분 걸릴 수 있습니다.`);
              return null;
            } catch (error: unknown) {
              return error instanceof ApiError && error.code === 'pictureNotFound'
                ? '이미 지워진 그림입니다.'
                : '지우지 못했습니다. 다시 시도해 주세요.';
            }
          }}
        />
      )}
    </section>
  );
}

/**
 * A confirm with a reason the person concerned reads verbatim (59.2): prefilled, editable, at
 * most 500 and required. [onConfirm] answers the failure line, or null when it went.
 */
function ReasonDialog({
  title,
  line,
  notes = [],
  label,
  missing,
  initial,
  confirm,
  confirming,
  returnFocus,
  onCancel,
  onConfirm,
}: {
  title: string;
  line?: string;
  /** The reporters' notes, above the field for the admin to read; never copied into it. */
  notes?: readonly AdminReport[];
  label: string;
  missing: string;
  initial: string;
  confirm: string;
  confirming: string;
  returnFocus: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onConfirm: (reason: string) => Promise<string | null>;
}) {
  const ids = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [reason, setReason] = useState(initial);
  const [empty, setEmpty] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const leave = () => {
    if (!sending) onCancel();
  };

  async function send() {
    if (sending) return;
    const written = reason.trim();
    if (written === '') {
      setEmpty(true);
      field.current?.focus();
      return;
    }
    setSending(true);
    setFailure(null);
    const failed = await onConfirm(written);
    // Gone when it went: only a failure stays to be shown.
    if (failed !== null) {
      setFailure(failed);
      setSending(false);
    }
  }

  return (
    <Dialog
      title={title}
      onClose={leave}
      className="reason-dialog"
      initialFocus="textarea"
      returnFocus={returnFocus}
      backdropClose={false}
    >
      <div className="dialog-body">
        {line && <p>{line}</p>}
        {notes.length > 0 && (
          <ul className="reason-notes">
            {notes.map((each) => (
              <li key={each.id}>“{each.note}”</li>
            ))}
          </ul>
        )}
        <div className="field">
          <label htmlFor={`${ids}-reason`}>{label}</label>
          <IgTextArea
            ref={field}
            id={`${ids}-reason`}
            value={reason}
            maxLength={REASON_MAX}
            aria-invalid={empty || undefined}
            aria-describedby={empty ? `${ids}-missing` : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              setEmpty(false);
            }}
          />
          {empty && (
            <p id={`${ids}-missing`} className="hint error">
              {missing}
            </p>
          )}
        </div>
        {failure && (
          <p role="alert" className="error">
            {failure}
          </p>
        )}
      </div>
      <p className="dialog-actions">
        <button
          type="button"
          className="tool-button danger"
          aria-disabled={sending || undefined}
          onClick={() => void send()}
        >
          {sending ? confirming : confirm}
        </button>
        <button type="button" className="button dialog-cancel" onClick={leave}>
          취소
        </button>
      </p>
    </Dialog>
  );
}

/** 그림 지우기's confirm (direction.md 54), from a report: the family size is not known here. */
function RemovePictureDialog({
  returnFocus,
  onCancel,
  onConfirm,
}: {
  returnFocus: RefObject<HTMLElement | null>;
  onCancel: () => void;
  onConfirm: () => Promise<string | null>;
}): ReactNode {
  const [removing, setRemoving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const leave = () => {
    if (!removing) onCancel();
  };

  async function remove() {
    if (removing) return;
    setRemoving(true);
    setFailure(null);
    const failed = await onConfirm();
    if (failed !== null) {
      setFailure(failed);
      setRemoving(false);
    }
  }

  return (
    <Dialog
      title="이 그림을 지울까요?"
      onClose={leave}
      initialFocus=".dialog-cancel"
      returnFocus={returnFocus}
    >
      <div className="dialog-body">
        <p>같은 그림이 모두 함께 지워지고 되돌릴 수 없습니다.</p>
        {failure && (
          <p role="alert" className="error">
            {failure}
          </p>
        )}
      </div>
      <p className="dialog-actions">
        <button
          type="button"
          className="tool-button danger"
          aria-disabled={removing || undefined}
          onClick={() => void remove()}
        >
          {removing ? '지우는 중' : '지우기'}
        </button>
        <button type="button" className="button dialog-cancel" onClick={leave}>
          취소
        </button>
      </p>
    </Dialog>
  );
}
