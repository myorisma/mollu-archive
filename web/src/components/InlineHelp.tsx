import { HelpButton } from './HelpButton';
import { useToggletip } from './useToggletip';

/**
 * An inline "?" (direction.md 70, kind inline) and the bubble it opens, as the 미래시 title's
 * toggletip (useToggletip): a click, Enter or Space toggles; Esc and a press outside close it;
 * hover and focus open nothing. The bubble (`role="note"`) sits under the row: the row around it
 * is the positioned box (`.has-help`).
 */
export function InlineHelp({
  label,
  lines,
  example,
}: {
  /** The visible label's words: the button is "{label} 도움말". */
  label: string;
  lines: readonly string[];
  example: string;
}) {
  const { open, toggle, button, id } = useToggletip();

  return (
    <span className="inline-help">
      <HelpButton
        ref={button}
        kind="inline"
        label={`${label} 도움말`}
        expanded={open}
        aria-controls={id}
        onClick={toggle}
      />
      {open && (
        <span id={id} role="note" className="inline-help-bubble">
          {lines.map((line) => (
            <span key={line} className="inline-help-line">
              {line}
            </span>
          ))}
          <span className="inline-help-example">{example}</span>
        </span>
      )}
    </span>
  );
}
