import { useEffect, useRef } from 'react';
import { useNavigationType } from 'react-router';

/**
 * `/raids`, the sidebar's "총력전·대결전" (docs/design/direction.md 5.1a; spec 7): a placeholder
 * for now. Later it shows the seasons, the bosses' specs and their skills.
 *
 * A link here (PUSH) takes the focus to the heading, as the list screens do when they move; an
 * opened address, back and forward leave the focus alone.
 */
export function RaidsPage() {
  const navigationType = useNavigationType();
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (navigationType === 'PUSH') heading.current?.focus();
  }, [navigationType]);

  return (
    <>
      <title>총력전·대결전 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        총력전·대결전
      </h1>
      <p>시즌 정보와 보스 스펙, 스킬을 볼 수 있는 화면을 준비하고 있습니다.</p>
    </>
  );
}
