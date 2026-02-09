import { App, Modal } from "obsidian";

export interface ModuleChoice {
  moduleId: string;
  title: string;
  chunkIds: string[];
}

export function pickModule(
  app: App,
  modules: ModuleChoice[]
): Promise<ModuleChoice | null> {
  return new Promise((resolve) => {
    let done = false;
    const doResolve = (v: ModuleChoice | null) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
    const modal = new Modal(app);
    modal.titleEl.setText("CourseForge: Select module");
    modal.contentEl.createEl("p", { text: "Choose a module:" });
    const list = modal.contentEl.createEl("div");
    list.style.marginBottom = "12px";
    for (const m of modules) {
      const btn = list.createEl("button", { text: `${m.moduleId} - ${m.title}` });
      btn.style.display = "block";
      btn.style.width = "100%";
      btn.style.textAlign = "left";
      btn.style.marginBottom = "4px";
      btn.onclick = () => {
        modal.close();
        doResolve(m);
      };
    }
    const cancel = modal.contentEl.createEl("button", { text: "Cancel" });
    cancel.onclick = () => {
      modal.close();
      doResolve(null);
    };
    modal.onClose = () => doResolve(null);
    modal.open();
  });
}
