import { App, PluginSettingTab, Setting, Notice } from "obsidian";
import type CourseForgePlugin from "./main";
import {
  type ProviderId,
  PROVIDER_OPTIONS,
  PROVIDER_MODELS,
  PROVIDER_INFO,
  getActiveApiKey,
  getActiveModel,
} from "./settings";
import { getProvider } from "./generate/provider";

export class CourseForgeSettingTab extends PluginSettingTab {
  plugin: CourseForgePlugin;
  private hasUnsavedChanges = false;

  constructor(app: App, plugin: CourseForgePlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("courseforge-settings");

    // Header
    const header = containerEl.createDiv({ cls: "courseforge-settings-header" });
    header.createEl("h2", { text: "CourseForge Settings" });
    header.createEl("p", { text: "Configure your AI provider for course generation.", cls: "setting-item-description" });

    // Provider Selection
    this.renderProviderSelector(containerEl);

    // Active Provider Config
    this.renderActiveProviderConfig(containerEl);

    // Save Button
    this.renderSaveButton(containerEl);

    // Other Settings
    this.renderOtherSettings(containerEl);
  }

  private renderProviderSelector(containerEl: HTMLElement): void {
    const section = containerEl.createDiv({ cls: "courseforge-provider-section" });
    section.createEl("h3", { text: "AI Provider" });

    const grid = section.createDiv({ cls: "courseforge-provider-grid" });

    const providers = Object.keys(PROVIDER_OPTIONS) as ProviderId[];
    for (const id of providers) {
      const isActive = this.plugin.settings.provider === id;
      const config = this.plugin.settings.providers[id];
      const hasKey = !!(config?.apiKey || (id === "custom" && config?.endpoint));
      const info = PROVIDER_INFO[id];

      const card = grid.createDiv({
        cls: `courseforge-provider-card ${isActive ? "active" : ""} ${hasKey ? "configured" : ""}`,
      });

      const cardHeader = card.createDiv({ cls: "courseforge-provider-card-header" });
      cardHeader.createEl("span", { text: PROVIDER_OPTIONS[id], cls: "courseforge-provider-name" });
      if (hasKey) {
        cardHeader.createEl("span", { text: "✓", cls: "courseforge-provider-check" });
      }

      card.createEl("p", { text: info.description, cls: "courseforge-provider-desc" });

      if (isActive) {
        card.createEl("span", { text: "Active", cls: "courseforge-provider-badge" });
      }

      card.onclick = () => {
        this.plugin.settings.provider = id;
        this.hasUnsavedChanges = true;
        this.display();
      };
    }
  }

  private renderActiveProviderConfig(containerEl: HTMLElement): void {
    const provider = this.plugin.settings.provider;
    const config = this.plugin.settings.providers[provider];
    const info = PROVIDER_INFO[provider];
    const models = PROVIDER_MODELS[provider];

    const section = containerEl.createDiv({ cls: "courseforge-config-section" });
    section.createEl("h3", { text: `${PROVIDER_OPTIONS[provider]} Configuration` });

    // Custom provider: endpoint URL
    if (provider === "custom") {
      new Setting(section)
        .setName("Endpoint URL")
        .setDesc("Your AI server's API endpoint (OpenAI-compatible)")
        .addText((text) => {
          text
            .setPlaceholder("http://localhost:11434/v1")
            .setValue(config.endpoint || "")
            .onChange((value) => {
              this.plugin.settings.providers[provider].endpoint = value;
              this.hasUnsavedChanges = true;
            });
          text.inputEl.style.width = "300px";
        });

      new Setting(section)
        .setName("Model Name")
        .setDesc("The model to use (e.g., llama3, mistral, codellama)")
        .addText((text) => {
          text
            .setPlaceholder("llama3")
            .setValue(config.customModel || "")
            .onChange((value) => {
              this.plugin.settings.providers[provider].customModel = value;
              this.hasUnsavedChanges = true;
            });
          text.inputEl.style.width = "200px";
        });
    }

    // API Key
    const keyDesc = info.keyUrl
      ? `Get your API key from ${info.keyUrl}`
      : "API key (optional for local servers)";

    const keySetting = new Setting(section)
      .setName("API Key")
      .setDesc(keyDesc);

    if (info.keyUrl) {
      keySetting.descEl.createEl("a", {
        text: "Get API Key →",
        href: info.keyUrl,
        cls: "courseforge-key-link",
      });
    }

    keySetting.addText((text) => {
      text
        .setPlaceholder(info.keyPlaceholder)
        .setValue(config.apiKey || "")
        .onChange((value) => {
          this.plugin.settings.providers[provider].apiKey = value;
          this.hasUnsavedChanges = true;
        });
      text.inputEl.type = "password";
      text.inputEl.style.width = "280px";
    });

    // Show/hide toggle for API key
    keySetting.addButton((btn) => {
      btn.setButtonText("Show").onClick(() => {
        const input = keySetting.controlEl.querySelector("input");
        if (input) {
          const isPassword = input.type === "password";
          input.type = isPassword ? "text" : "password";
          btn.setButtonText(isPassword ? "Hide" : "Show");
        }
      });
    });

    // Model selector (for non-custom providers)
    if (provider !== "custom" && models.length > 0) {
      new Setting(section)
        .setName("Model")
        .setDesc("Select the model to use")
        .addDropdown((dropdown) => {
          models.forEach((m) => dropdown.addOption(m.id, m.label));
          dropdown.setValue(config.model || models[0].id);
          dropdown.onChange((value) => {
            this.plugin.settings.providers[provider].model = value;
            this.hasUnsavedChanges = true;
          });
        });
    }

    // Test connection button
    new Setting(section)
      .setName("Test Connection")
      .setDesc("Verify your configuration works")
      .addButton((btn) => {
        btn.setButtonText("Test").onClick(async () => {
          btn.setButtonText("Testing...");
          btn.setDisabled(true);
          try {
            const apiKey = this.plugin.settings.providers[provider].apiKey;
            const model = provider === "custom"
              ? this.plugin.settings.providers[provider].customModel || ""
              : this.plugin.settings.providers[provider].model;
            const endpoint = this.plugin.settings.providers[provider].endpoint;

            const llm = getProvider(provider, apiKey, model, endpoint);
            const response = await llm.complete("Say 'Connection successful!' and nothing else.", { maxTokens: 50 });

            if (response) {
              new Notice(`✓ ${PROVIDER_OPTIONS[provider]}: Connection successful!`);
            }
          } catch (e) {
            new Notice(`✗ ${PROVIDER_OPTIONS[provider]}: ${(e as Error).message}`, 8000);
          } finally {
            btn.setButtonText("Test");
            btn.setDisabled(false);
          }
        });
      });
  }

  private renderSaveButton(containerEl: HTMLElement): void {
    const saveSection = containerEl.createDiv({ cls: "courseforge-save-section" });

    const saveBtn = saveSection.createEl("button", {
      text: "Save Settings",
      cls: "courseforge-save-btn mod-cta",
    });

    const statusEl = saveSection.createEl("span", { cls: "courseforge-save-status" });

    saveBtn.onclick = async () => {
      await this.plugin.saveSettings();
      this.hasUnsavedChanges = false;
      statusEl.textContent = "✓ Saved!";
      statusEl.addClass("success");
      new Notice("Settings saved!");
      setTimeout(() => {
        statusEl.textContent = "";
        statusEl.removeClass("success");
      }, 2000);
    };
  }

  private renderOtherSettings(containerEl: HTMLElement): void {
    const section = containerEl.createDiv({ cls: "courseforge-other-section" });
    section.createEl("h3", { text: "Other Settings" });

    new Setting(section)
      .setName("Default Course Folder")
      .setDesc("Where new courses will be created in your vault")
      .addText((text) =>
        text
          .setPlaceholder("Courses")
          .setValue(this.plugin.settings.courseFolder)
          .onChange((value) => {
            this.plugin.settings.courseFolder = value;
            this.hasUnsavedChanges = true;
          })
      );
  }
}
