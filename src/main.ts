import { Plugin, Notice } from "obsidian";
import type { CourseForgeSettings, ProviderId } from "./settings";
import { DEFAULT_SETTINGS, getActiveApiKey, getActiveModel } from "./settings";
import { CourseForgeSettingTab } from "./settingsTab";
import {
  createCourseFromUrls,
  addSourcesToCourse,
  CreateCourseModal,
  AddSourcesModal,
} from "./commands/createCourse";
import { resolveCourseRoot, loadCourseState } from "./commands/resolveCourse";
import { pickModule } from "./commands/pickModule";
import { generateSyllabus } from "./generate/syllabus";
import { generateLesson } from "./generate/lessons";
import { generateActivities } from "./generate/activities";
import { generateQuiz } from "./generate/quiz";
import { getProvider } from "./generate/provider";
import { generateReviewQueue } from "./state/review";
import { CourseForgeView, VIEW_TYPE_COURSEFORGE } from "./view/CourseForgeView";

export default class CourseForgePlugin extends Plugin {
  settings: CourseForgeSettings;

  async onload() {
    await this.loadSettings();
    this.addSettingTab(new CourseForgeSettingTab(this.app, this));

    this.addCommand({ id: "create-course-from-urls", name: "Create course from URLs", callback: () => this.runCommand("create-course-from-urls") });
    this.addCommand({ id: "add-sources", name: "Add sources to existing course", callback: () => this.runCommand("add-sources") });
    this.addCommand({ id: "generate-lessons", name: "Generate module lessons", callback: () => this.runCommand("generate-lessons") });
    this.addCommand({ id: "generate-activities", name: "Generate activities for module", callback: () => this.runCommand("generate-activities") });
    this.addCommand({ id: "generate-quiz", name: "Generate quiz for module", callback: () => this.runCommand("generate-quiz") });
    this.addCommand({ id: "review-session", name: "Review session", callback: () => this.runCommand("review-session") });

    this.registerView(VIEW_TYPE_COURSEFORGE, (leaf) => new CourseForgeView(leaf, this));
    this.addRibbonIcon("graduation-cap", "CourseForge", () => this.activateView());
    this.addCommand({ id: "open-courseforge", name: "Open CourseForge", callback: () => this.activateView() });
  }

  private activateView(): void {
    const { workspace } = this.app;
    const existing = workspace.getLeavesOfType(VIEW_TYPE_COURSEFORGE)[0];
    if (existing) {
      workspace.revealLeaf(existing);
      return;
    }
    const leaf = workspace.getRightLeaf(false);
    if (leaf) {
      leaf.setViewState({ type: VIEW_TYPE_COURSEFORGE });
      workspace.revealLeaf(leaf);
    }
  }

  async loadSettings() {
    const loaded = await this.loadData();
    this.settings = { ...DEFAULT_SETTINGS, ...loaded };

    // Migrate from old single apiKey format to new providers format
    if (!this.settings.providers) {
      this.settings.providers = { ...DEFAULT_SETTINGS.providers };
    }
    // Ensure all providers exist
    for (const id of Object.keys(DEFAULT_SETTINGS.providers) as ProviderId[]) {
      if (!this.settings.providers[id]) {
        this.settings.providers[id] = { ...DEFAULT_SETTINGS.providers[id] };
      }
    }
    // Migrate old apiKey to current provider if providers are empty
    if (this.settings.apiKey && this.settings.provider) {
      const currentConfig = this.settings.providers[this.settings.provider];
      if (currentConfig && !currentConfig.apiKey) {
        currentConfig.apiKey = this.settings.apiKey;
      }
      if (currentConfig && !currentConfig.model && this.settings.model) {
        currentConfig.model = this.settings.model;
      }
    }
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  /** Get the LLM provider with current settings */
  getLLM() {
    const apiKey = getActiveApiKey(this.settings);
    const model = getActiveModel(this.settings);
    const endpoint = this.settings.providers[this.settings.provider]?.endpoint;
    return getProvider(this.settings.provider, apiKey, model, endpoint);
  }

  async runCommand(id: string): Promise<void> {
    const handlers: Record<string, () => void | Promise<void>> = {
      "create-course-from-urls": () => {
        new CreateCourseModal(this.app, async (urls) => {
          try {
            new Notice("Fetching page and discovering modules...");
            const { courseRoot, title, added, errors, discoveredCount } = await createCourseFromUrls(this.app, urls);
            let msg: string;
            if (added === 0) {
              msg = `Course folder created at ${courseRoot} but no pages could be fetched. Check the URL or try again.${errors.length > 0 ? ` Errors: ${errors.slice(0, 2).join("; ")}` : ""}`;
            } else {
              msg = `Course "${title}" created at ${courseRoot}. ${added} source(s) added${discoveredCount ? ` (${discoveredCount} pages discovered)` : ""}.`;
              try {
                const llm = this.getLLM();
                await generateSyllabus(this.app.vault, courseRoot, llm);
                msg += " Syllabus generated. Run 'Generate module lessons' to create lesson notes.";
              } catch (_) {
                msg += " Run 'Generate module lessons' to create syllabus and lessons.";
              }
              if (errors.length > 0) msg += " Some URLs failed to fetch.";
            }
            new Notice(msg);
          } catch (e) {
            new Notice("Failed to create course: " + (e as Error).message);
          }
        }).open();
      },
      "add-sources": () => {
        new AddSourcesModal(this.app, this.settings.courseFolder, async (folder, urls) => {
          try {
            const { added, errors } = await addSourcesToCourse(this.app, folder, urls);
            if (errors.length > 0) {
              new Notice(`Added ${added} source(s). Errors: ${errors.join("; ")}`);
            } else {
              new Notice(`Added ${added} source(s).`);
            }
          } catch (e) {
            new Notice("Failed: " + (e as Error).message);
          }
        }).open();
      },
      "generate-lessons": () => this.runGenerateLessons(),
      "generate-activities": () => this.runGenerateActivities(),
      "generate-quiz": () => this.runGenerateQuiz(),
      "review-session": () => this.runReviewSession(),
    };
    const fn = handlers[id];
    if (fn) await Promise.resolve(fn());
  }

  private async runGenerateLessons(): Promise<void> {
    const courseRoot = await resolveCourseRoot(this.app, this.settings.courseFolder);
    if (!courseRoot) return;
    let state = await loadCourseState(this.app, courseRoot);
    if (!state || state.modules.length === 0) {
      try {
        const llm = this.getLLM();
        await generateSyllabus(this.app.vault, courseRoot, llm);
        state = await loadCourseState(this.app, courseRoot);
      } catch (e) {
        new Notice("Failed to generate syllabus: " + (e as Error).message);
        return;
      }
    }
    if (!state || state.modules.length === 0) {
      new Notice("No modules. Add sources and run again.");
      return;
    }
    const modules = state.modules.map((m) => ({ moduleId: m.moduleId, title: m.title, chunkIds: m.chunkIds ?? [] }));
    const chosen = await pickModule(this.app, modules);
    if (!chosen) return;
    try {
      const llm = this.getLLM();
      const path = await generateLesson(this.app.vault, courseRoot, chosen.moduleId, chosen.title, chosen.chunkIds, llm);
      new Notice(`Lesson written to ${path}`);
    } catch (e) {
      new Notice("Failed to generate lesson: " + (e as Error).message);
    }
  }

  private async runGenerateActivities(): Promise<void> {
    const courseRoot = await resolveCourseRoot(this.app, this.settings.courseFolder);
    if (!courseRoot) return;
    const state = await loadCourseState(this.app, courseRoot);
    if (!state || state.modules.length === 0) {
      new Notice("No modules. Run 'Generate module lessons' first.");
      return;
    }
    const modules = state.modules.map((m) => ({ moduleId: m.moduleId, title: m.title, chunkIds: m.chunkIds ?? [] }));
    const chosen = await pickModule(this.app, modules);
    if (!chosen) return;
    try {
      const llm = this.getLLM();
      const path = await generateActivities(this.app.vault, courseRoot, chosen.moduleId, chosen.title, chosen.chunkIds, llm);
      new Notice(`Activities written to ${path}`);
    } catch (e) {
      new Notice("Failed to generate activities: " + (e as Error).message);
    }
  }

  private async runGenerateQuiz(): Promise<void> {
    const courseRoot = await resolveCourseRoot(this.app, this.settings.courseFolder);
    if (!courseRoot) return;
    const state = await loadCourseState(this.app, courseRoot);
    if (!state || state.modules.length === 0) {
      new Notice("No modules. Run 'Generate module lessons' first.");
      return;
    }
    const modules = state.modules.map((m) => ({ moduleId: m.moduleId, title: m.title, chunkIds: m.chunkIds ?? [] }));
    const chosen = await pickModule(this.app, modules);
    if (!chosen) return;
    try {
      const llm = this.getLLM();
      const path = await generateQuiz(this.app.vault, courseRoot, chosen.moduleId, chosen.title, chosen.chunkIds, llm);
      new Notice(`Quiz written to ${path}`);
    } catch (e) {
      new Notice("Failed to generate quiz: " + (e as Error).message);
    }
  }

  private async runReviewSession(): Promise<void> {
    const courseRoot = await resolveCourseRoot(this.app, this.settings.courseFolder);
    if (!courseRoot) return;
    try {
      const llm = this.getLLM();
      const { path, suggestion } = await generateReviewQueue(this.app.vault, courseRoot, llm);
      new Notice(suggestion ? `${suggestion} — ${path}` : `Review queue updated: ${path}`);
    } catch (e) {
      new Notice("Failed to generate review queue: " + (e as Error).message);
    }
  }

  onunload() {}
}
