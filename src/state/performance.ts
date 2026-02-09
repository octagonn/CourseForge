import type { Vault } from "obsidian";

const PERF_FILE = "Sources/user_performance.json";

export interface QuizAttempt {
  moduleIds: string[];
  score: number;
  total: number;
  timestamp: string;
  wrongQuestionIds?: string[];
}

export interface UserPerformanceData {
  quizAttempts: QuizAttempt[];
  reviewFlags: string[];
  lessonCompletion?: Record<string, string>;
}

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
}

function perfPath(courseRoot: string): string {
  return joinPath(courseRoot.replace(/\/+$/, ""), PERF_FILE);
}

export async function loadPerformance(
  vault: Vault,
  courseRoot: string
): Promise<UserPerformanceData> {
  const path = perfPath(courseRoot);
  try {
    const raw = await vault.adapter.read(path);
    const data = JSON.parse(raw) as UserPerformanceData;
    return {
      quizAttempts: Array.isArray(data.quizAttempts) ? data.quizAttempts : [],
      reviewFlags: Array.isArray(data.reviewFlags) ? data.reviewFlags : [],
      lessonCompletion: data.lessonCompletion && typeof data.lessonCompletion === "object" ? data.lessonCompletion : {},
    };
  } catch {
    return { quizAttempts: [], reviewFlags: [], lessonCompletion: {} };
  }
}

export async function savePerformance(
  vault: Vault,
  courseRoot: string,
  data: UserPerformanceData
): Promise<void> {
  const path = perfPath(courseRoot);
  const dir = path.split("/").slice(0, -1).join("/");
  await vault.adapter.mkdir(dir).catch(() => {});
  await vault.adapter.write(path, JSON.stringify(data, null, 2));
}

export async function recordQuizAttempt(
  vault: Vault,
  courseRoot: string,
  attempt: QuizAttempt
): Promise<void> {
  const data = await loadPerformance(vault, courseRoot);
  data.quizAttempts.push({
    ...attempt,
    timestamp: attempt.timestamp || new Date().toISOString(),
  });
  await savePerformance(vault, courseRoot, data);
}

/**
 * Return module IDs that need the most review (lowest recent scores, or most wrong answers).
 * Order: weakest first.
 */
export async function getWeakAreas(
  vault: Vault,
  courseRoot: string
): Promise<string[]> {
  const data = await loadPerformance(vault, courseRoot);
  const attempts = data.quizAttempts;
  if (attempts.length === 0) return [];

  // Score per module (aggregate over attempts that include that module)
  const moduleScores: Record<string, { total: number; correct: number; wrongCount: number }> = {};
  const recentCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000; // last 30 days

  for (const a of attempts) {
    const weight = a.timestamp && new Date(a.timestamp).getTime() > recentCutoff ? 2 : 1;
    const pct = a.total > 0 ? a.score / a.total : 0;
    for (const mid of a.moduleIds) {
      if (!moduleScores[mid]) {
        moduleScores[mid] = { total: 0, correct: 0, wrongCount: 0 };
      }
      moduleScores[mid].total += weight;
      moduleScores[mid].correct += pct * weight;
      if (a.wrongQuestionIds?.length) moduleScores[mid].wrongCount += (a.wrongQuestionIds.length * weight);
    }
  }

  const entries = Object.entries(moduleScores)
    .map(([moduleId, s]) => ({
      moduleId,
      pct: s.total > 0 ? s.correct / s.total : 1,
      wrongCount: s.wrongCount,
    }))
    .sort((a, b) => {
      if (a.pct !== b.pct) return a.pct - b.pct;
      return b.wrongCount - a.wrongCount;
    });

  return entries.map((e) => e.moduleId);
}
