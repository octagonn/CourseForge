/**
 * Phase 1: Fetch seed and AI analyze page (spec §1.1, §1.2).
 */
import type { LLMProvider } from "../generate/provider";
import type { PageAnalysis } from "../types/import";
import { fetchPage } from "../utils/fetch";
import { robustJsonParse } from "../utils/json";
import { buildAnalyzePagePrompt } from "../prompts/analyze-page";

const DEFAULT_PAGE_ANALYSIS: PageAnalysis = {
  pageType: "unknown",
  title: "Course",
  provider: "generic",
  syllabusUrl: null,
  moduleListUrl: null,
  tocUrl: null,
  visibleStructure: null,
  pagination: { hasMultiplePages: false, nextPageUrl: null, totalPages: null, pagePattern: null },
  potentialContentUrls: [],
};

function normalizePageAnalysis(raw: unknown): PageAnalysis {
  if (!raw || typeof raw !== "object") return DEFAULT_PAGE_ANALYSIS;
  const o = raw as Record<string, unknown>;
  return {
    pageType: (o.pageType as PageAnalysis["pageType"]) ?? "unknown",
    title: typeof o.title === "string" ? o.title : "Course",
    provider: (o.provider as PageAnalysis["provider"]) ?? "generic",
    syllabusUrl: typeof o.syllabusUrl === "string" ? o.syllabusUrl : null,
    moduleListUrl: typeof o.moduleListUrl === "string" ? o.moduleListUrl : null,
    tocUrl: typeof o.tocUrl === "string" ? o.tocUrl : null,
    visibleStructure: normalizeVisibleStructure(o.visibleStructure),
    pagination: normalizePagination(o.pagination),
    potentialContentUrls: Array.isArray(o.potentialContentUrls)
      ? o.potentialContentUrls.filter((u): u is string => typeof u === "string")
      : [],
  };
}

function normalizeVisibleStructure(v: unknown): PageAnalysis["visibleStructure"] {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const domains = Array.isArray(o.domains)
    ? (o.domains as unknown[]).map((d) => {
        const d2 = d as Record<string, unknown>;
        return {
          name: typeof d2.name === "string" ? d2.name : "",
          weight: typeof d2.weight === "string" ? d2.weight : null,
          description: typeof d2.description === "string" ? d2.description : null,
        };
      })
    : [];
  return {
    domains,
    moduleCount: typeof o.moduleCount === "number" ? o.moduleCount : null,
    estimatedDuration: typeof o.estimatedDuration === "string" ? o.estimatedDuration : null,
  };
}

function normalizePagination(p: unknown): PageAnalysis["pagination"] {
  if (!p || typeof p !== "object") {
    return { hasMultiplePages: false, nextPageUrl: null, totalPages: null, pagePattern: null };
  }
  const o = p as Record<string, unknown>;
  return {
    hasMultiplePages: o.hasMultiplePages === true,
    nextPageUrl: typeof o.nextPageUrl === "string" ? o.nextPageUrl : null,
    totalPages: typeof o.totalPages === "number" ? o.totalPages : null,
    pagePattern: typeof o.pagePattern === "string" ? o.pagePattern : null,
  };
}

export interface FetchAndAnalyzeSeedResult {
  success: boolean;
  analysis?: PageAnalysis;
  html?: string;
  finalUrl?: string;
  error?: string;
}

/**
 * Fetch the seed URL and run AI analysis to get page type, provider, and content URLs.
 */
export async function fetchAndAnalyzeSeed(
  url: string,
  llm: LLMProvider
): Promise<FetchAndAnalyzeSeedResult> {
  const fetchResult = await fetchPage(url);
  if (!fetchResult.success || !fetchResult.html) {
    return { success: false, error: fetchResult.error ?? "Failed to fetch page" };
  }

  const prompt = buildAnalyzePagePrompt(fetchResult.url, fetchResult.html);
  const rawResponse = await llm.complete(prompt, { maxTokens: 4096 });
  const parsed = robustJsonParse(rawResponse);
  const analysis = normalizePageAnalysis(parsed);

  return {
    success: true,
    analysis,
    html: fetchResult.html,
    finalUrl: fetchResult.url,
  };
}
