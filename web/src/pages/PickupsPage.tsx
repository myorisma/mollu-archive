import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  fetchBosses,
  fetchRankingPickups,
  type PickupGroup,
  type PickupRates,
  type PickupRun,
  type PickupRunStudent,
  type RankingPickups,
} from '../api';
import { useIcons } from '../components/GameIcons';
import { HelpButton } from '../components/HelpButton';
import { LoadFailed } from '../components/LoadFailed';
import { DifficultyWord } from '../components/raids/BossStats';
import { useFace } from '../components/StudentFace';
import { PortraitPicture } from '../components/StudentPortrait';
import { Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import { useToggletip } from '../components/useToggletip';
import { eventName, isNewPickup, pickupBand, rimOf, studentName } from '../forecast';
import { useMediaQuery } from '../navRail';
import {
  assistText,
  countLine,
  figuresOf,
  GROUP_WORDS,
  GROUPS,
  type GroupView,
  groupView,
  isFirstRun,
  parseGroup,
  raidsTabHref,
  reasonParts,
  shareSpoken,
  shareText,
} from '../pickups';
import { dateRangeText } from '../tactic/format';
import { useArrivalFocus } from '../useArrivalFocus';

/** The page "?" (106.5, AI wording); LUNATIC as the difficulty word (rules 98). */
const HELP = (
  <>
    일본 서버 총력전·대결전의 최종 순위 기록 가운데, 고른 그룹에서 한 시즌이라도 클리어의 절반
    이상에 이 학생을 직접 편성했으면 추천합니다. 조력자로 빌려 쓴 기록은 세지 않습니다. 최근 1년은
    지난 1년의 일본 시즌이고(새 학생은 일본에 나온 뒤), 올 시즌은 픽업 뒤에 한국이 치를 일본
    시즌입니다. 기준에 못 미쳤고 그 그룹의 시즌이 3개 미만이면 「자료가 적은 학생」에 둡니다. 자료가
    없는 시즌과 진행 중인 시즌은 빼고, <DifficultyWord difficulty="lunatic" />은 총력전만 셉니다.
  </>
);

type Loaded = { answer: RankingPickups; bossNames: ReadonlyMap<string, string> };

/** null while it first loads; 'loading' is a retry after a failure. */
type State =
  | { status: 'loaded'; data: Loaded }
  | { status: 'failed' }
  | { status: 'loading' }
  | null;

/**
 * A group's words (106.2): LUNATIC and TORMENT as the difficulty words (100, rules 98), read by a
 * screen reader in the plate ([control]) and in Korean elsewhere.
 */
function groupWord(group: PickupGroup, control = false): ReactNode {
  if (group === 'top1000' || group === 'platinum') return GROUP_WORDS[group];
  if (group === 'lunatic') return <DifficultyWord difficulty="lunatic" control={control} />;
  return (
    <>
      <DifficultyWord difficulty="torment" control={control} /> 이상
    </>
  );
}

/**
 * `/pickups`, 모집 추천 (spec 4.1; design standard 106): one group of players at a time, the students
 * of the coming and running Korean pickups it recommends by Japan's 총력전 and 대결전, each with its
 * reason and shares, and the others folded below. One answer holds the four groups, so a group
 * switch asks nothing. Everyone sees it.
 */
export function PickupsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<State>(null);
  const [asks, setAsks] = useState(0);
  // [asks] asks again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([fetchRankingPickups(controller.signal), fetchBosses(controller.signal)])
      .then(([answer, bosses]) => {
        if (controller.signal.aborted) return;
        const bossNames = new Map(bosses.bosses.map((boss) => [boss.key, boss.name]));
        setState({ status: 'loaded', data: { answer, bossNames } });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'failed' });
      });
    return () => controller.abort();
  }, [asks]);

  const loaded = state?.status === 'loaded' ? state.data : null;
  const group = parseGroup(params.get('group'), loaded?.answer.storedGroups ?? []);
  // Without ?group= the default needs the answer (106.2): nothing is pressed and no rule is drawn
  // until it comes, so the plate does not jump from TORMENT 이상 to 플래티넘 안.
  const known = loaded !== null || params.get('group') !== null;
  const narrow = useMediaQuery('(width < 40rem)');
  const view = loaded ? groupView(loaded.answer, group) : null;

  return (
    <div className="pk">
      <title>모집 추천 · 몰루 아카이브</title>
      <PickupsTitle>
        <h1 ref={heading} tabIndex={-1}>
          모집 추천
        </h1>
      </PickupsTitle>
      <TogglePlate
        role="radiogroup"
        aria-label="그룹"
        radio="pickup-group"
        parts={GROUPS.map((value) => ({ value, label: groupWord(value, true) }))}
        perRow={narrow ? 2 : GROUPS.length}
        isOn={(value) => known && value === group}
        onPress={(value) => {
          const next = new URLSearchParams(params);
          next.set('group', value);
          setParams(next, { replace: true });
        }}
      />
      <p className="pk-rule">
        {known ? (
          <>
            최근 1년 일본 시즌 가운데 한 번이라도 {groupWord(group)} 클리어의 절반 이상에 쓰인
            학생(조력자 제외)
          </>
        ) : (
          '\u00a0'
        )}
      </p>
      <div className="list-bar pk-count">
        <p>{view && loaded ? countLine(view, loaded.answer.recordsUntil) : '\u00a0'}</p>
      </div>
      {state === null && (
        <p role="status" className="pk-loading">
          불러오는 중입니다.
        </p>
      )}
      {(state?.status === 'failed' || state?.status === 'loading') && (
        // The panel stays while it asks again (rules §12); the h1 takes the focus when it works.
        <LoadFailed
          message="모집 추천을 불러오지 못했습니다. 잠시 뒤 다시 불러와 주세요."
          retrying={state.status === 'loading'}
          onRetry={() => {
            setState({ status: 'loading' });
            setAsks((count) => count + 1);
          }}
          after={() => heading.current}
        />
      )}
      {view && loaded && <GroupList view={view} group={group} bossNames={loaded.bossNames} />}
    </div>
  );
}

/** The h1 and the page help (70, 106.5). */
function PickupsTitle({ children }: { children: ReactNode }) {
  const { open, toggle, button, id } = useToggletip();
  return (
    <div className="pk-title">
      {children}
      <HelpButton
        kind="page"
        ref={button}
        label="모집 추천 도움말"
        expanded={open}
        aria-controls={id}
        onClick={toggle}
      />
      {open && (
        <div id={id} role="note" className="future-help">
          <p>{HELP}</p>
        </div>
      )}
    </div>
  );
}

/** The list of one group (106.2 "States"): no data, nobody recommended, or the pickups; then the folds. */
function GroupList({
  view,
  group,
  bossNames,
}: {
  view: GroupView;
  group: PickupGroup;
  bossNames: ReadonlyMap<string, string>;
}) {
  if (!view.stored)
    return (
      <div className="list-empty">
        <p className="list-empty-title">이 그룹은 아직 자료가 없습니다.</p>
        <p className="list-empty-hint">다음 자료 갱신 뒤에 보입니다.</p>
      </div>
    );
  return (
    <div className="surface pk-list">
      {view.blocks.length === 0 ? (
        <p className="pk-none">이 그룹에서 추천할 학생이 없습니다.</p>
      ) : (
        <div className="pk-blocks">
          {view.blocks.map(({ run, students }) => (
            <PickupBlock
              key={`${run.kind}-${run.startsAt}-${run.endsAt ?? ''}-${run.forecast}-${run.event?.eventId ?? ''}`}
              run={run}
              students={students}
              group={group}
              bossNames={bossNames}
            />
          ))}
        </div>
      )}
      <Folded
        title={`자료가 적은 학생 ${view.few.length}명`}
        hint="그 그룹 시즌이 3개 미만"
        lines={view.few}
      />
      <Folded
        title={`기준에 못 미친 학생 ${view.below.length}명`}
        hint="한 시즌도 절반에 못 미침"
        lines={view.below}
      />
    </div>
  );
}

/** One run (106.3): its head, the column head from 48rem, and its recommended students. */
function PickupBlock({
  run,
  students,
  group,
  bossNames,
}: {
  run: PickupRun;
  students: PickupRunStudent[];
  group: PickupGroup;
  bossNames: ReadonlyMap<string, string>;
}) {
  return (
    <section className="pk-block">
      <div className="pk-head">
        <h2>{dateRangeText(run.startsAt, run.endsAt ?? null)}</h2>
        {run.state === 'running' && (
          <Tag tone="info" look="soft" size="s">
            진행 중
          </Tag>
        )}
        {run.forecast && (
          <Tag tone="muted" look="soft" size="s">
            예상
          </Tag>
        )}
        {run.kind === 'pickup' ? (
          <span className="pk-event">{run.event ? eventName(run.event) : '픽업 모집'}</span>
        ) : (
          <Tag tone="info" look="soft" size="s">
            {run.kind === 'encore' ? '앙코르' : '리콜렉트'}
          </Tag>
        )}
        <span className="pk-head-count">추천 {students.length}명</span>
      </div>
      <div className="pk-columns" aria-hidden="true">
        <span>학생</span>
        <span>올 시즌</span>
        <span>최근 1년</span>
      </div>
      <ul className="pk-rows">
        {students.map((student) => (
          <PickupRow
            key={student.student.id}
            student={student}
            candidate={run.kind !== 'pickup'}
            group={group}
            bossNames={bossNames}
          />
        ))}
      </ul>
    </section>
  );
}

/** One recommended student (106.3): the 64px picture and the name as one link, the reason, the shares. */
function PickupRow({
  student,
  candidate,
  group,
  bossNames,
}: {
  student: PickupRunStudent;
  candidate: boolean;
  group: PickupGroup;
  bossNames: ReadonlyMap<string, string>;
}) {
  const figures = figuresOf(student, group);
  const reason = reasonParts(figures, bossNames);
  const name = studentName(student.student);
  const first = isFirstRun(student);
  return (
    <li className={first ? 'pk-row is-first' : 'pk-row'}>
      <PickupFace student={student} candidate={candidate} />
      <div className="pk-main">
        {/* The name's link also covers the picture (its ::before): the two are one link (106.3). */}
        <Link className="pk-student" to={raidsTabHref(student.student.id)}>
          <StudentNameLine name={name} />
        </Link>
        <p className="pk-reason">
          <span>
            <Figures text={reason.lead} />
          </span>
          {reason.seasons && (
            <span className="pk-reason-seasons">
              <Figures text={reason.seasons} />
            </span>
          )}
        </p>
      </div>
      {first ? (
        <Share label="나온 뒤" rates={figures.coming ?? figures.lastYear ?? null} wide />
      ) : (
        <>
          <Share label="올 시즌" rates={figures.coming ?? null} />
          <Share label="최근 1년" rates={figures.lastYear ?? null} />
        </>
      )}
    </li>
  );
}

/** The name on one line, a costume in Medium (68.2). */
function StudentNameLine({ name }: { name: string }) {
  const open = name.indexOf('(');
  return (
    <span className="pk-name" title={name}>
      {open > 0 ? (
        <>
          {name.slice(0, open)}
          <span className="pk-costume">{name.slice(open)}</span>
        </>
      ) : (
        name
      )}
    </span>
  );
}

/** The picture alone, 64px, with its band and the NEW sticker for a first run (106.3, 55.3). */
function PickupFace({ student, candidate }: { student: PickupRunStudent; candidate: boolean }) {
  const gacha = useIcons()?.gacha;
  const sticker = useFace(gacha?.new);
  const rim = rimOf(student.student.kind);
  const band = pickupBand(student.student, candidate);
  return (
    <span className={`portrait pk-face${rim ? ` is-rim-${rim}` : ''}`} aria-hidden="true">
      <PortraitPicture
        collectionUrl={student.student.collectionUrl}
        imageUrl={student.student.imageUrl}
      />
      {band && (
        <span className="portrait-badge">
          <span>{band}</span>
        </span>
      )}
      {!candidate &&
        isNewPickup(student.student) &&
        (sticker.src ? (
          <img className="pickup-new" src={sticker.src} alt="" onError={sticker.fail} />
        ) : (
          <span className="pickup-new is-text slant">New</span>
        ))}
    </span>
  );
}

/** One share (106.3): own use, with 「조력자 x%」 from 5%; 「자료 없음」 for a range without a season. */
function Share({
  label,
  rates,
  wide = false,
}: {
  label: string;
  rates: PickupRates | null;
  wide?: boolean;
}) {
  const assist = rates && assistText(rates);
  return (
    <p className={wide ? 'pk-share is-wide' : 'pk-share'}>
      <span className="pk-share-label">{label}</span>
      {rates ? (
        <>
          <span className="pk-share-value">
            <span aria-hidden="true">{shareText(rates.ownRate)}</span>
            <span className="visually-hidden">{shareSpoken(rates.ownRate)}</span>
          </span>
          {assist && <span className="pk-share-assist">{assist}</span>}
        </>
      ) : (
        <span className="pk-share-none">자료 없음</span>
      )}
    </p>
  );
}

/** The figures of a reason, 「17」, 「59.7%」, 「<0.1%」, in Bold --ink-deep (106.3). */
function Figures({ text }: { text: string }) {
  return text.split(/(<?\d[\d.,]*%?)/).map((part, index) =>
    index % 2 ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed string
      <span key={index} className="pk-fig">
        {part}
      </span>
    ) : (
      part
    ),
  );
}

/** A folded list (106.4): names as links in a grid, each with its fact; closed at first, left out empty. */
function Folded({
  title,
  hint,
  lines,
}: {
  title: string;
  hint: string;
  lines: readonly { student: PickupRunStudent; fact: string }[];
}) {
  if (lines.length === 0) return null;
  return (
    <details className="pk-fold">
      <summary className="fold-summary">
        <span>{title}</span>
        <span className="pk-fold-hint">{hint}</span>
      </summary>
      <ul className="pk-fold-list">
        {lines.map(({ student, fact }) => (
          <li key={student.student.id}>
            <Link className="pk-fold-name" to={raidsTabHref(student.student.id)}>
              <StudentNameLine name={studentName(student.student)} />
            </Link>
            <span className="pk-fold-fact">{fact}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
