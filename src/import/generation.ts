/**
 * Phase 5: Generate note content (spec §5.1, §5.2).
 */
import type { LLMProvider } from "../generate/provider";
import type { FullSyllabus } from "../types/syllabus";
import type { VaultStructure, VaultNote } from "../types/vault";
import { fetchPage } from "../utils/fetch";
import { sleep } from "../utils/rate-limiter";
import { parseContent } from "../ingest/parser";
import { buildGenerateNotePrompt } from "../prompts/generate-note";
import { buildGenerateOverviewPrompt } from "../prompts/generate-overview";

const RATE_LIMIT_MS = 200;
const MAX_CONTENT_CHARS = 15000; // Reduced to stay within Groq token limits

export async function generateAllNotes(
  syllabus: FullSyllabus,
  structure: VaultStructure,
  llm: LLMProvider,
  options?: {
    onProgress?: (message: string, current: number, total: number) => void;
  }
): Promise<Map<string, string>> {
  const output = new Map<string, string>();

  const allSourceUrls = new Set<string>();
  for (const note of structure.notes) {
    for (const url of note.sourceUrls) allSourceUrls.add(url);
  }

  const urlToContent = new Map<string, { title: string; content: string }>();
  const urls = [...allSourceUrls];
  for (let i = 0; i < urls.length; i++) {
    options?.onProgress?.(`Loading content ${i + 1}/${urls.length}...`, i + 1, urls.length);
    await sleep(RATE_LIMIT_MS);
    const result = await fetchPage(urls[i]);
    if (!result.success || !result.html) continue;
    const { title, text } = parseContent(result.html, true);
    const content = text.length > MAX_CONTENT_CHARS ? text.slice(0, MAX_CONTENT_CHARS) + "..." : text;
    urlToContent.set(urls[i], { title, content });
  }

  const overviewNote = structure.notes.find((n) => n.noteType === "overview");
  if (overviewNote) {
    options?.onProgress?.("Generating overview...", 0, structure.notes.length);
    const overviewPrompt = buildGenerateOverviewPrompt(syllabus, structure);
    const overviewContent = await llm.complete(overviewPrompt, { maxTokens: 4096 });
    output.set(overviewNote.path, overviewContent.trim());
  }

  const lessonNotes = structure.notes.filter((n) => n.noteType !== "overview");
  const domainById = new Map(syllabus.domains.map((d) => [d.id, d]));

  for (let i = 0; i < lessonNotes.length; i++) {
    const note = lessonNotes[i];
    options?.onProgress?.(`Generating note ${i + 1}/${lessonNotes.length}: ${note.title}...`, i + 1, lessonNotes.length);

    const sourceContent = note.sourceUrls
      .map((url) => {
        const c = urlToContent.get(url);
        return c ? { url, title: c.title, content: c.content } : null;
      })
      .filter((c): c is { url: string; title: string; content: string } => c != null);

    const domainId = note.topicIds[0]?.split(".")[0];
    const domain = domainId ? domainById.get(domainId) : null;
    const domainName = domain?.name ?? "Course";
    const weight = domain?.weight ?? null;

    const previousNote = note.previousNote ? note.previousNote.replace(/^.*\//, "").replace(/\.md$/, "") : null;
    const nextNote = note.nextNote ? note.nextNote.replace(/^.*\//, "").replace(/\.md$/, "") : null;

    const prompt = buildGenerateNotePrompt(
      syllabus.title,
      note,
      sourceContent,
      domainName,
      weight,
      previousNote,
      nextNote
    );
    const content = await llm.complete(prompt, { maxTokens: 4096 });
    output.set(note.path, content.trim());
  }

  return output;
}
