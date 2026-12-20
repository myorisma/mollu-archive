import { type FormEvent, useId, useRef, useState } from 'react';
import {
  ApiError,
  type FoundCardPicture,
  findCardPictureByAddress,
  removeCardPicture,
} from '../api';
import { Announcer, useAnnounce } from '../components/Announcer';
import { Dialog } from '../components/Dialog';
import { useGameButton } from '../components/GameButton';
import { IgField } from '../components/IgField';
import { errorMessage } from '../errorMessages';
import { useArrivalFocus } from '../useArrivalFocus';

/** The words of a refused find (design standard 54). */
function findProblem(error: unknown): string {
  if (error instanceof ApiError && error.code === 'notPictureAddress')
    return '카드 그림 주소가 아닙니다.';
  if (error instanceof ApiError && error.code === 'pictureNotFound') {
    return '이 주소의 그림이 없습니다. 이미 지워졌을 수 있습니다.';
  }
  return errorMessage(error, '찾지 못했습니다.');
}

/** "택틱 tc_…", or "첨부 전 그림" for a picture not attached yet. */
const tacticLine = (found: FoundCardPicture) =>
  found.tacticPublicId === null ? '첨부 전 그림' : `택틱 ${found.tacticPublicId}`;

/** "같은 그림 3장을 함께 지웁니다." or, alone, "이 그림 1장을 지웁니다." */
const familyLine = (size: number) =>
  size === 1 ? '이 그림 1장을 지웁니다.' : `같은 그림 ${size}장을 함께 지웁니다.`;

/**
 * `/admin/card-pictures`, 그림 지우기 (design standard 54; spec 7, 8; card pictures plan 8 "Admin,
 * by address"): the admin pastes the address a report or a takedown request quotes, finds the
 * picture whatever its tactic's visibility, sees only its thumbnail, the tactic's public ID and its
 * family's size, and removes the picture with its family after one confirm. App.tsx lets only the
 * admin reach it.
 */
export function AdminCardPicturesPage() {
  return (
    <Announcer>
      <CardPicturesBody />
    </Announcer>
  );
}

function CardPicturesBody() {
  const announce = useAnnounce();
  // It removes something real: the red ig-danger, 취소 the white ig-sub (direction.md 5.2).
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const fieldId = useId();
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const [address, setAddress] = useState('');
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<FoundCardPicture | null>(null);
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function onFind(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (finding) return;
    const url = address.trim();
    if (url === '') {
      // On with the field empty (51.4, 51.5): the field takes the focus and says why.
      setError('그림 주소를 넣어 주세요.');
      input.current?.focus();
      return;
    }
    setFinding(true);
    setError(null);
    setDone(null);
    setRemoveError(null);
    try {
      const answer = await findCardPictureByAddress(url);
      setFound(answer);
      announce(`찾았습니다. ${tacticLine(answer)}. ${familyLine(answer.familySize)}`);
    } catch (failure) {
      setFound(null);
      const problem = findProblem(failure);
      setError(problem);
      announce(problem);
      // Back on the field, whose description the refusal is (51.5).
      input.current?.focus();
    } finally {
      setFinding(false);
    }
  }

  async function onRemove() {
    if (removing || !found) return;
    setRemoving(true);
    setRemoveError(null);
    try {
      const { removed } = await removeCardPicture(found.pictureId);
      setFound(null);
      setAddress('');
      const line = `${removed}장을 지웠습니다. CDN에서 사라지기까지 몇 분 걸릴 수 있습니다.`;
      setDone(line);
      announce(line);
    } catch (failure) {
      setRemoveError(
        failure instanceof ApiError && failure.code === 'pictureNotFound'
          ? '이미 지워진 그림입니다.'
          : '지우지 못했습니다. 다시 시도해 주세요.',
      );
    } finally {
      setRemoving(false);
      setAsking(false);
    }
  }

  return (
    <div className="admin-schedule admin-pictures">
      <title>그림 지우기 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        그림 지우기
      </h1>
      <p className="hint">
        신고나 삭제 요청에 적힌 그림 주소로 그림을 찾아 지웁니다. 비공개 택틱의 그림도 찾습니다.
      </p>
      <form className="form" onSubmit={onFind} noValidate>
        <div className="field">
          <label htmlFor={fieldId}>그림 주소</label>
          <IgField
            ref={input}
            id={fieldId}
            type="url"
            value={address}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => setAddress(event.target.value)}
          />
          {error && (
            <p id={errorId} className="hint error">
              {error}
            </p>
          )}
        </div>
        <p className="admin-actions">
          <button
            type="submit"
            className={no.className}
            style={no.style}
            aria-disabled={finding || undefined}
          >
            {finding ? '찾는 중' : '찾기'}
          </button>
        </p>
      </form>
      {done && <p className="hint">{done}</p>}
      {found && (
        <section className="admin-section picture-found" aria-label="찾은 그림">
          <img className="picture-found-thumb" src={found.thumbUrl} alt="찾은 그림" />
          <p>{tacticLine(found)}</p>
          <p>{familyLine(found.familySize)}</p>
          <p className="admin-actions">
            <button
              ref={removeButton}
              type="button"
              className="tool-button danger"
              onClick={() => setAsking(true)}
            >
              지우기
            </button>
          </p>
          {removeError && (
            <p role="alert" className="error">
              {removeError}
            </p>
          )}
        </section>
      )}
      {asking && found && (
        <Dialog
          title="이 그림을 지울까요?"
          onClose={() => {
            if (!removing) setAsking(false);
          }}
          initialFocus=".dialog-cancel"
          returnFocus={removeButton}
        >
          <div className="dialog-body">
            <p>같은 그림 {found.familySize}장이 지워지고 되돌릴 수 없습니다.</p>
          </div>
          <p className="dialog-actions">
            <button
              type="button"
              className={yes.className}
              style={yes.style}
              aria-disabled={removing || undefined}
              onClick={() => void onRemove()}
            >
              {removing ? '지우는 중' : '지우기'}
            </button>
            <button
              type="button"
              className={`${no.className} dialog-cancel`}
              style={no.style}
              onClick={() => {
                if (!removing) setAsking(false);
              }}
            >
              취소
            </button>
          </p>
        </Dialog>
      )}
    </div>
  );
}
