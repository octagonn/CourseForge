import { ItemView, WorkspaceLeaf, MarkdownRenderer } from "obsidian";
import type CourseForgePlugin from "../main";
import { loadCourseState } from "../commands/resolveCourse";
import { parseQuizScope } from "../commands/quizScope";
import { listCourses } from "../state/courseRegistry";
import { generateQuizForScope } from "../generate/quiz";
import { generateReviewQueue } from "../state/review";
import { getProvider } from "../generate/provider";
import { getActiveApiKey, getActiveModel } from "../settings";
import { recordQuizAttempt } from "../state/performance";
import { importCourse } from "../import/pipeline";

export const VIEW_TYPE_COURSEFORGE = "courseforge-view";

export type PendingAction = "import" | "quiz" | "review" | null;

export interface ChatMessage {
  role: "assistant" | "user";
  text: string;
  coursePath?: string;
}

export class CourseForgeView extends ItemView {
  plugin: CourseForgePlugin;
  messages: ChatMessage[] = [];
  pendingAction: PendingAction = null;
  selectedCoursePath: string | null = null;
  lastQuizModuleIds: string[] = [];
  private messagesEl!: HTMLDivElement;
  private inputEl!: HTMLTextAreaElement;
  private progressBarEl: HTMLDivElement | null = null;
  private progressFillEl: HTMLDivElement | null = null;
  private stopBtnEl: HTMLButtonElement | null = null;
  private abortController: AbortController | null = null;
  private isGenerating: boolean = false;

  constructor(leaf: WorkspaceLeaf, plugin: CourseForgePlugin) {
    super(leaf);
    this.plugin = plugin;
  }

  getViewType(): string {
    return VIEW_TYPE_COURSEFORGE;
  }

  getDisplayText(): string {
    return "CourseForge";
  }

  getIcon(): string {
    return "graduation-cap";
  }

  private async pushMessage(role: "assistant" | "user", text: string, coursePath?: string): Promise<void> {
    this.messages.push({ role, text, coursePath });
    await this.renderMessages();
  }

  private showProgressBar(show: boolean): void {
    if (!this.progressBarEl) return;
    this.progressBarEl.style.display = show ? "block" : "none";
    if (this.stopBtnEl) this.stopBtnEl.style.display = show ? "inline-block" : "none";
    if (!show && this.progressFillEl) this.progressFillEl.style.width = "0%";
    this.isGenerating = show;
  }

  private stopGeneration(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.showProgressBar(false);
    this.isGenerating = false;
  }

  private newChat(): void {
    this.messages = [];
    this.pendingAction = null;
    this.selectedCoursePath = null;
    this.lastQuizModuleIds = [];
    this.stopGeneration();
    void this.pushMessage("assistant", "Hi! Use **Import new course** to create a course from a URL, **Generate quiz** to build a quiz for a course, or **Review session** to get a personalized review queue.");
  }

  private getLLM() {
    const settings = this.plugin.settings;
    const provider = settings.provider;
    const apiKey = getActiveApiKey(settings);
    const model = getActiveModel(settings);
    const endpoint = settings.providers[provider]?.endpoint;
    return getProvider(provider, apiKey, model, endpoint);
  }

  private updateProgressBar(pct: number, label?: string): void {
    if (this.progressFillEl) this.progressFillEl.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    if (label && this.progressBarEl) {
      const lbl = this.progressBarEl.querySelector(".courseforge-progress-label");
      if (lbl) lbl.textContent = label;
    }
  }

  private async renderMessages(): Promise<void> {
    this.messagesEl.empty();
    for (const msg of this.messages) {
      const bubble = this.messagesEl.createDiv({
        cls: `courseforge-chat-bubble courseforge-chat-${msg.role}`,
      });
      const inner = bubble.createDiv({ cls: "courseforge-chat-bubble-inner" });
      const textEl = inner.createDiv({ cls: "courseforge-chat-text" });
      await MarkdownRenderer.render(this.app, msg.text ?? "", textEl, "", this);
      if (msg.coursePath) {
        inner.createEl("div", { text: `Course: ${msg.coursePath}`, cls: "courseforge-chat-meta" });
      }
    }
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }

  private renderCoursePicker(): void {
    listCourses(this.app.vault).then(async (courses) => {
      if (courses.length === 0) {
        await this.pushMessage("assistant", "No courses found. Create one with **Import new course** first.");
        return;
      }
      await this.pushMessage("assistant", "Which course?", undefined);
      const wrap = this.messagesEl.createDiv({ cls: "courseforge-chat-bubble courseforge-chat-assistant" });
      const inner = wrap.createDiv({ cls: "courseforge-chat-bubble-inner" });
      const btnContainer = inner.createDiv({ cls: "courseforge-course-picker" });
      for (const c of courses) {
        const btn = btnContainer.createEl("button", { text: c.title });
        btn.onclick = async () => {
          this.selectedCoursePath = c.path;
          await this.pushMessage("assistant", `Using course: **${c.title}**. ${this.pendingAction === "quiz" ? "Which modules? (e.g. whole course, chapters 1-6, just module 1)" : "Building your review queue…"}`, c.path);
          if (this.pendingAction === "review") {
            this.pendingAction = null;
            try {
              const llm = this.getLLM();
              const { path, suggestion } = await generateReviewQueue(this.app.vault, c.path, llm);
              const msg = suggestion ? `**${suggestion}** — Review queue: ${path}` : `Review queue updated: ${path}`;
              await this.pushMessage("assistant", msg);
            } catch (e) {
              await this.pushMessage("assistant", "Failed to generate review queue: " + (e as Error).message);
            }
          }
        };
      }
      this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
    });
  }

  private extractUrls(text: string): string[] {
    const urlRe = /https?:\/\/[^\s<>"{}|\\^`[\]]+/gi;
    const matches = text.match(urlRe) ?? [];
    return [...new Set(matches)];
  }

  private async handleUserInput(raw: string): Promise<void> {
    const text = raw.trim();
    if (!text) return;

    await this.pushMessage("user", text);

    if (this.pendingAction === "import") {
      this.pendingAction = null;
      const urls = this.extractUrls(text);
      if (urls.length === 0) {
        await this.pushMessage("assistant", "I didn't find any URLs in your message. Paste the certification or course page URL (e.g. https://learn.microsoft.com/.../certifications/...).");
        this.pendingAction = "import";
        return;
      }
      const seedUrl = urls[0];
      try {
        await this.pushMessage("assistant", "Analyzing page and discovering content (AI-driven import)… Use **Stop** to cancel.");
        const llm = this.getLLM();
        this.abortController = new AbortController();
        this.showProgressBar(true);
        const result = await importCourse(this.app, seedUrl, llm, {
          onProgress: (state) => {
            const p = state.progress;
            const pct = p.total > 0 ? (p.current / p.total) * 100 : 0;
            this.updateProgressBar(pct, p.message || p.phase);
          },
          signal: this.abortController.signal,
        });
        this.showProgressBar(false);
        this.abortController = null;
        if (result.success && result.rootFolder != null) {
          const msg = `Course ready at \`${result.rootFolder}\`. ${result.totalNotes ?? 0} notes created from ${result.totalSources ?? 0} sources.`;
          await this.pushMessage("assistant", msg);
        } else if (result.error === "Cancelled") {
          await this.pushMessage("assistant", "Import cancelled.");
        } else {
          await this.pushMessage("assistant", "Import failed: " + (result.error ?? "Unknown error"));
        }
      } catch (e) {
        this.showProgressBar(false);
        this.abortController = null;
        const errMsg = (e as Error).message;
        if (errMsg === "Cancelled" || errMsg.includes("abort")) {
          await this.pushMessage("assistant", "Import cancelled.");
        } else {
          await this.pushMessage("assistant", "Failed to import course: " + errMsg);
        }
      }
      return;
    }

    if (this.pendingAction === "quiz" && this.selectedCoursePath) {
      const courseRoot = this.selectedCoursePath;
      const state = await loadCourseState(this.app, courseRoot);
      if (!state || state.modules.length === 0) {
        await this.pushMessage("assistant", "This course has no modules yet. Generate the syllabus first (e.g. run Import for a new course, or generate module content).");
        return;
      }
      const modules = state.modules.map((m) => ({ moduleId: m.moduleId, title: m.title }));
      const parsed = parseQuizScope(text, modules);
      if (!parsed) {
        await this.pushMessage("assistant", "I couldn't parse the scope. Try: \"whole course\", \"chapters 1-6\", or \"just module 1\".");
        return;
      }
      this.pendingAction = null;
      const scopeLabel = parsed.moduleIds.length === modules.length ? "Full course" : `Chapters ${parsed.moduleIds.join(", ")}`;
      try {
        const llm = this.getLLM();
        const path = await generateQuizForScope(
          this.app.vault,
          courseRoot,
          parsed.moduleIds,
          scopeLabel,
          llm
        );
        this.lastQuizModuleIds = parsed.moduleIds;
        this.pushMessage("assistant", `Quiz created: **${path}**. Open it to take the quiz. When you're done, tell me your score (e.g. "I got 7/10") and I'll save it for review.`);
      } catch (e) {
        this.pushMessage("assistant", "Failed to generate quiz: " + (e as Error).message);
      }
      return;
    }

    if (this.pendingAction === "review" && this.selectedCoursePath) {
      this.pendingAction = null;
      const courseRoot = this.selectedCoursePath;
      try {
        const llm = this.getLLM();
        const { path, suggestion } = await generateReviewQueue(this.app.vault, courseRoot, llm);
        const msg = suggestion
          ? `**${suggestion}** — Review queue updated: ${path}`
          : `Review queue updated: ${path}`;
        await this.pushMessage("assistant", msg);
      } catch (e) {
        await this.pushMessage("assistant", "Failed to generate review queue: " + (e as Error).message);
      }
      return;
    }

    const scoreMatch = text.match(/(?:I got|score|my score)\s*(\d+)\s*\/\s*(\d+)/i) ?? text.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (scoreMatch && this.selectedCoursePath) {
      const score = parseInt(scoreMatch[1], 10);
      const total = parseInt(scoreMatch[2], 10);
      if (total > 0) {
        await recordQuizAttempt(this.app.vault, this.selectedCoursePath, {
          moduleIds: this.lastQuizModuleIds,
          score,
          total,
          timestamp: new Date().toISOString(),
        });
        await this.pushMessage("assistant", `Score saved (${score}/${total}). I'll use it to prioritize your next review.`);
        return;
      }
    }

    try {
      const llm = this.getLLM();
      const recent = this.messages.slice(-6).map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.text}`).join("\n");
      const prompt = `You are CourseForge, a helpful assistant for turning certification docs into structured courses in Obsidian. You can: import courses from URLs, generate quizzes, and run review sessions. Keep replies concise and friendly. If the user asks to do something, suggest they use the relevant button (Import new course, Generate quiz, Review session) or paste a URL.\n\nRecent conversation:\n${recent}\n\nAssistant:`;
      const reply = await llm.complete(prompt, { maxTokens: 512 });
      await this.pushMessage("assistant", reply.trim());
    } catch (e) {
      await this.pushMessage("assistant", "Use the buttons above to **Import new course**, **Generate quiz**, or **Review session**. Or paste a course URL. (AI reply failed: " + (e as Error).message + ")");
    }
  }

  async onOpen(): Promise<void> {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("courseforge-view");
    contentEl.addClass("courseforge-chat-view");

    const header = contentEl.createDiv({ cls: "courseforge-view-header" });
    header.createEl("h2", { text: "CourseForge" });
    header.createEl("p", {
      text: "Turn certification docs into a structured course. Use the buttons below or type a message.",
      cls: "courseforge-view-desc",
    });

    const quickActions = contentEl.createDiv({ cls: "courseforge-quick-actions" });
    const actions = [
      { id: "import" as const, label: "Import new course" },
      { id: "quiz" as const, label: "Generate quiz" },
      { id: "review" as const, label: "Review session" },
    ];
    for (const a of actions) {
      const btn = quickActions.createEl("button", { text: a.label });
      btn.onclick = () => {
        if (this.isGenerating) return; // Don't allow actions while generating
        if (a.id === "import") {
          this.pendingAction = "import";
          void this.pushMessage("assistant", "Paste the certification or course page URL (one is enough; I'll discover modules).");
          return;
        }
        if (a.id === "quiz" || a.id === "review") {
          this.pendingAction = a.id;
          this.selectedCoursePath = null;
          this.renderCoursePicker();
        }
      };
    }

    // New chat button
    const newChatBtn = quickActions.createEl("button", { text: "New chat", cls: "courseforge-new-chat-btn" });
    newChatBtn.onclick = () => {
      this.newChat();
    };

    const messagesWrap = contentEl.createDiv({ cls: "courseforge-chat-messages-wrap" });
    this.messagesEl = messagesWrap.createDiv({ cls: "courseforge-chat-messages" });
    if (this.messages.length === 0) {
      void this.pushMessage("assistant", "Hi! Use **Import new course** to create a course from a URL, **Generate quiz** to build a quiz for a course, or **Review session** to get a personalized review queue.");
    } else {
      void this.renderMessages();
    }

    const progressWrap = contentEl.createDiv({ cls: "courseforge-progress-wrap" });
    this.progressBarEl = progressWrap.createDiv({ cls: "courseforge-progress-bar" });
    this.progressBarEl.style.display = "none";
    const progressTrack = this.progressBarEl.createDiv({ cls: "courseforge-progress-track" });
    this.progressFillEl = progressTrack.createDiv({ cls: "courseforge-progress-fill" });
    this.progressBarEl.createDiv({ cls: "courseforge-progress-label" });

    // Stop button
    this.stopBtnEl = progressWrap.createEl("button", { text: "Stop", cls: "courseforge-stop-btn" });
    this.stopBtnEl.style.display = "none";
    this.stopBtnEl.onclick = () => {
      this.stopGeneration();
      void this.pushMessage("assistant", "Stopping generation...");
    };

    const inputWrap = contentEl.createDiv({ cls: "courseforge-chat-input-wrap" });
    this.inputEl = inputWrap.createEl("textarea", {
      attr: { placeholder: "Type a message, paste a URL, or enter your quiz score…", rows: 2 },
    });
    const sendBtn = inputWrap.createEl("button", { text: "Send" });
    sendBtn.onclick = () => {
      const v = this.inputEl.value.trim();
      this.inputEl.value = "";
      this.handleUserInput(v);
    };
    this.inputEl.onkeydown = (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        sendBtn.click();
      }
    };

    const footer = contentEl.createDiv({ cls: "courseforge-view-footer" });
    footer.createEl("p", { text: "Configure API key and provider in Settings → CourseForge." });
  }

  async onClose(): Promise<void> {
    this.contentEl.empty();
  }
}
