/**
 * Import pipeline orchestration (spec §8).
 */
import type { App } from "obsidian";
import type { LLMProvider } from "../generate/provider";
import type { ImportState, ProgressCallback } from "../types/import";
import { registerCourse } from "../state/courseRegistry";
import { fetchAndAnalyzeSeed } from "./analysis";
import { discoverAllContent } from "./discovery";
import { compileFullSyllabus } from "./syllabus";
import { planVaultStructure } from "./structure";
import { generateAllNotes } from "./generation";
import { writeAllNotes } from "./write-vault";

function generateId(): string {
  return "import_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 9);
}

function createInitialState(seedUrl: string): ImportState {
  return {
    id: generateId(),
    status: "discovering",
    seedUrl,
    startedAt: new Date().toISOString(),
    completedAt: null,
    progress: { phase: "Starting", current: 0, total: 0, message: "" },
    discovery: { pagesFound: 0, pagesFetched: 0, pagesSkipped: 0, errors: [] },
    generation: { notesPlanned: 0, notesGenerated: 0, errors: [] },
    result: null,
  };
}

export interface ImportResult {
  success: boolean;
  rootFolder?: string;
  totalNotes?: number;
  totalSources?: number;
  error?: string;
}

/**
 * Run the full import pipeline: analyze seed → discover content → compile syllabus → plan structure → generate notes → write vault.
 */
export async function importCourse(
  app: App,
  seedUrl: string,
  llm: LLMProvider,
  options?: { onProgress?: ProgressCallback; signal?: AbortSignal }
): Promise<ImportResult> {
  const state = createInitialState(seedUrl);
  const update = (updates: Partial<ImportState>) => {
    Object.assign(state, updates);
    options?.onProgress?.(state);
  };

  try {
    update({ status: "discovering", progress: { phase: "Analyzing seed", current: 0, total: 1, message: "Fetching and analyzing seed URL..." } });
    const seedResult = await fetchAndAnalyzeSeed(seedUrl, llm);
    if (options?.signal?.aborted) return { success: false, error: "Cancelled" };
    if (!seedResult.success || !seedResult.analysis) {
      return { success: false, error: seedResult.error ?? "Failed to analyze seed page" };
    }

    const analysis = seedResult.analysis;
    update({ progress: { phase: "Discovering content", current: 1, total: 5, message: "Discovering content pages..." } });

    const discovery = await discoverAllContent(seedUrl, analysis, llm, {
      onProgress: (msg, cur, tot) => update({ progress: { phase: "Discovering", current: cur, total: tot, message: msg } }),
    });
    if (options?.signal?.aborted) return { success: false, error: "Cancelled" };

    update({
      discovery: {
        pagesFound: discovery.allContentUrls.length,
        pagesFetched: discovery.metadata.totalPages,
        pagesSkipped: 0,
        errors: [],
      },
      status: "analyzing",
      progress: { phase: "Compiling syllabus", current: 2, total: 5, message: "Compiling syllabus..." },
    });

    const fullSyllabus = await compileFullSyllabus(discovery, llm, {
      onProgress: (msg, cur, tot) => update({ progress: { phase: "Syllabus", current: cur, total: tot, message: msg } }),
    });
    if (options?.signal?.aborted) return { success: false, error: "Cancelled" };

    update({ progress: { phase: "Planning structure", current: 3, total: 5, message: "Planning vault structure..." } });
    const vaultStructure = await planVaultStructure(fullSyllabus, llm);
    if (options?.signal?.aborted) return { success: false, error: "Cancelled" };

    update({
      generation: { notesPlanned: vaultStructure.notes.length, notesGenerated: 0, errors: [] },
      status: "generating",
      progress: { phase: "Generating notes", current: 4, total: 5, message: "Generating notes..." },
    });

    const noteContents = await generateAllNotes(fullSyllabus, vaultStructure, llm, {
      onProgress: (msg, cur, tot) => update({ progress: { phase: "Generating", current: cur, total: tot, message: msg } }),
    });
    if (options?.signal?.aborted) return { success: false, error: "Cancelled" };

    update({ progress: { phase: "Writing to vault", current: 5, total: 5, message: "Writing files..." } });

    const rootFolder = vaultStructure.rootFolder;
    const allSourceUrls = new Set<string>();
    for (const note of vaultStructure.notes) {
      for (const url of note.sourceUrls) allSourceUrls.add(url);
    }

    const { written, errors } = await writeAllNotes(app, rootFolder, noteContents, [...allSourceUrls], vaultStructure.notes);

    await registerCourse(app.vault, rootFolder, fullSyllabus.title);

    update({
      status: "complete",
      completedAt: new Date().toISOString(),
      progress: { phase: "Complete", current: 5, total: 5, message: "Import complete." },
      generation: { notesPlanned: vaultStructure.notes.length, notesGenerated: written, errors },
      result: {
        rootFolder,
        totalNotes: written,
        totalSources: allSourceUrls.size,
      },
    });

    return {
      success: true,
      rootFolder,
      totalNotes: written,
      totalSources: allSourceUrls.size,
    };
  } catch (err) {
    const message = (err as Error).message;
    update({
      status: "error",
      completedAt: new Date().toISOString(),
      progress: { ...state.progress, message },
    });
    return { success: false, error: message };
  }
}
