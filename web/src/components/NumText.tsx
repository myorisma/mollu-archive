/**
 * Text made only of digits, Latin capitals and signs ("90", "EX", "T9 T8", "5/10/—/10",
 * "12,345,678"): the text
 * that takes `.num` (direction.md 3.4 "Vertical place of digits and Latin capitals"). Anything
 * with Hangul or a lowercase letter ("5성", "Lv") does not.
 */
export function isNumText(text: string): boolean {
  return /^[0-9A-Z][0-9A-Z ,+\-/.:—]*$/.test(text);
}

/**
 * [text] in a `span.num` when it is number text on its own (see [isNumText]), as it is otherwise.
 * For a table cell or a head whose text may be either.
 */
export function NumText({ text }: { text: string }) {
  return isNumText(text) ? <span className="num">{text}</span> : text;
}
