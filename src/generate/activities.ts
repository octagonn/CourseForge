import type { Vault } from "obsidian";
import type { Chunk } from "../chunking/chunker";
import type { LLMProvider } from "./provider";
import { loadChunks } from "./syllabus";
import { sanitizePathSegment } from "../commands/createCourse";

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
}

function citationLine(chunk: Chunk): string {
  const headingSlug = chunk.headingPath.replace(/\s*>\s*/g, " ");
  return `[[Sources/${chunk.sourceId}#${headingSlug}]] (chunk: ${chunk.chunkId})`;
}

export async function generateActivities(
  vault: Vault,
  courseRoot: string,
  moduleId: string,
  moduleTitle: string,
  chunkIds: string[],
  llm: LLMProvider
): Promise<string> {
  const allChunks = await loadChunks(vault, courseRoot);
  const chunks = allChunks.filter((c) => chunkIds.includes(c.chunkId));
  if (chunks.length === 0) throw new Error("No chunks found for this module.");

  const chunkBlocks = chunks
    .map(
      (c) =>
        `[chunkId: ${c.chunkId} | sourceId: ${c.sourceId} | headingPath: ${c.headingPath}]\n${c.text}`
    )
    .join("\n\n---\n\n");

  const citationList = chunks.map(citationLine).join("\n");

  const prompt = `You are writing activity exercises for a certification course in Obsidian. Use ONLY the chunks below. Create 3-6 activities. Activity types: active recall (short answer), teach-back (2-3 sentences), scenario MCQ (exam style), "spot the mistake", mini checklist (do/don't). Each activity must be grounded in the chunks.

Format for Obsidian: use Markdown, and where helpful add Obsidian callouts (> [!question], > [!example]) for prompts and > [!answer] or collapsible sections for answer space. Make it interactive and easy to study.

At the end list citations in this format, one per line:
Citations: [[Sources/<sourceId>#<headingPath>]] (chunk: <chunkId>)

Chunks for this module:
${chunkBlocks}

Write activities for module "${moduleId} - ${moduleTitle}". Use headings like ## Activity 1: <type>, ## Activity 2: ... Include clear instructions and space for answers. At the end add "## Citations" with the citation lines (exact format above).`;

  const body = await llm.complete(prompt, { maxTokens: 4096 });
  const citationsSection = `\n## Citations\n\n${citationList}`;
  const content = body.includes("## Citations") ? body : body + citationsSection;

  const path = joinPath(courseRoot, "Modules", `${moduleId}a - ${sanitizePathSegment(moduleTitle)} - Activities.md`);
  await vault.adapter.write(path, content);
  return path;
}
