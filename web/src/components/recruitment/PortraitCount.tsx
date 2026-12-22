import { Tag } from '../Tag';

/**
 * ×n on a portrait: how many copies (direction.md 72.3). The shared tag, info soft small (user,
 * 2026-12-22: "3 공통 태그 '판'"); its look (notch or bare plate) is still open, so it lives
 * here only. Read after the name: "{name}, ×n".
 */
export function PortraitCount({ count }: { count: number }) {
  return (
    <span className="rr-count-badge">
      <span className="visually-hidden">,</span>{' '}
      <Tag tone="info" look="soft" size="s">
        ×{count}
      </Tag>
    </span>
  );
}
