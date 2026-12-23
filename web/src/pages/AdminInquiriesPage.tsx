import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import { type AdminInquiry, fetchAdminInquiries, handleInquiry, type InquiryStatus } from '../api';
import { CopyButton, useCopyText } from '../components/CopyButton';
import { useGameButton } from '../components/GameButton';
import { Tag } from '../components/Tag';
import { useToast } from '../components/Toast';
import { errorMessage } from '../errorMessages';
import { kindName } from '../inquiry';
import { inquiriesChanged, useInquiryCount } from '../inquiryCount';
import { shortClockText } from '../tactic/format';
import { reasonName } from '../tactic/reports';
import { useArrivalFocus } from '../useArrivalFocus';

type List =
  | { status: 'loading' }
  | { status: 'loaded'; items: AdminInquiry[] }
  | { status: 'failed'; error: unknown };

/**
 * `/admin/inquiries`, 문의 (direction.md 66.6; spec 8): the inquiries of one status, newest first,
 * each in an `admin-section` with its sender, its body in full and its addresses. "처리 완료" moves
 * one to the other tab at once and the menu's badge drops. App.tsx lets only the admin reach it.
 */
export function AdminInquiriesPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const ids = useId();
  const toast = useToast();
  const received = useInquiryCount();
  const [status, setStatus] = useState<InquiryStatus>('received');
  const [list, setList] = useState<List>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminInquiries(status, controller.signal)
      .then((answer) => setList({ status: 'loaded', items: answer.items }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setList({ status: 'failed', error });
      });
    return () => controller.abort();
  }, [status]);

  function pick(next: InquiryStatus) {
    if (next === status) return;
    setStatus(next);
    setList({ status: 'loading' });
  }

  function handled(id: number) {
    setList((now) =>
      now.status === 'loaded'
        ? { status: 'loaded', items: now.items.filter((each) => each.id !== id) }
        : now,
    );
    inquiriesChanged();
    toast('done', '처리 완료로 옮겼습니다.');
    heading.current?.focus();
  }

  const tabs: { value: InquiryStatus; label: string }[] = [
    { value: 'received', label: received === null ? '접수' : `접수 ${received}` },
    { value: 'handled', label: '처리 완료' },
  ];

  return (
    <div className="admin-schedule admin-inquiries">
      <title>문의 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        문의
      </h1>
      <span className="segment-field">
        <span id={`${ids}-status`} className="filter-label">
          상태
        </span>
        {/* biome-ignore lint/a11y/useSemanticElements: the segmented row (40.6); a fieldset's legend is no flex item */}
        <span
          className="segments toggle-segments is-plate"
          role="group"
          aria-labelledby={`${ids}-status`}
          style={{ '--columns': tabs.length } as CSSProperties}
        >
          {tabs.map((each) => (
            <button
              key={each.value}
              type="button"
              className={each.value === status ? 'segment is-on' : 'segment'}
              aria-pressed={each.value === status}
              onClick={() => pick(each.value)}
            >
              {each.label}
            </button>
          ))}
        </span>
      </span>
      {list.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {list.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(list.error, '문의 목록을 불러오지 못했습니다.')}
        </p>
      )}
      {list.status === 'loaded' &&
        (list.items.length === 0 ? (
          <p className="hint">
            {status === 'received' ? '접수된 문의가 없습니다.' : '처리한 문의가 없습니다.'}
          </p>
        ) : (
          list.items.map((item) => (
            <InquirySection key={item.id} item={item} onHandled={() => handled(item.id)} />
          ))
        ))}
    </div>
  );
}

function InquirySection({ item, onHandled }: { item: AdminInquiry; onHandled: () => void }) {
  const headingId = useId();
  const email = useRef<HTMLSpanElement>(null);
  const copyText = useCopyText();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const done = useGameButton('sub', { small: true });
  const report = item.kind === 'content_report';

  async function handle() {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await handleInquiry(item.id);
      onHandled();
    } catch (error: unknown) {
      setFailure(errorMessage(error, '처리하지 못했습니다.'));
      setBusy(false);
    }
  }

  return (
    <section className="admin-section inquiry-item" aria-labelledby={headingId}>
      <h2 id={headingId} className="inquiry-item-head">
        <span className="inquiry-kind">
          <Tag tone="muted" look="soft">
            {kindName(item.kind)}
          </Tag>
        </span>{' '}
        <span className="nowrap">{item.displayName} 선생님</span>{' '}
        <time className="nowrap" dateTime={item.createdAt}>
          {shortClockText(item.createdAt)}
        </time>
      </h2>
      {item.body && <p className="inquiry-item-body">{item.body}</p>}
      <dl className="inquiry-meta">
        {item.fromPath && (
          <div>
            <dt>보낸 곳</dt>
            <dd>
              <a className="standalone-link" href={item.fromPath}>
                {item.fromPath}
              </a>
            </dd>
          </div>
        )}
        {item.url && (
          <div>
            <dt>{report ? '신고할 주소' : '관련 주소'}</dt>
            <dd>
              <a className="standalone-link" href={item.url} target="_blank" rel="noopener">
                {item.url}
              </a>
            </dd>
          </div>
        )}
        {item.reportReason && (
          <div>
            <dt>신고 이유</dt>
            <dd>{reasonName(item.reportReason)}</dd>
          </div>
        )}
        {item.replyEmail && (
          <div>
            <dt>답장 받을 메일</dt>
            <dd className="inquiry-email">
              <span ref={email}>{item.replyEmail}</span>
              <CopyButton
                label="메일 복사"
                copy={() =>
                  copyText(item.replyEmail ?? '', email.current, '메일 주소를 복사했습니다.')
                }
              />
            </dd>
          </div>
        )}
      </dl>
      {item.status === 'received' && (
        <p className="admin-actions">
          <button
            type="button"
            className={done.className}
            style={done.style}
            aria-describedby={headingId}
            aria-disabled={busy || undefined}
            onClick={() => void handle()}
          >
            처리 완료
          </button>
        </p>
      )}
      {failure && (
        <p role="alert" className="error">
          {failure}
        </p>
      )}
    </section>
  );
}
