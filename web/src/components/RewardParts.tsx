import type { CouponReward } from '../api';
import { rewardParts } from '../coupons';

/**
 * A reward's words and amount as two parts (89.2, 105): only the words shorten, with "…", so the
 * amount is always whole. [sep] puts the 「·」 after it, so a wrapped line never starts with one.
 */
export function RewardParts({ reward, sep = false }: { reward: CouponReward; sep?: boolean }) {
  const [word, amount] = rewardParts(reward);
  return (
    <>
      <span className="reward-word">{word}</span> <span className="reward-amount">{amount}</span>
      {sep && (
        <>
          {' '}
          <span className="reward-sep">·</span>{' '}
        </>
      )}
    </>
  );
}
