import { requestUrl } from "obsidian";

export interface FetchResult {
  success: boolean;
  html?: string;
  url: string;
  contentType?: string;
  error?: string;
}

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_RETRIES = 3;
const RETRY_DELAY = 1000;

/**
 * Fetch a page with retries and browser-like headers (spec §1.1).
 */
export async function fetchPage(url: string): Promise<FetchResult> {
  let lastError: string = "";
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await requestUrl({
        url,
        method: "GET",
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
        throw: false,
      });

      if (response.status >= 400) {
        lastError = `HTTP ${response.status}`;
        if (attempt === MAX_RETRIES) {
          return { success: false, url, error: lastError };
        }
        await new Promise((r) => setTimeout(r, RETRY_DELAY * attempt));
        continue;
      }

      const finalUrl = (response.headers && (response.headers as Record<string, string>)["location"]) || url;
      return {
        success: true,
        html: response.text,
        url: finalUrl,
        contentType: response.headers && (response.headers as Record<string, string>)["content-type"],
      };
    } catch (e) {
      lastError = (e as Error).message;
      if (attempt === MAX_RETRIES) {
        return { success: false, url, error: lastError };
      }
      await new Promise((r) => setTimeout(r, RETRY_DELAY * attempt));
    }
  }
  return { success: false, url, error: lastError };
}

/**
 * Fetch with optional rate limiter and retry wrapper.
 */
export async function fetchPageWithRetry(
  url: string,
  options?: { rateLimiter?: { throttle: () => Promise<void> } }
): Promise<FetchResult> {
  if (options?.rateLimiter) await options.rateLimiter.throttle();
  return fetchPage(url);
}
