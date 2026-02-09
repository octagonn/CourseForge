const HREF_RE = /<a[^>]+href\s*=\s*["']([^"']+)["']/gi;

const SKIP_PATHS = /\/?(login|signin|signout|logout|register|signup|search|cart|checkout|account|profile|settings|privacy|terms|javascript|#)/i;
const SKIP_EXT = /\.(pdf|zip|exe|dmg|png|jpg|jpeg|gif|svg|css|js)(\?|$)/i;

const MAX_LINKS = 60;

function resolveUrl(href: string, baseUrl: string): string | null {
  try {
    const u = new URL(href.trim(), baseUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.href;
  } catch {
    return null;
  }
}

export function extractLinksFromHtml(html: string, baseUrl: string): string[] {
  const base = new URL(baseUrl);
  const seen = new Set<string>();
  const out: string[] = [];
  let m: RegExpExecArray | null;
  HREF_RE.lastIndex = 0;
  while ((m = HREF_RE.exec(html)) !== null) {
    const href = m[1].trim();
    if (!href || href.startsWith("#") || href.startsWith("javascript:") || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("data:"))
      continue;
    const absolute = resolveUrl(href, baseUrl);
    if (!absolute) continue;
    try {
      const u = new URL(absolute);
      if (u.hostname !== base.hostname) continue;
      if (SKIP_PATHS.test(u.pathname) || SKIP_EXT.test(u.pathname)) continue;
    } catch {
      continue;
    }
    const key = absolute.split("?")[0];
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(absolute);
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}

const CONTENT_PATH = /\/?(learn|modules|training|certifications|docs|courses|en-us|content)/i;

function scoreUrl(url: string): number {
  try {
    const u = new URL(url);
    return CONTENT_PATH.test(u.pathname) ? 1 : 0;
  } catch {
    return 0;
  }
}

export function discoverCourseUrls(seedUrl: string, html: string): string[] {
  const links = extractLinksFromHtml(html, seedUrl);
  const seed = new URL(seedUrl);
  seed.hash = "";
  const seedKey = seed.href.split("?")[0];
  const seen = new Set<string>([seedKey]);
  const candidates: string[] = [];
  for (const url of links) {
    const key = url.split("?")[0];
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(url);
  }
  candidates.sort((a, b) => scoreUrl(b) - scoreUrl(a));
  const result: string[] = [seedUrl];
  for (const url of candidates) {
    result.push(url);
    if (result.length >= MAX_LINKS) break;
  }
  return result;
}
