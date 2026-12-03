import { useId, useState } from 'react';
import type { Boss, Season } from '../../api';
import { seasonBossLabel } from '../../labels';
import { freeText, readVideoUrl } from '../../tactic/editor/cover';
import { seasonFits, setCover } from '../../tactic/editor/edit';
import type { EditorField } from '../../tactic/editor/reasons';
import { errorsAt, FieldErrors, useEditor } from './EditorContext';

type CoverName = Extract<EditorField, { area: 'cover' }>['field'];

/**
 * "택틱 정보" (plan decision 1; direction.md 5.8 "택틱 정보(겉면)"): one fold under the boss line,
 * closed at first, with the description, the reference video, the score, the clear time and the
 * season tag. The score and the clear time are free text such as "4006+" (spec 6.5, direction.md
 * 27). The season list holds the merged seasons that fit the boss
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
    score: useId(),
    clear: useId(),
    season: useId(),
  };
  const [open, setOpen] = useState(false);
  const [video, setVideo] = useState(content.videoUrl ?? '');
  const at = (name: CoverName) =>
    errorsAt(errors, (field) => field.area === 'cover' && field.field === name);
  const fitting = seasons.filter((season) => seasonFits(content, season));
  const current = seasons.find((season) => season.id === content.seasonId);
  const bossName = bosses.find((boss) => boss.key === content.bossKey)?.name;
  const videoWrong = readVideoUrl(video) === undefined;
  const anyServerError = errors.some((error) => error.field?.area === 'cover');

  return (
    <details
      className="cover"
      open={open || seasonCleared || anyServerError}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        택틱 정보{' '}
        <span className="summary-hint">설명, 시즌 태그, 참고 영상, 점수, 클리어 타임</span>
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
          <label htmlFor={ids.score}>점수</label>
          <input
            id={ids.score}
            value={content.score ?? ''}
            aria-invalid={at('score').length > 0 || undefined}
            onChange={(event) =>
              edit((now) => setCover(now, 'score', freeText(event.target.value)))
            }
          />
          <p className="hint">글로 적습니다. 예: 4006+, 약 3800만</p>
          <FieldErrors texts={at('score')} />
        </div>
        <div className="field">
          <label htmlFor={ids.clear}>클리어 타임</label>
          <input
            id={ids.clear}
            value={content.clearTime ?? ''}
            aria-invalid={at('clearTime').length > 0 || undefined}
            onChange={(event) =>
              edit((now) => setCover(now, 'clearTime', freeText(event.target.value)))
            }
          />
          <p className="hint">글로 적습니다. 예: 02:41.500, 약 3분</p>
          <FieldErrors texts={at('clearTime')} />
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
