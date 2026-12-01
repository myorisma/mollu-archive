/**
 * A student's full name as the lines it is drawn in (direction.md 4.2 "이름 줄"): a name that ends
 * in a variant in brackets, "호시노(수영복)", breaks before the bracket into "호시노" and
 * "(수영복)". Any other name is one line; a space inside it ("미사카 미코토") is where the line
 * may break by itself. The source name is split for the screen only, never stored split.
 */
export function splitStudentName(name: string): [string] | [string, string] {
  const match = /^(.+?)(\([^()]*\))$/.exec(name);
  return match ? [match[1], match[2]] : [name];
}
