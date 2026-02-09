/**
 * Prompt for Phase 1: analyze seed page (spec §1.2).
 */
export function buildAnalyzePagePrompt(url: string, html: string): string {
  // Limit HTML to ~30K chars to stay within token limits (especially for Groq)
  const truncated = html.length > 30000 ? html.slice(0, 30000) + "\n\n[Content truncated...]" : html;
  return `You are analyzing a course/certification webpage to find ACTUAL EDUCATIONAL CONTENT.

URL: ${url}

Analyze the HTML and return a JSON object with:

1. **pageType**: What kind of educational content is this?
   - "certification" = Professional certification (Azure, AWS, Google Cloud, etc.)
   - "course" = Structured course with modules/lessons
   - "learning-path" = Collection of courses/modules
   - "tutorial" = Single tutorial or guide
   - "documentation" = Reference documentation
   - "unknown" = Can't determine

2. **title**: The course/certification name

3. **provider**: The platform hosting this content
   - "microsoft-learn" = Microsoft Learn, MS Docs
   - "coursera", "udemy", "youtube", "generic"

4. **syllabusUrl**: URL to the detailed curriculum/skills measured page (if linked)
   - For Microsoft certs: Look for "/credentials/certifications/resources/study-guides/{exam-code}" links
   - Look for "Study guide", "Skills measured", "Exam outline" links
   - For courses, look for "Curriculum", "Syllabus", "Course content" links

5. **moduleListUrl**: URL to a page listing all modules/units
   - For Microsoft certs: Look for /training/paths/ or learning path links
   - Look for "Explore training", "Learning path", "All modules" links

6. **tocUrl**: Table of contents page if different from above

7. **visibleStructure**: If the page shows course structure directly:
   - domains: Main sections/domains with names, weights, descriptions
   - moduleCount: Total number of modules/lessons if stated
   - estimatedDuration: Total time to complete if stated

8. **pagination**: If this content spans multiple pages:
   - hasMultiplePages: true/false
   - nextPageUrl: Direct link to page 2
   - totalPages: If visible (e.g., "Page 1 of 5")
   - pagePattern: URL pattern for pagination

9. **potentialContentUrls**: Extract URLs to ACTUAL EDUCATIONAL CONTENT:

   INCLUDE (these have real learning content):
   - /training/modules/... (training modules)
   - /training/paths/... (learning paths)
   - /credentials/certifications/resources/study-guides/... (study guides)
   - Tutorial and documentation pages with technical content

   EXCLUDE (these are NOT educational content - NEVER include these):
   - /credentials/certifications/accommodations (exam policy page)
   - /credentials/certifications/college-credit (academic credit policy)
   - /credentials/certifications/renew (renewal policy)
   - /credentials/certifications/support (support page)
   - /help/, /faq/, /support/ (help pages)
   - URLs about exam registration, vouchers, scheduling, policies
   - Login, signup, profile, account pages
   - Any URL about HOW TO TAKE the exam (logistics) rather than WHAT TO LEARN

IMPORTANT:
- Return ONLY valid JSON, no explanation
- All URLs must be absolute (include domain)
- If unsure about a field, use null
- For Microsoft certifications, the STUDY GUIDE and LEARNING PATH are the most valuable URLs to find

HTML Content:
${truncated}`;
}
