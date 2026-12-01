/**
 * "이름 보기" (plan step 7, section 4.6; direction.md 4.2): pressed while the names under the faces
 * show, a 40px pill like a view chip. It starts off (nameVisibility.ts): only the faces are left,
 * a face shows its name in a bubble on hover, focus or a long press (NameBubble.tsx), and a student
 * without a face keeps the name. Screen readers hear the names either way.
 */
export function NameToggle({
  shown,
  onChange,
}: {
  shown: boolean;
  onChange: (shown: boolean) => void;
}) {
  return (
    <button
      type="button"
      className="name-toggle"
      aria-pressed={shown}
      onClick={() => onChange(!shown)}
    >
      <span className="name-toggle-pill">이름 보기</span>
    </button>
  );
}
