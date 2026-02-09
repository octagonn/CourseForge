import type { App, Vault } from "obsidian";
import type { LLMProvider } from "./provider";
import { generateSyllabus, createSingleModuleOutline, loadChunks, hasStructuredSyllabus } from "./syllabus";
import { loadCourseState } from "../commands/resolveCourse";
import { generateLesson } from "./lessons";
import { generateActivities } from "./activities";
import { generateQuiz } from "./quiz";

export type WholeCourseProgress = (currentStep: number, totalSteps: number, label: string) => void;

/**
 * Generate the full course: syllabus (only if content has clear structure), then for each module: lesson, activities, quiz.
 * Optional progress callback: (currentStep, totalSteps, label) for progress bar.
 */
export async function generateWholeCourse(
  app: App,
  courseRoot: string,
  llm: LLMProvider,
  onProgress?: WholeCourseProgress
): Promise<void> {
  const vault = app.vault;
  const chunks = await loadChunks(vault, courseRoot);
  const useSyllabus = hasStructuredSyllabus(chunks);

  if (useSyllabus) {
    await generateSyllabus(vault, courseRoot, llm);
  } else {
    await createSingleModuleOutline(vault, courseRoot);
  }
  const state = await loadCourseState(app, courseRoot);
  if (!state || state.modules.length === 0) return;

  const mods = state.modules;
  const totalSteps = 1 + mods.length * 3;
  onProgress?.(1, totalSteps, "Outline done…");

  for (let i = 0; i < mods.length; i++) {
    const m = mods[i];
    const moduleId = m.moduleId;
    const title = m.title ?? "Module";
    const chunkIds = m.chunkIds ?? [];

    const base = 1 + i * 3;
    onProgress?.(base, totalSteps, `Module ${i + 1}/${mods.length} (lesson)…`);
    await generateLesson(vault, courseRoot, moduleId, title, chunkIds, llm);

    onProgress?.(base + 1, totalSteps, `Module ${i + 1}/${mods.length} (activities)…`);
    await generateActivities(vault, courseRoot, moduleId, title, chunkIds, llm);

    onProgress?.(base + 2, totalSteps, `Module ${i + 1}/${mods.length} (quiz)…`);
    await generateQuiz(vault, courseRoot, moduleId, title, chunkIds, llm);
  }
  onProgress?.(totalSteps, totalSteps, "Done");
}
