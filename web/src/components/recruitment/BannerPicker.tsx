import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import {
  fetchRecruitmentBanners,
  type RecruitmentBanner,
  type RecruitmentBanners,
  type Student,
} from '../../api';
import { errorMessage } from '../../errorMessages';
import {
  type BannerType,
  periodText,
  pickupNames,
  runWord,
  scopeOf,
  TYPE_LABELS,
  TYPE_ORDER,
} from '../../recruitment';
import { Dropdown } from '../Dropdown';
import { IgField } from '../IgField';
import { LoadFailed } from '../LoadFailed';
import { ChipFace, Dotted, EventLine, ScopeLabel, scopeClass } from './RecordParts';

const SEARCH_DELAY_MS = 300;

/**
 * The banner picker of a new record (direction.md 63.5 "배너"): the search (student and event
 * names) and the type, then the started banners by period, newest first, as radio rows, 10 periods
 * at a time with "이전 기간 더 보기". A banner the member recorded says "✓ 기록함"; picking it
 * opens that record ([onPick] decides). While a saved record is edited ([saved]) the other recorded
 * banners are off: a press says why under the list (plan 4.4).
 */
export function BannerPicker({
  chosen,
  saved = null,
  students,
  onPick,
  onCancel,
  invalid,
  error,
}: {
  chosen: number | null;
  /** The banner of the saved record being edited; null on a new record. */
  saved?: number | null;
  students: ReadonlyMap<number, Student>;
  onPick: (banner: RecruitmentBanner) => void;
  /** Closes a reopened picker and keeps the banner chosen before; null on a new record. */
  onCancel: (() => void) | null;
  /** The id of the error line under the list when 저장 found no banner. */
  invalid: string | null;
  error: string | null;
}) {
  const [query, setQuery] = useState('');
  const arrowed = useRef(false);
  const [searched, setSearched] = useState('');
  const [type, setType] = useState<BannerType | null>(null);
  const [pages, setPages] = useState<RecruitmentBanners[]>([]);
  const [page, setPage] = useState(0);
  const [failed, setFailed] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  // An off row was pressed: the line under the list says why, until another row is picked.
  const [refused, setRefused] = useState(false);
  const refusedId = useId();

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  // A new search or type starts over from the newest period.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the filter resets the pages
  useEffect(() => {
    setPage(0);
    setPages([]);
  }, [searched, type]);

  // The failure stays until an answer, so its panel keeps 다시 불러오기 while it asks again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt asks for the same page again
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    fetchRecruitmentBanners({ q: searched, type, page }, controller.signal)
      .then((answer) => {
        setPages((before) => [...before.slice(0, page), answer]);
        setFailed(null);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setFailed(error);
        setLoading(false);
      });
    return () => controller.abort();
  }, [searched, type, page, attempt]);

  const periods = pages.flatMap((each) => each.periods);
  const hasMore = pages.at(-1)?.hasMore ?? false;

  return (
    <div className="rr-picker">
      <div className="rr-picker-tools">
        <IgField
          search
          className="rr-search"
          aria-label="학생·이벤트 이름 찾기"
          placeholder="학생·이벤트 이름 찾기"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onClear={() => setQuery('')}
        />
        <Dropdown<BannerType>
          label="종류"
          value={type}
          empty="전체"
          options={TYPE_ORDER.map((value) => ({ value, label: TYPE_LABELS[value] }))}
          onChange={setType}
        />
      </div>
      <div
        ref={list}
        role="radiogroup"
        aria-label="배너"
        aria-invalid={invalid !== null || undefined}
        aria-describedby={invalid ?? undefined}
        id="rr-field-banner"
        tabIndex={-1}
        className="rr-picker-list"
      >
        {periods.map((period) => (
          <div key={period.id} className="rr-period">
            <p className="rr-period-head">
              <span className="rr-period-days">
                {periodText(period.startsAt, period.endsAt)}
                {runWord(period.banners.map((banner) => banner.type))}
              </span>
            </p>
            {period.banners.map((banner) => {
              const off = saved !== null && banner.recorded && banner.id !== saved;
              return (
                <PickRow
                  key={banner.id}
                  banner={banner}
                  checked={banner.id === chosen}
                  off={off}
                  describedBy={off && refused ? refusedId : undefined}
                  faceUrl={students.get(banner.pickups[0]?.id ?? -1)?.imageUrl}
                  onPick={() => {
                    setRefused(off);
                    if (!off) onPick(banner);
                  }}
                  arrowed={arrowed}
                />
              );
            })}
          </div>
        ))}
      </div>
      {invalid && error && (
        <p id={invalid} className="hint error">
          {error}
        </p>
      )}
      {/* There from the start and filled on the press, so it is read out (design, PR 607). */}
      <p id={refusedId} className="hint rr-refused" role="status">
        {refused ? '이미 기록한 배너예요. 그 기록에서 고쳐 주세요.' : ''}
      </p>
      {!loading && !failed && periods.length === 0 && (
        <p className="hint">찾는 배너가 없어요. 이름을 줄여서 찾아보세요.</p>
      )}
      {loading && failed === null && <p role="status">불러오는 중</p>}
      {failed !== null && (
        <LoadFailed
          message={errorMessage(failed, '배너를 불러오지 못했습니다.')}
          retrying={loading}
          onRetry={() => setAttempt((count) => count + 1)}
          // A later page: the first period it brought. [periods] is still the list from before it.
          after={() =>
            (page > 0
              ? list.current?.querySelectorAll('.rr-period')[periods.length]?.querySelector('input')
              : null) ?? list.current
          }
        />
      )}
      {onCancel && (
        <p className="rr-more">
          <button type="button" className="text-action" onClick={onCancel}>
            취소
          </button>
        </p>
      )}
      {!loading && hasMore && failed === null && (
        <p className="rr-more">
          <button type="button" className="text-action" onClick={() => setPage(pages.length)}>
            이전 기간 더 보기
          </button>
        </p>
      )}
    </div>
  );
}

function PickRow({
  banner,
  checked,
  off,
  describedBy,
  faceUrl,
  onPick,
  arrowed,
}: {
  banner: RecruitmentBanner;
  checked: boolean;
  /** Off (rules.md 2): still reached by the keys, and a press only says why. */
  off: boolean;
  describedBy: string | undefined;
  faceUrl: string | null | undefined;
  onPick: () => void;
  arrowed: RefObject<boolean>;
}) {
  const name = pickupNames(banner);
  return (
    <label
      className={`rr-pick-row ${scopeClass(banner)}${checked ? ' is-checked' : ''}${off ? ' is-off' : ''}`}
    >
      <input
        type="radio"
        name="banner"
        checked={checked}
        aria-disabled={off || undefined}
        aria-describedby={describedBy}
        // The check follows the chosen banner only; a pick is a click, Space or Enter.
        onChange={() => {}}
        onKeyDown={(event) => {
          if (event.key.startsWith('Arrow')) arrowed.current = true;
          if (event.key === 'Enter') {
            event.preventDefault();
            onPick();
          }
        }}
        // Cleared after the key's click, so a later press of the mouse picks again.
        onKeyUp={() => {
          arrowed.current = false;
        }}
        onClick={() => {
          // An arrow key moves the check and clicks the next radio: that only moves along the list.
          if (arrowed.current) {
            arrowed.current = false;
            return;
          }
          onPick();
        }}
      />
      <span className="rr-pick-dot" aria-hidden="true" />
      <span className="rr-pick-face">
        <ChipFace url={faceUrl} size={44} />
      </span>
      <span className="rr-pick-text">
        <span className="rr-pick-name" title={name}>
          {name}
        </span>
        <EventLine banner={banner} />
        <span className="rr-pick-meta">
          <Dotted
            parts={[
              <ScopeLabel key="scope" scope={scopeOf(banner)} />,
              TYPE_LABELS[banner.type],
              ...(banner.rerun ? ['복각'] : []),
            ]}
          />
        </span>
      </span>
      {banner.recorded && <span className="rr-recorded">✓ 기록함</span>}
    </label>
  );
}
