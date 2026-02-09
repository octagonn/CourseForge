import { requestUrl } from "obsidian";
import type { ProviderId } from "../settings";

export interface LLMOptions {
  maxTokens?: number;
  temperature?: number;
}

export interface LLMProvider {
  complete(prompt: string, options?: LLMOptions): Promise<string>;
}

export function createOpenAIProvider(apiKey: string, model: string): LLMProvider {
  return {
    async complete(prompt: string, options?: LLMOptions): Promise<string> {
      if (!apiKey) throw new Error("OpenAI API key not set. Add it in CourseForge settings.");
      const response = await requestUrl({
        url: "https://api.openai.com/v1/chat/completions",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: model || "gpt-4.1-mini",
          messages: [{ role: "user", content: prompt }],
          max_tokens: options?.maxTokens ?? 4096,
          temperature: options?.temperature ?? 0.3,
        }),
        throw: false,
      });
      if (response.status >= 400) {
        let errMsg = `OpenAI API error (HTTP ${response.status})`;
        try {
          const errData = JSON.parse(response.text) as { error?: { message?: string } };
          if (errData?.error?.message) errMsg = errData.error.message;
        } catch { /* ignore parse errors */ }
        throw new Error(errMsg);
      }
      const data = JSON.parse(response.text) as { choices?: Array<{ message?: { content?: string } }> };
      const content = data?.choices?.[0]?.message?.content;
      if (content == null) throw new Error("Empty or invalid response from OpenAI");
      return content.trim();
    },
  };
}

export function createGeminiProvider(apiKey: string, model: string): LLMProvider {
  return {
    async complete(prompt: string, options?: LLMOptions): Promise<string> {
      if (!apiKey) throw new Error("Google AI API key not set. Add it in CourseForge settings.");
      const modelId = model || "gemini-2.5-flash";
      const response = await requestUrl({
        url: `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(apiKey)}`,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            maxOutputTokens: options?.maxTokens ?? 8192,
            temperature: options?.temperature ?? 0.3,
          },
          safetySettings: [
            { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
            { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
          ],
        }),
        throw: false,
      });
      if (response.status >= 400) {
        let errMsg = `Gemini API error (HTTP ${response.status})`;
        try {
          const errData = JSON.parse(response.text) as { error?: { message?: string; code?: number; status?: string } };
          if (errData?.error?.message) {
            errMsg = errData.error.message;
            if (errMsg.toLowerCase().includes("leaked")) {
              errMsg = "API key reported as leaked. Generate a new key at aistudio.google.com";
            } else if (errMsg.toLowerCase().includes("quota")) {
              errMsg = "API quota exceeded. Try again later or check your Google AI Studio billing.";
            } else if (errMsg.toLowerCase().includes("not found") || response.status === 404) {
              errMsg = `Model "${modelId}" not found. Try a different model in settings (e.g., gemini-2.0-flash).`;
            }
          }
        } catch { /* ignore parse errors */ }
        throw new Error(errMsg);
      }

      // Parse response with detailed error handling
      let data: {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
          finishReason?: string;
          safetyRatings?: Array<{ category: string; probability: string }>;
        }>;
        promptFeedback?: { blockReason?: string; safetyRatings?: Array<{ category: string; probability: string }> };
      };

      try {
        data = JSON.parse(response.text);
      } catch {
        throw new Error("Failed to parse Gemini response. The API may be experiencing issues.");
      }

      // Check for prompt-level blocking
      if (data.promptFeedback?.blockReason) {
        throw new Error(`Gemini blocked the prompt: ${data.promptFeedback.blockReason}. Try rephrasing or using a different URL.`);
      }

      // Check for empty candidates
      if (!data.candidates || data.candidates.length === 0) {
        throw new Error("Gemini returned no response. The content may have been filtered or the model couldn't process it.");
      }

      const candidate = data.candidates[0];

      // Check for response-level blocking
      if (candidate.finishReason === "SAFETY") {
        throw new Error("Gemini blocked the response due to safety filters. Try a different course URL.");
      }
      if (candidate.finishReason === "RECITATION") {
        throw new Error("Gemini blocked the response due to recitation policy. Try a different course URL.");
      }

      const text = candidate.content?.parts?.[0]?.text;
      if (text == null || text.trim() === "") {
        // Provide more context about why it might be empty
        const reason = candidate.finishReason || "unknown";
        throw new Error(`Gemini returned empty content (reason: ${reason}). The model may have had trouble processing this content.`);
      }

      return text.trim();
    },
  };
}

export function createCustomProvider(endpoint: string, apiKey: string, model: string): LLMProvider {
  return {
    async complete(prompt: string, options?: LLMOptions): Promise<string> {
      if (!endpoint) throw new Error("Custom endpoint URL not set. Add it in CourseForge settings.");
      if (!model) throw new Error("Custom model name not set. Add it in CourseForge settings.");

      // Normalize endpoint - ensure it ends with the right path
      let url = endpoint.replace(/\/+$/, "");
      if (!url.endsWith("/chat/completions")) {
        url = url + "/chat/completions";
      }

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (apiKey) {
        headers["Authorization"] = `Bearer ${apiKey}`;
      }

      const response = await requestUrl({
        url,
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: prompt }],
          max_tokens: options?.maxTokens ?? 8192,
          temperature: options?.temperature ?? 0.3,
          stream: false,
        }),
        throw: false,
      });

      if (response.status >= 400) {
        let errMsg = `Custom AI error (HTTP ${response.status})`;
        try {
          const errData = JSON.parse(response.text) as { error?: { message?: string } | string };
          if (typeof errData?.error === "string") {
            errMsg = errData.error;
          } else if (errData?.error?.message) {
            errMsg = errData.error.message;
          }
        } catch { /* ignore parse errors */ }
        throw new Error(errMsg);
      }

      const data = JSON.parse(response.text) as {
        choices?: Array<{ message?: { content?: string } }>;
        response?: string; // Ollama format
        content?: string; // Alternative format
      };

      // Try different response formats
      const content = data?.choices?.[0]?.message?.content
        || data?.response
        || data?.content;

      if (content == null) throw new Error("Empty or invalid response from custom AI server");
      return String(content).trim();
    },
  };
}

export function createGroqProvider(apiKey: string, model: string): LLMProvider {
  return {
    async complete(prompt: string, options?: LLMOptions): Promise<string> {
      if (!apiKey) throw new Error("Groq API key not set. Add it in CourseForge settings.");
      const modelId = model || "llama-3.3-70b-versatile";
      const response = await requestUrl({
        url: "https://api.groq.com/openai/v1/chat/completions",
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          messages: [{ role: "user", content: prompt }],
          max_tokens: options?.maxTokens ?? 8192,
          temperature: options?.temperature ?? 0.3,
        }),
        throw: false,
      });
      if (response.status >= 400) {
        let errMsg = `Groq API error (HTTP ${response.status})`;
        try {
          const errData = JSON.parse(response.text) as { error?: { message?: string; type?: string } };
          if (errData?.error?.message) {
            errMsg = errData.error.message;
            if (errMsg.toLowerCase().includes("rate limit")) {
              errMsg = "Groq rate limit reached. Wait a moment and try again (free tier: ~30 requests/min).";
            } else if (errMsg.toLowerCase().includes("invalid api key")) {
              errMsg = "Invalid Groq API key. Get one at console.groq.com";
            }
          }
        } catch { /* ignore parse errors */ }
        throw new Error(errMsg);
      }
      const data = JSON.parse(response.text) as { choices?: Array<{ message?: { content?: string } }> };
      const content = data?.choices?.[0]?.message?.content;
      if (content == null) throw new Error("Empty or invalid response from Groq");
      return content.trim();
    },
  };
}

export function createHuggingFaceProvider(apiKey: string, model: string): LLMProvider {
  return {
    async complete(prompt: string, options?: LLMOptions): Promise<string> {
      if (!apiKey) throw new Error("Hugging Face API key not set. Add it in CourseForge settings.");
      const response = await requestUrl({
        url: `https://api-inference.huggingface.co/models/${model || "Qwen/Qwen2.5-7B-Instruct"}`,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          inputs: prompt,
          parameters: {
            max_new_tokens: options?.maxTokens ?? 4096,
            temperature: options?.temperature ?? 0.3,
            return_full_text: false,
          },
        }),
        throw: false,
      });
      if (response.status >= 400) {
        let errMsg = `Hugging Face API error (HTTP ${response.status})`;
        try {
          const errData = JSON.parse(response.text) as { error?: string };
          if (errData?.error) errMsg = errData.error;
        } catch { /* ignore parse errors */ }
        throw new Error(errMsg);
      }
      const data = JSON.parse(response.text);
      const generated = Array.isArray(data) ? data[0] : data;
      const text = (generated?.generated_text ?? "") as string;
      if (!text) throw new Error("Empty or invalid response from Hugging Face");
      return String(text).trim();
    },
  };
}

export function getProvider(provider: ProviderId, apiKey: string, model: string, endpoint?: string): LLMProvider {
  switch (provider) {
    case "openai":
      return createOpenAIProvider(apiKey, model);
    case "gemini":
      return createGeminiProvider(apiKey, model);
    case "groq":
      return createGroqProvider(apiKey, model);
    case "huggingface":
      return createHuggingFaceProvider(apiKey, model);
    case "custom":
      return createCustomProvider(endpoint || "", apiKey, model);
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}
