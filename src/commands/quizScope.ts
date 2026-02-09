export interface ModuleInfo {
  moduleId: string;
  title: string;
}

/**
 * Parse natural language scope into module IDs. No LLM.
 * - "whole course" / "all" → all moduleIds
 * - "module 1" / "just module 1" / "chapter 1" → [first matching module]
 * - "chapters 1-6" / "modules 1-6" → modules 1 through 6 (by order)
 * - "chapter 2" → [second module]
 */
export function parseQuizScope(
  userInput: string,
  modules: ModuleInfo[]
): { moduleIds: string[] } | null {
  if (!modules.length) return null;
  const input = (userInput ?? "").trim().toLowerCase();
  if (!input) return null;

  const allIds = modules.map((m) => m.moduleId);

  // "whole course", "all", "all modules", "everything", "full course"
  if (
    /^(whole\s+course|all(\s+modules?)?|everything|full\s+course|entire\s+course)$/.test(
      input
    ) ||
    input === "all"
  ) {
    return { moduleIds: allIds };
  }

  // "chapters 1-6" or "modules 1-6" or "1-6"
  const rangeMatch = input.match(
    /(?:chapters?|modules?)?\s*(\d+)\s*[-–]\s*(\d+)/
  );
  if (rangeMatch) {
    const low = Math.max(1, parseInt(rangeMatch[1], 10));
    const high = Math.min(modules.length, parseInt(rangeMatch[2], 10));
    if (low <= high) {
      const ids = modules.slice(low - 1, high).map((m) => m.moduleId);
      return ids.length ? { moduleIds: ids } : null;
    }
  }

  // "module 1", "just module 1", "chapter 1", "chapter 2"
  const singleMatch = input.match(
    /(?:just\s+)?(?:module|chapter)\s*(\d+)/i
  );
  if (singleMatch) {
    const n = parseInt(singleMatch[1], 10);
    if (n >= 1 && n <= modules.length) {
      return { moduleIds: [modules[n - 1].moduleId] };
    }
  }

  // Bare number "1" or "2"
  const bareNum = input.match(/^(\d+)$/);
  if (bareNum) {
    const n = parseInt(bareNum[1], 10);
    if (n >= 1 && n <= modules.length) {
      return { moduleIds: [modules[n - 1].moduleId] };
    }
  }

  // Match by moduleId if user typed e.g. "01" or "02"
  const byId = modules.find(
    (m) => m.moduleId === input || m.moduleId === input.padStart(2, "0")
  );
  if (byId) return { moduleIds: [byId.moduleId] };

  return null;
}
