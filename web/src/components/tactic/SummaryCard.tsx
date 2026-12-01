import type { ReactNode } from 'react';
import type { TacticListItem } from '../../api';
import { CONTENT_LABELS, DIFFICULTY_LABELS } from '../../labels';
import { timingLabel, timingText } from '../../tactic/format';
import { itemNames, publishedText, summaryPreview } from '../../tactic/summary';
import { BossType, TerrainName } from '../GameIcons';
import { HeartIcon } from '../icons';
import { StudentChip } from '../StudentChip';
import { BlockList } from './BlockList';
import { shownTitle } from './TacticHead';

export const readPath = (publicId: string) => `/tactics/${encodeURIComponent(publicId)}`;

/**
 * A tactic of the list, the bookmarks and the home (direction.md 5.5 "요약 카드"): the title as
 * its link and the like count, the boss line with the author and the day it went public, then the
 * first party's chips and its first card under a dotted line. The card is not pressed here: its
 * band is a plain `<span>`. An item without members has one line in their place; one without a
 * first card has the chips alone. [children] go at the bottom (the bookmark screen's button).
 */
export function SummaryCard({
  item,
  heading: Heading = 'h2',
  children,
}: {
  item: TacticListItem;
  heading?: 'h2' | 'h3';
  children?: ReactNode;
}) {
  const preview = summaryPreview(item);
  const names = itemNames(item);
  const title = shownTitle(item.title);

  return (
    <li className="summary-card">
      <div className="summary-head">
        <Heading className="summary-title">
          <a className="summary-title-link" href={readPath(item.publicId)}>
            {title}
          </a>
        </Heading>
        <span className="summary-likes">
          <HeartIcon on={false} />
          {/* Read as "좋아요 128"; the picture says nothing. */}
          <span className="visually-hidden">좋아요 </span>
          {item.likeCount}
        </span>
      </div>
      <p className="summary-meta">
        {item.boss.name} <span className="tag slant">{CONTENT_LABELS[item.content]}</span>{' '}
        <span className="tag slant">{DIFFICULTY_LABELS[item.difficulty]}</span>{' '}
        <TerrainName terrain={item.terrain} /> · <BossType armorType={item.armorType} /> ·{' '}
        <span className="summary-person">{item.author.displayName}</span> 선생님
        {item.publishedAt && (
          <>
            {' · '}
            <time dateTime={item.publishedAt}>{publishedText(item.publishedAt)}</time>
          </>
        )}
      </p>
      {preview.kind === 'none' ? (
        <p className="summary-nopreview">카드 미리보기가 없습니다.</p>
      ) : (
        <>
          {/* WebKit drops the list role of a list styled `list-style: none` unless it is given. */}
          {/* biome-ignore lint/a11y/noRedundantRoles: needed for WebKit, see above */}
          <ul className="student-list summary-members" role="list" aria-label="첫 파티">
            {preview.members.map((member) => {
              const student = names.student(member.studentId);
              return (
                <li key={member.slot}>
                  <StudentChip
                    student={student}
                    tacticRole={student.role}
                    badge={member.assist ? { text: '조력', spoken: '조력자' } : undefined}
                  />
                </li>
              );
            })}
          </ul>
          {preview.kind === 'card' && (
            <div className="summary-step">
              {/* biome-ignore lint/a11y/noRedundantRoles: needed for WebKit, see above */}
              <ol className="step-list" role="list" aria-label="첫 카드">
                <li className="tactic-card">
                  <span
                    className={
                      timingText(preview.card.timing) === null
                        ? 'timing-band is-empty'
                        : 'timing-band'
                    }
                  >
                    <span className="visually-hidden">{timingLabel(preview.card.timing)}</span>
                    {timingText(preview.card.timing) !== null && (
                      <span className="timing-value slant" aria-hidden="true">
                        {timingText(preview.card.timing)}
                      </span>
                    )}
                  </span>
                  <BlockList blocks={preview.card.blocks} names={names} />
                </li>
              </ol>
            </div>
          )}
        </>
      )}
      {children}
    </li>
  );
}
