/**
 * Prompt for Phase 4: plan vault structure (spec §4.1).
 */
import type { FullSyllabus } from "../types/syllabus";

export function buildPlanStructurePrompt(syllabus: FullSyllabus): string {
  const syllabusJson = JSON.stringify(syllabus, null, 2);
  return `Plan an Obsidian vault structure for this course.

Syllabus:
${syllabusJson}

Create a folder and file structure that:
1. Has a root folder named after the course (sanitize: no special chars)
2. Organizes content into domain subfolders
3. Creates individual notes for each topic
4. Includes a Map of Content (overview) note at 00 - Overview.md
5. Maintains logical navigation flow (previousNote, nextNote)

Guidelines:
- Root folder: use course title, replace spaces with hyphens
- Folder names: "01 - Domain Name", "02 - Domain Name"
- Note names: "1.1 - Topic Name.md", "1.2 - Topic Name.md"
- Keep filenames short; use hyphens
- One note per topic
- Overview note: path rootFolder + "/00 - Overview.md"

Return JSON only:
{
  "rootFolder": "AZ-500-Azure-Security-Engineer",
  "folders": [
    { "path": "AZ-500-Azure-Security-Engineer/01 - Identity and Access", "purpose": "Domain 1" }
  ],
  "notes": [
    {
      "path": "AZ-500-Azure-Security-Engineer/00 - Overview.md",
      "title": "Overview",
      "noteType": "overview",
      "topicIds": [],
      "sourceUrls": [],
      "previousNote": null,
      "nextNote": "AZ-500-Azure-Security-Engineer/01 - Identity and Access/1.1 - RBAC.md"
    },
    {
      "path": "AZ-500-Azure-Security-Engineer/01 - Identity and Access/1.1 - RBAC.md",
      "title": "Manage Azure RBAC",
      "noteType": "lesson",
      "topicIds": ["1.1"],
      "sourceUrls": ["https://..."],
      "previousNote": "...",
      "nextNote": "..."
    }
  ],
  "moc": {
    "path": "AZ-500-Azure-Security-Engineer/00 - Overview.md",
    "sections": [
      { "heading": "Domain 1 - Identity and Access (15-20%)", "noteLinks": ["[[1.1 - RBAC]]", "[[1.2 - PIM]]"] }
    ]
  }
}`;
}
