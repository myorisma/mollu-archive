import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  type Boss,
  fetchRankingStudent,
  type RankingStudentSeasons,
  type RankingStudentUsage,
  type Season,
} from '../../api';
import { seasonDates } from '../../labels';
import { useMediaQuery } from '../../navRail';
import { percent, seasonName, studentSeasonRows } from '../../rankingSearch';
import { useGameButton } from '../GameButton';
import { DifficultyWord } from '../raids/BossStats';
import { StudentChip } from '../StudentChip';
import type { ResultNames } from './RankingResults';

/** From here the list and the student stand side by side (88.14). */
const WIDE = '(width >= 64rem)';
const STEP = 20;

type StudentAnswer =
  | { id: number; status: 'loaded'; data: RankingStudentSeasons }
  | { id: number; status: 'failed' };

/**
 * 학생 사용률 (88.14): one row per student, most used first, 20 at a time; a row opens the student's
 * seasons in INSANE and above. From 64rem both halves stand side by side and the first student is
 * open; under it the student takes the list's place and 「‹ 학생 사용률」 goes back to the same place.
 */
export function StudentUsage({
  students,
  base,
  names,
  seasons,
  bosses,
}: {
  students: readonly RankingStudentUsage[];
  base: number;
  names: ResultNames;
  seasons: readonly Season[];
  bosses: readonly Boss[];
}) {
  const wide = useMediaQuery(WIDE);
  const [shown, setShown] = useState(STEP);
  const location = useLocation();
  const navigate = useNavigate();
  // From 64rem the pick is the screen's own; under it the opened student is a history entry of its
  // own, so the browser's back returns to the list as 「‹ 학생 사용률」 does.
  const [widePick, setWidePick] = useState<number | null>(null);
  const statePick = (location.state as { student?: unknown } | null)?.student;
  const picked = wide ? widePick : typeof statePick === 'number' ? statePick : null;
  const [answer, setAnswer] = useState<StudentAnswer | null>(null);
  const [loads, setLoads] = useState(0);
  const listPlace = useRef(0);
  const backRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const moreLook = useGameButton('sub', { small: true });
  const open = picked ?? (wide ? (students[0]?.studentId ?? null) : null);

  // A new list (another filter) starts again at its first rows.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new answer is the trigger
  useEffect(() => {
    setShown(STEP);
    setWidePick(null);
  }, [students]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: loads asks again
  useEffect(() => {
    if (open === null) return;
    const controller = new AbortController();
    fetchRankingStudent(open, controller.signal)
      .then((data) => setAnswer({ id: open, status: 'loaded', data }))
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ id: open, status: 'failed' });
      });
    return () => controller.abort();
  }, [open, loads]);

  // Under 64rem: on opening, the top and the back button; on the way back (either back), the list's
  // place and the same row.
  const before = useRef(picked);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the pick is the trigger
  useEffect(() => {
    const left = before.current;
    before.current = picked;
    if (wide || left === picked) return;
    if (picked !== null) {
      window.scrollTo(0, 0);
      backRef.current?.focus();
    } else if (left !== null) {
      window.scrollTo(0, listPlace.current);
      listRef.current
        ?.querySelector<HTMLElement>(`[data-student="${left}"]`)
        ?.focus({ preventScroll: true });
    }
  }, [picked]);

  const showList = wide || picked === null;
  const showStudent = open !== null && (wide || picked !== null);

  return (
    <div className="rank-usage">
      {showList && (
        <div className="rank-usage-list">
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
          <ul ref={listRef} className="surface rank-usage-rows" role="list">
            {students.slice(0, shown).map((usage) => {
              const student = names.student(usage.studentId);
              const share = percent(usage.clears, base);
              const bar = { '--share': share } as CSSProperties;
              return (
                <li key={usage.studentId}>
                  <button
                    type="button"
                    className="rank-usage-row"
                    data-student={usage.studentId}
                    aria-current={wide && open === usage.studentId ? 'true' : undefined}
                    onClick={() => {
                      if (wide) {
                        setWidePick(usage.studentId);
                        return;
                      }
                      listPlace.current = window.scrollY;
                      navigate(location, { state: { student: usage.studentId } });
                    }}
                  >
                    <span className="rank-usage-who">
                      <StudentChip student={student} />
                      <span className="rank-usage-split">
                        본인 {percent(usage.ownClears, base)}, 조력자{' '}
                        {percent(usage.assistClears, base)}
                      </span>
                    </span>
                    <span className="rank-usage-bar" style={bar} aria-hidden="true" />
                    <span className="rank-usage-share">{share}</span>
                    <span className="rank-usage-go" aria-hidden="true">
                      ›
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {shown < students.length && (
            <p className="rank-more">
              <button type="button" {...moreLook} onClick={() => setShown((count) => count + STEP)}>
                더 보기
              </button>
            </p>
          )}
        </div>
      )}
      {showStudent && open !== null && (
        <section
          className="surface rank-student"
          aria-label={`${names.student(open).label} 사용률`}
        >
          {!wide && (
            <button
              ref={backRef}
              type="button"
              className="text-action rank-back"
              onClick={() => navigate(-1)}
            >
              ‹ 학생 사용률
            </button>
          )}
          <StudentChip student={names.student(open)} />
          <StudentSeasons
            answer={answer?.id === open ? answer : null}
            seasons={seasons}
            bosses={bosses}
            reload={() => {
              setAnswer(null);
              setLoads((count) => count + 1);
            }}
          />
        </section>
      )}
    </div>
  );
}

function StudentSeasons({
  answer,
  seasons,
  bosses,
  reload,
}: {
  answer: StudentAnswer | null;
  seasons: readonly Season[];
  bosses: readonly Boss[];
  reload: () => void;
}) {
  if (answer === null) return <p className="rank-loading">불러오는 중</p>;
  if (answer.status === 'failed') return <Failed reload={reload} />;
  const rows = studentSeasonRows(answer.data.seasons);
  if (rows.length === 0) {
    return (
      <div className="list-empty">
        <p className="list-empty-title">INSANE 이상에서 쓴 시즌이 없어요</p>
      </div>
    );
  }
  const byId = new Map(seasons.map((season) => [season.id, season]));
  return (
    <div className="rank-seasons">
      <div className="rank-season-head" aria-hidden="true">
        <span>시즌</span>
        <span>보스</span>
        <span>일본</span>
        <span>
          <span lang="en">INSANE</span> 이상 사용률
        </span>
      </div>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ul className="rank-season-rows" role="list">
        {rows.map((row) => {
          const season = byId.get(row.seasonId);
          const boss = bosses.find((each) => each.key === season?.bossKey);
          return (
            <li key={row.seasonId} className="rank-season-row">
              <span className="rank-season-name">
                {season?.jp ? seasonName(season.content, season.jp.display) : ''}
              </span>
              <span className="rank-season-boss">{boss?.name ?? ''}</span>
              <span className="rank-season-date">{season?.jp ? seasonDates(season.jp) : ''}</span>
              <span className="rank-season-shares">
                {row.lines.map((line) => (
                  <span key={`${line.armor}-${line.difficulty}`} className="rank-season-share">
                    {line.armor && `${line.armor} `}
                    <DifficultyWord difficulty={line.difficulty} /> {line.share}
                  </span>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One `--error-panel` with 「다시 불러오기」, and 「조건 초기화」 when a filter is set (88.14 "States"). */
export function Failed({ reload, reset }: { reload: () => void; reset?: () => void }) {
  return (
    <div className="list-failed">
      <p role="alert" className="error">
        통계를 불러오지 못했어요.
      </p>
      <p>
        <button type="button" className="text-action" onClick={reload}>
          다시 불러오기
        </button>
      </p>
      {/* A filter the server refused (a student it does not know) needs another filter. */}
      {reset && (
        <p>
          <button type="button" className="text-action" onClick={reset}>
            조건 초기화
          </button>
        </p>
      )}
    </div>
  );
}
