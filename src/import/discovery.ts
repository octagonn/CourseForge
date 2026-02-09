/**
 * Phase 2: Discover all content pages (spec §2.2).
 */
import type { LLMProvider } from "../generate/provider";
import type { PageAnalysis, ContentPageAnalysis, ContentDiscovery, CourseStructure } from "../types/import";
import { fetchPage } from "../utils/fetch";
import { robustJsonParse } from "../utils/json";
import { sleep } from "../utils/rate-limiter";
import {
  getProviderConfig,
  normalizeUrl,
  extractMicrosoftExamCode,
  extractMicrosoftCertSlug,
  buildMicrosoftPriorityUrls,
  isMicrosoftPolicyPage,
} from "./providers";
import { buildAnalyzeContentPagePrompt } from "../prompts/analyze-content";
import {
  buildOrganizeStructurePrompt,
  type PageSummary,
} from "../prompts/organize-structure";

const MAX_PAGES = 100;
const RATE_LIMIT_MS = 500;

function normalizeContentPageAnalysis(raw: unknown): ContentPageAnalysis {
  if (!raw || typeof raw !== "object") {
    return {
      isContentPage: false,
      confidence: 0,
      pageTitle: "",
      mainTopics: [],
      linkedContentUrls: [],
      isPartOfSeries: false,
      seriesPosition: null,
      nextInSeries: null,
      prevInSeries: null,
    };
  }
  const o = raw as Record<string, unknown>;
  return {
    isContentPage: o.isContentPage === true,
    confidence: typeof o.confidence === "number" ? o.confidence : 0,
    pageTitle: typeof o.pageTitle === "string" ? o.pageTitle : "",
    mainTopics: Array.isArray(o.mainTopics) ? o.mainTopics.filter((t): t is string => typeof t === "string") : [],
    linkedContentUrls: Array.isArray(o.linkedContentUrls)
      ? o.linkedContentUrls.filter((u): u is string => typeof u === "string")
      : [],
    isPartOfSeries: o.isPartOfSeries === true,
    seriesPosition: typeof o.seriesPosition === "number" ? o.seriesPosition : null,
    nextInSeries: typeof o.nextInSeries === "string" ? o.nextInSeries : null,
    prevInSeries: typeof o.prevInSeries === "string" ? o.prevInSeries : null,
  };
}

function normalizeCourseStructure(raw: unknown, contentUrls: string[]): CourseStructure {
  const urlSet = new Set(contentUrls);
  if (!raw || typeof raw !== "object") {
    return {
      title: "Course",
      description: "",
      domains: [],
    };
  }
  const o = raw as Record<string, unknown>;
  const domains = Array.isArray(o.domains)
    ? (o.domains as unknown[]).map((d) => {
        const d2 = d as Record<string, unknown>;
        const topics = Array.isArray(d2.topics)
          ? (d2.topics as unknown[]).map((t) => {
              const t2 = t as Record<string, unknown>;
              const sourceUrls = Array.isArray(t2.sourceUrls)
                ? (t2.sourceUrls as string[]).filter((u) => urlSet.has(u))
                : [];
              return {
                id: typeof t2.id === "string" ? t2.id : "",
                name: typeof t2.name === "string" ? t2.name : "",
                subtopics: Array.isArray(t2.subtopics)
                  ? (t2.subtopics as unknown[]).filter((s): s is string => typeof s === "string")
                  : [],
                sourceUrls,
              };
            })
          : [];
        return {
          id: typeof d2.id === "string" ? d2.id : "",
          name: typeof d2.name === "string" ? d2.name : "",
          weight: typeof d2.weight === "string" ? d2.weight : null,
          topics,
        };
      })
    : [];
  return {
    title: typeof o.title === "string" ? o.title : "Course",
    description: typeof o.description === "string" ? o.description : "",
    domains,
  };
}

export async function discoverAllContent(
  seedUrl: string,
  initialAnalysis: PageAnalysis,
  llm: LLMProvider,
  options?: {
    onProgress?: (message: string, current: number, total: number) => void;
    seedHtml?: string; // Optional: reuse already-fetched seed HTML
  }
): Promise<ContentDiscovery> {
  const visited = new Set<string>();
  const contentPages: PageSummary[] = [];
  const urlQueue: string[] = [];
  const priorityQueue: string[] = []; // High-priority URLs (study guides, learning paths)
  const config = getProviderConfig(initialAnalysis.provider);

  // Microsoft Learn-specific: Extract exam code and build priority URLs
  if (initialAnalysis.provider === "microsoft-learn" && options?.seedHtml) {
    const examCode = extractMicrosoftExamCode(options.seedHtml, seedUrl);
    const certSlug = extractMicrosoftCertSlug(seedUrl);
    const priorityUrls = buildMicrosoftPriorityUrls(examCode, certSlug, options.seedHtml, seedUrl);

    // Add priority URLs first (study guide, learning paths)
    for (const pUrl of priorityUrls) {
      if (!isMicrosoftPolicyPage(pUrl)) {
        priorityQueue.push(pUrl);
      }
    }

    options?.onProgress?.(`Found exam ${examCode || 'unknown'}, ${priorityQueue.length} priority URLs`, 0, MAX_PAGES);
  }

  // Always start with the seed URL itself - it likely has content
  urlQueue.push(seedUrl);

  // Add URLs from analysis (filter out policy pages for Microsoft Learn)
  if (initialAnalysis.syllabusUrl && !isMicrosoftPolicyPage(initialAnalysis.syllabusUrl)) {
    urlQueue.push(initialAnalysis.syllabusUrl);
  }
  if (initialAnalysis.moduleListUrl && !isMicrosoftPolicyPage(initialAnalysis.moduleListUrl)) {
    urlQueue.push(initialAnalysis.moduleListUrl);
  }
  if (initialAnalysis.tocUrl && !isMicrosoftPolicyPage(initialAnalysis.tocUrl)) {
    urlQueue.push(initialAnalysis.tocUrl);
  }

  // Filter potential content URLs
  const filteredContentUrls = initialAnalysis.potentialContentUrls.filter(u => !isMicrosoftPolicyPage(u));
  urlQueue.push(...filteredContentUrls);

  let pagesFetched = 0;
  let pagesSkipped = 0;

  // Process priority queue first (study guides, learning paths), then regular queue
  while ((priorityQueue.length > 0 || urlQueue.length > 0) && contentPages.length < MAX_PAGES) {
    // Take from priority queue first, then regular queue
    const url = priorityQueue.length > 0 ? priorityQueue.shift()! : urlQueue.shift()!;
    const norm = normalizeUrl(url);

    if (visited.has(norm)) continue;
    visited.add(norm);

    // For seed URL, always process it (don't filter)
    const isSeedUrl = normalizeUrl(url) === normalizeUrl(seedUrl);
    const isPriorityUrl = priorityQueue.length === 0 && pagesFetched < 5; // First few are priority

    // Microsoft Learn: Extra validation to exclude policy pages
    if (initialAnalysis.provider === "microsoft-learn" && isMicrosoftPolicyPage(url)) {
      pagesSkipped++;
      continue;
    }

    if (!isSeedUrl && !isPriorityUrl) {
      if (config.isExcludedUrl(url)) {
        pagesSkipped++;
        continue;
      }
      // Be more permissive: if not explicitly excluded, try it
      // Only skip if it matches none of the content patterns AND is not from analysis
      const fromAnalysis = url === initialAnalysis.syllabusUrl ||
                          url === initialAnalysis.moduleListUrl ||
                          url === initialAnalysis.tocUrl ||
                          filteredContentUrls.includes(url);
      if (!config.isContentUrl(url) && !fromAnalysis) {
        pagesSkipped++;
        continue;
      }
    }

    await sleep(RATE_LIMIT_MS);
    const fetchResult = await fetchPage(url);
    pagesFetched++;

    options?.onProgress?.(`Discovered ${contentPages.length} content pages, checking next...`, contentPages.length, MAX_PAGES);

    if (!fetchResult.success || !fetchResult.html) continue;

    const prompt = buildAnalyzeContentPagePrompt(url, fetchResult.html);
    const rawResponse = await llm.complete(prompt, { maxTokens: 2048 });
    const parsed = robustJsonParse(rawResponse);
    const pageInfo = normalizeContentPageAnalysis(parsed);

    // For seed URL, always include it if it has any educational content
    if (pageInfo.isContentPage || (isSeedUrl && pageInfo.confidence > 0.3)) {
      contentPages.push({
        url,
        pageTitle: pageInfo.pageTitle || initialAnalysis.title || undefined,
        mainTopics: pageInfo.mainTopics.length > 0 ? pageInfo.mainTopics : undefined,
      });
    }

    for (const newUrl of pageInfo.linkedContentUrls) {
      try {
        const u = new URL(newUrl);
        const base = new URL(seedUrl);
        if (u.origin !== base.origin) continue;

        // Microsoft Learn: Skip policy pages
        if (initialAnalysis.provider === "microsoft-learn" && isMicrosoftPolicyPage(newUrl)) {
          continue;
        }
      } catch {
        continue;
      }
      const newNorm = normalizeUrl(newUrl);
      if (!visited.has(newNorm)) {
        // Prioritize training modules and study guides
        if (/\/training\/modules\/|\/study-guides\//i.test(newUrl)) {
          priorityQueue.push(newUrl);
        } else {
          urlQueue.push(newUrl);
        }
      }
    }
  }

  // Fallback: if no content pages found, use the seed URL with visible structure
  if (contentPages.length === 0 && initialAnalysis.visibleStructure) {
    contentPages.push({
      url: seedUrl,
      pageTitle: initialAnalysis.title,
      mainTopics: initialAnalysis.visibleStructure.domains.map(d => d.name),
    });
  }

  const contentUrls = contentPages.map((p) => p.url);

  // If still no content, throw an error instead of generating empty course
  if (contentUrls.length === 0) {
    throw new Error(
      `No content pages found. The page at ${seedUrl} may not contain course content, ` +
      `or the content is behind authentication. Try a different URL or check if login is required.`
    );
  }

  const organizePrompt = buildOrganizeStructurePrompt(contentPages, initialAnalysis);
  const organizeResponse = await llm.complete(organizePrompt, { maxTokens: 4096 });
  const structureParsed = robustJsonParse(organizeResponse);
  const structure = normalizeCourseStructure(structureParsed, contentUrls);

  return {
    allContentUrls: contentUrls,
    structure,
    metadata: {
      totalPages: contentUrls.length,
      provider: initialAnalysis.provider,
      lastUpdated: new Date().toISOString(),
    },
  };
}
