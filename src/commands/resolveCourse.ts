import { App, Modal, Notice } from "obsidian";
import { sanitizeCourseRoot } from "./createCourse";

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
}

export async function resolveCourseRoot(
  app: App,
  defaultFolder: string
): Promise<string | null> {
  const vault = app.vault;
  const activeFile = app.workspace.getActiveFile();
  const safeDefault = defaultFolder && !/[:\\]/.test(defaultFolder) ? defaultFolder.trim() : "";
  let candidate = safeDefault || "";
  if (activeFile?.path) {
    const parts = activeFile.path.split("/");
    parts.pop();
    candidate = parts.join("/") || candidate;
  }
  const sourcesPath = joinPath(candidate, "Sources", "sources.json");
  const exists = await vault.adapter.exists(sourcesPath).catch(() => false);
  if (exists) return candidate.replace(/\/+$/, "");

  return new Promise((resolve) => {
    let done = false;
    const doResolve = (v: string | null) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    const modal = new Modal(app);
    modal.titleEl.setText("CourseForge: Course folder");
    modal.contentEl.createEl("p", { text: "Enter the course root folder path (containing Sources/, Modules/, etc.):" });
    const input = modal.contentEl.createEl("input", { type: "text" });
    input.placeholder = "CourseForge/My Course";
    input.value = candidate;
    input.style.width = "100%";
    input.style.marginBottom = "12px";
    const button = modal.contentEl.createEl("button", { text: "OK" });
    button.onclick = async () => {
      const raw = (input.value || "").trim();
      modal.close();
      if (!raw) {
        doResolve(null);
        return;
      }
      const path = sanitizeCourseRoot(raw).replace(/\/+$/, "");
      const sp = joinPath(path, "Sources", "sources.json");
      const ex = await vault.adapter.exists(sp).catch(() => false);
      if (ex) doResolve(path);
      else {
        new Notice("Course not found at that path. Create a course first.");
        doResolve(null);
      }
    };
    modal.onClose = () => doResolve(null);
    modal.open();
  });
}

export async function loadCourseState(
  app: App,
  courseRoot: string
): Promise<{ modules: Array<{ moduleId: string; title: string; chunkIds?: string[] }> } | null> {
  const statePath = joinPath(courseRoot, "course_state.json");
  try {
    const raw = await app.vault.adapter.read(statePath);
    return JSON.parse(raw) as { modules: Array<{ moduleId: string; title: string; chunkIds?: string[] }> };
  } catch {
    return null;
  }
}
