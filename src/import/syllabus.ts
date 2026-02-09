/**
 * Phase 3: Extract full syllabus from fetched pages (spec §3.1).
 */
import type { LLMProvider } from "../generate/provider";
import type { ContentDiscovery } from "../types/import";
import type { FullSyllabus, SyllabusDomain, SyllabusTopic, RelevantSource } from "../types/syllabus";
import { fetchPage } from "../utils/fetch";
import { robustJsonParse } from "../utils/json";
import { sleep } from "../utils/rate-limiter";
import { parseContent } from "../ingest/parser";
import { buildCompileSyllabusPrompt, type PageSummaryForSyllabus } from "../prompts/compile-syllabus";

const SUMMARY_MAX_CHARS = 2500; // Reduced to stay within Groq token limits
const RATE_LIMIT_MS = 300;

function normalizeFullSyllabus(raw: unknown): FullSyllabus {
  if (!raw || typeof raw !== "object") {
    return { title: "Course", description: "", totalDuration: null, domains: [] };
  }
  const o = raw as Record<string, unknown>;
  const domains = Array.isArray(o.domains)
    ? (o.domains as unknown[]).map((d) => {
        const d2 = d as Record<string, unknown>;
        const topics = Array.isArray(d2.topics)
          ? (d2.topics as unknown[]).map((t) => {
              const t2 = t as Record<string, unknown>;
              const relevantSources: RelevantSource[] = Array.isArray(t2.relevantSources)
                ? (t2.relevantSources as unknown[]).map((r) => {
                    const r2 = r as Record<string, unknown>;
                    return {
                      url: typeof r2.url === "string" ? r2.url : "",
                      title: typeof r2.title === "string" ? r2.title : "",
                      relevance: r2.relevance === "supplementary" ? "supplementary" : "primary",
                    };
                  })
                : [];
              return {
                id: typeof t2.id === "string" ? t2.id : "",
                name: typeof t2.name === "string" ? t2.name : "",
                description: typeof t2.description === "string" ? t2.description : "",
                subtopics: Array.isArray(t2.subtopics)
                  ? (t2.subtopics as unknown[]).filter((s): s is string => typeof s === "string")
                  : [],
                relevantSources,
              } as SyllabusTopic;
            })
          : [];
        return {
          id: typeof d2.id === "string" ? d2.id : "",
          name: typeof d2.name === "string" ? d2.name : "",
          weight: typeof d2.weight === "string" ? d2.weight : null,
          description: typeof d2.description === "string" ? d2.description : "",
          topics,
        } as SyllabusDomain;
      })
    : [];
  return {
    title: typeof o.title === "string" ? o.title : "Course",
    description: typeof o.description === "string" ? o.description : "",
    totalDuration: typeof o.totalDuration === "string" ? o.totalDuration : null,
    domains,
  };
}

/**
 * Fetch content for each URL and compile into FullSyllabus via LLM.
 */
export async function compileFullSyllabus(
  discovery: ContentDiscovery,
  llm: LLMProvider,
  options?: {
    onProgress?: (message: string, current: number, total: number) => void;
  }
): Promise<FullSyllabus> {
  const summaries: PageSummaryForSyllabus[] = [];

  for (let i = 0; i < discovery.allContentUrls.length; i++) {
    const url = discovery.allContentUrls[i];
    options?.onProgress?.(`Fetching content ${i + 1}/${discovery.allContentUrls.length}...`, i + 1, discovery.allContentUrls.length);
    await sleep(RATE_LIMIT_MS);
    const result = await fetchPage(url);
    if (!result.success || !result.html) continue;
    const { title, text } = parseContent(result.html, true);
    const summary = text.slice(0, SUMMARY_MAX_CHARS) + (text.length > SUMMARY_MAX_CHARS ? "..." : "");
    summaries.push({ url, title, summary });
  }

  // If no content was fetched successfully, throw an error
  if (summaries.length === 0) {
    throw new Error(
      `Could not fetch content from any of the ${discovery.allContentUrls.length} discovered pages. ` +
      `The pages may require authentication or be blocking automated access.`
    );
  }

  const prompt = buildCompileSyllabusPrompt(
    summaries,
    discovery.structure.title,
    discovery.metadata.provider
  );
  const rawResponse = await llm.complete(prompt, { maxTokens: 8192 });
  const parsed = robustJsonParse(rawResponse);
  const syllabus = normalizeFullSyllabus(parsed);

  // Ensure we have at least one domain/topic - create from content if empty
  if (syllabus.domains.length === 0 && summaries.length > 0) {
    syllabus.domains = [{
      id: "01",
      name: syllabus.title || "Course Content",
      weight: null,
      description: syllabus.description || "Main course content",
      topics: summaries.map((s, i) => ({
        id: `1.${i + 1}`,
        name: s.title || `Section ${i + 1}`,
        description: s.summary.slice(0, 200),
        subtopics: [],
        relevantSources: [{ url: s.url, title: s.title, relevance: "primary" as const }],
      })),
    }];
  }

  return syllabus;
}
