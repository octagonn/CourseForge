/**
 * Robust JSON parsing for LLM responses. Tries multiple strategies (spec §7.2).
 */
export function robustJsonParse(text: string): unknown | null {
  if (!text || typeof text !== "string") return null;

  const trimmed = text.trim();

  try {
    return JSON.parse(trimmed);
  } catch {}

  const codeBlockMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (codeBlockMatch) {
    try {
      return JSON.parse(codeBlockMatch[1].trim());
    } catch {}
  }

  const arrayMatch = trimmed.match(/\[[\s\S]*\]/);
  if (arrayMatch) {
    try {
      return JSON.parse(arrayMatch[0]);
    } catch {}
  }

  const objectMatch = trimmed.match(/\{[\s\S]*\}/);
  if (objectMatch) {
    try {
      return JSON.parse(objectMatch[0]);
    } catch {}
  }

  let cleaned = trimmed
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/(\w+):/g, '"$1":');
  const jsonLike = cleaned.match(/[\[{][\s\S]*[\]}]/);
  if (jsonLike) {
    try {
      return JSON.parse(jsonLike[0]);
    } catch {}
  }

  return null;
}
