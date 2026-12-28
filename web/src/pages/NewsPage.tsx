import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { Tag } from '../components/Tag';
import { dayLabel } from '../forecast';
import { KIND_LABEL, KIND_TAG, NEWS, NEWS_TITLE, patchGroups } from '../news';
import { useArrivalFocus } from '../useArrivalFocus';

/**
 * `/news` (spec 7, home plan 5.2): every notice and patch note, newest first, each in full under
 * its own anchor (the file name). Reached from the home's 소식 panel and the menu's 소식 row. An
 * address with an anchor takes the focus to that entry, so it is read and in sight; pressing 소식
 * there (from an entry or further down) goes back to the top and the h1.
 */
export function NewsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const { hash, key } = useLocation();
  const navigationType = useNavigationType();
  // Per entry ([key]): a press on 소식 while on /news is a replace of the same address, a new entry
  // with no new hash. Back and Forward (POP) keep their place.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the type is read for the new entry
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.focus();
    else if (navigationType !== 'POP') {
      window.scrollTo(0, 0);
      heading.current?.focus();
    }
  }, [hash, key]);

  return (
    <article className="legal news">
      <title>{`${NEWS_TITLE} · 몰루 아카이브`}</title>
      <h1 ref={heading} tabIndex={-1}>
        {NEWS_TITLE}
      </h1>
      {NEWS.length === 0 && <p className="news-empty">아직 올린 소식이 없습니다.</p>}
      {NEWS.map((entry) => (
        <section key={entry.id} className="news-entry" aria-labelledby={entry.id}>
          <h2 id={entry.id} tabIndex={-1}>
            {entry.title}
          </h2>
          <p className="news-meta">
            {/* Prose, with the year (direction.md 102, the 소식 head): year 0 is never the entry's. */}
            <time dateTime={entry.date}>{dayLabel(entry.date, 0)}</time>
            <Tag look="soft" size="s" {...KIND_TAG[entry.kind]}>
              {KIND_LABEL[entry.kind]}
            </Tag>
          </p>
          {entry.kind !== 'patch' && entry.body.map((line) => <p key={line}>{line}</p>)}
          {(entry.kind !== 'patch' ? (entry.groups ?? []) : patchGroups(entry)).map((group) => (
            <div key={group.name}>
              <h3>{group.name}</h3>
              <ul>
                {group.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </article>
  );
}
