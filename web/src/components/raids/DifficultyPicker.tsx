import { useEffect, useId, useState } from 'react';
import type { Difficulty } from '../../api';
import { DIFFICULTY_GAME_WORDS, DIFFICULTY_LABELS } from '../../labels';
import { TogglePlate } from '../TogglePlate';

const NARROW = ['(width < 22.5rem)', '(width < 40rem)'];

/** Parts a row (88.12): two at 320, three at 390, four from a wider window. */
function perRowNow(): number {
  if (typeof window.matchMedia !== 'function') return 4;
  const at = NARROW.findIndex((each) => window.matchMedia(each).matches);
  return at === -1 ? 4 : at + 2;
}

function usePerRow(): number {
  const [perRow, setPerRow] = useState(perRowNow);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const queries = NARROW.map((each) => window.matchMedia(each));
    const update = () => setPerRow(perRowNow());
    for (const query of queries) query.addEventListener('change', update);
    return () => {
      for (const query of queries) query.removeEventListener('change', update);
    };
  }, []);
  return perRow;
}

/**
 * The boss page's 「난이도」 (direction.md 88.12): one choice on the joined plate, driving 보스 스킬
 * and 상세 능력치 together. In a control the English word stays heard, the Korean after it (100).
 */
export function DifficultyPicker({
  options,
  value,
  onChange,
}: {
  options: readonly Difficulty[];
  value: Difficulty;
  onChange: (value: Difficulty) => void;
}) {
  const name = useId();
  const perRow = usePerRow();
  return (
    <div className="raid-picker">
      <span id={`${name}-label`} className="raid-picker-label">
        난이도
      </span>
      <TogglePlate
        radio={name}
        role="radiogroup"
        aria-labelledby={`${name}-label`}
        perRow={perRow}
        parts={options.map((each) => ({
          value: each,
          label: (
            <>
              <span lang="en">{DIFFICULTY_GAME_WORDS[each]}</span>
              <span className="visually-hidden">{DIFFICULTY_LABELS[each]}</span>
            </>
          ),
        }))}
        isOn={(each) => each === value}
        onPress={onChange}
      />
    </div>
  );
}
