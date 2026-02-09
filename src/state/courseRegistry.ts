import type { Vault } from "obsidian";

const REGISTRY_DIR = ".courseforge";
const REGISTRY_FILE = ".courseforge/courses.json";

export interface CourseEntry {
  path: string;
  title: string;
}

export interface CourseRegistryData {
  courses: CourseEntry[];
}

function joinPath(...parts: string[]): string {
  return parts.filter(Boolean).join("/").replace(/\/+$/g, "").replace(/\/+/g, "/");
}

/**
 * List all registered courses. Optionally validates that each path still has Sources/sources.json.
 */
export async function listCourses(vault: Vault): Promise<CourseEntry[]> {
  let raw: string;
  try {
    raw = await vault.adapter.read(REGISTRY_FILE);
  } catch {
    return [];
  }
  let data: CourseRegistryData;
  try {
    data = JSON.parse(raw) as CourseRegistryData;
  } catch {
    return [];
  }
  const entries = data.courses ?? [];
  const valid: CourseEntry[] = [];
  for (const e of entries) {
    const sourcesPath = joinPath(e.path, "Sources", "sources.json");
    const exists = await vault.adapter.exists(sourcesPath).catch(() => false);
    if (exists) valid.push(e);
  }
  return valid;
}

/**
 * Ensure the course is in the registry. Idempotent; updates title if path exists.
 */
export async function registerCourse(
  vault: Vault,
  courseRoot: string,
  title: string
): Promise<void> {
  const normalizedPath = courseRoot.replace(/\/+$/, "");
  let data: CourseRegistryData = { courses: [] };
  try {
    const raw = await vault.adapter.read(REGISTRY_FILE);
    data = JSON.parse(raw) as CourseRegistryData;
    if (!Array.isArray(data.courses)) data.courses = [];
  } catch {
    data = { courses: [] };
  }
  const existing = data.courses.findIndex((c) => c.path === normalizedPath);
  const entry: CourseEntry = { path: normalizedPath, title: title || "Course" };
  if (existing >= 0) {
    data.courses[existing] = entry;
  } else {
    data.courses.push(entry);
  }
  await vault.adapter.mkdir(REGISTRY_DIR).catch(() => {});
  await vault.adapter.write(REGISTRY_FILE, JSON.stringify(data, null, 2));
}
