import type { Vault } from "obsidian";
import type { Chunk } from "../chunking/chunker";
import type { LLMProvider } from "./provider";
import type { CourseStateJson } from "../commands/createCourse";
import { sanitizePathSegment } from "../commands/createCourse";

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
}

export async function loadChunks(vault: Vault, courseRoot: string): Promise<Chunk[]> {
  const chunksPath = joinPath(courseRoot, "Sources", "chunks.jsonl");
  const raw = await vault.adapter.read(chunksPath).catch(() => "");
  const lines = raw.split("\n").filter((l) => l.trim());
  const chunks: Chunk[] = [];
  for (const line of lines) {
    try {
      chunks.push(JSON.parse(line) as Chunk);
    } catch {
      // skip malformed lines
    }
  }
  return chunks;
}

export async function getCourseTitle(vault: Vault, courseRoot: string): Promise<string> {
  const sourcesPath = joinPath(courseRoot, "Sources", "sources.json");
  const raw = await vault.adapter.read(sourcesPath).catch(() => "{}");
  const data = JSON.parse(raw) as { title?: string };
  return data.title ?? "Course";
}

/**
 * True if chunks suggest a clear multi-section structure (e.g. multiple distinct top-level headings).
 * When false, many certifications are a single doc without a syllabus; we use a single module instead.
 */
export function hasStructuredSyllabus(chunks: Chunk[]): boolean {
  if (chunks.length <= 3) return false;
  const topLevels = new Set<string>();
  for (const c of chunks) {
    const first = (c.headingPath || "").split(/>|»/)[0].trim().toLowerCase();
    if (first) topLevels.add(first.slice(0, 80));
  }
  return topLevels.size >= 2;
}

/**
 * Create a single-module outline (no LLM). Use when the course has no clear syllabus structure.
 */
export async function createSingleModuleOutline(
  vault: Vault,
  courseRoot: string
): Promise<CourseStateJson["modules"]> {
  const courseTitle = await getCourseTitle(vault, courseRoot);
  const chunks = await loadChunks(vault, courseRoot);
  if (chunks.length === 0) throw new Error("No chunks found. Add sources and ensure chunks.jsonl has content.");

  const normalizedRoot = courseRoot.replace(/\/+$/, "");
  const safeTitle = sanitizePathSegment(courseTitle);
  const allChunkIds = chunks.map((c) => c.chunkId);
  const modules: CourseStateJson["modules"] = [
    {
      moduleId: "01",
      title: courseTitle,
      lessonNotePath: joinPath(normalizedRoot, "Modules", `01 - ${safeTitle}.md`),
      activitiesNotePath: joinPath(normalizedRoot, "Modules", `01a - ${safeTitle} - Activities.md`),
      quizNotePath: joinPath(normalizedRoot, "Modules", "Quizzes", "Quiz 01.md"),
      chunkIds: allChunkIds,
    },
  ];

  const syllabusPath = joinPath(normalizedRoot, "00 - Syllabus.md");
  const syllabusContent = `# Syllabus\n\nSingle-module course (no separate syllabus structure detected).\n\n## 01 - ${courseTitle}\n\nChunks: ${allChunkIds.length} chunks.`;
  await vault.adapter.write(syllabusPath, syllabusContent);

  const statePath = joinPath(normalizedRoot, "course_state.json");
  let state: CourseStateJson;
  try {
    const stateRaw = await vault.adapter.read(statePath);
    state = JSON.parse(stateRaw) as CourseStateJson;
  } catch {
    state = {
      modules: [],
      progress: { completedLessons: [], quizScores: [], reviewQueue: [] },
    };
  }
  state.modules = modules;
  await vault.adapter.write(statePath, JSON.stringify(state, null, 2));

  return modules;
}

export async function generateSyllabus(
  vault: Vault,
  courseRoot: string,
  llm: LLMProvider
): Promise<CourseStateJson["modules"]> {
  const courseTitle = await getCourseTitle(vault, courseRoot);
  const chunks = await loadChunks(vault, courseRoot);
  if (chunks.length === 0) throw new Error("No chunks found. Add sources and ensure chunks.jsonl has content.");

  const chunkList = chunks
    .map(
      (c) =>
        `- chunkId: ${c.chunkId} | headingPath: ${c.headingPath} | preview: ${c.text.slice(0, 200).replace(/\n/g, " ")}`
    )
    .join("\n");

  const prompt = `You are organizing a certification course titled "${courseTitle}" into modules. Use ONLY the chunks below. Do not invent content.

Chunks (chunkId, headingPath, preview):
${chunkList}

Output a JSON array of modules. Each module: { "moduleId": "01", "title": "Module Title", "chunkIds": ["chunkId1", "chunkId2"] }.
- moduleId: two-digit number (01, 02, ...).
- title: short module name.
- chunkIds: array of chunkIds from the list above that belong to this module. Every chunkId must appear in exactly one module. Include all chunkIds.

Return only the JSON array, no markdown or explanation.`;

  const rawResponse = await llm.complete(prompt, { maxTokens: 4096 });
  const jsonMatch = rawResponse.match(/\[[\s\S]*\]/);
  if (!jsonMatch) throw new Error("LLM did not return a valid JSON array.");
  const modulesRaw = JSON.parse(jsonMatch[0]) as Array<{ moduleId: string; title: string; chunkIds: string[] }>;

  const normalizedRoot = courseRoot.replace(/\/+$/, "");
  const safeTitle = (t: string) => sanitizePathSegment(t);
  const modules: CourseStateJson["modules"] = modulesRaw.map((m) => ({
    moduleId: m.moduleId,
    title: m.title,
    lessonNotePath: joinPath(normalizedRoot, "Modules", `${m.moduleId} - ${safeTitle(m.title)}.md`),
    activitiesNotePath: joinPath(normalizedRoot, "Modules", `${m.moduleId}a - ${safeTitle(m.title)} - Activities.md`),
    quizNotePath: joinPath(normalizedRoot, "Modules", "Quizzes", `Quiz ${m.moduleId}.md`),
    chunkIds: m.chunkIds ?? [],
  }));

  const syllabusPath = joinPath(normalizedRoot, "00 - Syllabus.md");
  const syllabusContent = `# Syllabus

${modules.map((m) => `## ${m.moduleId} - ${m.title}\n\nChunks: ${(m.chunkIds ?? []).join(", ") || "—"}`).join("\n\n")}
`;
  await vault.adapter.write(syllabusPath, syllabusContent);

  const statePath = joinPath(normalizedRoot, "course_state.json");
  let state: CourseStateJson;
  try {
    const stateRaw = await vault.adapter.read(statePath);
    state = JSON.parse(stateRaw) as CourseStateJson;
  } catch {
    state = {
      modules: [],
      progress: { completedLessons: [], quizScores: [], reviewQueue: [] },
    };
  }
  state.modules = modules;
  await vault.adapter.write(statePath, JSON.stringify(state, null, 2));

  return modules;
}
