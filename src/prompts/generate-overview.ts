/**
 * Prompt for Phase 5: generate overview/MOC note (spec §5.2).
 */
import type { FullSyllabus } from "../types/syllabus";
import type { VaultStructure } from "../types/vault";

export function buildGenerateOverviewPrompt(
  syllabus: FullSyllabus,
  structure: VaultStructure
): string {
  const hasDomains = syllabus.domains.length > 0;
  const domainTable = hasDomains
    ? syllabus.domains
        .map(
          (d) =>
            `| ${d.name} | ${d.weight ?? "—"} | ${d.topics.map((t) => t.name).join(", ")} |`
        )
        .join("\n")
    : "| Course Content | — | See notes below |";

  const lessonNotes = structure.notes.filter((n) => n.noteType === "lesson");
  const checklistItems = lessonNotes.length > 0
    ? lessonNotes.map((n) => `- [ ] [[${n.title}]]`).join("\n")
    : "- [ ] Review course materials";

  return `Generate the Map of Content (overview) note for this course in Markdown.

Course: ${syllabus.title || "Course"}
Description: ${syllabus.description || "A comprehensive course covering the topics below."}
Duration: ${syllabus.totalDuration ?? "—"}
Domains: ${syllabus.domains.length}
Topics: ${syllabus.domains.reduce((acc, d) => acc + d.topics.length, 0)}

## Content Structure
| Domain | Weight | Topics |
|--------|--------|--------|
${domainTable}

## Lesson Notes
${checklistItems}

---

Create an engaging overview note with these REQUIRED sections:

1. **Title**: # ${syllabus.title || "Course Overview"}
2. **"Course at a Glance" callout**: Use > [!info] with key stats
3. **"What This Covers"**: 1-2 paragraphs summarizing the course/certification
4. **"Domain / Section Breakdown"**: Table with domains and weights (use data above)
5. **"Study Checklist"**: Use the lesson notes list above as [[wiki links]] with checkboxes
6. **"Tips"**: 2-3 callouts with study advice (> [!tip], > [!warning])
7. **"Resources"**: Links to official documentation (use real URLs if you know them)

IMPORTANT:
- Use the ACTUAL data provided above, not placeholders
- Every lesson note should appear in the checklist as a [[wiki link]]
- If there's only one domain, that's fine - include it
- Return ONLY the markdown content, no explanation`;
}
