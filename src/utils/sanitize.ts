/**
 * Filename and path sanitization for vault files (spec §7.3).
 */
export function sanitizeFilename(name: string): string {
  const s = (name ?? "")
    .replace(/[<>:"/\\|?*]/g, "-")
    .replace(/[\s-]+/g, "-")
    .replace(/^[-\s]+|[-\s]+$/g, "")
    .substring(0, 100);
  return s || "Untitled";
}

export function sanitizeFolderPath(path: string): string {
  return path
    .split("/")
    .map(sanitizeFilename)
    .filter(Boolean)
    .join("/");
}
