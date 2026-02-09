/**
 * Vault structure and note planning types (spec §4.1).
 */

export type NoteType = "overview" | "lesson" | "activities" | "quiz" | "review";

export interface VaultNote {
  path: string;
  title: string;
  noteType: NoteType;
  topicIds: string[];
  sourceUrls: string[];
  previousNote: string | null;
  nextNote: string | null;
}

export interface VaultStructure {
  rootFolder: string;
  folders: Array<{ path: string; purpose: string }>;
  notes: VaultNote[];
  moc: {
    path: string;
    sections: Array<{ heading: string; noteLinks: string[] }>;
  };
}

import type { FullSyllabus } from "./syllabus";

export interface NoteGenerationContext {
  note: VaultNote;
  syllabus: FullSyllabus;
  sourceContent: Array<{ url: string; title: string; content: string }>;
  previousNotes: string[];
}
