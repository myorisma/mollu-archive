import { Accessibility, PointerActivationConstraints, PointerSensor } from '@dnd-kit/dom';
import { DragDropProvider } from '@dnd-kit/react';
import { isSortable, useSortable } from '@dnd-kit/react/sortable';
import { type KeyboardEvent, useId, useState } from 'react';
import { moveStartSkill, setStartSkills } from '../../tactic/editor/edit';
import { TACTIC_LIMITS } from '../../tactic/limits';
import type { NamedStudent } from '../../tactic/names';
import { objectOf } from '../../tactic/particles';
import { MiniCard, SkillEmpty } from '../tactic/FormationCard';
import { useEditor } from './EditorContext';

/** The data-focus key of a card of the "선택된 스킬 카드" row. */
export const skillFocus = (party: number, id: number) => `skill-${party}-${id}`;

/** A mouse drags past 6px, so a press still lifts the card for the buttons; a finger holds. */
const SENSORS = [
  PointerSensor.configure({
    activationConstraints: (event) =>
      event.pointerType === 'touch'
        ? [new PointerActivationConstraints.Delay({ value: 250, tolerance: 5 })]
        : [new PointerActivationConstraints.Distance({ value: 6 })],
    preventActivation: () => false,
    activatorElements: (source) => [source.element],
  }),
];

/**
 * The library's spoken texts are English, and the row says its moves itself in Korean: its
 * accessibility plugin is left out. The keyboard moves the cards with ←→, not with the library.
 */
const plugins = (defaults: readonly unknown[]) =>
  defaults.filter((plugin) => plugin !== Accessibility) as never;

type Lifted = { id: number; saved: readonly number[] };

/**
 * The editor's "선택된 스킬 카드" row (plan 3.4b, direction.md 5.8): the start order as small cards,
 * then its empty places. A card is dragged to a new place; without dragging (WCAG 2.5.7) a press
 * lifts it and "← 앞으로", "뒤로 →" move it, and with the keyboard ←→ on a card move it at once.
 * Esc puts a lifted card back where it was. [onSay] speaks in the party's status line.
 */
export function SkillRow({
  index,
  labelledBy,
  onSay,
}: {
  index: number;
  labelledBy: string;
  onSay: (text: string) => void;
}) {
  const { content, edit, names, startDrag, finishDrag, focusLater } = useEditor();
  const [lifted, setLifted] = useState<Lifted | null>(null);
  const hintId = useId();
  const party = content.document.parties[index];
  if (party === undefined) return null;
  const order = party.startSkills;
  const label = (id: number) => names.student(id).label;
  const liftedAt = lifted === null ? -1 : order.indexOf(lifted.id);

  function move(id: number, to: number) {
    const from = order.indexOf(id);
    if (from < 0 || to < 0 || to >= order.length || to === from) return;
    edit((now) => moveStartSkill(now, index, from, to));
    onSay(`${objectOf(label(id))} ${to + 1}번으로 옮겼습니다.`);
  }

  function keyDown(event: KeyboardEvent, id: number) {
    const at = order.indexOf(id);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      move(id, at + (event.key === 'ArrowLeft' ? -1 : 1));
      focusLater(skillFocus(index, id));
    } else if (event.key === 'Escape' && lifted?.id === id) {
      // Esc here puts the card back; it does not reach the board, which would end the mode.
      event.preventDefault();
      event.stopPropagation();
      const saved = lifted.saved;
      edit((now) => setStartSkills(now, index, saved));
      setLifted(null);
      onSay(`옮기기를 그만두었습니다. ${objectOf(label(id))} ${saved.indexOf(id) + 1}번에 둡니다.`);
    }
  }

  function press(id: number) {
    if (lifted?.id === id) {
      setLifted(null);
      onSay(`${objectOf(label(id))} ${order.indexOf(id) + 1}번에 두었습니다.`);
      return;
    }
    setLifted({ id, saved: order });
    onSay(`${objectOf(label(id))} 옮깁니다. 지금 ${order.indexOf(id) + 1}번입니다.`);
  }

  const empty = Math.max(0, TACTIC_LIMITS.START_SKILLS - order.length);
  return (
    <>
      <p id={hintId} className="skill-hint">
        끌거나, 카드를 누르고 ←·→ 단추로 순서를 바꿉니다. 키보드는 카드에서 ←·→입니다.
      </p>
      <DragDropProvider
        plugins={plugins}
        onDragStart={() => {
          setLifted(null);
          startDrag();
        }}
        onDragEnd={(event) => {
          const { source } = event.operation;
          if (event.canceled || !isSortable(source)) {
            finishDrag(null);
            return;
          }
          const from = source.initialIndex;
          const to = source.index;
          const id = order[from];
          finishDrag(from === to ? null : (now) => moveStartSkill(now, index, from, to));
          if (from !== to && id !== undefined) {
            onSay(`${objectOf(label(id))} ${to + 1}번으로 옮겼습니다.`);
          }
        }}
      >
        {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
        <ol className="skill-row" role="list" aria-labelledby={labelledBy}>
          {order.map((id, at) => (
            <SkillCard
              key={id}
              id={id}
              at={at}
              party={index}
              student={names.student(id)}
              lifted={lifted?.id === id}
              hintId={hintId}
              onPress={() => press(id)}
              onKeyDown={(event) => keyDown(event, id)}
            />
          ))}
          {Array.from({ length: empty }, (_, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: empty places have no other key
            <li key={`empty-${at}`}>
              <SkillEmpty />
            </li>
          ))}
        </ol>
      </DragDropProvider>
      {lifted !== null && liftedAt >= 0 && (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset would be a form part here
        <div className="skill-move" role="group" aria-label={`${label(lifted.id)} 옮기기`}>
          <span className="skill-move-what">
            {label(lifted.id)} · {liftedAt + 1}번
          </span>
          <button
            type="button"
            className="tool-button"
            aria-disabled={liftedAt === 0 || undefined}
            onClick={() => move(lifted.id, liftedAt - 1)}
          >
            <span aria-hidden="true">←</span> 앞으로
          </button>
          <button
            type="button"
            className="tool-button"
            aria-disabled={liftedAt === order.length - 1 || undefined}
            onClick={() => move(lifted.id, liftedAt + 1)}
          >
            뒤로 <span aria-hidden="true">→</span>
          </button>
          <button
            type="button"
            className="tool-button"
            onClick={() => {
              const id = lifted.id;
              press(id);
              focusLater(skillFocus(index, id));
            }}
          >
            다 옮김
          </button>
        </div>
      )}
    </>
  );
}

function SkillCard({
  id,
  at,
  party,
  student,
  lifted,
  hintId,
  onPress,
  onKeyDown,
}: {
  id: number;
  at: number;
  party: number;
  student: NamedStudent;
  lifted: boolean;
  hintId: string;
  onPress: () => void;
  onKeyDown: (event: KeyboardEvent) => void;
}) {
  const { ref, handleRef, isDragging } = useSortable({
    id,
    index: at,
    group: `skills-${party}`,
    sensors: SENSORS,
  });
  return (
    <li ref={ref} className={isDragging ? 'skill-item is-dragging' : 'skill-item'}>
      <button
        type="button"
        className="skill-card"
        data-focus={skillFocus(party, id)}
        aria-label={`시작 스킬 ${at + 1}번 ${student.label}`}
        aria-pressed={lifted}
        aria-describedby={hintId}
        onClick={onPress}
        onKeyDown={onKeyDown}
      >
        <MiniCard student={student} pick={at} />
      </button>
      {/* The library writes its attributes on the handle: one no one meets, as for the blocks. */}
      <span ref={handleRef} hidden aria-hidden="true" />
    </li>
  );
}
