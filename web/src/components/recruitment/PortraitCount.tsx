import { Tag } from '../Tag';

/**
 * ×n on a portrait: how many copies (direction.md 72.3). The shared tag, info soft small, no glyph
 * and no notch (user, 2026-12-22: "3 공통 태그 '판'"). Seen only: the tile's name says "{n}명".
 */
export function PortraitCount({ count }: { count: number }) {
  return (
    <span className="rr-count-badge" aria-hidden="true">
      <Tag tone="info" look="soft" size="s">
        ×{count}
      </Tag>
    </span>
  );
}
