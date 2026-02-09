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

export async function generateLesson(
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

  const prompt = `You are writing a lesson note for a certification course in Obsidian. Use ONLY the chunks below. Do not invent content. Every section must be grounded in the chunks.

Format the output for Obsidian: use standard Markdown, and where helpful add:
- Mermaid diagrams (e.g. flowchart, sequenceDiagram) to illustrate concepts or processes
- Obsidian callouts: > [!note], > [!tip], > [!warning], > [!example] for key points
- Bullet lists and numbered steps for clarity
- Clear ## and ### headings so the note is easy to scan and study

At the end list citations in this exact format, one per line:
Citations: [[Sources/<sourceId>#<headingPath>]] (chunk: <chunkId>)

Chunks for this module:
${chunkBlocks}

Write a concise, interactive lesson note for module "${moduleId} - ${moduleTitle}". Structure: ## Overview, ## Key concepts (with callouts or mermaid where useful), ## Summary. At the end add "## Citations" with the citation lines (exact format above, actual sourceId, headingPath, chunkId from the chunks).`;

  const body = await llm.complete(prompt, { maxTokens: 4096 });
  const citationsSection = `\n## Citations\n\n${citationList}`;
  const content = body.includes("## Citations") ? body : body + citationsSection;

  const path = joinPath(courseRoot, "Modules", `${moduleId} - ${sanitizePathSegment(moduleTitle)}.md`);
  await vault.adapter.write(path, content);
  return path;
}
