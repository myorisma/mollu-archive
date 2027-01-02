import { type CSSProperties, type ReactNode, useEffect } from 'react';
import { useNavigationType } from 'react-router';
import { ExternalIcon } from './icons';

/** A guide page was drawn before in this document: a POP onto one again is Back or Forward. */
let guideDrawn = false;

/**
 * The "안내" template of the guide pages (direction.md 72.8): the title, a lead, a meta line, a
 * contents list and the article. From a 64rem container the contents sit in a left column beside
 * the article; under that they come first. The article is 40rem at most at every width.
 */
export function GuidePage({
  title,
  lead,
  meta,
  contents,
  children,
}: {
  title: string;
  lead: string;
  meta: string;
  /** The sections the contents list links to, by their id. */
  contents: readonly { id: string; title: string }[];
  children: ReactNode;
}) {
  // An address opened with a section's # lands on that section and its focus, so Tab goes on from
  // there, as on a page drawn at once: the browser looked for it before the page was drawn. Back,
  // Forward keep the place the browser restores: a POP lands only on the page the document opened
  // with, and not after a reload, which restores its place too. Not scrollY > 0 as MainStoryPage:
  // Chromium restores after this runs, from 0, and the contents' plain # links leave no history key
  // to tell by. The ids are plain ASCII.
  const navigationType = useNavigationType();
  // biome-ignore lint/correctness/useExhaustiveDependencies: on arrival only
  useEffect(() => {
    const id = window.location.hash.slice(1);
    const first = !guideDrawn;
    guideDrawn = true;
    const entry = performance.getEntriesByType?.('navigation')[0] as
      | PerformanceNavigationTiming
      | undefined;
    const reload = entry?.type === 'reload';
    if (!id || (navigationType === 'POP' && (!first || reload))) return;
    const target = document.getElementById(id);
    target?.scrollIntoView?.();
    target?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="guide">
      <div className="guide-in">
        <title>{`${title} · 몰루 아카이브`}</title>
        <header className="guide-head">
          <h1>{title}</h1>
          <p className="guide-lead">{lead}</p>
          <p className="guide-meta">{meta}</p>
        </header>
        <nav className="guide-contents" aria-label="목차">
          <ol>
            {contents.map((each) => (
              <li key={each.id}>
                <a href={`#${each.id}`}>{each.title}</a>
              </li>
            ))}
          </ol>
        </nav>
        <article className="guide-body">{children}</article>
      </div>
    </div>
  );
}

export function GuideSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="guide-section" aria-labelledby={`${id}-title`} tabIndex={-1}>
      <h2 id={`${id}-title`}>{title}</h2>
      {children}
    </section>
  );
}

export type GuideSide = { title: string; rows: readonly (readonly [string, string])[] };

/** Two cards side by side (one above the other in a narrow box); the first is the rule now. */
export function GuideCompare({ sides }: { sides: readonly [GuideSide, GuideSide] }) {
  return (
    <div className="guide-compare">
      {sides.map((side, index) => (
        <div key={side.title} className={`guide-card${index === 0 ? ' is-now' : ''}`}>
          <h3>{side.title}</h3>
          <dl>
            {side.rows.map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

/** Words and what they mean. */
export function GuideTerms({
  head,
  rows,
}: {
  head: readonly [string, string];
  rows: readonly (readonly [string, string])[];
}) {
  return (
    <table className="guide-terms">
      <thead>
        <tr>
          <th scope="col">{head[0]}</th>
          <th scope="col">{head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([term, meaning]) => (
          <tr key={term}>
            <th scope="row">{term}</th>
            <td>{meaning}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Marks on a line from 0 to [max]. `two` puts both labels above the line (under 36rem the first
 * goes below); `alternate` puts them above and below in turn, for marks close together. The
 * figure's name says every mark, so the drawing is hidden from screen readers.
 */
export function GuideTrack({
  name,
  max,
  marks,
  layout,
  caption,
}: {
  name: string;
  max: number;
  marks: readonly { at: number; text: string }[];
  layout: 'two' | 'alternate';
  caption?: string;
}) {
  return (
    <figure
      className={`guide-track is-${layout}`}
      aria-label={`${name}: ${marks.map((mark) => mark.text).join(', ')}`}
    >
      <div className="guide-track-line" aria-hidden="true">
        <span className="guide-track-zero">0</span>
        {marks.map((mark) => {
          // The place as a CSS variable; the look stays in guide.css.
          const at = { '--at': `${(mark.at / max) * 100}%` } as CSSProperties;
          return (
            <span key={mark.at} className="guide-track-mark" style={at}>
              <span className="guide-track-text">{mark.text}</span>
            </span>
          );
        })}
      </div>
      {caption && <figcaption className="guide-track-caption">{caption}</figcaption>}
    </figure>
  );
}

export function GuideExample({ children }: { children: ReactNode }) {
  return (
    <p className="guide-example">
      <strong>예시</strong> {children}
    </p>
  );
}

/** Official pages, each a row opening in a new tab (51.2b: the icon, a hidden "(새 탭)"). */
export function GuideLinks({
  links,
}: {
  links: readonly { href: string; site: string; title: string }[];
}) {
  return (
    <ul className="guide-links">
      {links.map((link) => (
        <li key={link.href}>
          <a href={link.href} target="_blank" rel="noopener noreferrer" className="guide-link">
            <span className="guide-link-site">{link.site}</span>
            <span className="guide-link-title">
              <ExternalIcon />
              {link.title} <span className="visually-hidden">(새 탭)</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
