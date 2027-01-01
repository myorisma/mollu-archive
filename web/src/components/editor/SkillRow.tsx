import { Accessibility, PointerActivationConstraints, PointerSensor } from '@dnd-kit/dom';
import { DragDropProvider } from '@dnd-kit/react';
import { isSortable, useSortable } from '@dnd-kit/react/sortable';
import { moveStartSkill, setStartSkills } from '../../tactic/editor/edit';
import { TACTIC_LIMITS } from '../../tactic/limits';
import type { NamedStudent } from '../../tactic/names';
import { objectOf } from '../../tactic/particles';
import { MiniCard, SkillEmpty } from '../tactic/FormationCard';
import { useEditor } from './EditorContext';

/** The data-focus key of a card of the "시작 스킬 순서" row. */
export const skillFocus = (party: number, id: number) => `skill-${party}-${id}`;

/** The data-focus key of the start-skill mode's toggle. */
export const skillToggleFocus = (party: number) => `skill-toggle-${party}`;

/** A mouse drags past 6px, so a press still takes the card out; a finger holds. */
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
 * accessibility plugin is left out. The keyboard does not move the cards.
 */
const plugins = (defaults: readonly unknown[]) =>
  defaults.filter((plugin) => plugin !== Accessibility) as never;

/**
 * The editor's "시작 스킬 순서" row (plan 3.4b, direction.md 5.8 and 27 "Start order row"): the start
 * order as small cards, then its empty places. A card is dragged to a new place; a press (Enter or
 * Space on the keyboard) takes it out of the start order. Without dragging, the order is changed
 * by taking cards out and picking them again in the wanted order (WCAG 2.5.7). [onSay] says the
 * change in a toast (direction.md 29.4, 65.5).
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
  const party = content.document.parties[index];
  if (party === undefined) return null;
  const order = party.startSkills;
  const label = (id: number) => names.student(id).label;

  /** Out of the start order; the focus goes to the card now in its place, or the one before. */
  function takeOut(id: number) {
    const at = order.indexOf(id);
    if (at < 0) return;
    const rest = order.filter((each) => each !== id);
    edit((now) => setStartSkills(now, index, rest));
    onSay(`${objectOf(label(id))} 시작 스킬에서 뺐습니다.`);
    const next = rest[Math.min(at, rest.length - 1)];
    focusLater(next === undefined ? skillToggleFocus(index) : skillFocus(index, next));
  }

  const empty = Math.max(0, TACTIC_LIMITS.START_SKILLS - order.length);
  return (
    <DragDropProvider
      plugins={plugins}
      onDragStart={() => startDrag()}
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
        if (from !== to && id !== undefined)
          onSay(`${objectOf(label(id))} ${to + 1}번으로 옮겼습니다.`);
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
            onPress={() => takeOut(id)}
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
  );
}

function SkillCard({
  id,
  at,
  party,
  student,
  onPress,
}: {
  id: number;
  at: number;
  party: number;
  student: NamedStudent;
  onPress: () => void;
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
        // Its place and student; the status line says what a press did.
        aria-label={`시작 스킬 ${at + 1}번 ${student.label}`}
        onClick={onPress}
      >
        <MiniCard student={student} pick={at} />
      </button>
      {/* The library writes its attributes on the handle: one no one meets, as for the blocks. */}
      <span ref={handleRef} hidden aria-hidden="true" />
    </li>
  );
}
