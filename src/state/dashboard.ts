import type { Vault } from "obsidian";
import type { CourseStateJson } from "../commands/createCourse";

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+/g, "/");
}

export async function generateDashboard(vault: Vault, courseRoot: string): Promise<string> {
  const sourcesPath = joinPath(courseRoot, "Sources", "sources.json");
  let courseTitle = "Course";
  try {
    const raw = await vault.adapter.read(sourcesPath);
    const data = JSON.parse(raw) as { title?: string };
    courseTitle = data.title ?? courseTitle;
  } catch {}

  const statePath = joinPath(courseRoot, "course_state.json");
  let state: CourseStateJson;
  try {
    const raw = await vault.adapter.read(statePath);
    state = JSON.parse(raw) as CourseStateJson;
  } catch {
    state = {
      modules: [],
      progress: { completedLessons: [], quizScores: [], reviewQueue: [] },
    };
  }

  const completedSet = new Set(state.progress.completedLessons);
  const scoreByModule = new Map(
    state.progress.quizScores.map((s) => [s.moduleId, { score: s.score, total: s.total }])
  );

  const lines: string[] = [
    "---",
    `course: ${courseTitle}`,
    "---",
    "",
    "# Dashboard",
    "",
    "## Progress",
    "",
  ];

  for (const m of state.modules) {
    const lessonDone = completedSet.has(m.lessonNotePath);
    const activitiesDone = completedSet.has(m.activitiesNotePath);
    const quizInfo = scoreByModule.get(m.moduleId);
    lines.push(`### ${m.moduleId} - ${m.title}`);
    lines.push("");
    lines.push(`- [${lessonDone ? "x" : " "}] Lesson: [[${m.lessonNotePath}|${m.title}]]`);
    lines.push(`- [${activitiesDone ? "x" : " "}] Activities: [[${m.activitiesNotePath}|Activities]]`);
    if (quizInfo) {
      lines.push(`- Quiz: [[${m.quizNotePath}|Quiz ${m.moduleId}]] — Score: ${quizInfo.score}/${quizInfo.total}`);
    } else {
      lines.push(`- [ ] Quiz: [[${m.quizNotePath}|Quiz ${m.moduleId}]]`);
    }
    lines.push("");
  }

  lines.push("## Review");
  lines.push("");
  lines.push("Run **CourseForge: Review session** to build the review queue from weak areas and missed questions.");
  lines.push("");

  const content = lines.join("\n");
  const dashboardPath = joinPath(courseRoot, "00 - Dashboard.md");
  await vault.adapter.write(dashboardPath, content);
  return dashboardPath;
}
