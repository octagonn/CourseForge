import type { Vault } from "obsidian";
import type { LLMProvider } from "./provider";
import { loadChunks } from "./syllabus";

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
}

interface ModuleInfo {
  moduleId: string;
  title: string;
  chunkIds: string[];
  lessonNotePath?: string;
}

async function loadModules(vault: Vault, courseRoot: string): Promise<ModuleInfo[]> {
  const statePath = joinPath(courseRoot, "course_state.json");
  const raw = await vault.adapter.read(statePath).catch(() => "{}");
  const data = JSON.parse(raw) as { modules?: Array<{ moduleId: string; title?: string; chunkIds?: string[]; lessonNotePath?: string }> };
  return (data.modules ?? []).map((m) => ({
    moduleId: m.moduleId,
    title: m.title ?? "",
    chunkIds: m.chunkIds ?? [],
    lessonNotePath: m.lessonNotePath,
  }));
}

async function loadModuleChunkIds(vault: Vault, courseRoot: string): Promise<Map<string, string[]>> {
  const modules = await loadModules(vault, courseRoot);
  const map = new Map<string, string[]>();
  for (const m of modules) {
    map.set(m.moduleId, m.chunkIds);
  }
  return map;
}

/**
 * Load lesson note content for modules (fallback when chunks are not available).
 */
async function loadLessonContent(vault: Vault, modules: ModuleInfo[]): Promise<string> {
  const contents: string[] = [];
  for (const m of modules) {
    if (m.lessonNotePath) {
      try {
        const content = await vault.adapter.read(m.lessonNotePath);
        contents.push(`[Module ${m.moduleId}: ${m.title}]\n${content}`);
      } catch {
        // skip if file not found
      }
    }
  }
  return contents.join("\n\n---\n\n");
}

export async function generateQuiz(
  vault: Vault,
  courseRoot: string,
  moduleId: string,
  moduleTitle: string,
  chunkIds: string[],
  llm: LLMProvider
): Promise<string> {
  let sourceContent: string;
  let useChunks = false;

  if (chunkIds.length > 0) {
    const allChunks = await loadChunks(vault, courseRoot);
    const chunks = allChunks.filter((c) => chunkIds.includes(c.chunkId));
    if (chunks.length > 0) {
      useChunks = true;
      sourceContent = chunks
        .map(
          (c) =>
            `[chunkId: ${c.chunkId} | sourceId: ${c.sourceId} | headingPath: ${c.headingPath}]\n${c.text}`
        )
        .join("\n\n---\n\n");
    } else {
      // Chunks referenced but not found - try lesson content
      const modules = await loadModules(vault, courseRoot);
      const module = modules.find((m) => m.moduleId === moduleId);
      sourceContent = module ? await loadLessonContent(vault, [module]) : "";
    }
  } else {
    // No chunks - use lesson note content (new import pipeline)
    const modules = await loadModules(vault, courseRoot);
    const module = modules.find((m) => m.moduleId === moduleId);
    sourceContent = module ? await loadLessonContent(vault, [module]) : "";
  }

  if (!sourceContent.trim()) {
    throw new Error("No content found for this module. Ensure lesson notes exist.");
  }

  const citationNote = useChunks
    ? "Each explanation should cite the chunk, e.g. (chunk: <chunkId>)."
    : "Each explanation should reference the relevant section.";

  const prompt = `You are writing a quiz for a certification course in Obsidian. Use ONLY the content below. Create 8-15 questions (mix of MCQ and short answer). Do not invent content.

Format for Obsidian: use Markdown. Use callouts (> [!question]) for each question if helpful, and keep the Answer key and Explanations in clear sections. ${citationNote}

Content for this module:
${sourceContent}

Write a quiz for module "${moduleId} - ${moduleTitle}". Structure:
## Questions
1. ...
2. ...

## Answer key
1. ...
2. ...

## Explanations
1. ...
2. ...
`;

  const content = await llm.complete(prompt, { maxTokens: 4096 });
  const quizzesDir = joinPath(courseRoot, "Modules", "Quizzes");
  if (!(await vault.adapter.exists(quizzesDir))) {
    await vault.adapter.mkdir(quizzesDir);
  }
  const path = joinPath(quizzesDir, `Quiz ${moduleId}.md`);
  await vault.adapter.write(path, content);
  return path;
}

/**
 * Generate one quiz note covering multiple modules. Uses chunks if available,
 * otherwise falls back to lesson note content (for courses created with new import pipeline).
 */
export async function generateQuizForScope(
  vault: Vault,
  courseRoot: string,
  moduleIds: string[],
  scopeLabel: string,
  llm: LLMProvider
): Promise<string> {
  const allModules = await loadModules(vault, courseRoot);
  const selectedModules = allModules.filter((m) => moduleIds.includes(m.moduleId));

  // Try chunks first
  const chunkIdSet = new Set<string>();
  for (const m of selectedModules) {
    for (const cid of m.chunkIds) {
      chunkIdSet.add(cid);
    }
  }

  let sourceContent: string;
  let useChunks = false;

  if (chunkIdSet.size > 0) {
    const allChunks = await loadChunks(vault, courseRoot);
    const chunks = allChunks.filter((c) => chunkIdSet.has(c.chunkId));
    if (chunks.length > 0) {
      useChunks = true;
      sourceContent = chunks
        .map(
          (c) =>
            `[chunkId: ${c.chunkId} | sourceId: ${c.sourceId} | headingPath: ${c.headingPath}]\n${c.text}`
        )
        .join("\n\n---\n\n");
    } else {
      sourceContent = await loadLessonContent(vault, selectedModules);
    }
  } else {
    // No chunks - use lesson note content (new import pipeline)
    sourceContent = await loadLessonContent(vault, selectedModules);
  }

  if (!sourceContent.trim()) {
    throw new Error("No content found for the selected modules. Ensure lesson notes exist.");
  }

  const citationNote = useChunks
    ? "Each explanation should cite the chunk, e.g. (chunk: <chunkId>)."
    : "Each explanation should reference the module it came from.";

  const prompt = `You are writing a quiz for a certification course in Obsidian. Use ONLY the content below. These modules span: ${scopeLabel}. Create 8-15 questions (mix of MCQ and short answer). Do not invent content.

Format for Obsidian: use Markdown. Use callouts (> [!question]) for each question if helpful, and keep the Answer key and Explanations in clear sections. ${citationNote}

Source content:
${sourceContent}

Write a quiz for scope "${scopeLabel}". Structure:
## Questions
1. ...
2. ...

## Answer key
1. ...
2. ...

## Explanations
1. ...
2. ...
`;

  const content = await llm.complete(prompt, { maxTokens: 4096 });
  const safeLabel = scopeLabel.replace(/[*"\\/:<>|?]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "Scoped";
  const quizzesDir = joinPath(courseRoot, "Modules", "Quizzes");
  // Ensure Quizzes folder exists
  if (!(await vault.adapter.exists(quizzesDir))) {
    await vault.adapter.mkdir(quizzesDir);
  }
  const path = joinPath(quizzesDir, `Quiz - ${safeLabel}.md`);
  await vault.adapter.write(path, content);
  return path;
}
