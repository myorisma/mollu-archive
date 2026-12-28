import {
  type CSSProperties,
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  ApiError,
  clearOfficialPictureHostStop,
  fetchOfficialPictures,
  type OfficialPictureKind,
  type OfficialPictureList,
  type OfficialPictureRequest,
  requestOfficialPicture,
} from '../api';
import { CopyButton, useCopyText } from '../components/CopyButton';
import { useGameButton } from '../components/GameButton';
import { IgField } from '../components/IgField';
import { usePicture } from '../components/StudentFace';
import { SubmitButton } from '../components/SubmitButton';
import { Tag, type TagTone } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import { errorMessage } from '../errorMessages';

const KIND_LABELS: Record<OfficialPictureKind, string> = {
  coupon: '쿠폰 그림',
  key_art: '키 아트',
  main_chapter: '챕터 그림',
};

const STATES: Record<string, [string, TagTone]> = {
  waiting: ['기다리는 중', 'info'],
  fetched: ['올리는 중', 'info'],
  done: ['완료', 'good'],
  failed: ['실패', 'bad'],
};

/**
 * A 403 stops the host: a wrong path can answer 403 too, so the words send the admin to the address
 * first (user-approved text, plan section 4).
 */
export const HOST_REFUSED =
  '이미지 서버가 요청을 거절했어요. 주소가 틀려도 이렇게 나올 수 있으니 주소를 먼저 확인해 주세요.';
const HOST_RATE_LIMITED = '요청이 너무 많다는 응답(429)을 받아 이 호스트는 멈췄습니다.';

/** The fixed reasons in our words (plan section 3, step 5), never the raw error. */
export const OFFICIAL_PICTURE_REASONS: Record<string, string> = {
  pageNotOfficial: '공식 공지·게시글·영상 주소가 아닙니다.',
  pictureNotAllowed: '그 공식 페이지의 그림 주소가 아닙니다.',
  invalidKind: '그림 종류를 다시 골라 주세요.',
  invalidTarget: '이벤트 번호나 챕터 그림 이름을 확인해 주세요.',
  unknownEvent: '기초 데이터에 없는 이벤트 번호입니다.',
  takenDown: '내려진 그림이라 받지 않습니다.',
  nameNotFound: '그림 주소의 호스트를 찾지 못했습니다.',
  privateAddress: '내부 주소로 이어져 받지 않았습니다.',
  connectionFailed: '그림 호스트에 연결하지 못했습니다.',
  timeout: '시간 안에 받지 못했습니다.',
  redirect: '다른 주소로 넘기는 응답이라 받지 않았습니다.',
  refused: HOST_REFUSED,
  rateLimited: '요청이 너무 많다는 응답입니다(429). 이 호스트는 멈췄습니다.',
  badAnswer: '그림이 아닌 응답을 받았습니다.',
  wrongType: 'PNG나 JPEG 그림이 아닙니다.',
  wrongSignature: '파일 내용이 PNG나 JPEG가 아닙니다.',
  tooLarge: '16MB를 넘는 파일입니다.',
  tooManyPixels: '그림 크기가 너무 큽니다.',
  unreadable: '그림을 읽지 못했습니다.',
  tooLargeConverted: 'WebP로 바꿔도 1MB를 넘습니다.',
  fileChanged: '받은 파일이 바뀌어 올리지 않았습니다.',
};

const POLL_MS = 3000;
const SHOWN = 5;

/**
 * 공식 그림 받기 (official picture fetch plan, section 3): the admin gives a picture's address and
 * the official page it is on (and for key art the event, for chapter art the picture name); the
 * server saves a request, and the fetch and upload run outside the web process. The box lists this
 * kind's newest requests with their state (기다리는 중, then the picture and its key, or the reason)
 * and the hosts stopped after a 403 or 429, each with one button that clears it. [onDone] gets a
 * request of this page visit once it is done, so a coupon key can go into the draft.
 */
export function OfficialPictureBox({
  kinds,
  onDone,
}: {
  kinds: readonly OfficialPictureKind[];
  onDone?: (request: OfficialPictureRequest) => void;
}) {
  const pictureId = useId();
  const pageId = useId();
  const targetId = useId();
  const hintId = useId();
  const errorId = useId();
  const [kind, setKind] = useState<OfficialPictureKind>(kinds[0]);
  const [target, setTarget] = useState('');
  const [picture, setPicture] = useState('');
  const [page, setPage] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [list, setList] = useState<OfficialPictureList | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const mine = useRef(new Set<number>());
  const reported = useRef(new Set<number>());
  const clearLook = useGameButton('sub', { small: true });
  const copyText = useCopyText();

  const reload = useCallback(async () => {
    try {
      setList(await fetchOfficialPictures());
      setListError(null);
    } catch (error) {
      setListError(errorMessage(error, '공식 그림 요청을 불러오지 못했습니다.'));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const shown = (list?.requests ?? [])
    .filter((r) => (kinds as readonly string[]).includes(r.kind))
    .slice(0, SHOWN);
  const pending = shown.some((r) => r.state === 'waiting' || r.state === 'fetched');

  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(timer);
  }, [pending, reload]);

  useEffect(() => {
    for (const request of shown) {
      if (request.state !== 'done' || !mine.current.has(request.id)) continue;
      if (reported.current.has(request.id)) continue;
      reported.current.add(request.id);
      onDone?.(request);
    }
  }, [shown, onDone]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const saved = await requestOfficialPicture({
        kind,
        target: kind === 'coupon' ? undefined : target.trim(),
        pictureUrl: picture.trim(),
        pageUrl: page.trim(),
      });
      mine.current.add(saved.id);
      setPicture('');
      await reload();
    } catch (error) {
      const reason =
        error instanceof ApiError ? (error.errors[0]?.reason as string | undefined) : undefined;
      setProblem(
        (reason && OFFICIAL_PICTURE_REASONS[reason]) ?? errorMessage(error, '요청하지 못했습니다.'),
      );
    } finally {
      setBusy(false);
    }
  }

  async function onClear(host: string) {
    try {
      await clearOfficialPictureHostStop(host);
      await reload();
    } catch (error) {
      setListError(errorMessage(error, '멈춘 호스트를 풀지 못했습니다.'));
    }
  }

  return (
    <div className="official-picture-box">
      <h3>공식 그림 받기</h3>
      <form className="form" onSubmit={onSubmit} noValidate>
        {kinds.length > 1 && (
          <TogglePlate
            radio="official-picture-kind"
            aria-label="그림 종류"
            parts={kinds.map((value) => ({ value, label: KIND_LABELS[value] }))}
            isOn={(value) => value === kind}
            onPress={(value) => {
              setKind(value);
              setTarget('');
            }}
          />
        )}
        {kind !== 'coupon' && (
          <div className="field">
            <label htmlFor={targetId}>
              {kind === 'key_art' ? '이벤트 번호' : '챕터 그림 이름'}
            </label>
            <IgField
              id={targetId}
              value={target}
              inputMode={kind === 'key_art' ? 'numeric' : undefined}
              placeholder={kind === 'key_art' ? '예: 801' : '예: kr-p2-vol2-odysseia-c1-first'}
              autoComplete="off"
              spellCheck={false}
              readOnly={busy}
              onChange={(event) => setTarget(event.target.value)}
            />
          </div>
        )}
        <div className="field">
          <label htmlFor={pictureId}>그림 주소</label>
          <IgField
            id={pictureId}
            value={picture}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            readOnly={busy}
            onChange={(event) => setPicture(event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={pageId}>그림이 있는 공식 페이지 주소</label>
          <IgField
            id={pageId}
            value={page}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            readOnly={busy}
            aria-describedby={problem ? errorId : undefined}
            onChange={(event) => setPage(event.target.value)}
          />
        </div>
        <p className="admin-actions">
          <SubmitButton busy={busy} describedBy={hintId}>
            {busy ? '요청하는 중' : '그림 받기'}
          </SubmitButton>
        </p>
        <p id={hintId} className="hint">
          공식 게시판·일본 공지·공식 X·유튜브의 그림만 받습니다. 그림이 댓글이 아니라 공지 본문에
          있는지 확인해 주세요.
        </p>
        {problem && (
          <p id={errorId} role="alert" className="hint error">
            {problem}
          </p>
        )}
      </form>
      {listError && (
        <p role="alert" className="error">
          {listError}
        </p>
      )}
      {list?.hostStops.map((stop) => (
        <p key={stop.host} className="official-picture-stop">
          <span>
            {stop.host}: {stop.status === 403 ? HOST_REFUSED : HOST_RATE_LIMITED}
          </span>
          <button
            type="button"
            className={clearLook.className}
            style={clearLook.style}
            onClick={() => void onClear(stop.host)}
          >
            다시 받기 허용
          </button>
        </p>
      ))}
      {shown.length > 0 && (
        <ul className="official-picture-list" aria-live="polite">
          {shown.map((request) => (
            <OfficialPictureRow key={request.id} request={request} copyText={copyText} />
          ))}
        </ul>
      )}
    </div>
  );
}

function OfficialPictureRow({
  request,
  copyText,
}: {
  request: OfficialPictureRequest;
  copyText: ReturnType<typeof useCopyText>;
}) {
  const [word, tone] = STATES[request.state] ?? STATES.waiting;
  // Gone once it fails to load, so a missing picture leaves no empty space; the address goes to the
  // style file as a CSS variable.
  const thumb = usePicture(request.imageUrl);
  const thumbLook = { '--official-picture': `url("${thumb}")` } as CSSProperties;
  return (
    <li className="official-picture-row">
      {thumb && <span className="official-picture-thumb" style={thumbLook} />}
      <span className="official-picture-what">
        <Tag tone={tone} look="soft">
          {word}
        </Tag>{' '}
        {KIND_LABELS[request.kind as OfficialPictureKind]}
        {request.target && ` ${request.target}`}
      </span>
      {request.state === 'failed' && request.reason && (
        <span className="official-picture-reason">
          {OFFICIAL_PICTURE_REASONS[request.reason] ?? '받지 못했습니다.'}
        </span>
      )}
      {request.storageKey && (
        <span className="official-picture-key">
          <code>{request.storageKey}</code>
          <CopyButton
            label="그림 키 복사"
            copy={() => copyText(request.storageKey ?? '', null, '그림 키를 복사했습니다.')}
          />
        </span>
      )}
    </li>
  );
}
