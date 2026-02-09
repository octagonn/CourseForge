import { App, Modal, Notice } from "obsidian";
import { fetchUrl, delay } from "../ingest/fetcher";
import { parseContent } from "../ingest/parser";
import { contentHash } from "../ingest/hash";
import { chunkText } from "../chunking/chunker";
import { discoverCourseUrls } from "../ingest/linkDiscovery";
import { registerCourse } from "../state/courseRegistry";

export interface SourcesJson {
  courseId: string;
  title: string;
  createdAt: string;
  sources: Array<{
    id: string;
    url: string;
    fetchedAt: string;
    title: string;
    contentHash: string;
  }>;
}

export interface CourseStateJson {
  modules: Array<{
    moduleId: string;
    title: string;
    lessonNotePath: string;
    activitiesNotePath: string;
    quizNotePath: string;
    chunkIds?: string[];
  }>;
  progress: {
    completedLessons: string[];
    quizScores: Array<{ moduleId: string; score: number; total: number }>;
    reviewQueue: string[];
  };
}

const DEFAULT_DASHBOARD = `---
course: 
---

# Dashboard

- [ ] Complete syllabus
- [ ] Track lesson completion below
`;

const DEFAULT_SYLLABUS = `# Syllabus

Modules will appear here after generation.
`;

const LESSON_TEMPLATE = `# {{title}}

## Overview

## Key points

## Summary

Citations: 
`;

const ACTIVITY_TEMPLATE = `# {{title}} - Activities

## Activity 1

## Activity 2

## Activity 3

Citations:
`;

const QUIZ_TEMPLATE = `# Quiz - {{title}}

## Questions

1. 
2. 

## Answer key

1. 
2. 

## Explanations

(Cite chunks where needed)
`;

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
}

const INVALID_PATH_CHARS = /[*"\\/:<>|?]/g;

export function sanitizePathSegment(segment: string): string {
  const s = (segment ?? "")
    .trim()
    .replace(INVALID_PATH_CHARS, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.slice(0, 120) || "Untitled";
}

export function sanitizeCourseRoot(input: string): string {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return "CourseForge/Untitled";
  const segments = trimmed.split(/[/\\]+/).map(sanitizePathSegment).filter(Boolean);
  if (segments.length === 0) return "CourseForge/Untitled";
  const base = segments[0] === "CourseForge" ? segments : ["CourseForge", ...segments];
  return base.join("/");
}

function sourceIdFromUrl(url: string, index: number): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/\./g, "_");
    const path = u.pathname.replace(/\//g, "_").replace(/^_|_$/g, "") || "page";
    return `src_${host}_${path}_${index}`.slice(0, 80);
  } catch {
    return `src_${index}`;
  }
}

function normalizeUrlForKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = "";
    u.search = "";
    let p = u.pathname.replace(/\/+$/, "") || "/";
    return u.origin + p;
  } catch {
    return url;
  }
}

export async function addSourcesToCourse(
  app: App,
  courseRoot: string,
  urls: string[],
  options?: { preloadedHtml?: Record<string, string> }
): Promise<{ added: number; errors: string[] }> {
  const vault = app.vault;
  const normalizedRoot = sanitizeCourseRoot(courseRoot).replace(/\/+$/, "");
  const sourcesPath = joinPath(normalizedRoot, "Sources");
  const sourcesJsonPath = joinPath(sourcesPath, "sources.json");

  let raw: string;
  try {
    raw = await vault.adapter.read(sourcesJsonPath);
  } catch {
    throw new Error("Course not found. Run 'Create course from URLs' first.");
  }
  const sourcesData: SourcesJson = JSON.parse(raw);

  const preloaded = options?.preloadedHtml ?? {};
  const errors: string[] = [];
  const newSourcesWithText: Array<{ id: string; text: string }> = [];

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const key = normalizeUrlForKey(url);
    const cached = preloaded[key] ?? preloaded[url];
    try {
      if (i > 0) await delay(1000);
      const html = cached ?? (await fetchUrl(url));
      const { title, text } = parseContent(html, true);
      const hash = contentHash(text);
      const id = sourceIdFromUrl(url, sourcesData.sources.length + newSourcesWithText.length);
      sourcesData.sources.push({
        id,
        url,
        fetchedAt: new Date().toISOString(),
        title,
        contentHash: hash,
      });
      newSourcesWithText.push({ id, text });
    } catch (e) {
      errors.push(`${url}: ${(e as Error).message}`);
    }
  }

  await vault.adapter.write(sourcesJsonPath, JSON.stringify(sourcesData, null, 2));

  const chunksPath = joinPath(sourcesPath, "chunks.jsonl");
  let existingChunks = "";
  try {
    existingChunks = await vault.adapter.read(chunksPath);
    if (existingChunks && !existingChunks.endsWith("\n")) existingChunks += "\n";
  } catch {
    existingChunks = "";
  }
  const newLines: string[] = [];
  for (const { id, text } of newSourcesWithText) {
    const chunks = chunkText(text, id);
    for (const ch of chunks) {
      newLines.push(JSON.stringify(ch));
    }
  }
  await vault.adapter.write(chunksPath, existingChunks + newLines.join("\n"));

  return { added: newSourcesWithText.length, errors };
}

export async function createCourseFromUrls(
  app: App,
  urls: string[]
): Promise<{ courseRoot: string; title: string; added: number; errors: string[]; discoveredCount: number }> {
  if (urls.length === 0) throw new Error("Enter at least one URL.");
  const seedUrl = urls[0];
  const html = await fetchUrl(seedUrl);
  const { title } = parseContent(html, true);
  const safeTitle = sanitizePathSegment(title);
  const courseRoot = safeTitle ? `CourseForge/${safeTitle}` : "CourseForge/Untitled";

  let urlsToFetch: string[];
  const preloadedHtml: Record<string, string> = {};
  if (urls.length === 1) {
    urlsToFetch = discoverCourseUrls(seedUrl, html);
    preloadedHtml[seedUrl] = html;
    const key = (() => {
      try {
        const u = new URL(seedUrl);
        u.hash = "";
        u.search = "";
        let p = u.pathname.replace(/\/+$/, "") || "/";
        return u.origin + p;
      } catch {
        return seedUrl;
      }
    })();
    if (key !== seedUrl) preloadedHtml[key] = html;
  } else {
    urlsToFetch = [...urls];
  }

  await createCourse(app, courseRoot, title || "Untitled", []);
  const { added, errors } = await addSourcesToCourse(app, courseRoot, urlsToFetch, { preloadedHtml });
  return {
    courseRoot,
    title: title || "Untitled",
    added,
    errors,
    discoveredCount: urls.length === 1 ? urlsToFetch.length : 0,
  };
}

export async function createCourse(
  app: App,
  courseRoot: string,
  title: string,
  _urls: string[]
): Promise<void> {
  const vault = app.vault;
  const normalizedRoot = sanitizeCourseRoot(courseRoot).replace(/\/+$/, "");
  await vault.createFolder(normalizedRoot).catch(() => {});

  const sourcesPath = joinPath(normalizedRoot, "Sources");
  const modulesPath = joinPath(normalizedRoot, "Modules");
  const quizzesPath = joinPath(normalizedRoot, "Modules", "Quizzes");
  const reviewPath = joinPath(normalizedRoot, "Review");
  const templatesPath = joinPath(normalizedRoot, "_templates");

  await vault.createFolder(sourcesPath).catch(() => {});
  await vault.createFolder(modulesPath).catch(() => {});
  await vault.createFolder(quizzesPath).catch(() => {});
  await vault.createFolder(reviewPath).catch(() => {});
  await vault.createFolder(templatesPath).catch(() => {});

  const courseId = courseRoot.replace(/\//g, "_").replace(/\s/g, "_") || "course";
  const now = new Date().toISOString();

  const dashboardPath = joinPath(normalizedRoot, "00 - Dashboard.md");
  const syllabusPath = joinPath(normalizedRoot, "00 - Syllabus.md");
  const sourcesJsonPath = joinPath(sourcesPath, "sources.json");
  const chunksPath = joinPath(sourcesPath, "chunks.jsonl");
  const statePath = joinPath(normalizedRoot, "course_state.json");
  const lessonTplPath = joinPath(templatesPath, "LessonTemplate.md");
  const activityTplPath = joinPath(templatesPath, "ActivityTemplate.md");
  const quizTplPath = joinPath(templatesPath, "QuizTemplate.md");

  const sourcesData: SourcesJson = {
    courseId,
    title,
    createdAt: now,
    sources: [],
  };

  const stateData: CourseStateJson = {
    modules: [],
    progress: {
      completedLessons: [],
      quizScores: [],
      reviewQueue: [],
    },
  };

  await vault.create(dashboardPath, DEFAULT_DASHBOARD);
  await vault.create(syllabusPath, DEFAULT_SYLLABUS);
  await vault.create(sourcesJsonPath, JSON.stringify(sourcesData, null, 2));
  await vault.create(chunksPath, "");
  await vault.create(statePath, JSON.stringify(stateData, null, 2));
  await vault.create(lessonTplPath, LESSON_TEMPLATE);
  await vault.create(activityTplPath, ACTIVITY_TEMPLATE);
  await vault.create(quizTplPath, QUIZ_TEMPLATE);

  await registerCourse(vault, normalizedRoot, title);
}

export class CreateCourseModal extends Modal {
  urlsValue: string;
  onSubmit: (urls: string[]) => void;

  constructor(app: App, onSubmit: (urls: string[]) => void) {
    super(app);
    this.urlsValue = "";
    this.onSubmit = onSubmit;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Create course from URL" });
    contentEl.createEl("p", {
      text: "Enter the certification or course page URL. CourseForge will discover all module and chapter links on that page, fetch them, and build the full course in your vault. Title and folder are auto-detected.",
      cls: "courseforge-modal-desc",
    });

    contentEl.createEl("label", { text: "Certification / course URL" }).style.display = "block";
    const urlsInput = contentEl.createEl("textarea", { attr: { rows: 4 } });
    urlsInput.placeholder = "https://learn.microsoft.com/en-us/credentials/certifications/azure-ai-fundamentals/";
    urlsInput.value = this.urlsValue;
    urlsInput.style.width = "100%";
    urlsInput.style.marginBottom = "12px";
    urlsInput.onchange = () => (this.urlsValue = urlsInput.value);

    const button = contentEl.createEl("button", { text: "Create course" });
    button.onclick = () => {
      const urls = (urlsInput.value || "")
        .split("\n")
        .map((u) => u.trim())
        .filter(Boolean);
      if (urls.length === 0) {
        new Notice("Please enter at least one URL.");
        return;
      }
      this.close();
      this.onSubmit(urls);
    };
  }

  onClose() {
    this.contentEl.empty();
  }
}

export class AddSourcesModal extends Modal {
  folderValue: string;
  urlsValue: string;
  defaultFolder: string;
  onSubmit: (folder: string, urls: string[]) => void;

  constructor(
    app: App,
    defaultFolder: string,
    onSubmit: (folder: string, urls: string[]) => void
  ) {
    super(app);
    this.defaultFolder = defaultFolder || "";
    this.folderValue = this.defaultFolder;
    this.urlsValue = "";
    this.onSubmit = onSubmit;
  }

  onOpen() {
    const { contentEl } = this;
    contentEl.createEl("h2", { text: "Add sources to existing course" });

    contentEl.createEl("label", { text: "Course root folder (path to existing course)" }).style.display = "block";
    const folderInput = contentEl.createEl("input", { type: "text" });
    folderInput.placeholder = "CourseForge/My Course";
    folderInput.value = this.folderValue;
    folderInput.style.width = "100%";
    folderInput.style.marginBottom = "12px";
    folderInput.onchange = () => (this.folderValue = folderInput.value);

    contentEl.createEl("label", { text: "URLs (one per line)" }).style.display = "block";
    const urlsInput = contentEl.createEl("textarea", { attr: { rows: 6 } });
    urlsInput.placeholder = "https://docs.example.com/page3";
    urlsInput.style.width = "100%";
    urlsInput.style.marginBottom = "12px";
    urlsInput.onchange = () => (this.urlsValue = urlsInput.value);

    const button = contentEl.createEl("button", { text: "Add sources" });
    button.onclick = () => {
      const folder = (folderInput.value || "").trim();
      const urls = (urlsInput.value || "")
        .split("\n")
        .map((u) => u.trim())
        .filter(Boolean);
      if (!folder) {
        new Notice("Please enter the course folder path.");
        return;
      }
      if (urls.length === 0) {
        new Notice("Please enter at least one URL.");
        return;
      }
      this.close();
      this.onSubmit(folder, urls);
    };
  }

  onClose() {
    this.contentEl.empty();
  }
}
