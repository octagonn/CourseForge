export interface ParsedSource {
  title: string;
  text: string;
}

const TAG_RE = /<[^>]+>/g;
const TITLE_RE = /<title[^>]*>([\s\S]*?)<\/title>/i;
const H1_RE = /<h1[^>]*>([\s\S]*?)<\/h1>/i;

function stripTags(html: string): string {
  return html.replace(TAG_RE, " ").replace(/\s+/g, " ").trim();
}

function extractTitleFromHtml(html: string): string {
  const titleMatch = html.match(TITLE_RE);
  if (titleMatch) return stripTags(titleMatch[1]).trim();
  const h1Match = html.match(H1_RE);
  if (h1Match) return stripTags(h1Match[1]).trim();
  return "Untitled";
}

export function parseHtml(html: string): ParsedSource {
  const title = extractTitleFromHtml(html);
  const text = stripTags(html);
  return { title, text };
}

export function parseMarkdown(md: string): ParsedSource {
  const firstLine = md.trim().split("\n")[0] || "";
  const headingMatch = firstLine.match(/^#+\s+(.+)$/);
  const title = headingMatch ? headingMatch[1].trim() : "Untitled";
  return { title, text: md.trim() };
}

export function parseContent(raw: string, isHtml: boolean = true): ParsedSource {
  return isHtml ? parseHtml(raw) : parseMarkdown(raw);
}
