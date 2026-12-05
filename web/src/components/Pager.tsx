import { Link } from 'react-router';

/**
 * "이전", the page numbers and "다음" (direction.md 5.8 "내 택틱", 5.9). Router links to
 * [addressOf] each page, so the address keeps the page for back and reload. An end's "이전" or
 * "다음" is off but stays in the tab order.
 */
export function Pager({
  page,
  totalPages,
  addressOf,
}: {
  page: number;
  totalPages: number;
  addressOf: (page: number) => string;
}) {
  const step = (label: string, to: number) =>
    to >= 1 && to <= totalPages ? (
      <Link className="pager-item" to={addressOf(to)}>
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
        {Array.from({ length: totalPages }, (_, index) => index + 1).map((number) => (
          <li key={number}>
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
        ))}
        <li>{step('다음', page + 1)}</li>
      </ul>
    </nav>
  );
}
