export interface Chunk {
  chunkId: string;
  sourceId: string;
  headingPath: string;
  text: string;
  startIdx?: number;
  endIdx?: number;
  tokensApprox: number;
}

const MAX_CHARS = 1200;
const MD_HEADING = /^(#{1,6})\s+(.+)$/gm;
const HTML_HEADING = /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi;

function extractSectionsByMarkdownHeadings(text: string): Array<{ level: number; title: string; start: number; end: number }> {
  const matches: Array<{ level: number; title: string; start: number }> = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(MD_HEADING.source, "gm");
  while ((match = re.exec(text)) !== null) {
    matches.push({
      level: match[1].length,
      title: match[2].trim(),
      start: match.index,
    });
  }
  const result = matches.map((m, i) => ({
    ...m,
    end: i + 1 < matches.length ? matches[i + 1].start : text.length,
  }));
  if (result.length === 0) {
    result.push({ level: 0, title: "Content", start: 0, end: text.length });
  }
  return result;
}

function extractSectionsByHtmlHeadings(text: string): Array<{ level: number; title: string; start: number; end: number }> {
  const matches: Array<{ level: number; title: string; start: number }> = [];
  let match: RegExpExecArray | null;
  const re = new RegExp(HTML_HEADING.source, "gi");
  while ((match = re.exec(text)) !== null) {
    matches.push({
      level: parseInt(match[1], 10),
      title: match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      start: match.index,
    });
  }
  const result = matches.map((m, i) => ({
    ...m,
    end: i + 1 < matches.length ? matches[i + 1].start : text.length,
  }));
  if (result.length === 0) {
    result.push({ level: 0, title: "Content", start: 0, end: text.length });
  }
  return result;
}

function buildHeadingPath(sections: Array<{ level: number; title: string }>, index: number): string {
  const stack: Array<{ level: number; title: string }> = [];
  for (let i = 0; i <= index; i++) {
    const s = sections[i];
    while (stack.length > 0 && stack[stack.length - 1].level >= s.level) stack.pop();
    stack.push(s);
  }
  return stack.map((s) => s.title).join(" > ");
}

export function chunkText(text: string, sourceId: string): Chunk[] {
  const hasMarkdownHeadings = /^#{1,6}\s+/m.test(text);
  const sections = hasMarkdownHeadings
    ? extractSectionsByMarkdownHeadings(text)
    : extractSectionsByHtmlHeadings(text);

  const chunks: Chunk[] = [];
  const sectionTexts: Array<{ path: string; text: string; start: number; end: number }> = [];

  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const nextStart = s.end;
    const segment = text.slice(s.start, nextStart).trim();
    if (!segment) continue;
    const path = buildHeadingPath(
      sections.map((x) => ({ level: x.level, title: x.title })),
      i
    );
    sectionTexts.push({ path, text: segment, start: s.start, end: nextStart });
  }

  if (sectionTexts.length === 0) {
    const seg = text.trim();
    if (seg) {
      sectionTexts.push({ path: "Content", text: seg, start: 0, end: text.length });
    }
  }

  for (let i = 0; i < sectionTexts.length; i++) {
    const { path, text: segment, start, end } = sectionTexts[i];
    if (segment.length <= MAX_CHARS) {
      chunks.push({
        chunkId: `${sourceId}_${i}`,
        sourceId,
        headingPath: path,
        text: segment,
        startIdx: start,
        endIdx: end,
        tokensApprox: Math.ceil(segment.length / 4),
      });
    } else {
      let offset = 0;
      let subIndex = 0;
      while (offset < segment.length) {
        const sliceEnd = Math.min(offset + MAX_CHARS, segment.length);
        let slice = segment.slice(offset, sliceEnd);
        const lastSpace = slice.lastIndexOf(" ");
        if (sliceEnd < segment.length && lastSpace > MAX_CHARS / 2) {
          slice = segment.slice(offset, offset + lastSpace + 1);
          offset += lastSpace + 1;
        } else {
          offset = sliceEnd;
        }
        const sliceStartIdx = start + (offset - slice.length);
        const sliceEndIdx = start + offset;
        chunks.push({
          chunkId: `${sourceId}_${i}_${subIndex}`,
          sourceId,
          headingPath: path,
          text: slice,
          startIdx: sliceStartIdx,
          endIdx: sliceEndIdx,
          tokensApprox: Math.ceil(slice.length / 4),
        });
        subIndex++;
      }
    }
  }

  return chunks;
}
