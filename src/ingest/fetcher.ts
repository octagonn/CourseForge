import { requestUrl } from "obsidian";

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export async function fetchUrl(url: string): Promise<string> {
  let origin = "";
  try {
    const u = new URL(url);
    origin = u.origin;
  } catch {
    // ignore
  }
  const response = await requestUrl({
    url,
    method: "GET",
    headers: {
      "User-Agent": USER_AGENT,
      "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      "Accept-Language": "en-US,en;q=0.9",
      ...(origin ? { "Referer": origin + "/" } : {}),
    },
    throw: true,
  });
  return response.text;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
