/**
 * Tiny Markdown subset parser for rendering docs/verification.md in the app
 * without innerHTML: headings, paragraphs, bullet lists, pipe tables, and
 * inline code / bold / italic / https links. Output is a plain AST that React
 * renders as text nodes, so nothing in the document can inject markup.
 */

export type Inline =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] };

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3; children: Inline[] }
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'list'; items: Inline[][] }
  | { type: 'table'; head: Inline[][]; rows: Inline[][][] };

const INLINE = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(?<![\w])_([^_]+)_(?![\w])/;

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let rest = src;
  while (rest.length > 0) {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push({ type: 'text', value: rest });
      break;
    }
    if (m.index > 0) out.push({ type: 'text', value: rest.slice(0, m.index) });
    if (m[1] !== undefined) out.push({ type: 'code', value: m[1] });
    else if (m[2] !== undefined) out.push({ type: 'strong', children: parseInline(m[2]) });
    else if (m[3] !== undefined) {
      const href = m[4]!;
      // Only absolute https links and the app's own routes (#/exit) become links; other relative paths become text.
      if (/^https:\/\//.test(href) || /^#\/[\w/-]*$/.test(href)) out.push({ type: 'link', href, children: parseInline(m[3]) });
      else out.push(...parseInline(m[3]));
    } else if (m[5] !== undefined) out.push({ type: 'em', children: parseInline(m[5]) });
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ type: 'paragraph', children: parseInline(para.join(' ')) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const t = line.trim();
    if (!t) {
      flush();
      continue;
    }
    const h = /^(#{1,3})\s+(.*)$/.exec(t);
    if (h) {
      flush();
      blocks.push({ type: 'heading', level: h[1]!.length as 1 | 2 | 3, children: parseInline(h[2]!) });
      continue;
    }
    if (t.startsWith('|')) {
      flush();
      const rows: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith('|')) rows.push(lines[i++]!.trim());
      i--;
      const [head, sep, ...body] = rows;
      if (head && sep && /^\|?\s*:?-{3,}/.test(sep)) {
        blocks.push({
          type: 'table',
          head: splitRow(head).map(parseInline),
          rows: body.map((r) => splitRow(r).map(parseInline)),
        });
      } else {
        blocks.push({ type: 'paragraph', children: parseInline(rows.join(' ')) });
      }
      continue;
    }
    if (/^[-*]\s+/.test(t)) {
      flush();
      const items: Inline[][] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i]!.trim())) {
        items.push(parseInline(lines[i]!.trim().replace(/^[-*]\s+/, '')));
        i++;
      }
      i--;
      blocks.push({ type: 'list', items });
      continue;
    }
    para.push(t);
  }
  flush();
  return blocks;
}

/** Plain text of inline nodes (for aria labels and tests). */
export function inlineText(nodes: readonly Inline[]): string {
  return nodes
    .map((n) => (n.type === 'text' || n.type === 'code' ? n.value : inlineText(n.children)))
    .join('');
}

/** Splits a parsed document into sections keyed by level-2 heading text. */
export function sectionsByH2(blocks: readonly Block[]): Array<{ title: string; blocks: Block[] }> {
  const out: Array<{ title: string; blocks: Block[] }> = [];
  for (const b of blocks) {
    if (b.type === 'heading' && b.level === 2) out.push({ title: inlineText(b.children), blocks: [] });
    else if (out.length) out.at(-1)!.blocks.push(b);
  }
  return out;
}
