/**
 * Provider-specific URL patterns for content discovery (spec §2.3).
 */
import type { ProviderId } from "../types/import";

export interface ProviderConfig {
  name: string;
  contentPatterns: RegExp[];
  excludePatterns: RegExp[];
  paginationPattern: RegExp | null;
  isContentUrl(url: string): boolean;
  isExcludedUrl(url: string): boolean;
  normalizePath(url: string): string;
}

function createConfig(
  name: string,
  contentPatterns: RegExp[],
  excludePatterns: RegExp[],
  paginationPattern: RegExp | null = null
): ProviderConfig {
  return {
    name,
    contentPatterns,
    excludePatterns,
    paginationPattern,
    isContentUrl(url: string): boolean {
      try {
        const path = new URL(url).pathname;
        return this.contentPatterns.some((p) => p.test(path));
      } catch {
        return false;
      }
    },
    isExcludedUrl(url: string): boolean {
      try {
        const path = new URL(url).pathname;
        return this.excludePatterns.some((p) => p.test(path));
      } catch {
        return true;
      }
    },
    normalizePath(url: string): string {
      try {
        return new URL(url).pathname.toLowerCase().replace(/\/$/, "");
      } catch {
        return url;
      }
    },
  };
}

export const PROVIDER_CONFIGS: Record<ProviderId, ProviderConfig> = {
  "microsoft-learn": createConfig(
    "Microsoft Learn",
    [
      // HIGH PRIORITY: Study guides (most valuable for cert content)
      /\/credentials\/certifications\/resources\/study-guides\//,
      // HIGH PRIORITY: Training modules and paths
      /\/training\/modules\//,
      /\/training\/paths\//,
      // Learn content
      /\/learn\/.*\/unit\//,
      /\/learn\/courses\//,
      /\/learn\/paths\//,
      /\/learn\/modules\//,
      // Azure/Microsoft docs with actual content
      /\/azure\/.*\/.+/,
      /\/dotnet\/.*\/.+/,
      /\/windows\/.*\/.+/,
      /\/microsoft-365\/.*\/.+/,
    ],
    [
      // POLICY & SUPPORT PAGES - Must exclude these
      /\/credentials\/certifications\/accommodations/,
      /\/credentials\/certifications\/college-credit/,
      /\/credentials\/certifications\/renew/,
      /\/credentials\/certifications\/retirement/,
      /\/credentials\/certifications\/recertification/,
      /\/credentials\/certifications\/support/,
      /\/credentials\/certifications\/exam-policies/,
      /\/credentials\/certifications\/exam-reschedule/,
      /\/credentials\/certifications\/vouchers/,
      /\/credentials\/certifications\/deals/,
      /\/credentials\/certifications\/register/,
      /\/credentials\/support\//,
      /\/help\//,
      // Generic exclusions
      /\/browse\/?$/,
      /\/faq\/?$/,
      /\/support\/?$/,
      /\/lifecycle\/?$/,
      /\/certifications\/?$/,  // Only the bare listing page
      /\/profile\//,
      /\/login/,
      /\/register/,
      /\/signin/,
      /\/account\//,
      /\/search\//,
      /\/contribute\//,
      /\/previous-versions\//,
      /\/training\/browse\/?$/,
      // Locale-only URLs (no actual content path)
      /^\/[a-z]{2}-[a-z]{2}\/?$/,
    ]
  ),
  coursera: createConfig(
    "Coursera",
    [
      /\/learn\/[^/]+\/home/,
      /\/learn\/[^/]+\/lecture/,
      /\/learn\/[^/]+\/quiz/,
      /\/learn\/[^/]+\/supplement/,
    ],
    [/\/certificates/, /\/account/, /\/payment/, /\/login/]
  ),
  udemy: createConfig("Udemy", [/\/course\/[^/]+\/learn\/lecture/], [/\/cart/, /\/payment/, /\/account/]),
  youtube: createConfig("YouTube", [/youtube\.com\/watch/, /youtu\.be\//], []),
  generic: createConfig(
    "Generic",
    [/.*/],
    [
      /\/login/,
      /\/register/,
      /\/signin/,
      /\/cart/,
      /\/checkout/,
      /\/account/,
      /\/privacy/,
      /\/terms/,
      /\/contact/,
      /\.(pdf|zip|exe|dmg)$/i,
    ]
  ),
};

export function getProviderConfig(provider: ProviderId): ProviderConfig {
  return PROVIDER_CONFIGS[provider] ?? PROVIDER_CONFIGS.generic;
}

export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    u.search = "";
    const path = u.pathname.replace(/\/+$/, "") || "/";
    return u.origin + path;
  } catch {
    return url;
  }
}

/**
 * Microsoft Learn-specific: Extract exam code from HTML or URL (AI-900, AZ-500, etc.)
 */
export function extractMicrosoftExamCode(html: string, url: string): string | null {
  // Look for exam code patterns in HTML first (more reliable)
  // Common patterns: "Exam AI-900", "AI-900:", "(AI-900)", "Exam: AI-900"
  const htmlMatch = html.match(/\b(AI|AZ|DP|PL|SC|MS|MB|MD|MO|DA|WS|AIF)-?\s*(\d{3})\b/i);
  if (htmlMatch) {
    const prefix = htmlMatch[1].toUpperCase();
    const number = htmlMatch[2];
    return `${prefix}-${number}`;
  }

  // Check URL for exam code
  const urlMatch = url.match(/\b(ai|az|dp|pl|sc|ms|mb|md|mo|da|ws|aif)-?(\d{3})\b/i);
  if (urlMatch) {
    const prefix = urlMatch[1].toUpperCase();
    const number = urlMatch[2];
    return `${prefix}-${number}`;
  }

  return null;
}

/**
 * Microsoft Learn-specific: Extract certification slug from URL
 * e.g., "azure-ai-fundamentals" from "/credentials/certifications/azure-ai-fundamentals/"
 */
export function extractMicrosoftCertSlug(url: string): string | null {
  const match = url.match(/\/credentials\/certifications\/([a-z0-9-]+)/i);
  if (match && !['accommodations', 'college-credit', 'support', 'renew', 'resources'].includes(match[1])) {
    return match[1];
  }
  return null;
}

/**
 * Microsoft Learn-specific: Build priority URLs for certification content
 */
export function buildMicrosoftPriorityUrls(examCode: string | null, certSlug: string | null, html: string, baseUrl: string): string[] {
  const urls: string[] = [];
  const base = new URL(baseUrl);

  // 1. STUDY GUIDE - Most valuable for skill breakdown
  if (examCode) {
    urls.push(`https://learn.microsoft.com/en-us/credentials/certifications/resources/study-guides/${examCode.toLowerCase()}`);
  }

  // 2. LEARNING PATH - Extract from page if linked
  // Look for links to /training/paths/
  const pathMatches = html.matchAll(/href="([^"]*\/training\/paths\/[^"]+)"/gi);
  for (const match of pathMatches) {
    try {
      const pathUrl = new URL(match[1], baseUrl).href;
      if (!urls.includes(pathUrl)) urls.push(pathUrl);
    } catch { /* ignore invalid URLs */ }
  }

  // 3. TRAINING MODULES - Extract from page
  const moduleMatches = html.matchAll(/href="([^"]*\/training\/modules\/[^"]+)"/gi);
  for (const match of moduleMatches) {
    try {
      const modUrl = new URL(match[1], baseUrl).href;
      // Clean up module URLs (remove trailing unit references)
      const cleanUrl = modUrl.replace(/\/\?.*$/, '').replace(/\/$/, '');
      if (!urls.includes(cleanUrl)) urls.push(cleanUrl);
    } catch { /* ignore invalid URLs */ }
  }

  return urls;
}

/**
 * Check if a URL is a Microsoft Learn policy/support page that should be excluded
 */
export function isMicrosoftPolicyPage(url: string): boolean {
  const policyPatterns = [
    /\/credentials\/certifications\/accommodations/i,
    /\/credentials\/certifications\/college-credit/i,
    /\/credentials\/certifications\/renew/i,
    /\/credentials\/certifications\/retirement/i,
    /\/credentials\/certifications\/recertification/i,
    /\/credentials\/certifications\/support/i,
    /\/credentials\/certifications\/exam-policies/i,
    /\/credentials\/certifications\/exam-reschedule/i,
    /\/credentials\/certifications\/vouchers/i,
    /\/credentials\/certifications\/deals/i,
    /\/credentials\/support/i,
    /\/help\//i,
    /\/faq/i,
    /exam-accommodation/i,
    /request-accommodation/i,
  ];
  return policyPatterns.some(p => p.test(url));
}
