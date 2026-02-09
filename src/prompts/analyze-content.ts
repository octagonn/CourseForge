/**
 * Prompt for Phase 2: analyze a single content page (spec §2.4).
 */
export function buildAnalyzeContentPagePrompt(url: string, html: string): string {
  // Limit HTML to ~25K chars to stay within token limits (especially for Groq)
  const truncated = html.length > 25000 ? html.slice(0, 25000) + "\n\n[Truncated...]" : html;
  return `Analyze this webpage to determine if it contains ACTUAL educational/course content.

URL: ${url}

Return JSON only, no explanation:
{
  "isContentPage": true or false,
  "confidence": 0.0 to 1.0,
  "pageTitle": "title of this page",
  "mainTopics": ["topic1", "topic2"],
  "linkedContentUrls": ["absolute URL", "..."],
  "isPartOfSeries": true or false,
  "seriesPosition": null or number,
  "nextInSeries": null or "url",
  "prevInSeries": null or "url"
}

**CRITICAL: linkedContentUrls - ONLY include URLs with ACTUAL educational content:**
INCLUDE (high priority):
- /training/modules/... (training content)
- /training/paths/... (learning paths)
- /credentials/certifications/resources/study-guides/... (study guides)
- URLs with actual technical tutorials, lessons, or learning materials

EXCLUDE (these are NOT educational content):
- /credentials/certifications/accommodations (exam policy)
- /credentials/certifications/college-credit (academic credit policy)
- /credentials/certifications/renew (renewal info)
- /credentials/certifications/support (support pages)
- /help/, /faq/, /support/ (help pages)
- Any URL about exam POLICIES, REGISTRATION, or LOGISTICS
- Login, signup, profile, account pages

**isContentPage = TRUE only if the page teaches something:**
- Technical explanations (how Azure AI works, ML concepts, etc.)
- Code examples, tutorials, or hands-on exercises
- Skills measured with detailed technical descriptions
- Learning modules with actual educational content

**isContentPage = FALSE if the page is about:**
- How to REQUEST exam accommodations
- How to GET college credit for certifications
- Exam policies, scheduling, vouchers, registration
- Support/help pages
- Marketing or promotional content without technical substance

HTML:
${truncated}`;
}
