import type { Vault } from "obsidian";
import type { CourseStateJson } from "../commands/createCourse";
import type { LLMProvider } from "../generate/provider";
import { generateDashboard } from "./dashboard";
import { getWeakAreas } from "./performance";

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
}

export async function generateReviewQueue(
  vault: Vault,
  courseRoot: string,
  llm?: LLMProvider
): Promise<{ path: string; suggestion?: string }> {
  await generateDashboard(vault, courseRoot);

  const statePath = joinPath(courseRoot, "course_state.json");
  let state: CourseStateJson;
  try {
    const raw = await vault.adapter.read(statePath);
    state = JSON.parse(raw) as CourseStateJson;
  } catch {
    state = {
      modules: [],
      progress: { completedLessons: [], quizScores: [], reviewQueue: [] },
    };
  }

  const weakModuleIds = await getWeakAreas(vault, courseRoot);
  const weakSet = new Set(weakModuleIds);
  const orderedModules = [...state.modules].sort((a, b) => {
    const aWeak = weakSet.has(a.moduleId) ? 0 : 1;
    const bWeak = weakSet.has(b.moduleId) ? 0 : 1;
    if (aWeak !== bWeak) return aWeak - bWeak;
    const aIdx = weakModuleIds.indexOf(a.moduleId);
    const bIdx = weakModuleIds.indexOf(b.moduleId);
    if (aIdx >= 0 && bIdx >= 0) return aIdx - bIdx;
    return 0;
  });

  let suggestion: string | undefined;
  if (weakModuleIds.length > 0 && llm) {
    const weakTitles = weakModuleIds
      .map((id) => state.modules.find((m) => m.moduleId === id)?.title ?? id)
      .slice(0, 3);
    try {
      const oneLiner = await llm.complete(
        `In one short sentence (under 15 words), suggest what to focus on for today's review. Module names: ${weakTitles.join(", ")}. Example: "Focus on Module 2 today." Reply with only the sentence, no quotes.`,
        { maxTokens: 60 }
      );
      suggestion = oneLiner.trim().replace(/^["']|["']$/g, "");
    } catch {
      suggestion = undefined;
    }
  }

  const lines: string[] = [
    "# Review Queue",
    "",
    "Use this note to focus on weak areas and missed questions. Check off items as you review.",
    "",
  ];

  if (suggestion) {
    lines.push(`> **Today:** ${suggestion}`);
    lines.push("");
  }

  if (state.progress.reviewQueue.length > 0) {
    lines.push("## Priority (flagged for review)");
    lines.push("");
    for (const item of state.progress.reviewQueue) {
      lines.push(`- [ ] ${item}`);
    }
    lines.push("");
  }

  if (weakModuleIds.length > 0) {
    lines.push("## Focus first (weaker areas)");
    lines.push("");
    for (const id of weakModuleIds) {
      const m = state.modules.find((mod) => mod.moduleId === id);
      if (m) {
        lines.push(`### ${m.moduleId} - ${m.title}`);
        lines.push("");
        lines.push(`- Re-read lesson: [[${m.lessonNotePath}]]`);
        lines.push(`- Re-do activities: [[${m.activitiesNotePath}]]`);
        lines.push(`- Re-take quiz: [[${m.quizNotePath}]]`);
        lines.push("");
      }
    }
    lines.push("## All modules");
    lines.push("");
  } else {
    lines.push("## By module");
    lines.push("");
  }

  for (const m of orderedModules) {
    if (weakModuleIds.length > 0 && weakModuleIds.includes(m.moduleId)) continue;
    lines.push(`### ${m.moduleId} - ${m.title}`);
    lines.push("");
    lines.push(`- Re-read lesson: [[${m.lessonNotePath}]]`);
    lines.push(`- Re-do activities: [[${m.activitiesNotePath}]]`);
    lines.push(`- Re-take quiz: [[${m.quizNotePath}]]`);
    lines.push("");
  }

  const content = lines.join("\n");
  const reviewFolder = joinPath(courseRoot, "Review");
  const reviewPath = joinPath(reviewFolder, "Review Queue.md");

  // Ensure the Review folder exists
  if (!(await vault.adapter.exists(reviewFolder))) {
    await vault.adapter.mkdir(reviewFolder);
  }

  await vault.adapter.write(reviewPath, content);
  return { path: reviewPath, suggestion };
}
