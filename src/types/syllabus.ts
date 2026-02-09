/**
 * Full syllabus and related types (spec §3.1).
 */

export interface RelevantSource {
  url: string;
  title: string;
  relevance: "primary" | "supplementary";
}

export interface SyllabusTopic {
  id: string;
  name: string;
  description: string;
  subtopics: string[];
  relevantSources: RelevantSource[];
}

export interface SyllabusDomain {
  id: string;
  name: string;
  weight: string | null;
  description: string;
  topics: SyllabusTopic[];
}

export interface FullSyllabus {
  title: string;
  description: string;
  totalDuration: string | null;
  domains: SyllabusDomain[];
}
