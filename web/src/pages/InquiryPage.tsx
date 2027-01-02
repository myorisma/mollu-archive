import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { useAccount, useWriteSuspension } from '../account';
import {
  ApiError,
  fetchMyInquiries,
  type InquiryKind,
  type MyInquiry,
  type ReportReason,
  sendInquiry,
} from '../api';
import { CopyButton, useCopyText } from '../components/CopyButton';
import { useGameButton } from '../components/GameButton';
import { IgField, IgTextArea } from '../components/IgField';
import { LoadFailed } from '../components/LoadFailed';
import { useLoginPopup } from '../components/LoginPopup';
import { Tag } from '../components/Tag';
import { useToast } from '../components/Toast';
import { errorMessage } from '../errorMessages';
import {
  BODY_MAX,
  CONTACT_EMAIL,
  firstLine,
  INQUIRY_KINDS,
  type InquiryArrival,
  kindName,
} from '../inquiry';
import { dateText } from '../tactic/format';
import { REPORT_REASONS, reasonName } from '../tactic/reports';
import { useArrivalFocus } from '../useArrivalFocus';

/**
 * `/inquiry`, 제안/문의 (direction.md 66; spec 7, 8, Step 11k): a member's form and their 보낸 문의
 * list, or for a guest the way to sign in and the email address. A link from a 신고 button brings
 * the address to report and chooses 콘텐츠 신고; the page a link came from is sent as "보낸 곳".
 */
/** The server's limit on the page the inquiry was sent from (InquiryService URL_MAX). */
const FROM_PATH_MAX = 500;

export function InquiryPage() {
  const { account } = useAccount();
  const arrival = (useLocation().state ?? {}) as InquiryArrival;
  const heading = useRef<HTMLHeadingElement>(null);
  const reasonRadio = useRef<HTMLInputElement>(null);
  // From a 신고 button the focus lands on 신고 이유 (66.7); otherwise on the title, as any screen.
  useArrivalFocus(arrival.report && account.status === 'member' ? reasonRadio : heading);
  return (
    <div className="inquiry-page">
      <title>제안/문의 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        제안/문의
      </h1>
      {account.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {account.status === 'member' && (
        <>
          <p className="inquiry-lead">
            운영자만 읽습니다. 답이 필요하면 적어 주신 메일로 드립니다.
          </p>
          <MemberInquiry arrival={arrival} reasonRadio={reasonRadio} />
        </>
      )}
      {(account.status === 'visitor' || account.status === 'failed') && <GuestInquiry />}
    </div>
  );
}

/** The guest's surface (66.4): sign in, or write to the address. */
function GuestInquiry() {
  const openLogin = useLoginPopup();
  const login = useRef<HTMLButtonElement>(null);
  const address = useRef<HTMLAnchorElement>(null);
  const copyText = useCopyText();
  const look = useGameButton('ok', { small: true });
  return (
    <section className="surface inquiry-guest">
      <p>제안/문의는 회원이 보낼 수 있습니다.</p>
      <p>
        <button
          ref={login}
          type="button"
          className={look.className}
          style={look.style}
          aria-haspopup="dialog"
          onClick={() => openLogin({ returnFocus: login })}
        >
          로그인
        </button>
      </p>
      <p>회원이 아니라면 메일로 보내 주세요.</p>
      <p className="inquiry-address">
        <a ref={address} className="standalone-link nowrap" href={`mailto:${CONTACT_EMAIL}`}>
          {CONTACT_EMAIL}
        </a>
        <CopyButton
          label="주소 복사"
          copy={() => copyText(CONTACT_EMAIL, address.current, '주소를 복사했습니다.')}
        />
      </p>
      <p className="hint">권리 침해 신고와 개인정보 문의는 회원이 아니어도 메일로 받습니다.</p>
    </section>
  );
}

type Problem = 'kind' | 'reason' | 'body' | 'url' | 'email';

const PROBLEM_TEXT: Record<Problem, string> = {
  kind: '종류를 골라 주세요.',
  reason: '신고 이유를 골라 주세요.',
  body: '내용을 적어 주세요.',
  url: '몰루 아카이브 주소를 넣어 주세요.',
  email: '메일 주소를 확인해 주세요.',
};

/** The server's refused fields as the form's problems (a fallback: the form checks first). */
const PROBLEM_OF_PATH: Record<string, Problem> = {
  '/kind': 'kind',
  '/reportReason': 'reason',
  '/body': 'body',
  '/url': 'url',
  '/replyEmail': 'email',
};

const EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** The address is on this site: the read screen's or any page of it (the server checks too). */
function isOwnAddress(text: string): boolean {
  try {
    return new URL(text).origin === window.location.origin;
  } catch {
    return false;
  }
}

function isWebAddress(text: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(text).protocol);
  } catch {
    return false;
  }
}

/** The form's problems, in the order of the fields. */
function problemsOf(form: {
  kind: InquiryKind | null;
  reason: ReportReason | null;
  body: string;
  url: string;
  email: string;
}): Problem[] {
  const report = form.kind === 'content_report';
  const problems: Problem[] = [];
  if (form.kind === null) problems.push('kind');
  if (report && form.reason === null) problems.push('reason');
  if (form.body.trim() === '' && !(report && form.reason !== null && form.reason !== 'other')) {
    problems.push('body');
  }
  const url = form.url.trim();
  if (report ? !isOwnAddress(url) : url !== '' && !isWebAddress(url)) problems.push('url');
  const email = form.email.trim();
  if (email !== '' && !EMAIL.test(email)) problems.push('email');
  return problems;
}

/** The line of a refused send that no field holds (66.2). */
function sendFailure(error: unknown): string {
  if (error instanceof ApiError && error.code === 'alreadyReported') {
    return '이미 신고한 주소입니다. 관리자가 확인하고 있습니다.';
  }
  // The day's limit waits until tomorrow; the per-minute one keeps its own line (59.6).
  if (error instanceof ApiError && error.status === 429 && (error.retryAfter ?? 0) > 60) {
    return '오늘은 더 보낼 수 없습니다. 내일 다시 보내 주세요.';
  }
  return errorMessage(error, '보내지 못했습니다. 다시 시도해 주세요.');
}

function MemberInquiry({
  arrival,
  reasonRadio,
}: {
  arrival: InquiryArrival;
  reasonRadio: RefObject<HTMLInputElement | null>;
}) {
  const ids = useId();
  const toast = useToast();
  const suspended = useWriteSuspension() !== null;
  const send = useGameButton('final', { small: true });
  const [kind, setKind] = useState<InquiryKind | null>(arrival.report ? 'content_report' : null);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [body, setBody] = useState('');
  const [url, setUrl] = useState(arrival.report ?? '');
  const [email, setEmail] = useState('');
  const [problems, setProblems] = useState<Problem[]>([]);
  // A send that failed with no field to fix: an error toast (65.5), until the next press.
  const failure = useRef<(() => void) | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<MyInquiry[]>([]);
  const fields = {
    kind: useRef<HTMLInputElement>(null),
    reason: reasonRadio,
    body: useRef<HTMLTextAreaElement>(null),
    url: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
  };
  const report = kind === 'content_report';
  const from = arrival.from;
  const placeholder = INQUIRY_KINDS.find((each) => each.value === kind)?.placeholder;
  const errorId = (problem: Problem) => `${ids}-${problem}-error`;
  const has = (problem: Problem) => problems.includes(problem);
  const clear = (problem: Problem) => setProblems((now) => now.filter((each) => each !== problem));

  function refuse(next: Problem[]) {
    setProblems(next);
    // The focus goes to the first (59.1), after the fields that only show with it are drawn.
    requestAnimationFrame(() => fields[next[0]].current?.focus());
  }

  async function submit() {
    if (sending) return;
    failure.current?.();
    failure.current = null;
    const found = problemsOf({ kind, reason, body, url, email });
    if (found.length > 0) {
      refuse(found);
      return;
    }
    setSending(true);
    try {
      const item = await sendInquiry({
        kind: kind ?? undefined,
        body: body.trim(),
        url: url.trim() || undefined,
        reportReason: report ? (reason ?? undefined) : undefined,
        replyEmail: email.trim() || undefined,
        // The server takes 500 characters; a longer one (a long search) is left out, not refused.
        fromPath: from !== undefined && [...from].length <= FROM_PATH_MAX ? from : undefined,
      });
      setKind(null);
      setReason(null);
      setBody('');
      setUrl('');
      setEmail('');
      setProblems([]);
      setSent((now) => [item, ...now]);
      toast('done', '문의를 보냈습니다.');
    } catch (error: unknown) {
      const refused = error instanceof ApiError ? error.errors : [];
      const mapped = [
        ...new Set(refused.flatMap((each) => PROBLEM_OF_PATH[each.path] ?? [])),
      ] as Problem[];
      if (mapped.length > 0) refuse(mapped);
      else failure.current = toast('error', sendFailure(error));
    } finally {
      setSending(false);
    }
  }

  const described = (problem: Problem, ...others: string[]) =>
    [...others, ...(has(problem) ? [errorId(problem)] : [])].join(' ') || undefined;
  const fieldError = (problem: Problem) =>
    has(problem) && (
      <p id={errorId(problem)} className="hint error">
        {problem === 'url' && !report ? '주소를 확인해 주세요.' : PROBLEM_TEXT[problem]}
      </p>
    );

  return (
    <>
      {suspended && (
        <p role="note" className="read-notice inquiry-suspended">
          글쓰기 정지에 대한 이의도 여기로 보낼 수 있습니다.
        </p>
      )}
      <form
        className="surface inquiry-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <fieldset className="inquiry-kinds">
          <legend>종류</legend>
          <div className="inquiry-chips">
            {INQUIRY_KINDS.map(({ value, name }, index) => (
              <label key={value} className={kind === value ? 'inquiry-chip is-on' : 'inquiry-chip'}>
                <input
                  ref={index === 0 ? fields.kind : undefined}
                  type="radio"
                  className="visibility-input"
                  name={`${ids}-kind`}
                  value={value}
                  checked={kind === value}
                  aria-invalid={has('kind') || undefined}
                  aria-describedby={described('kind')}
                  onChange={() => {
                    setKind(value);
                    clear('kind');
                  }}
                />
                {name}
              </label>
            ))}
          </div>
          {fieldError('kind')}
        </fieldset>
        {report && (
          <fieldset className="visibility-list inquiry-reasons">
            <legend>신고 이유</legend>
            {REPORT_REASONS.map(({ value, name }, index) => {
              const on = reason === value;
              return (
                <label key={value} className={on ? 'visibility is-on' : 'visibility'}>
                  <input
                    ref={index === 0 ? reasonRadio : undefined}
                    type="radio"
                    className="visibility-input"
                    name={`${ids}-reason`}
                    value={value}
                    checked={on}
                    aria-invalid={has('reason') || undefined}
                    aria-describedby={described('reason')}
                    onChange={() => {
                      setReason(value);
                      clear('reason');
                    }}
                  />
                  <span className="visibility-dot" aria-hidden="true" />
                  <span className="visibility-name">{name}</span>
                </label>
              );
            })}
            {fieldError('reason')}
          </fieldset>
        )}
        <div className="field inquiry-body">
          <label htmlFor={`${ids}-body`}>내용</label>
          <IgTextArea
            ref={fields.body}
            id={`${ids}-body`}
            value={body}
            maxLength={BODY_MAX}
            placeholder={placeholder}
            aria-invalid={has('body') || undefined}
            aria-describedby={described('body', `${ids}-counter`)}
            onChange={(event) => {
              setBody(event.target.value);
              clear('body');
            }}
          />
          <span id={`${ids}-counter`} className="inquiry-counter">
            {body.length} / {BODY_MAX}
          </span>
          {fieldError('body')}
        </div>
        <div className="field">
          <label htmlFor={`${ids}-url`}>{report ? '신고할 주소' : '관련 주소 (선택)'}</label>
          <IgField
            ref={fields.url}
            id={`${ids}-url`}
            type="url"
            value={url}
            aria-invalid={has('url') || undefined}
            aria-describedby={described('url', ...(report ? [`${ids}-url-hint`] : []))}
            onChange={(event) => {
              setUrl(event.target.value);
              clear('url');
            }}
          />
          {report && (
            <p id={`${ids}-url-hint`} className="hint">
              몰루 아카이브 화면의 주소를 넣어 주세요.
            </p>
          )}
          {fieldError('url')}
        </div>
        <div className="field">
          <label htmlFor={`${ids}-email`}>답장 받을 메일 (선택)</label>
          <IgField
            ref={fields.email}
            id={`${ids}-email`}
            type="email"
            autoComplete="email"
            value={email}
            aria-invalid={has('email') || undefined}
            aria-describedby={described('email', `${ids}-email-hint`)}
            onChange={(event) => {
              setEmail(event.target.value);
              clear('email');
            }}
          />
          <p id={`${ids}-email-hint`} className="hint">
            이 문의에 답할 때만 쓰고, 처리를 마친 뒤 30일이 지나면 지웁니다.
          </p>
          {fieldError('email')}
        </div>
        {from && <p className="inquiry-from">보낸 곳: {from}</p>}
        <p>
          <button
            type="submit"
            className={send.className}
            style={send.style}
            aria-disabled={sending || undefined}
          >
            보내기
          </button>
        </p>
      </form>
      <SentInquiries sent={sent} />
    </>
  );
}

type Loaded = { items: MyInquiry[]; hasMore: boolean; page: number };

/** 보낸 문의 (66.3): newest first, 20 at a time; the ones sent on this visit on top. */
function SentInquiries({ sent }: { sent: MyInquiry[] }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const more = useGameButton('sub', { small: true });

  function load(page: number, signal?: AbortSignal) {
    setLoading(true);
    fetchMyInquiries(page, signal)
      .then((answer) => {
        setFailure(null);
        // One sent on this visit shifts the pages by one, so a later page may repeat a row.
        setLoaded((now) => {
          const had = new Set((now?.items ?? []).map((each) => each.id));
          return {
            items: [...(now?.items ?? []), ...answer.items.filter((each) => !had.has(each.id))],
            hasMore: answer.hasMore,
            page,
          };
        });
      })
      .catch((error: unknown) => {
        pendingFocus.current = null;
        if (!signal?.aborted) setFailure(error);
      })
      .finally(() => setLoading(false));
  }

  // The first page once; [load] is the same function on every render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    load(0, controller.signal);
    return () => controller.abort();
  }, []);

  // A sent one may also come with a later page: each once, newest first.
  const seen = new Set(sent.map((each) => each.id));
  const items = [...sent, ...(loaded?.items ?? []).filter((each) => !seen.has(each.id))];

  // After 더 보기 (its button may go with the last page) the focus goes to the first row it
  // brought, or to the heading when it brought none (59.1); never the body.
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const pendingFocus = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a page arrives
  useEffect(() => {
    const at = pendingFocus.current;
    if (at === null) return;
    pendingFocus.current = null;
    const row = section.current?.querySelectorAll<HTMLElement>('.inquiry-row summary')[at];
    (row ?? heading.current)?.focus();
  }, [loaded]);

  return (
    <section ref={section} className="inquiry-sent" aria-labelledby="inquiry-sent-title">
      <h2 ref={heading} id="inquiry-sent-title" tabIndex={-1}>
        보낸 문의
      </h2>
      {failure !== null && (
        <LoadFailed
          message={errorMessage(failure, '보낸 문의를 불러오지 못했습니다.')}
          retrying={loading}
          onRetry={() => {
            // The page that failed: the first one, or the one 더 보기 asked for.
            if (loaded) pendingFocus.current = items.length;
            load(loaded ? loaded.page + 1 : 0);
          }}
          after={() => heading.current}
        />
      )}
      {loaded === null && failure === null && <p role="status">불러오는 중입니다.</p>}
      {loaded !== null && items.length === 0 && <p className="hint">보낸 문의가 없습니다.</p>}
      {items.length > 0 && (
        <ul className="surface inquiry-rows">
          {items.map((item) => (
            <SentRow key={item.id} item={item} />
          ))}
        </ul>
      )}
      {loaded?.hasMore && (
        <p>
          <button
            type="button"
            className={more.className}
            style={more.style}
            aria-disabled={loading || undefined}
            onClick={() => {
              if (loading) return;
              pendingFocus.current = items.length;
              load(loaded.page + 1);
            }}
          >
            더 보기
          </button>
        </p>
      )}
    </section>
  );
}

function SentRow({ item }: { item: MyInquiry }) {
  // A content report may have no body: its reason stands in the row (AI pick).
  const line = firstLine(item.body) || (item.reportReason ? reasonName(item.reportReason) : '');
  return (
    <li className="inquiry-row">
      <details>
        <summary>
          <span className="inquiry-kind">
            <Tag tone="muted" look="soft">
              {kindName(item.kind)}
            </Tag>
          </span>
          <span className="inquiry-row-line">{line}</span>
          <time className="inquiry-row-date" dateTime={item.createdAt}>
            {dateText(item.createdAt)}
          </time>
          <span className={`inquiry-status is-${item.status}`}>
            {item.status === 'handled' ? '처리 완료' : '접수'}
          </span>
        </summary>
        <div className="inquiry-row-more">
          {item.body && <p className="inquiry-row-body">{item.body}</p>}
          {item.url && (
            <p>
              {item.kind === 'content_report' ? '신고할 주소' : '관련 주소'}:{' '}
              <span className="inquiry-row-url">{item.url}</span>
            </p>
          )}
          {item.reportReason && <p>신고 이유: {reasonName(item.reportReason)}</p>}
        </div>
      </details>
    </li>
  );
}
