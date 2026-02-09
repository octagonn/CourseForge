/**
 * Prompt for Phase 3: compile full syllabus (spec §3.1).
 */
export interface PageSummaryForSyllabus {
  url: string;
  title: string;
  summary: string;
}

export function buildCompileSyllabusPrompt(
  pageSummaries: PageSummaryForSyllabus[],
  title: string,
  provider: string
): string {
  const block = pageSummaries
    .map((p) => `URL: ${p.url}\nTitle: ${p.title}\nContent summary:\n${p.summary}`)
    .join("\n\n---\n\n");

  return `You have fetched ${pageSummaries.length} pages from a course/certification.
Compile them into a structured syllabus.

Course Title: ${title}
Provider: ${provider}

Pages fetched (with titles and content summaries):

${block}

---

Create a comprehensive syllabus that:
1. Organizes content into logical domains/sections
2. Within each domain, lists specific topics
3. For each topic, lists subtopics/skills to learn
4. Maps which source URLs are relevant to each topic

Return JSON only:
{
  "title": "Full course title",
  "description": "One paragraph course description",
  "totalDuration": "X hours" or null,
  "domains": [
    {
      "id": "01",
      "name": "Domain Name",
      "weight": "15-20%" or null,
      "description": "What this domain covers",
      "topics": [
        {
          "id": "1.1",
          "name": "Topic Name",
          "description": "Brief description",
          "subtopics": ["Specific skill 1", "Specific skill 2"],
          "relevantSources": [
            { "url": "https://...", "title": "Page title", "relevance": "primary" }
          ]
        }
      ]
    }
  ]
}

IMPORTANT:
- Every topic must have at least one relevant source URL from the list above
- IDs: domain "01", "02"; topics "1.1", "1.2", "2.1"
- Subtopics should be specific, actionable learning objectives
- If the content uses different terminology (units, chapters, modules, learning paths, sections), map them to domains and topics
- For certifications: domains = exam sections/areas, topics = skills measured
- For courses: domains = major sections, topics = individual lessons/modules
- Even if there's only one page, extract ALL topics mentioned and create a proper structure
- ALWAYS create at least one domain with at least one topic from the content`;
}
