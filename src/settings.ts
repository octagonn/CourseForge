export type ProviderId = "openai" | "gemini" | "groq" | "huggingface" | "custom";

export const PROVIDER_OPTIONS: Record<ProviderId, string> = {
  openai: "OpenAI",
  gemini: "Google Gemini",
  groq: "Groq (Free & Fast)",
  huggingface: "Hugging Face",
  custom: "Custom / Local AI",
};

export const PROVIDER_INFO: Record<ProviderId, { description: string; keyPlaceholder: string; keyUrl?: string }> = {
  openai: {
    description: "GPT-4 and other OpenAI models",
    keyPlaceholder: "sk-...",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  gemini: {
    description: "Google's Gemini models (free tier available)",
    keyPlaceholder: "AIza...",
    keyUrl: "https://aistudio.google.com/apikey",
  },
  groq: {
    description: "Fast inference with Llama, Mixtral (free tier)",
    keyPlaceholder: "gsk_...",
    keyUrl: "https://console.groq.com/keys",
  },
  huggingface: {
    description: "Open-source models via Hugging Face",
    keyPlaceholder: "hf_...",
    keyUrl: "https://huggingface.co/settings/tokens",
  },
  custom: {
    description: "Your own AI server (OpenAI-compatible API)",
    keyPlaceholder: "Optional API key",
  },
};

export const PROVIDER_MODELS: Record<ProviderId, Array<{ id: string; label: string }>> = {
  openai: [
    { id: "gpt-4.1", label: "GPT-4.1 (flagship)" },
    { id: "gpt-4.1-mini", label: "GPT-4.1 mini (fast, efficient)" },
    { id: "gpt-4.1-nano", label: "GPT-4.1 nano (fastest, cheapest)" },
    { id: "gpt-4o", label: "GPT-4o" },
    { id: "gpt-4o-mini", label: "GPT-4o mini" },
  ],
  gemini: [
    { id: "gemini-3-pro-preview", label: "Gemini 3 Pro (preview)" },
    { id: "gemini-3-flash-preview", label: "Gemini 3 Flash (preview)" },
    { id: "gemini-2.5-pro", label: "Gemini 2.5 Pro" },
    { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash" },
    { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite" },
    { id: "gemini-2.0-flash", label: "Gemini 2.0 Flash" },
    { id: "gemini-2.0-flash-lite", label: "Gemini 2.0 Flash-Lite" },
  ],
  groq: [
    { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B Versatile (recommended)" },
    { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B Instant (fast)" },
    { id: "llama-3.2-90b-vision-preview", label: "Llama 3.2 90B Vision" },
    { id: "mixtral-8x7b-32768", label: "Mixtral 8x7B (32K context)" },
    { id: "gemma2-9b-it", label: "Gemma 2 9B" },
  ],
  huggingface: [
    { id: "Qwen/Qwen2.5-7B-Instruct", label: "Qwen 2.5 7B Instruct" },
    { id: "Qwen/Qwen2.5-14B-Instruct", label: "Qwen 2.5 14B Instruct" },
    { id: "Qwen/Qwen2.5-32B-Instruct", label: "Qwen 2.5 32B Instruct" },
    { id: "google/gemma-2-9b-it", label: "Gemma 2 9B IT" },
    { id: "mistralai/Mistral-7B-Instruct-v0.2", label: "Mistral 7B Instruct v0.2" },
    { id: "meta-llama/Llama-3.2-3B-Instruct", label: "Llama 3.2 3B Instruct" },
    { id: "HuggingFaceH4/zephyr-7b-beta", label: "Zephyr 7B Beta" },
  ],
  custom: [], // User enters model name manually
};

export interface ProviderConfig {
  apiKey: string;
  model: string;
  // Custom provider specific
  endpoint?: string;
  customModel?: string;
}

export interface CourseForgeSettings {
  // Legacy fields (for migration)
  apiKey: string;
  model: string;
  // New structure
  provider: ProviderId;
  providers: Record<ProviderId, ProviderConfig>;
  courseFolder: string;
}

export const DEFAULT_PROVIDER_CONFIG: ProviderConfig = {
  apiKey: "",
  model: "",
};

export const DEFAULT_SETTINGS: CourseForgeSettings = {
  apiKey: "",
  model: "",
  provider: "groq",
  providers: {
    openai: { apiKey: "", model: "gpt-4.1-mini" },
    gemini: { apiKey: "", model: "gemini-2.5-flash" },
    groq: { apiKey: "", model: "llama-3.3-70b-versatile" },
    huggingface: { apiKey: "", model: "Qwen/Qwen2.5-7B-Instruct" },
    custom: { apiKey: "", model: "", endpoint: "http://localhost:11434/v1", customModel: "" },
  },
  courseFolder: "",
};

/** Get the active API key for the current provider */
export function getActiveApiKey(settings: CourseForgeSettings): string {
  return settings.providers[settings.provider]?.apiKey || settings.apiKey || "";
}

/** Get the active model for the current provider */
export function getActiveModel(settings: CourseForgeSettings): string {
  const config = settings.providers[settings.provider];
  if (settings.provider === "custom") {
    return config?.customModel || "";
  }
  return config?.model || settings.model || "";
}
