import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router';
import { Tag } from '../components/Tag';
import { KIND_LABEL, KIND_TAG, NEWS, NEWS_TITLE, newsDay, patchGroups } from '../news';
import { useArrivalFocus } from '../useArrivalFocus';

/**
 * `/news` (spec 7, home plan 5.2): every notice and patch note, newest first, each in full under
 * its own anchor (the file name). Reached from the home's 소식 panel; no menu item. An address with
 * an anchor takes the focus to that entry, so it is read and in sight.
 */
export function NewsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.focus();
  }, [hash]);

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
            <time dateTime={entry.date}>
              {entry.date.slice(0, 4)}년 {newsDay(entry.date)}
            </time>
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
