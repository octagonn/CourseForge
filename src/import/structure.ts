/**
 * Phase 4: Plan vault structure from syllabus (spec §4.1).
 */
import type { LLMProvider } from "../generate/provider";
import type { FullSyllabus } from "../types/syllabus";
import type { VaultStructure, VaultNote } from "../types/vault";
import { robustJsonParse } from "../utils/json";
import { sanitizeFolderPath } from "../utils/sanitize";
import { buildPlanStructurePrompt } from "../prompts/plan-structure";

function normalizeVaultStructure(raw: unknown, defaultRoot: string): VaultStructure {
  if (!raw || typeof raw !== "object") {
    return {
      rootFolder: defaultRoot,
      folders: [],
      notes: [],
      moc: { path: `${defaultRoot}/00 - Overview.md`, sections: [] },
    };
  }
  const o = raw as Record<string, unknown>;
  const rootFolder = typeof o.rootFolder === "string" ? sanitizeFolderPath(o.rootFolder) : defaultRoot;
  const folders = Array.isArray(o.folders)
    ? (o.folders as unknown[]).map((f) => {
        const f2 = f as Record<string, unknown>;
        return {
          path: typeof f2.path === "string" ? sanitizeFolderPath(f2.path) : "",
          purpose: typeof f2.purpose === "string" ? f2.purpose : "",
        };
      })
    : [];
  const notes = Array.isArray(o.notes)
    ? (o.notes as unknown[]).map((n) => {
        const n2 = n as Record<string, unknown>;
        return {
          path: typeof n2.path === "string" ? n2.path : "",
          title: typeof n2.title === "string" ? n2.title : "",
          noteType: (n2.noteType as VaultNote["noteType"]) ?? "lesson",
          topicIds: Array.isArray(n2.topicIds) ? (n2.topicIds as string[]) : [],
          sourceUrls: Array.isArray(n2.sourceUrls) ? (n2.sourceUrls as string[]) : [],
          previousNote: typeof n2.previousNote === "string" ? n2.previousNote : null,
          nextNote: typeof n2.nextNote === "string" ? n2.nextNote : null,
        };
      })
    : [];
  const moc = o.moc && typeof o.moc === "object"
    ? (() => {
        const m = o.moc as Record<string, unknown>;
        return {
          path: typeof m.path === "string" ? m.path : `${rootFolder}/00 - Overview.md`,
          sections: Array.isArray(m.sections)
            ? (m.sections as unknown[]).map((s) => {
                const s2 = s as Record<string, unknown>;
                return {
                  heading: typeof s2.heading === "string" ? s2.heading : "",
                  noteLinks: Array.isArray(s2.noteLinks) ? (s2.noteLinks as string[]) : [],
                };
              })
            : [],
        };
      })()
    : { path: `${rootFolder}/00 - Overview.md`, sections: [] };

  return { rootFolder, folders, notes, moc };
}

export async function planVaultStructure(
  syllabus: FullSyllabus,
  llm: LLMProvider
): Promise<VaultStructure> {
  const defaultRoot = syllabus.title.replace(/[<>:"/\\|?*]/g, "-").replace(/\s+/g, "-").slice(0, 80) || "Course";
  const prompt = buildPlanStructurePrompt(syllabus);
  const rawResponse = await llm.complete(prompt, { maxTokens: 8192 });
  const parsed = robustJsonParse(rawResponse);
  const structure = normalizeVaultStructure(parsed, defaultRoot);

  // Ensure we have at least an overview note
  const hasOverview = structure.notes.some(n => n.noteType === "overview");
  if (!hasOverview) {
    structure.notes.unshift({
      path: `${structure.rootFolder}/00 - Overview.md`,
      title: syllabus.title || "Course Overview",
      noteType: "overview",
      topicIds: [],
      sourceUrls: [],
      previousNote: null,
      nextNote: structure.notes[0]?.path || null,
    });
  }

  // Ensure we have at least one lesson note if syllabus has content
  const hasLessons = structure.notes.some(n => n.noteType === "lesson");
  if (!hasLessons && syllabus.domains.length > 0) {
    // Create lesson notes from syllabus topics
    let noteIndex = 1;
    for (const domain of syllabus.domains) {
      for (const topic of domain.topics) {
        const sourceUrls = topic.relevantSources.map(s => s.url);
        structure.notes.push({
          path: `${structure.rootFolder}/${domain.id} - ${sanitizeFolderPath(domain.name)}/${topic.id} - ${sanitizeFolderPath(topic.name)}.md`,
          title: topic.name,
          noteType: "lesson",
          topicIds: [topic.id],
          sourceUrls,
          previousNote: structure.notes[noteIndex - 1]?.path || null,
          nextNote: null,
        });
        // Update previous note's nextNote
        if (noteIndex > 0 && structure.notes[noteIndex - 1]) {
          structure.notes[noteIndex - 1].nextNote = structure.notes[noteIndex].path;
        }
        noteIndex++;
      }
    }
  }

  // Update overview's nextNote if we added lessons
  const overviewNote = structure.notes.find(n => n.noteType === "overview");
  const firstLesson = structure.notes.find(n => n.noteType === "lesson");
  if (overviewNote && firstLesson && !overviewNote.nextNote) {
    overviewNote.nextNote = firstLesson.path;
  }

  return structure;
}
