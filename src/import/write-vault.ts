/**
 * Phase 6: Write notes to vault (spec §6.1).
 */
import type { App } from "obsidian";
import type { VaultNote } from "../types/vault";
import { sanitizeFilename } from "../utils/sanitize";

export interface WriteResult {
  success: boolean;
  path: string;
  error?: string;
}

export interface CourseModule {
  moduleId: string;
  title: string;
  lessonNotePath?: string;
  activitiesNotePath?: string;
  quizNotePath?: string;
  chunkIds?: string[];
}

export async function ensureFolderExists(app: App, folderPath: string): Promise<void> {
  const parts = folderPath.split("/").filter(Boolean);
  let currentPath = parts[0] ?? "";
  if (!currentPath) return;
  if (!(await app.vault.adapter.exists(currentPath))) {
    await app.vault.adapter.mkdir(currentPath);
  }
  for (let i = 1; i < parts.length; i++) {
    currentPath = currentPath + "/" + parts[i];
    if (!(await app.vault.adapter.exists(currentPath))) {
      await app.vault.adapter.mkdir(currentPath);
    }
  }
}

/**
 * Write a note to the vault. If file exists and overwrite is false, rename with suffix (spec §7.1).
 */
export async function writeNoteToVault(
  app: App,
  path: string,
  content: string,
  options: { overwrite?: boolean; createFolders?: boolean } = {}
): Promise<WriteResult> {
  const { overwrite = false, createFolders = true } = options;

  if (createFolders) {
    const lastSlash = path.lastIndexOf("/");
    const folderPath = lastSlash >= 0 ? path.slice(0, lastSlash) : "";
    if (folderPath) await ensureFolderExists(app, folderPath);
  }

  let writePath = path;
  const exists = await app.vault.adapter.exists(path);

  if (exists && !overwrite) {
    const lastSlash = path.lastIndexOf("/");
    const dir = lastSlash >= 0 ? path.slice(0, lastSlash) : "";
    const base = lastSlash >= 0 ? path.slice(lastSlash + 1) : path;
    const ext = base.endsWith(".md") ? ".md" : "";
    const nameWithoutExt = ext ? base.slice(0, -3) : base;
    let n = 1;
    while (true) {
      const candidate = dir ? `${dir}/${sanitizeFilename(nameWithoutExt)}-${n}${ext}` : `${sanitizeFilename(nameWithoutExt)}-${n}${ext}`;
      if (!(await app.vault.adapter.exists(candidate))) {
        writePath = candidate;
        break;
      }
      n++;
    }
  }

  try {
    await app.vault.adapter.write(writePath, content);
    return { success: true, path: writePath };
  } catch (error) {
    return {
      success: false,
      path: writePath,
      error: (error as Error).message,
    };
  }
}

/**
 * Derive modules from vault notes for course_state.json compatibility with quiz system.
 */
function deriveModulesFromNotes(notes: VaultNote[], rootFolder: string): CourseModule[] {
  const lessonNotes = notes.filter((n) => n.noteType === "lesson");
  return lessonNotes.map((note, index) => {
    const moduleId = String(index + 1).padStart(2, "0");
    const activitiesNote = notes.find(
      (n) => n.noteType === "activities" && n.topicIds.some((t) => note.topicIds.includes(t))
    );
    const quizNote = notes.find(
      (n) => n.noteType === "quiz" && n.topicIds.some((t) => note.topicIds.includes(t))
    );
    return {
      moduleId,
      title: note.title,
      lessonNotePath: note.path,
      activitiesNotePath: activitiesNote?.path,
      quizNotePath: quizNote?.path,
      chunkIds: [],
    };
  });
}

/**
 * Write all notes from a path->content map and persist Sources/sources.json and course_state.json.
 */
export async function writeAllNotes(
  app: App,
  rootFolder: string,
  notes: Map<string, string>,
  sourceUrls: string[],
  vaultNotes?: VaultNote[]
): Promise<{ written: number; errors: Array<{ path: string; error: string }> }> {
  const errors: Array<{ path: string; error: string }> = [];
  let written = 0;

  for (const [path, content] of notes) {
    const result = await writeNoteToVault(app, path, content, { createFolders: true });
    if (result.success) written++;
    else if (result.error) errors.push({ path, error: result.error });
  }

  // Create standard folders
  const sourcesDir = `${rootFolder}/Sources`;
  const modulesDir = `${rootFolder}/Modules`;
  const quizzesDir = `${rootFolder}/Modules/Quizzes`;
  await ensureFolderExists(app, sourcesDir);
  await ensureFolderExists(app, modulesDir);
  await ensureFolderExists(app, quizzesDir);
  const courseTitle = rootFolder.replace(/^.*\//, "");
  const sourcesData = {
    courseId: rootFolder.replace(/\//g, "_"),
    title: courseTitle,
    createdAt: new Date().toISOString(),
    sources: sourceUrls.map((url, i) => ({
      id: `src_${i}`,
      url,
      fetchedAt: new Date().toISOString(),
      title: "",
      contentHash: "",
    })),
  };
  await app.vault.adapter.write(`${sourcesDir}/sources.json`, JSON.stringify(sourcesData, null, 2));

  // Write course_state.json for quiz/review compatibility
  const modules = vaultNotes ? deriveModulesFromNotes(vaultNotes, rootFolder) : [];
  const courseState = {
    modules,
    progress: {
      completedLessons: [],
      quizScores: [],
      reviewQueue: [],
    },
  };
  await app.vault.adapter.write(`${rootFolder}/course_state.json`, JSON.stringify(courseState, null, 2));

  return { written, errors };
}
