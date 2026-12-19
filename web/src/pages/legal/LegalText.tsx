import { Fragment, type ReactNode } from 'react';
import { Link } from 'react-router';

/**
 * A legal text drawn from its Markdown file (terms.md, privacy.md), so the page says exactly what
 * was reviewed. Only what the texts use: `#`, `##` and `###` headings, `- ` items one level deep
 * with `  - ` items under them, a `|` table with its header row, plain paragraphs, `**bold**`, and
 * `[text](/path)` links to a page of the site.
 */
export function LegalText({ source }: { source: string }) {
  const blocks: ReactNode[] = [];
  const lines = source.split('\n');
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    const key = index;
    if (line.trim() === '') {
      index += 1;
    } else if (line.startsWith('#')) {
      const [marks, ...words] = line.split(' ');
      const Heading = `h${marks.length}` as 'h1' | 'h2' | 'h3';
      blocks.push(<Heading key={key}>{inline(words.join(' '))}</Heading>);
      index += 1;
    } else if (line.startsWith('|')) {
      const rows: string[][] = [];
      while (lines[index]?.startsWith('|')) {
        rows.push(lines[index].slice(1, -1).split('|'));
        index += 1;
      }
      const [head, , ...body] = rows;
      blocks.push(
        <table key={key}>
          <thead>
            <tr>
              {head.map((cell) => (
                <th key={cell} scope="col">
                  {inline(cell.trim())}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {body.map((row, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two rows may read the same.
              <tr key={at}>
                {row.map((cell, column) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: two cells may read the same.
                  <td key={column}>{inline(cell.trim())}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
    } else if (line.startsWith('- ')) {
      const items: { text: string; under: string[] }[] = [];
      while (lines[index]?.startsWith('- ') || lines[index]?.startsWith('  - ')) {
        const item = lines[index];
        if (item.startsWith('  - ')) items[items.length - 1].under.push(item.slice(4));
        else items.push({ text: item.slice(2), under: [] });
        index += 1;
      }
      blocks.push(
        <ul key={key}>
          {items.map((item) => (
            <li key={item.text}>
              {inline(item.text)}
              {item.under.length > 0 && (
                <ul>
                  {item.under.map((each) => (
                    <li key={each}>{inline(each)}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>,
      );
    } else {
      blocks.push(<p key={key}>{inline(line)}</p>);
      index += 1;
    }
  }
  return <>{blocks}</>;
}

/** `**bold**` and `[text](/path)` inside a line. */
function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(\/[^)]*\))/).map((part, at) => {
    if (part.startsWith('**')) {
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line, in order.
      return <strong key={at}>{part.slice(2, -2)}</strong>;
    }
    const link = /^\[([^\]]+)\]\((\/[^)]*)\)$/.exec(part);
    if (link) {
      return (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line, in order.
        <Link key={at} to={link[2]}>
          {link[1]}
        </Link>
      );
    }
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one line, in order.
    return <Fragment key={at}>{part}</Fragment>;
  });
}
