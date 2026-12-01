import { useId, useState } from 'react';
import type { Boss, Season } from '../../api';
import { seasonBossLabel } from '../../labels';
import { readClearTime, readScore, readVideoUrl } from '../../tactic/editor/cover';
import { seasonFits, setCover } from '../../tactic/editor/edit';
import type { EditorField } from '../../tactic/editor/reasons';
import { clearTimeText } from '../../tactic/format';
import { errorsAt, FieldErrors, useEditor } from './EditorContext';

type CoverName = Extract<EditorField, { area: 'cover' }>['field'];

/**
 * "택틱 정보" (plan decision 1; direction.md 5.8 "택틱 정보(겉면)"): one fold under the boss line,
 * closed at first, with the description, the reference video, the original author, the score, the
 * clear time and the season tag. The season list holds the merged seasons that fit the boss
 * conditions (spec 4.1), each named as "S91 (일본 S94) 비나" (direction.md 5.9 "시즌과 서버"). A
 * season tag taken off by a change opens the fold and says so under the season.
 */
export function CoverPanel({
  seasons,
  bosses,
  seasonCleared,
  onSeasonCleared,
}: {
  seasons: readonly Season[];
  bosses: readonly Boss[];
  seasonCleared: boolean;
  onSeasonCleared: (cleared: boolean) => void;
}) {
  const { content, edit, errors } = useEditor();
  const ids = {
    description: useId(),
    video: useId(),
    author: useId(),
    score: useId(),
    clear: useId(),
    season: useId(),
  };
  const [open, setOpen] = useState(false);
  const [video, setVideo] = useState(content.videoUrl ?? '');
  const [score, setScore] = useState(content.score == null ? '' : String(content.score));
  const [clear, setClear] = useState(
    content.clearTimeMs == null ? '' : clearTimeText(content.clearTimeMs),
  );
  const at = (name: CoverName) =>
    errorsAt(errors, (field) => field.area === 'cover' && field.field === name);
  const fitting = seasons.filter((season) => seasonFits(content, season));
  const current = seasons.find((season) => season.id === content.seasonId);
  const bossName = bosses.find((boss) => boss.key === content.bossKey)?.name;
  const videoWrong = readVideoUrl(video) === undefined;
  const scoreWrong = readScore(score) === undefined;
  const clearWrong = readClearTime(clear) === undefined;
  const anyServerError = errors.some((error) => error.field?.area === 'cover');

  return (
    <details
      className="cover"
      open={open || seasonCleared || anyServerError}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        택틱 정보{' '}
        <span className="summary-hint">설명, 시즌 태그, 참고 영상, 원작자, 점수, 클리어 타임</span>
      </summary>
      <div className="cover-grid">
        <div className="field wide">
          <label htmlFor={ids.description}>설명</label>
          <textarea
            id={ids.description}
            value={content.description}
            onChange={(event) => edit((now) => setCover(now, 'description', event.target.value))}
          />
          <FieldErrors texts={at('description')} />
        </div>
        <div className="field">
          <label htmlFor={ids.video}>참고 영상</label>
          <input
            id={ids.video}
            type="url"
            value={video}
            placeholder="https://www.youtube.com/watch?v=…"
            aria-invalid={videoWrong || at('videoUrl').length > 0 || undefined}
            onChange={(event) => {
              setVideo(event.target.value);
              const value = readVideoUrl(event.target.value);
              if (value !== undefined) edit((now) => setCover(now, 'videoUrl', value));
            }}
          />
          {videoWrong && <p className="hint error">http나 https로 시작하는 링크를 적어 주세요.</p>}
          <FieldErrors texts={at('videoUrl')} />
        </div>
        <div className="field">
          <label htmlFor={ids.author}>원작자</label>
          <input
            id={ids.author}
            value={content.originalAuthor ?? ''}
            onChange={(event) =>
              edit((now) =>
                setCover(
                  now,
                  'originalAuthor',
                  event.target.value.trim() === '' ? null : event.target.value,
                ),
              )
            }
          />
          <p className="hint">다른 사람의 택틱을 옮겨 적었으면 그 사람의 이름을 적습니다.</p>
          <FieldErrors texts={at('originalAuthor')} />
        </div>
        <div className="field">
          <label htmlFor={ids.score}>점수</label>
          <input
            id={ids.score}
            inputMode="numeric"
            value={score}
            aria-invalid={scoreWrong || at('score').length > 0 || undefined}
            onChange={(event) => {
              setScore(event.target.value);
              const value = readScore(event.target.value);
              if (value !== undefined) edit((now) => setCover(now, 'score', value));
            }}
          />
          <p className={scoreWrong ? 'hint error' : 'hint'}>
            {scoreWrong ? '숫자만 적어 주세요.' : '이 택틱으로 받은 점수입니다.'}
          </p>
          <FieldErrors texts={at('score')} />
        </div>
        <div className="field">
          <label htmlFor={ids.clear}>클리어 타임</label>
          <input
            id={ids.clear}
            value={clear}
            placeholder="02:41.500"
            aria-invalid={clearWrong || at('clearTimeMs').length > 0 || undefined}
            onChange={(event) => {
              setClear(event.target.value);
              const value = readClearTime(event.target.value);
              if (value !== undefined) edit((now) => setCover(now, 'clearTimeMs', value));
            }}
          />
          <p className={clearWrong ? 'hint error' : 'hint'}>
            {clearWrong
              ? '02:41.500처럼 분:초.밀리초로 적어 주세요.'
              : '보스를 잡는 데 걸린 시간입니다. 분:초.밀리초로 적습니다.'}
          </p>
          <FieldErrors texts={at('clearTimeMs')} />
        </div>
        <div className="field">
          <label htmlFor={ids.season}>시즌</label>
          <select
            id={ids.season}
            value={content.seasonId ?? ''}
            onChange={(event) => {
              onSeasonCleared(false);
              edit((now) =>
                setCover(now, 'seasonId', event.target.value ? Number(event.target.value) : null),
              );
            }}
          >
            <option value="">고르지 않음</option>
            {current && !fitting.includes(current) && (
              <option value={current.id}>{seasonBossLabel(current, bossName)} (맞지 않음)</option>
            )}
            {fitting.map((season) => (
              <option key={season.id} value={season.id}>
                {seasonBossLabel(season, bossName)}
              </option>
            ))}
          </select>
          <p
            className={seasonCleared ? 'hint error' : 'hint'}
            role={seasonCleared ? 'status' : undefined}
          >
            {seasonCleared
              ? '보스 조건과 맞지 않게 된 시즌 태그를 지웠습니다. 다시 골라 주세요.'
              : fitting.length === 0
                ? '이 보스 조건에 맞는 시즌이 없습니다.'
                : '보스 조건에 맞는 시즌만 나옵니다.'}
          </p>
          <FieldErrors texts={at('seasonId')} />
        </div>
      </div>
    </details>
  );
}
