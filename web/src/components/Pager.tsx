import { Link } from 'react-router';

/**
 * The pages drawn from 40rem: the first, the last and two on each side of [page]; a gap of one page
 * is drawn as its number, a longer one as 「…」 (direction.md 88.14 "Pager").
 */
export function pageWindow(page: number, totalPages: number): (number | 'gap')[] {
  const kept = new Set([1, totalPages]);
  for (let at = page - 2; at <= page + 2; at++) if (at >= 1 && at <= totalPages) kept.add(at);
  const sorted = [...kept].sort((a, b) => a - b);
  return sorted.flatMap((number, at) => {
    const before = sorted[at - 1];
    if (before === undefined || number - before === 1) return [number];
    return number - before === 2 ? [number - 1, number] : ['gap' as const, number];
  });
}

/**
 * "이전", the page numbers and "다음" (direction.md 5.8 "내 택틱", 5.9, 88.14). Under 40rem the
 * numbers give way to 「12 / 222」 between 이전 and 다음. Router links to
 * [addressOf] each page, so the address keeps the page for back and reload. An end's "이전" or
 * "다음" is off but stays in the tab order.
 */
export function Pager({
  page,
  totalPages,
  addressOf,
  state,
}: {
  page: number;
  totalPages: number;
  addressOf: (page: number) => string;
  /** The entry state each page's link hands on (보스 통계's origin, direction.md 88.19). */
  state?: unknown;
}) {
  const step = (label: string, to: number) =>
    to >= 1 && to <= totalPages ? (
      <Link className="pager-item" to={addressOf(to)} state={state}>
        {label}
      </Link>
    ) : (
      // A link with nowhere to go has no href; the role and tabIndex keep it a link and a stop.
      // biome-ignore lint/a11y/useValidAnchor: an off link, see above
      <a className="pager-item" role="link" tabIndex={0} aria-disabled="true">
        {label}
      </a>
    );

  return (
    <nav className="pager" aria-label="페이지 이동">
      <ul>
        <li>{step('이전', page - 1)}</li>
        {pageWindow(page, totalPages).map((number, at) =>
          number === 'gap' ? (
            // biome-ignore lint/suspicious/noArrayIndexKey: a gap has no page of its own
            <li key={`gap-${at}`} className="pager-num pager-gap" aria-hidden="true">
              …
            </li>
          ) : (
            <li key={number} className="pager-num">
              <Link
                className="pager-item"
                to={addressOf(number)}
                // With a space, so the number shown is a word of the name (WCAG 2.5.3).
                aria-label={`${number} 페이지`}
                aria-current={number === page ? 'page' : undefined}
              >
                <span className="num">{number}</span>
              </Link>
            </li>
          ),
        )}
        <li className="pager-count">
          <span aria-hidden="true">
            {page} / {totalPages}
          </span>
          <span className="visually-hidden">{`${totalPages}페이지 가운데 ${page}페이지`}</span>
        </li>
        <li>{step('다음', page + 1)}</li>
      </ul>
    </nav>
  );
}
