/**
 * Prompt for Phase 5: generate a single note (spec §5.1).
 */
import type { VaultNote } from "../types/vault";

export function buildGenerateNotePrompt(
  courseTitle: string,
  note: VaultNote,
  sourceContent: Array<{ url: string; title: string; content: string }>,
  domainName: string,
  weight: string | null,
  previousNote: string | null,
  nextNote: string | null
): string {
  const sourceBlock = sourceContent
    .map((s) => `### ${s.title}\nSource: ${s.url}\n\n${s.content}`)
    .join("\n\n---\n\n");
  const maxSourceLen = 25000;
  const truncated =
    sourceBlock.length > maxSourceLen ? sourceBlock.slice(0, maxSourceLen) + "\n\n[Content truncated...]" : sourceBlock;

  return `Generate an Obsidian study note in Markdown.

## Context
Course: ${courseTitle}
Note Title: ${note.title}
Topics (from syllabus): ${note.topicIds.join(", ")}

## Source Material
${truncated}

## Requirements

Structure your response as:

# ${note.title}

> [!info] Section
> Part of **${domainName}** ${weight ? `(${weight})` : ""} — [[00 - Overview|Back to Overview]]

---

## [Main Concept 1]
(Explanation with specifics - names, settings, configurations)

### [Subconcept if needed]
(Details, comparisons, examples)

---

## [Main Concept 2]
(Continue pattern)

---

## Quick Review Checklist
- [ ] I understand [concept 1]
- [ ] I can explain [concept 2]

---

**Previous:** ${previousNote ? `[[${previousNote}]]` : "—"}
**Next:** ${nextNote ? `[[${nextNote}]]` : "—"}

Use Obsidian callouts: > [!tip], > [!warning], > [!info], > [!example]
Use tables for comparisons. Use Mermaid diagrams for flows or architecture when helpful.
Be specific; no fluff. Return only the markdown note, no explanation.`;
}
