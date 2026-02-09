/**
 * Prompt for Phase 2: organize discovered URLs into CourseStructure (spec §2.1).
 */
import type { PageAnalysis } from "../types/import";

export interface PageSummary {
  url: string;
  pageTitle?: string;
  mainTopics?: string[];
}

export function buildOrganizeStructurePrompt(
  pageSummaries: PageSummary[],
  initialAnalysis: PageAnalysis
): string {
  const lines = pageSummaries.map((p) => {
    const topics = p.mainTopics?.length ? ` | Topics: ${p.mainTopics.join(", ")}` : "";
    return `- ${p.url}${p.pageTitle ? ` | Title: ${p.pageTitle}` : ""}${topics}`;
  });
  return `Organize these course content pages into a structured outline.

Course title from seed: ${initialAnalysis.title}
Provider: ${initialAnalysis.provider}

Pages (URL, optional title and topics):
${lines.join("\n")}

Return JSON only:
{
  "title": "Course title",
  "description": "One sentence description",
  "domains": [
    {
      "id": "01",
      "name": "Domain name",
      "weight": "15-20%" or null,
      "topics": [
        {
          "id": "1.1",
          "name": "Topic name",
          "subtopics": ["subtopic 1", "subtopic 2"],
          "sourceUrls": ["https://...", "https://..."]
        }
      ]
    }
  ]
}

Rules:
- Every sourceUrls array must only contain URLs from the list above
- Domain ids: "01", "02", ... Topic ids: "1.1", "1.2", "2.1", ...
- Include every page URL in at least one topic's sourceUrls
- Group by logical domain/section (e.g. exam domains for certifications)`;
}
